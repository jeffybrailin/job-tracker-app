import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { promisify } from "node:util";
import pg from "pg";
import { assertDisposableDatabase, requireFixtureContainerId } from "./disposable-db-guard.ts";
import { runReminderBatch } from "../src/lib/reminder-batch.ts";
import { createSqlReminderQueue, type ReminderSqlExecutor } from "../src/lib/reminder-queue-sql.ts";

const exec = promisify(execFile);
const { Client } = pg;
const url = process.env.DATABASE_URL ?? "";
const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const USER_C = "33333333-3333-4333-8333-333333333333";

if (!url) {
  if (process.env.CI) {
    console.log("FAILED reminder queue integration: DATABASE_URL missing in CI");
    process.exit(1);
  }
  console.log("SKIPPED reminder queue integration: DATABASE_URL is not set");
  process.exit(0);
}

assertDisposableDatabase(url, process.env.GROW_TRACK_DISPOSABLE_DB);

function executor(client: InstanceType<typeof Client>): ReminderSqlExecutor {
  return {
    async enqueue(args) {
      const result = await client.query(
        "select * from public.enqueue_reminder_delivery($1, $2, $3, $4, $5, $6)",
        [args.p_user_id, args.p_reminder_key, args.p_title, args.p_due_at, args.p_timezone, args.p_idempotency_key],
      );
      return result.rows;
    },
    async cancel(args) {
      const result = await client.query(
        "select * from public.cancel_reminder_delivery($1, $2)",
        [args.p_user_id, args.p_idempotency_key],
      );
      return result.rows;
    },
    async unsubscribe(args) {
      const result = await client.query("select * from public.unsubscribe_reminder_deliveries($1)", [args.p_user_id]);
      return result.rows;
    },
    async replace(args) {
      const result = await client.query(
        "select * from public.replace_reminder_delivery($1, $2, $3, $4, $5, $6)",
        [args.p_user_id, args.p_previous_key, args.p_reminder_key, args.p_title, args.p_due_at, args.p_timezone],
      );
      return result.rows;
    },
    async setEmailPreference(args) {
      await client.query(
        "select * from public.set_reminder_email_preference($1, $2, $3)",
        [args.p_user_id, args.p_email_enabled, args.p_unsubscribed_at],
      );
    },
    async consent(userId) {
      const result = await client.query("select public.reminder_email_consent($1) as ok", [userId]);
      return result.rows[0]?.ok === true;
    },
    async claim(args) {
      const result = await client.query(
        "select * from public.claim_reminder_deliveries($1, $2)",
        [args.batch_size, args.worker],
      );
      return result.rows;
    },
    async settle(args) {
      const result = await client.query(
        "select * from public.settle_reminder_delivery($1, $2, $3, $4, $5, $6, $7)",
        [args.p_id, args.p_claim_token, args.p_status, args.p_attempts, args.p_next_attempt_at, args.p_last_error, args.p_reason],
      );
      return result.rows;
    },
    async accountEmail(userId) {
      const result = await client.query("select public.reminder_account_email($1) as email", [userId]);
      const email = result.rows[0]?.email;
      return typeof email === "string" ? email : null;
    },
  };
}

