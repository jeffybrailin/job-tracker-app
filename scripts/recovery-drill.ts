// This is a synthetic recovery exercise inside the exact CI Postgres service.
// It never connects to, exports, restores or writes any hosted customer DB.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { promisify } from "node:util";
import pg from "pg";
import { assertDisposableDatabase, requireFixtureContainerId } from "./disposable-db-guard.ts";

const exec = promisify(execFile);
const { Client } = pg;
type PgClient = InstanceType<typeof Client>;

const CHECK_TABLES = [
  "auth.users", "public.profiles", "public.jobs", "public.applications",
  "public.application_status_events", "public.email_events", "public.ats_analyses",
  "public.mail_integrations", "public.organization_follows", "public.reminder_deliveries",
  "public.reminder_delivery_events", "public.reminder_email_preferences",
  "public.ai_daily_budget", "public.ai_account_daily_budget",
  "supabase_migrations.schema_migrations",
] as const;

async function catalog(client: PgClient) {
  const counts: Record<string, number> = {};
  for (const name of CHECK_TABLES) {
    const { rows } = await client.query(`select count(*)::int as n from ${name}`);
    counts[name] = rows[0].n as number;
  }
  const rls = await client.query("select tablename,rowsecurity from pg_tables where schemaname='public' order by tablename");
  const policies = await client.query("select tablename,policyname,roles,cmd,qual,with_check from pg_policies where schemaname='public' order by tablename,policyname");
  const schemaPrivileges = await client.query("select nspname, rolname, has_schema_privilege(rolname,nspname,'USAGE') as usage, has_schema_privilege(rolname,nspname,'CREATE') as create from pg_namespace cross join pg_roles where nspname in ('public','auth','supabase_migrations') and rolname in ('anon','authenticated','service_role','reminder_worker','supabase_auth_admin') order by nspname,rolname");
  return { counts, rls: rls.rows, policies: policies.rows, schemaPrivileges: schemaPrivileges.rows };
}

async function asUser(client: PgClient, user: string, query: string, params: unknown[] = []) {
  await client.query("begin");
  try {
    await client.query("select set_config('request.jwt.claim.sub',$1,true)", [user]);
    await client.query("set local role authenticated");
    const result = await client.query(query, params);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

export async function runRecoveryDrill(source: PgClient, connection: string, ownUser: string, otherUser: string, migrations: string[]) {
  const base = assertDisposableDatabase(connection, process.env.GROW_TRACK_DISPOSABLE_DB);
  if (process.env.GROW_TRACK_RECOVERY_DRILL !== "true") throw new Error("Recovery drill must be explicitly enabled for disposable fixtures.");
  const fixtureId = requireFixtureContainerId(process.env.GROW_TRACK_FIXTURE_CONTAINER_ID);
  const inspected = await exec("docker", ["inspect", "--format", "{{.Config.Image}}", fixtureId]);
  if (!/^postgres(?::|@|$)/.test(inspected.stdout.trim())) throw new Error("Selected recovery fixture is not Postgres.");
  const fixtureCheck = await source.query("select current_database() as db, count(*)::int as users from auth.users");
  assert.equal(fixtureCheck.rows[0].db, "account_isolation");
  assert.equal(fixtureCheck.rows[0].users, 2, "Synthetic account-isolation fixture only");

  // The local fixture normally applies checked-in migrations directly. Supply
  // synthetic migration metadata so the archive covers the same app schemas
  // as the owner backup runbook. No hosted migration history is read or changed.
  await source.query("create schema supabase_migrations");
  await source.query("create table supabase_migrations.schema_migrations(version text primary key)");
  for (const filename of migrations) {
    await source.query("insert into supabase_migrations.schema_migrations values ($1)", [filename.split("_")[0]]);
  }

  const before = await catalog(source);
  for (const name of ["public.profiles","public.applications","public.email_events","public.reminder_deliveries"]) {
    assert.ok(before.counts[name] > 0, `Expected sample rows in ${name}`);
  }
  assert.ok(before.rls.length > 0 && before.rls.every(row => row.rowsecurity));

  const nonce = randomBytes(6).toString("hex");
  const targetName = `gt_recovery_${nonce}`;
  const archive = `/tmp/${targetName}.dump`;
  const restoreList = `/tmp/${targetName}.list`;
  const docker = async (...args: string[]) => exec("docker", ["exec", fixtureId, ...args], { maxBuffer: 8 * 1024 * 1024, timeout: 90_000 });
  let created = false;
  let restored: PgClient | undefined;
  try {
    await docker("pg_dump","-U","postgres","-d","account_isolation","--format=custom","--schema=public","--schema=auth","--schema=supabase_migrations","--file",archive);
    const listed = await docker("pg_restore","--list",archive);
    assert.match(listed.stdout, /TABLE DATA public profiles/);
    assert.match(listed.stdout, /TABLE DATA public email_events/);
    assert.match(listed.stdout, /TABLE DATA auth users/);
    assert.match(listed.stdout, /TABLE DATA supabase_migrations schema_migrations/);

    await docker("createdb","-U","postgres","--template=template0",targetName);
    created = true;
    // template0 already contains public with the default database-owner
    // privileges. pg_dump may emit its SCHEMA entry but omit unchanged ACLs.
    // Preserve the existing schema; restore explicit ACLs and all other entries.
    const toc = listed.stdout.split("\n").map(line =>
      /^\d+;\s+\d+\s+\d+\s+SCHEMA\s+-\s+public\b/.test(line) ? ";" + line : line
    ).join("\n");
    await docker("sh", "-c", 'printf "%s" "$1" > "$2"', "sh", toc, restoreList);
    await docker("pg_restore","-U","postgres","--exit-on-error","--use-list",restoreList,"--dbname",targetName,archive);

    const local = new URL(base);
    local.pathname = "/" + targetName;
    restored = new Client({ connectionString: local.toString() });
    await restored.connect();
    const after = await catalog(restored);
    assert.deepEqual(after, before, "Restored row counts, RLS flags and policies must match");
    const own = await asUser(restored, ownUser, "select user_id from public.profiles where user_id=$1", [ownUser]);
    const other = await asUser(restored, otherUser, "select user_id from public.profiles where user_id=$1", [ownUser]);
    assert.equal(own.rowCount, 1);
    assert.equal(other.rowCount, 0);
    const ownMail = await asUser(restored, ownUser, "select id from public.email_events where user_id=$1", [ownUser]);
    const otherMail = await asUser(restored, otherUser, "select id from public.email_events where user_id=$1", [ownUser]);
    assert.ok((ownMail.rowCount ?? 0) > 0);
    assert.equal(otherMail.rowCount, 0);
    await assert.rejects(
      asUser(restored, ownUser, "select secret_ciphertext from public.mail_integrations where user_id=$1", [ownUser]),
      (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "42501"),
    );
    const restricted = await restored.query("select has_function_privilege('anon','public.rls_auto_enable()','EXECUTE') as anon_execute, has_function_privilege('authenticated','public.rls_auto_enable()','EXECUTE') as authenticated_execute");
    assert.equal(restricted.rows[0].anon_execute, false);
    assert.equal(restricted.rows[0].authenticated_execute, false);
    console.log(`recovery-drill ok counts=${CHECK_TABLES.length} rls=${after.rls.length} policies=${after.policies.length} account_isolation=pass secrets=denied`);
  } finally {
    if (restored) await restored.end();
    if (created) await docker("dropdb","-U","postgres",targetName);
    await docker("rm","-f","--",archive,restoreList);
  }
}
