import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";
import { assertDisposableDatabase } from "./disposable-db-guard.ts";
import { runRecoveryDrill } from "./recovery-drill.ts";

const { Client } = pg;
const url = process.env.DATABASE_URL ?? "";
const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";

if (!url) {
  if (process.env.CI) {
    console.log("FAILED account isolation: DATABASE_URL missing in CI");
    process.exit(1);
  }
  console.log("SKIPPED account isolation: DATABASE_URL is not set");
  process.exit(0);
}

assertDisposableDatabase(url, process.env.GROW_TRACK_DISPOSABLE_DB);

function denied(error: unknown) {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "42501");
}

async function asUser(client: InstanceType<typeof Client>, userId: string, sql: string, params: unknown[] = []) {
  await client.query("begin");
  try {
    await client.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
    await client.query("set local role authenticated");
    const result = await client.query(sql, params);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

async function expectDenied(client: InstanceType<typeof Client>, userId: string, sql: string, params: unknown[] = []) {
  try {
    await asUser(client, userId, sql, params);
  } catch (error) {
    if (denied(error)) return;
    throw error;
  }
  throw new Error(`expected permission denied for ${sql}`);
}

async function main() {
  const maintainer = new Client({ connectionString: url });
  await maintainer.connect();
  await maintainer.query("select pg_terminate_backend(pid) from pg_stat_activity where datname = 'account_isolation' and pid <> pg_backend_pid()");
  await maintainer.query("drop database if exists account_isolation");
  await maintainer.query("create database account_isolation");
  await maintainer.end();

  const isolation = new URL(url);
  isolation.pathname = "/account_isolation";
  const admin = new Client({ connectionString: isolation.toString() });
  await admin.connect();
  await admin.query(`
    create schema if not exists auth;
    create table if not exists auth.users (
      id uuid primary key,
      email text,
      raw_user_meta_data jsonb not null default '{}'::jsonb
    );
    create or replace function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin nobypassrls; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin nobypassrls; end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
      if not exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then create role supabase_auth_admin nologin nobypassrls; end if;
      if not exists (select 1 from pg_roles where rolname = 'reminder_worker') then create role reminder_worker nologin nobypassrls; end if;
    end $$;
  `);
  const files = readdirSync("supabase/migrations").filter((name) => name.endsWith(".sql")).sort();
  for (const file of files) {
    try {
      if (file === "20270102133000_restrict_auto_rls_trigger_execute.sql") {
        // Model the platform-owned event trigger in this disposable database.
        // Limit the test stub to the isolated probe table.
        await admin.query(`
          create function public.rls_auto_enable() returns event_trigger language plpgsql security definer
          set search_path=pg_catalog,public as $$
          begin
            if to_regclass('public.gt_rls_trigger_probe') is not null then
              alter table public.gt_rls_trigger_probe enable row level security;
            end if;
          end $$;
          create event trigger ensure_rls on ddl_command_end when tag in ('CREATE TABLE')
          execute function public.rls_auto_enable();
          grant execute on function public.rls_auto_enable() to PUBLIC, anon, authenticated;
        `);
      }
      await admin.query(readFileSync(`supabase/migrations/${file}`, "utf8"));
      if (file === "20270102133000_restrict_auto_rls_trigger_execute.sql") {
        const grants = await admin.query(`
          select has_function_privilege('anon','public.rls_auto_enable()','EXECUTE') as anon_execute,
            has_function_privilege('authenticated','public.rls_auto_enable()','EXECUTE') as authenticated_execute
        `);
        assert.equal(grants.rows[0].anon_execute, false);
        assert.equal(grants.rows[0].authenticated_execute, false);
        await admin.query("create table public.gt_rls_trigger_probe (id int)");
        const enabled = await admin.query("select relrowsecurity from pg_class where oid='public.gt_rls_trigger_probe'::regclass");
        assert.equal(enabled.rows[0].relrowsecurity, true);
        await admin.query("drop table public.gt_rls_trigger_probe");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "migration failed";
      throw new Error(`${file}: ${message}`);
    }
  }
  await admin.query(
    "insert into auth.users (id, email) values ($1, 'a@example.com'), ($2, 'b@example.com')",
    [USER_A, USER_B],
  );
  await admin.query(
    "insert into public.jobs (external_id, company, title, location, apply_url, source_ats, posted_at) values ('isolation-job', 'Isolation Co', 'Analyst', 'Remote', 'https://example.com/jobs/isolation', 'manual', now())",
  );
  await admin.query("insert into public.organizations (name, organization_type) values ('Isolation Org', 'employer')");
  const job = await admin.query("select id from public.jobs where external_id = 'isolation-job'");
  const org = await admin.query("select id from public.organizations where name = 'Isolation Org'");
  const jobId = job.rows[0].id as string;
  const orgId = org.rows[0].id as string;

  const reader = new Client({ connectionString: isolation.toString() });
  await reader.connect();
  const who = await asUser(reader, USER_A, "select current_user");
  assert.equal(who.rows[0].current_user, "authenticated");

  const ownProfile = await asUser(reader, USER_A, "select user_id, parsed_resume_json from public.profiles where user_id = $1", [USER_A]);
  const hiddenProfile = await asUser(reader, USER_B, "select user_id from public.profiles where user_id = $1", [USER_A]);
  assert.equal(ownProfile.rowCount, 1);
  assert.equal(hiddenProfile.rowCount, 0);
  await asUser(reader, USER_A, "update public.profiles set headline = 'Owner', parsed_resume_json = '{\"summary\":\"owner resume\"}'::jsonb where user_id = $1", [USER_A]);
  const stolen = await asUser(reader, USER_B, "update public.profiles set headline = 'Stolen' where user_id = $1", [USER_A]);
  assert.equal(stolen.rowCount, 0);
  const headline = await asUser(reader, USER_A, "select headline, parsed_resume_json->>'summary' as summary from public.profiles where user_id = $1", [USER_A]);
  assert.equal(headline.rows[0].headline, "Owner");
  assert.equal(headline.rows[0].summary, "owner resume");

  await expectDenied(reader, USER_A, "insert into public.jobs (external_id, company, title, location, apply_url, source_ats, posted_at) values ('denied-job', 'X', 'Y', 'Remote', 'https://example.com/denied', 'manual', now())");
  const visibleJob = await asUser(reader, USER_B, "select id from public.jobs where id = $1", [jobId]);
  assert.equal(visibleJob.rowCount, 1);

  const application = await asUser(
    reader,
    USER_A,
    "insert into public.applications (user_id, job_id, status) values ($1, $2, 'saved') returning id",
    [USER_A, jobId],
  );
  const applicationId = application.rows[0].id as string;
  const ownApplication = await asUser(reader, USER_A, "select id from public.applications where id = $1", [applicationId]);
  const hiddenApplication = await asUser(reader, USER_B, "select id from public.applications where id = $1", [applicationId]);
  assert.equal(ownApplication.rowCount, 1);
  assert.equal(hiddenApplication.rowCount, 0);
  await expectDenied(reader, USER_B, "insert into public.applications (user_id, job_id, status) values ($1, $2, 'saved')", [USER_A, jobId]);
  const untouched = await asUser(reader, USER_B, "update public.applications set notes = 'stolen' where id = $1", [applicationId]);
  assert.equal(untouched.rowCount, 0);

  await asUser(
    reader,
    USER_A,
    "insert into public.application_status_events (application_id, user_id, new_status, source) values ($1, $2, 'saved', 'manual_confirmation')",
    [applicationId, USER_A],
  );
  const ownHistory = await asUser(reader, USER_A, "select id from public.application_status_events where application_id = $1", [applicationId]);
  const hiddenHistory = await asUser(reader, USER_B, "select id from public.application_status_events where application_id = $1", [applicationId]);
  assert.equal(ownHistory.rowCount, 1);
  assert.equal(hiddenHistory.rowCount, 0);
  await expectDenied(
    reader,
    USER_B,
    "insert into public.application_status_events (application_id, user_id, new_status, source) values ($1, $2, 'saved', 'manual_confirmation')",
    [applicationId, USER_B],
  );

  await asUser(
    reader,
    USER_A,
    "insert into public.ats_analyses (user_id, jd_text, ats_score) values ($1, 'role description', 10)",
    [USER_A],
  );
  const ownResume = await asUser(reader, USER_A, "select id from public.ats_analyses where user_id = $1", [USER_A]);
  const hiddenResume = await asUser(reader, USER_B, "select id from public.ats_analyses where user_id = $1", [USER_A]);
  assert.equal(ownResume.rowCount, 1);
  assert.equal(hiddenResume.rowCount, 0);
  const keptResume = await asUser(reader, USER_B, "delete from public.ats_analyses where user_id = $1", [USER_A]);
  assert.equal(keptResume.rowCount, 0);
  const resumeRemains = await asUser(reader, USER_A, "select id from public.ats_analyses where user_id = $1", [USER_A]);
  assert.equal(resumeRemains.rowCount, 1);

  await asUser(
    reader,
    USER_A,
    "insert into public.email_events (user_id, subject, raw_snippet, detected_company, classified_stage) values ($1, 'Update', 'snippet', 'Isolation Co', 'general_update')",
    [USER_A],
  );
  const ownMail = await asUser(reader, USER_A, "select id from public.email_events where user_id = $1", [USER_A]);
  const hiddenMail = await asUser(reader, USER_B, "select id from public.email_events where user_id = $1", [USER_A]);
  assert.equal(ownMail.rowCount, 1);
  assert.equal(hiddenMail.rowCount, 0);
  const keptMail = await asUser(reader, USER_B, "update public.email_events set subject = 'stolen' where user_id = $1", [USER_A]);
  assert.equal(keptMail.rowCount, 0);
  const mailRemains = await asUser(reader, USER_A, "select subject from public.email_events where user_id = $1", [USER_A]);
  assert.equal(mailRemains.rows[0].subject, "Update");

  // A signed-in owner may see integration state, never retrieve its encrypted secret or forge sync attestations.
  await admin.query("insert into public.mail_integrations (user_id, secret_ciphertext) values ($1, 'fixture-sealed-value-not-a-secret')", [USER_A]);
  const ownIntegration = await asUser(reader, USER_A, "select id,status,last_success_at from public.mail_integrations where user_id = $1", [USER_A]);
  assert.equal(ownIntegration.rowCount, 1);
  const hiddenIntegration = await asUser(reader, USER_B, "select id,status from public.mail_integrations where user_id = $1", [USER_A]);
  assert.equal(hiddenIntegration.rowCount, 0);
  await expectDenied(reader, USER_A, "select secret_ciphertext from public.mail_integrations where user_id = $1", [USER_A]);
  await expectDenied(reader, USER_A, "select * from public.mail_integrations where user_id = $1", [USER_A]);
  await expectDenied(reader, USER_A, "update public.mail_integrations set last_success_at = now() where user_id = $1", [USER_A]);
  await expectDenied(reader, USER_B, "insert into public.mail_integrations (user_id, secret_ciphertext) values ($1, 'fixture-sealed-value-not-a-secret')", [USER_B]);

  await asUser(reader, USER_A, "insert into public.organization_follows (user_id, organization_id) values ($1, $2)", [USER_A, orgId]);
  const ownFollow = await asUser(reader, USER_A, "select organization_id from public.organization_follows where user_id = $1", [USER_A]);
  const hiddenFollow = await asUser(reader, USER_B, "select organization_id from public.organization_follows where user_id = $1", [USER_A]);
  assert.equal(ownFollow.rowCount, 1);
  assert.equal(hiddenFollow.rowCount, 0);
  const keptFollow = await asUser(reader, USER_B, "delete from public.organization_follows where user_id = $1", [USER_A]);
  assert.equal(keptFollow.rowCount, 0);

  await admin.query("select public.set_reminder_email_preference($1, true, null)", [USER_A]);
  await admin.query(
    "select * from public.enqueue_reminder_delivery($1, 'deadline|isolation|1', 'Isolation', now(), 'UTC', 'delivery:deadline|isolation|1')",
    [USER_A],
  );
  const ownReminder = await asUser(reader, USER_A, "select id from public.reminder_deliveries where user_id = $1", [USER_A]);
  const hiddenReminder = await asUser(reader, USER_B, "select id from public.reminder_deliveries where user_id = $1", [USER_A]);
  assert.equal(ownReminder.rowCount, 1);
  assert.equal(hiddenReminder.rowCount, 0);
  await expectDenied(reader, USER_A, "insert into public.reminder_deliveries (user_id, idempotency_key, reminder_key, recipient, due_at) values ($1, 'direct', 'direct', 'a@example.com', now())", [USER_A]);
  await expectDenied(reader, USER_A, "select public.enqueue_reminder_delivery($1, 'x', 'x', now(), 'UTC', 'delivery:x')", [USER_A]);
  await expectDenied(reader, USER_B, "delete from public.reminder_deliveries where user_id = $1", [USER_A]);

  // Provider request budget is shared across serverless instances, not just a
  // process-local counter. Multiple simultaneous reservations must not overrun it.
  await expectDenied(reader, USER_A, "select public.reserve_ai_attempt($1)", [USER_A]);
  await expectDenied(reader, USER_A, "select * from public.ai_account_daily_budget");
  await expectDenied(reader, USER_A, "update public.ai_daily_budget set attempts=0");
  const reserve = async (user: string) => {
    const worker = new Client({ connectionString: isolation.toString() });
    await worker.connect();
    try {
      await worker.query("set role service_role");
      const result = await worker.query("select public.reserve_ai_attempt($1) as allowed", [user]);
      return result.rows[0].allowed === true;
    } finally { await worker.end(); }
  };
  const burst = await Promise.all(Array.from({length: 15}, () => reserve(USER_A)));
  assert.equal(burst.filter(Boolean).length, 12);
  assert.equal(await reserve(USER_A), false);
  assert.equal(await reserve(USER_B), true, "Independent user quota remains available");
  // Seed the global boundary in this synthetic fixture, then race for the final slot.
  await admin.query("update public.ai_daily_budget set attempts=119");
  const last = await Promise.all([reserve(USER_B), reserve(USER_B)]);
  assert.equal(last.filter(Boolean).length, 1, "Global daily budget permits exactly one final reservation");
  assert.equal(await reserve(USER_B), false);
  const budget = await admin.query("select attempts from public.ai_daily_budget");
  assert.equal(budget.rows[0].attempts, 120);
  console.log("ai-budget ok concurrent=pass per_user=12 global=120");
  const anon = new Client({ connectionString: isolation.toString() });
  await anon.connect();
  await anon.query("set role anon");
  try {
    await anon.query("select user_id from public.profiles");
    throw new Error("anon read profiles");
  } catch (error) {
    if (!denied(error)) throw error;
  }
  await anon.end();
  if (process.env.GROW_TRACK_RECOVERY_DRILL === "true") {
    await runRecoveryDrill(admin, url, USER_A, USER_B, files);
  }
  // Only a disposable account. Hard deletion must cascade without touching the other owner or shared jobs.
  await admin.query("delete from auth.users where id = $1", [USER_A]);
  for (const table of ["profiles","applications","application_status_events","ats_analyses","email_events","mail_integrations","organization_follows","reminder_deliveries","reminder_delivery_events","reminder_email_preferences","ai_account_daily_budget"]) {
    const remaining = await admin.query(`select count(*)::int as count from public.${table} where user_id = $1`, [USER_A]);
    assert.equal(remaining.rows[0].count, 0, table);
  }
  const otherProfile = await admin.query("select user_id from public.profiles where user_id = $1", [USER_B]);
  assert.equal(otherProfile.rowCount,1);
  const sharedJob = await admin.query("select id from public.jobs where id = $1",[jobId]);
  assert.equal(sharedJob.rowCount,1);
  await reader.end();
  await admin.end();
  console.log("account-isolation ok");
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "account isolation failed";
  console.log(`FAILED account isolation: ${message}`);
  process.exit(1);
});