async function connect(role?: string) {
  const client = new Client({ connectionString: url });
  await client.connect();
  if (role) await client.query(`set role ${role}`);
  return client;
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

function denied(error: unknown) {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "42501");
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

async function restartDisposablePostgres() {
  const fixtureId = requireFixtureContainerId(process.env.GROW_TRACK_FIXTURE_CONTAINER_ID);
  const inspected = await exec("docker", ["inspect", "--format", "{{.Config.Image}}", fixtureId]);
  if (!/^postgres(?::|@|$)/.test(inspected.stdout.trim())) throw new Error("selected fixture is not a Postgres container");
  await exec("docker", ["restart", fixtureId]);
  const deadline = Date.now() + 30_000;
  let last: unknown = new Error("postgres did not return");
  while (Date.now() < deadline) {
    const client = new Client({ connectionString: url });
    try {
      await client.connect();
      await client.query("select 1");
      await client.end();
      return;
    } catch (error) {
      last = error;
      try { await client.end(); } catch { /* already closed */ }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw last;
}

async function main() {
  const admin = await connect();
  await admin.query(`
    create schema if not exists auth;
    create table if not exists auth.users (id uuid primary key, email text);
    create or replace function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin nobypassrls; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin nobypassrls; end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
      if not exists (select 1 from pg_roles where rolname = 'reminder_worker') then create role reminder_worker nologin nobypassrls; end if;
    end $$;
  `);
  await admin.query(readFileSync("supabase/migrations/20261230120000_reminder_deliveries.sql", "utf8"));
  await admin.query("insert into auth.users (id, email) values ($1, 'a@example.com'), ($2, 'b@example.com')", [USER_A, USER_B]);
  await admin.query(`
    grant execute on function public.enqueue_reminder_delivery(uuid, text, text, timestamptz, text, text) to reminder_worker;
    grant execute on function public.cancel_reminder_delivery(uuid, text) to reminder_worker;
    grant execute on function public.unsubscribe_reminder_deliveries(uuid) to reminder_worker;
    grant execute on function public.claim_reminder_deliveries(integer, text) to reminder_worker;
    grant execute on function public.settle_reminder_delivery(uuid, uuid, text, integer, timestamptz, text, text) to reminder_worker;
    grant execute on function public.reminder_account_email(uuid) to reminder_worker;
    grant execute on function public.reminder_email_consent(uuid) to reminder_worker;
    grant execute on function public.set_reminder_email_preference(uuid, boolean, timestamptz) to reminder_worker;
    grant execute on function public.replace_reminder_delivery(uuid, text, text, text, timestamptz, text) to reminder_worker;
  `);
  await admin.query("select public.set_reminder_email_preference($1, true, null)", [USER_A]);

  const worker = await connect("reminder_worker");
  const other = await connect("reminder_worker");
  const reader = await connect();
  const who = await worker.query("select current_user");
  assert.equal(who.rows[0].current_user, "reminder_worker");
  const store = createSqlReminderQueue(executor(worker), "postgres");
  const rival = createSqlReminderQueue(executor(other), "postgres");

  const future = await store.enqueue({
    userId: USER_A,
    recipient: "attacker@evil.test",
    reminderKey: "deadline|future|1",
    title: "Future",
    dueAt: "2027-06-01T09:00",
    timezone: "Asia/Kolkata",
    now: new Date().toISOString(),
  });
  assert.equal(future.record.recipient, "a@example.com");
  const storedFuture = await admin.query("select timezone, due_at from public.reminder_deliveries where id = $1", [future.record.id]);
  assert.equal(storedFuture.rows[0].timezone, "Asia/Kolkata");
  assert.equal(new Date(storedFuture.rows[0].due_at).toISOString(), "2027-06-01T03:30:00.000Z");
  assert.equal((await store.claim(Date.now(), 20, "future")).some((row) => row.id === future.record.id), false);

  const left = await store.enqueue({
    userId: USER_A, recipient: "attacker@evil.test", reminderKey: "deadline|left|1", title: "Left",
    dueAt: "2020-01-01T00:00", timezone: "UTC", now: new Date().toISOString(),
  });
  const right = await store.enqueue({
    userId: USER_A, recipient: "attacker@evil.test", reminderKey: "deadline|right|1", title: "Right",
    dueAt: "2020-01-02T00:00", timezone: "UTC", now: new Date().toISOString(),
  });
  const [claimedLeft, claimedRight] = await Promise.all([
    store.claim(Date.now(), 1, "left"),
    rival.claim(Date.now(), 1, "right"),
  ]);
  assert.equal(claimedLeft.length, 1);
  assert.equal(claimedRight.length, 1);
  assert.notEqual(claimedLeft[0].id, claimedRight[0].id);
  assert.notEqual(claimedLeft[0].claimToken, claimedRight[0].claimToken);
  const claimedIds = new Set([claimedLeft[0].id, claimedRight[0].id]);
  assert.equal(claimedIds.has(left.record.id) && claimedIds.has(right.record.id), true);

  const retry = await store.enqueue({
    userId: USER_A, recipient: "nope@evil.test", reminderKey: "deadline|retry|1", title: "Retry",
    dueAt: "2020-01-03T00:00", timezone: "UTC", now: new Date().toISOString(),
  });
  await admin.query("update public.reminder_deliveries set next_attempt_at = now() + interval '1 hour' where id = $1", [retry.record.id]);
  assert.equal((await store.claim(Date.now(), 20, "retry-early")).some((row) => row.id === retry.record.id), false);
  await admin.query("update public.reminder_deliveries set next_attempt_at = now() - interval '1 minute' where id = $1", [retry.record.id]);
  const retried = await store.claim(Date.now(), 20, "retry-due");
  const retryClaim = retried.find((row) => row.id === retry.record.id);
  assert.ok(retryClaim?.claimToken);
  retryClaim.status = "failed";
  retryClaim.attempts = 1;
  retryClaim.nextAttemptAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  retryClaim.lastError = "provider rejected the send";
  assert.equal(await store.save(retryClaim, retryClaim.lastError), true);
  assert.equal(await store.save(retryClaim, "again"), false);
  assert.equal((await store.claim(Date.now(), 20, "retry-held")).some((row) => row.id === retry.record.id), false);

  const expired = await store.enqueue({
    userId: USER_A, recipient: "nope@evil.test", reminderKey: "deadline|expired|1", title: "Expired",
    dueAt: "2020-01-04T00:00", timezone: "UTC", now: new Date().toISOString(),
  });
  const firstClaim = (await store.claim(Date.now(), 20, "expire")).find((row) => row.id === expired.record.id);
  assert.ok(firstClaim?.claimToken);
  await admin.query("update public.reminder_deliveries set claim_expires = now() - interval '1 minute' where id = $1", [expired.record.id]);
  const recovered = (await store.claim(Date.now(), 20, "recover")).find((row) => row.id === expired.record.id);
  assert.ok(recovered?.claimToken);
  assert.notEqual(recovered.claimToken, firstClaim.claimToken);
  assert.equal(await store.save(firstClaim, "stale"), false);
  const live = await admin.query("select status, claim_token from public.reminder_deliveries where id = $1", [expired.record.id]);
  assert.equal(live.rows[0].status, "claimed");
  assert.equal(live.rows[0].claim_token, recovered.claimToken);

  const cancelled = await store.enqueue({
    userId: USER_A, recipient: "nope@evil.test", reminderKey: "deadline|cancel|1", title: "Cancel",
    dueAt: "2020-01-05T00:00", timezone: "UTC", now: new Date().toISOString(),
  });
  await store.cancel(USER_A, cancelled.record.idempotencyKey, new Date().toISOString());
  let sends = 0;
  const stopped = await runReminderBatch({
    store,
    nowMs: Date.now(),
    workerId: "cancel",
    deliver: async () => {
      sends += 1;
      return "sent";
    },
  });
  assert.equal(stopped.delivered, 0);
  assert.equal(sends, 0);
  const cancelledStatus = await admin.query("select status from public.reminder_deliveries where id = $1", [cancelled.record.id]);
  assert.equal(cancelledStatus.rows[0].status, "cancelled");

  const edited = await store.enqueue({
    userId: USER_A, recipient: "nope@evil.test", reminderKey: "deadline|old title|1", title: "Old title",
    dueAt: "2020-01-06T00:00", timezone: "UTC", now: new Date().toISOString(),
  });
  const staleEdit = (await store.claim(Date.now(), 20, "edit")).find((row) => row.id === edited.record.id);
  assert.ok(staleEdit);
  await store.edit({
    userId: USER_A,
    previousKey: "deadline|old title|1",
    next: {
      userId: USER_A, recipient: "attacker@evil.test", reminderKey: "deadline|new title|1", title: "New title",
      dueAt: "2020-01-06T00:00", timezone: "UTC", now: new Date().toISOString(),
    },
  });
  assert.equal(await store.save({ ...staleEdit, status: "sent", attempts: 1, nextAttemptAt: null }, "stale edit"), false);
  const renamed = await store.claim(Date.now(), 20, "edited");
  assert.equal(renamed.some((row) => row.title === "Old title"), false);
  assert.equal(renamed.some((row) => row.title === "New title"), true);

  const accepted = renamed.find((row) => row.title === "New title");
  assert.ok(accepted);
  accepted.status = "sent";
  accepted.attempts = 1;
  accepted.nextAttemptAt = null;
  assert.equal(await store.save(accepted, null), true);
  assert.equal(await store.save(accepted, null), false);
  assert.equal((await store.claim(Date.now(), 20, "accepted")).some((row) => row.id === accepted.id), false);
  const events = await admin.query(
    "select count(*)::int as n from public.reminder_delivery_events where delivery_id = $1 and status = 'sent'",
    [accepted.id],
  );
  assert.equal(events.rows[0].n, 1);

  const silent = await store.enqueue({
    userId: USER_B, recipient: "b@example.com", reminderKey: "deadline|no consent|1", title: "No consent",
    dueAt: "2020-01-07T00:00", timezone: "UTC", now: new Date().toISOString(),
  });
  assert.equal((await store.claim(Date.now(), 20, "no-consent")).some((row) => row.id === silent.record.id), false);

  const revoked = await store.enqueue({
    userId: USER_A, recipient: "a@example.com", reminderKey: "deadline|revoke|1", title: "Revoke",
    dueAt: "2020-01-08T00:00", timezone: "UTC", now: new Date().toISOString(),
  });
  const liveConsent = (await store.claim(Date.now(), 20, "revoke")).find((row) => row.id === revoked.record.id);
  assert.ok(liveConsent?.claimToken);
  await admin.query("select public.set_reminder_email_preference($1, false, now())", [USER_A]);
  liveConsent.status = "sent";
  liveConsent.attempts = 1;
  liveConsent.nextAttemptAt = null;
  assert.equal(await store.save(liveConsent, "revoked"), false);
  const revokedRow = await admin.query("select status from public.reminder_deliveries where id = $1", [revoked.record.id]);
  assert.equal(revokedRow.rows[0].status, "unsubscribed");
  const prefSeen = await connect();
  const pref = await prefSeen.query(
    "select email_enabled, unsubscribed_at is not null as stopped from public.reminder_email_preferences where user_id = $1",
    [USER_A],
  );
  assert.equal(pref.rows[0].email_enabled, false);
  assert.equal(pref.rows[0].stopped, true);
  await prefSeen.end();
  const sentStill = await admin.query("select status from public.reminder_deliveries where id = $1", [accepted.id]);
  assert.equal(sentStill.rows[0].status, "sent");

  await admin.query("insert into auth.users (id, email) values ($1, 'c@example.com')", [USER_C]);
  await admin.query("select public.set_reminder_email_preference($1, true, null)", [USER_C]);
  const ownedByC = await store.enqueue({
    userId: USER_C, recipient: "c@example.com", reminderKey: "deadline|cascade|1", title: "Cascade",
    dueAt: "2020-01-09T00:00", timezone: "UTC", now: new Date().toISOString(),
  });
  assert.ok(ownedByC.record.id);
  await admin.query("delete from auth.users where id = $1", [USER_C]);
  const cascadedDeliveries = await admin.query("select count(*)::int as n from public.reminder_deliveries where user_id = $1", [USER_C]);
  const cascadedPrefs = await admin.query("select count(*)::int as n from public.reminder_email_preferences where user_id = $1", [USER_C]);
  assert.equal(cascadedDeliveries.rows[0].n, 0);
  assert.equal(cascadedPrefs.rows[0].n, 0);

  const dueIndex = await admin.query("select indexdef from pg_indexes where schemaname = 'public' and indexname = 'reminder_deliveries_due_idx'");
  assert.match(String(dueIndex.rows[0]?.indexdef ?? ""), /due_at/);

  await expectDenied(reader, USER_A, "insert into public.reminder_deliveries (user_id, idempotency_key, reminder_key, recipient, due_at) values ($1, 'user-write', 'user-write', 'a@example.com', now())", [USER_A]);
  await expectDenied(reader, USER_A, "update public.reminder_deliveries set title = 'changed' where user_id = $1", [USER_A]);
  await expectDenied(reader, USER_A, "delete from public.reminder_deliveries where user_id = $1", [USER_A]);
  await expectDenied(reader, USER_A, "insert into public.reminder_delivery_events (user_id, delivery_id, status) values ($1, $2, 'queued')", [USER_A, accepted.id]);
  await expectDenied(reader, USER_A, "select * from public.claim_reminder_deliveries(1, 'user')");
  await expectDenied(reader, USER_A, "select public.reminder_email_consent($1)", [USER_A]);
  await expectDenied(reader, USER_A, "select public.set_reminder_email_preference($1, true, null)", [USER_A]);
  await expectDenied(reader, USER_A, "select public.replace_reminder_delivery($1, 'old', 'new', 'Title', now(), 'UTC')", [USER_A]);
  await expectDenied(reader, USER_A, "insert into public.reminder_email_preferences (user_id, email_enabled) values ($1, true)", [USER_A]);
  const own = await asUser(reader, USER_A, "select id from public.reminder_deliveries where id = $1", [accepted.id]);
  const otherUser = await asUser(reader, USER_B, "select id from public.reminder_deliveries where id = $1", [accepted.id]);
  const role = await asUser(reader, USER_A, "select current_user");
  assert.equal(own.rowCount, 1);
  assert.equal(otherUser.rowCount, 0);
  assert.equal(role.rows[0].current_user, "authenticated");
  try {
    await worker.query(
      "insert into public.reminder_delivery_events (user_id, delivery_id, status) values ($1, $2, 'queued')",
      [USER_A, accepted.id],
    );
    throw new Error("worker inserted history directly");
  } catch (error) {
    if (!denied(error)) throw error;
  }
  try {
    await admin.query(
      "insert into public.reminder_delivery_events (user_id, delivery_id, status) values ($1, $2, 'queued')",
      [USER_B, accepted.id],
    );
    throw new Error("mismatched event owner was stored");
  } catch (error) {
    if (!denied(error)) throw error;
  }

  const marker = accepted.id;
  const second = await connect();
  const durable = await second.query("select id from public.reminder_deliveries where id = $1", [marker]);
  assert.equal(durable.rowCount, 1);
  await second.end();
  let restart = "not-executed";
  if (process.env.REMINDER_QUEUE_RESTART === "1") {
    await worker.end();
    await other.end();
    await reader.end();
    await admin.end();
    await restartDisposablePostgres();
    const restored = await connect();
    const kept = await restored.query("select status from public.reminder_deliveries where id = $1", [marker]);
    assert.equal(kept.rowCount, 1);
    assert.equal(kept.rows[0].status, "sent");
    await restored.end();
    restart = "executed";
  } else {
    await worker.end();
    await other.end();
    await reader.end();
    await admin.end();
  }
  console.log(`reminder-queue-integration ok reconnect=committed restart=${restart}`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "reminder queue integration failed";
  console.log(`FAILED reminder queue integration: ${message}`);
  process.exit(1);
});
