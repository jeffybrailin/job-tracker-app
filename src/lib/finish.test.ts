import assert from "node:assert/strict";
import { isItTitle, itTitleFilter, normalizeItFamily, normalizeProvider, normalizeItLevel } from "./it-discovery.ts";
import test from "node:test";
import { canStartFromListing, safeApplyUrl } from "./application-status.ts";
import { localAtsDraft } from "./ats/score.ts";
import { openRemindersDue } from "./home-queues.ts";
import { deliverReminder } from "./reminder-delivery.ts";
import { attemptDelivery, cancelDelivery, claimDue, compactQueue, enqueueDelivery, emptyNotificationPreferences, parseReminderQueue, unsubscribe, type DeliveryRecord } from "./reminder-queue.ts";
import { authCallbackTarget, ownsRow, OWNED_RESOURCES, sessionGate } from "./account-isolation.ts";
import { handleReminderWorker, MemoryReminderStore, runReminderBatch } from "./reminder-batch.ts";
import { createSqlReminderQueue } from "./reminder-queue-sql.ts";
import { synchronizeReminder } from "./reminder-sync.ts";
import { parseStudentProfile, withPreservedProfileFields } from "./opportunity.ts";
import { processReminderQueue, reminderReady, reminderWorkerEnabled } from "./reminder-worker.ts";
import { addReminder, reminderDeliveryMode, reminderInstant, reminderKey } from "./reminders.ts";
import { extractResumeLocally } from "./resume/local.ts";
import { RESUME_MAX_BYTES, resumeFileProblem } from "./resume/upload-policy.ts";
import { emptyGitHubData, emptyResume } from "./records.ts";
import { isSameOrigin } from "./request-policy.ts";

test("reminder email stays in the app unless a sender is configured, and the sender is not called in that case", async () => {
  assert.equal(reminderDeliveryMode({}), "in_app");
  assert.equal(reminderDeliveryMode({ RESEND_API_KEY: "re_testkey123", REMINDER_FROM_EMAIL: "reminders@example.com" }), "resend");
  let called = false;
  const skipped = await deliverReminder({
    to: "person@example.com",
    title: "Portfolio review",
    dueAt: "2026-12-24T09:00",
    timezone: "Asia/Kolkata",
    env: {},
    fetchImpl: async () => {
      called = true;
      return new Response(null, { status: 200 });
    },
  });
  assert.equal(skipped, "in_app");
  assert.equal(called, false);
  const failed = await deliverReminder({
    to: "person@example.com",
    title: "Portfolio review",
    dueAt: "2026-12-24T09:00",
    timezone: "Asia/Kolkata",
    env: { RESEND_API_KEY: "re_testkey123", REMINDER_FROM_EMAIL: "reminders@example.com" },
    fetchImpl: async () => new Response("no", { status: 403 }),
  });
  assert.equal(failed, "failed");
  let sentBody = "";
  const sent = await deliverReminder({
    to: "person@example.com",
    title: "Portfolio review",
    dueAt: "2026-12-24T09:00",
    timezone: "Asia/Kolkata",
    env: { RESEND_API_KEY: "re_testkey123", REMINDER_FROM_EMAIL: "reminders@example.com" },
    fetchImpl: async (_url, init) => {
      sentBody = String(init?.body ?? "");
      return new Response("{}", { status: 200 });
    },
  });
  assert.equal(sent, "sent");
  assert.match(sentBody, /person@example.com/);
  assert.doesNotMatch(sentBody, /re_testkey123/);
});

test("reminder delivery is idempotent, retries a mocked failure, and does not send after unsubscribe", async () => {
  const now = "2026-12-28T12:00:00.000Z";
  const first = enqueueDelivery([], { reminderKey: "research|check|1", now });
  const second = enqueueDelivery(first.queue, { reminderKey: "research|check|1", now });
  assert.equal(second.duplicate, true);
  assert.equal(second.queue.length, 1);
  let calls = 0;
  const failed = await attemptDelivery(first.record, emptyNotificationPreferences(), Date.parse(now), async () => {
    calls += 1;
    return "failed";
  });
  assert.equal(failed.status, "failed");
  assert.equal(failed.attempts, 1);
  assert.ok(failed.nextAttemptAt);
  const held = await attemptDelivery(failed, emptyNotificationPreferences(), Date.parse(now), async () => {
    calls += 1;
    return "sent";
  });
  assert.equal(held.status, "failed");
  assert.equal(calls, 1);
  const inApp = await attemptDelivery(first.record, emptyNotificationPreferences(), Date.parse(now), async () => "in_app");
  assert.equal(inApp.status, "in_app");
  const again = await attemptDelivery(inApp, emptyNotificationPreferences(), Date.parse(now) + 60_000, async () => "sent");
  assert.equal(again.status, "in_app");
  const blocked = await attemptDelivery(first.record, unsubscribe(now), Date.parse(now), async () => "sent");
  assert.equal(blocked.status, "unsubscribed");
});

test("pending reminders survive the queue cap, and a claim is exclusive", () => {
  const now = "2026-12-28T12:00:00.000Z";
  let queue: DeliveryRecord[] = [];
  for (let index = 0; index < 41; index += 1) {
    queue = enqueueDelivery(queue, { reminderKey: `item-${index}`, now }).queue;
  }
  assert.equal(queue.length, 41);
  assert.equal(compactQueue(queue).length, 41);
  const first = claimDue(queue, Date.parse(now));
  const second = claimDue(first.queue, Date.parse(now));
  assert.equal(first.record?.status, "claimed");
  assert.notEqual(second.record?.idempotencyKey, first.record?.idempotencyKey);
  const only = claimDue([first.record as DeliveryRecord], Date.parse(now));
  assert.equal(only.record, null);
  const single = enqueueDelivery([], { reminderKey: "one-role", now });
  const cancelled = cancelDelivery(single.queue, single.record.idempotencyKey, now);
  assert.equal(cancelled[0]?.status, "cancelled");
  assert.equal(claimDue(cancelled, Date.parse(now)).record, null);
});

test("reminder worker claims before delivery, honors timezone, timeout, cancel, and unsubscribe", async () => {
  const now = "2026-12-21T03:00:00.000Z";
  const reminder = { id: "r", kind: "research" as const, title: "Check programme", status: "open" as const, timezone: "Asia/Kolkata", dueAt: "2026-12-21T09:00" };
  assert.equal(reminderReady(reminder, Date.parse(now)), false);
  assert.equal(reminderReady(reminder, Date.parse("2026-12-21T04:00:00.000Z")), true);
  const queued = enqueueDelivery([], { reminderKey: reminderKey(reminder), now: "2026-12-21T00:00:00.000Z" });
  let calls = 0;
  const early = await processReminderQueue({
    queue: queued.queue,
    preferences: emptyNotificationPreferences(),
    reminders: [reminder],
    nowMs: Date.parse(now),
    persist: () => true,
    deliver: async () => {
      calls += 1;
      return "sent";
    },
  });
  assert.equal(calls, 0);
  assert.equal(early.queue[0].status, "queued");
  const missed = await processReminderQueue({
    queue: queued.queue,
    preferences: emptyNotificationPreferences(),
    reminders: [reminder],
    nowMs: Date.parse("2026-12-21T04:00:00.000Z"),
    persist: () => false,
    deliver: async () => {
      calls += 1;
      return "sent";
    },
  });
  assert.equal(calls, 0);
  assert.equal(missed.delivered, 0);
  let seenKey = "";
  const due = await processReminderQueue({
    queue: queued.queue,
    preferences: emptyNotificationPreferences(),
    reminders: [reminder],
    nowMs: Date.parse("2026-12-21T04:00:00.000Z"),
    persist: () => true,
    deliver: async (record) => {
      calls += 1;
      seenKey = record.idempotencyKey;
      return "in_app";
    },
  });
  assert.equal(calls, 1);
  assert.equal(seenKey, queued.record.idempotencyKey);
  assert.equal(due.queue[0].status, "in_app");
  const blocked = await processReminderQueue({
    queue: queued.queue,
    preferences: unsubscribe(now),
    reminders: [reminder],
    nowMs: Date.parse("2026-12-21T04:00:00.000Z"),
    persist: () => true,
    deliver: async () => {
      calls += 1;
      return "sent";
    },
  });
  assert.equal(calls, 1);
  assert.equal(blocked.queue[0].status, "unsubscribed");
  const cancelled = cancelDelivery(queued.queue, queued.record.idempotencyKey, now);
  const skipped = await processReminderQueue({
    queue: cancelled,
    preferences: emptyNotificationPreferences(),
    reminders: [reminder],
    nowMs: Date.parse("2026-12-21T04:00:00.000Z"),
    persist: () => true,
    deliver: async () => {
      calls += 1;
      return "sent";
    },
  });
  assert.equal(calls, 1);
  assert.equal(skipped.queue[0].status, "cancelled");
  const timed = await processReminderQueue({
    queue: queued.queue,
    preferences: emptyNotificationPreferences(),
    reminders: [reminder],
    nowMs: Date.parse("2026-12-21T04:00:00.000Z"),
    timeoutMs: 20,
    persist: () => true,
    deliver: (_record, signal) => new Promise((resolve) => {
      signal.addEventListener("abort", () => resolve("failed"));
    }),
  });
  assert.equal(timed.queue[0].status, "failed");
  assert.equal(reminderWorkerEnabled({}), false);
  assert.equal(reminderWorkerEnabled({ GROW_TRACK_REMINDER_WORKER_ENABLED: "true" }), true);
  const edited = { ...reminder, title: "Check programme updated" };
  assert.notEqual(reminderKey(reminder), reminderKey(edited));
  const editedQueue = enqueueDelivery(due.queue, { reminderKey: reminderKey(edited), now: "2026-12-21T04:00:00.000Z" });
  assert.equal(editedQueue.duplicate, false);
  const both = await processReminderQueue({
    queue: editedQueue.queue,
    preferences: emptyNotificationPreferences(),
    reminders: [reminder, edited],
    nowMs: Date.parse("2026-12-21T04:00:00.000Z"),
    persist: () => true,
    deliver: async () => {
      calls += 1;
      return "in_app";
    },
  });
  assert.equal(calls, 2);
  assert.equal(both.queue.filter((item) => item.status === "in_app").length, 2);
  const duplicate = enqueueDelivery(both.queue, { reminderKey: reminderKey(edited), now: "2026-12-21T04:00:00.000Z" });
  assert.equal(duplicate.duplicate, true);
  const claimed = claimDue(queued.queue, Date.parse("2026-12-21T03:00:00.000Z"));
  const expiredClaim = claimed.queue.map((item) => (
    item.idempotencyKey === claimed.record?.idempotencyKey
      ? { ...item, claimExpires: "2026-12-21T03:01:00.000Z" }
      : item
  ));
  const recovered = await processReminderQueue({
    queue: expiredClaim,
    preferences: emptyNotificationPreferences(),
    reminders: [reminder],
    nowMs: Date.parse("2026-12-21T04:00:00.000Z"),
    persist: () => true,
    deliver: async () => {
      calls += 1;
      return "in_app";
    },
  });
  assert.equal(calls, 3);
  assert.equal(recovered.queue[0]?.status, "in_app");
  const live = claimDue(queued.queue, Date.parse("2026-12-21T04:00:00.000Z"));
  const restarted = await processReminderQueue({
    queue: parseReminderQueue(JSON.parse(JSON.stringify(live.queue))),
    preferences: emptyNotificationPreferences(),
    reminders: [reminder],
    nowMs: Date.parse("2026-12-21T04:00:00.000Z"),
    persist: () => true,
    deliver: async () => {
      calls += 1;
      return "in_app";
    },
  });
  assert.equal(calls, 3);
  assert.equal(restarted.queue.find((item) => item.idempotencyKey === live.record?.idempotencyKey)?.status, "claimed");
  let header = "";
  const sent = await deliverReminder({
    to: "person@example.com",
    title: "Portfolio review",
    dueAt: "2026-12-24T09:00",
    timezone: "Asia/Kolkata",
    idempotencyKey: "delivery:research|check|1",
    env: { RESEND_API_KEY: "re_testkey123", REMINDER_FROM_EMAIL: "reminders@example.com" },
    fetchImpl: async (_url, init) => {
      header = new Headers(init?.headers).get("Idempotency-Key") ?? "";
      return new Response("{}", { status: 200 });
    },
  });
  assert.equal(sent, "sent");
  assert.equal(header, "delivery:research|check|1");
});

test("local PDF extraction uses input, leaves unrecognized sections out and does not invent skills", () => {
  const result = extractResumeLocally("Jane Fixture\nSummary\nEngineer who writes tests and works on services.\nSkills: Python, SQL; Python\nExperience\nEngineer at Example\n• Added a regression test\nEducation\nBachelor of Engineering\nExample College\nLanguages\nTamil and English");
  assert.deepEqual(result.skills, ["Python", "SQL"]);
  assert.equal(result.experience[0].company, "Example");
  assert.deepEqual(result.experience[0].highlights, ["Added a regression test"]);
  assert.equal(result.education[0].institution, "Example College");
  assert.throws(() => extractResumeLocally("This is text but contains no explicitly labeled sections to import."), /No labeled/);
});

test("validate empty, oversized and non-PDF uploads", () => {
  assert(resumeFileProblem({ name: "fake.pdf", type: "image/png", size: 400 }));
  assert(resumeFileProblem({ name: "empty.pdf", type: "", size: 0 }));
  assert(resumeFileProblem({ name: "huge.pdf", type: "application/pdf", size: RESUME_MAX_BYTES + 1 }));
  assert.equal(resumeFileProblem({ name: "resume.PDF", type: "application/pdf", size: RESUME_MAX_BYTES }), null);
  assert.equal(resumeFileProblem({ name: "resume.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: 1200 }), null);
  assert(resumeFileProblem({ name: "resume.doc", type: "application/msword", size: 1200 }));
});

test("analysis never matches Java inside JavaScript or credits empty evidence", () => {
  const resume = { ...emptyResume(), skills: ["JavaScript"] };
  const draft = localAtsDraft("Java engineers with JavaScript skills and Java deployment", resume, emptyGitHubData());
  assert(draft.matched_keywords.includes("javascript"));
  assert(!draft.matched_keywords.includes("java"));
  assert.equal(localAtsDraft("Python and SQL", emptyResume(), emptyGitHubData()).ats_score, 0);
});

test("reminders respect the wall clock zone, invalid dates and DST folds", () => {
  assert.equal(new Date(reminderInstant("2026-12-21T09:00", "Asia/Kolkata")).toISOString(), "2026-12-21T03:30:00.000Z");
  assert(Number.isNaN(reminderInstant("2027-03-14T02:30", "America/New_York")));
  assert(Number.isNaN(reminderInstant("2026-02-30T09:00", "UTC")));
  assert.equal(new Date(reminderInstant("2026-11-01T01:30", "America/New_York")).toISOString(), "2026-11-01T05:30:00.000Z");
  const common = { id: "r", kind: "interview" as const, title: "Interview", status: "open" as const };
  const india = { ...common, timezone: "Asia/Kolkata", dueAt: "2026-12-21T09:00" };
  assert.equal(reminderKey(india), reminderKey({ ...common, dueAt: "2026-12-21T03:30", timezone: "UTC" }));
  assert.equal(openRemindersDue([india], Date.parse("2026-12-21T04:00Z")).length, 0);
  const existing = Array.from({ length: 30 }, (_, i) => ({ ...india, id: String(i), title: String(i) }));
  const result = addReminder(existing, india);
  assert.equal(result.error, "limit");
  assert.deepEqual(result.reminders, existing);
});

test("closed vacancy restrictions do not claim unknown jobs are closed", () => {
  assert.equal(canStartFromListing("closed", "open"), false);
  assert.equal(canStartFromListing("requires_manual", "removed"), false);
  assert.equal(canStartFromListing("unknown", "unverified"), true);
  assert.equal(safeApplyUrl("https://someone@example.com"), null);
});

test("POST origin policy accepts the app and refuses a cross-origin import", () => {
  assert(isSameOrigin(new Request("https://grow.example/import", { headers: { origin: "https://grow.example" } })));
  assert(!isSameOrigin(new Request("https://grow.example/import", { headers: { origin: "https://unrelated.example" } })));
});

test("reminder worker processes a fixture queue and stays disabled without a hosted send", async () => {
  const secret = "worker-secret-16ch";
  const envOn = { GROW_TRACK_REMINDER_WORKER_ENABLED: "true", GROW_TRACK_REMINDER_WORKER_SECRET: secret };
  const dueAt = "2026-12-21T09:00";
  const timezone = "Asia/Kolkata";
  const ready = Date.parse("2026-12-21T04:00:00.000Z");
  const early = Date.parse("2026-12-21T03:00:00.000Z");
  const store = new MemoryReminderStore();
  store.registerOwner({ userId: "user-a", recipient: "a@example.com", unsubscribedAt: null, emailEnabled: true });
  store.registerOwner({ userId: "user-b", recipient: "b@example.com", unsubscribedAt: null, emailEnabled: true });
  let sends = 0;
  const deliver = async () => {
    sends += 1;
    return "in_app" as const;
  };
  const disabled = await handleReminderWorker(new Request("https://grow.example/api/agents/reminder-worker", { method: "POST" }), {
    env: { GROW_TRACK_REMINDER_WORKER_ENABLED: "false" },
    store,
    deliver,
  });
  assert.equal(disabled.status, 200);
  assert.equal((await disabled.json()).enabled, false);
  assert.equal(sends, 0);
  const missing = await handleReminderWorker(new Request("https://grow.example/api/agents/reminder-worker", { method: "POST" }), {
    env: envOn,
    store,
    deliver,
  });
  assert.equal(missing.status, 401);
  const wrong = await handleReminderWorker(new Request("https://grow.example/api/agents/reminder-worker", {
    method: "POST",
    headers: { authorization: "Bearer not-the-secret-value" },
  }), { env: envOn, store, deliver });
  assert.equal(wrong.status, 401);
  const unavailable = await handleReminderWorker(new Request("https://grow.example/api/agents/reminder-worker", {
    method: "POST",
    headers: { authorization: `Bearer ${secret}` },
  }), { env: envOn, store: null, deliver });
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.json()).error, "queue_unavailable");
  assert.equal(sends, 0);

  await store.enqueue({
    userId: "user-a",
    recipient: "a@example.com",
    reminderKey: "interview|Check programme|2026-12-21T03:30:00.000Z",
    title: "Check programme",
    dueAt,
    timezone,
    now: "2026-12-21T03:00:00.000Z",
  });
  const tooSoon = await runReminderBatch({ store, nowMs: early, workerId: "w1", deliver });
  assert.equal(tooSoon.processed, 0);
  assert.equal(tooSoon.skipped, 0);
  assert.equal(sends, 0);
  assert.equal(store.rows[0].status, "queued");
  assert.equal(store.rows[0].nextAttemptAt, "2026-12-21T03:00:00.000Z");

  const owned = await store.enqueue({
    userId: "user-a",
    recipient: "stranger@example.com",
    reminderKey: "interview|Other person|2026-12-21T03:30:00.000Z",
    title: "Other person",
    dueAt,
    timezone,
    now: "2026-12-21T04:00:00.000Z",
  });
  const rejected = await runReminderBatch({ store, nowMs: ready, workerId: "w1", deliver });
  assert.equal(rejected.delivered, 1);
  assert.equal(rejected.failed, 1);
  assert.equal(store.rows.find((row) => row.idempotencyKey === owned.record.idempotencyKey)?.lastError, "recipient not owned");
  assert.equal(sends, 1);
  const again = await runReminderBatch({ store, nowMs: ready, workerId: "w2", deliver });
  assert.equal(again.processed, 0);
  assert.equal(sends, 1);

  const parallel = new MemoryReminderStore();
  parallel.registerOwner({ userId: "user-a", recipient: "a@example.com", unsubscribedAt: null, emailEnabled: true });
  for (let index = 0; index < 4; index += 1) {
    await parallel.enqueue({
      userId: "user-a",
      recipient: "a@example.com",
      reminderKey: `interview|Item ${index}|2026-12-21T03:30:00.000Z`,
      title: `Item ${index}`,
      dueAt,
      timezone,
      now: "2026-12-21T04:00:00.000Z",
    });
  }
  const [left, right] = await Promise.all([
    parallel.claim(ready, 2, "left"),
    parallel.claim(ready, 2, "right"),
  ]);
  const claimedKeys = [...left, ...right].map((row) => row.idempotencyKey);
  assert.equal(new Set(claimedKeys).size, 4);
  parallel.rows[0].status = "claimed";
  parallel.rows[0].claimExpires = "2026-12-21T03:00:00.000Z";
  const recovered = await parallel.claim(ready, 1, "recovery");
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].idempotencyKey, parallel.rows[0].idempotencyKey);
  assert.ok(parallel.events.some((event) => event.reason === "claim expired"));

  const retry = new MemoryReminderStore();
  retry.registerOwner({ userId: "user-a", recipient: "a@example.com", unsubscribedAt: null, emailEnabled: true });
  await retry.enqueue({
    userId: "user-a",
    recipient: "a@example.com",
    reminderKey: "interview|Retry|2026-12-21T03:30:00.000Z",
    title: "Retry",
    dueAt,
    timezone,
    now: "2026-12-21T04:00:00.000Z",
  });
  let failures = 0;
  const failed = await runReminderBatch({
    store: retry,
    nowMs: ready,
    workerId: "retry",
    deliver: async () => {
      failures += 1;
      return "failed";
    },
  });
  assert.equal(failed.failed, 1);
  assert.equal(retry.rows[0].nextAttemptAt, new Date(ready + 15 * 60 * 1000).toISOString());
  assert.equal(retry.rows[0].lastError, "provider rejected the send");
  const held = await runReminderBatch({ store: retry, nowMs: ready + 60_000, workerId: "retry", deliver: async () => "failed" });
  assert.equal(held.processed, 0);
  assert.equal(failures, 1);

  const editable = new MemoryReminderStore();
  editable.registerOwner({ userId: "user-a", recipient: "a@example.com", unsubscribedAt: null, emailEnabled: true });
  const original = await editable.enqueue({
    userId: "user-a",
    recipient: "a@example.com",
    reminderKey: "interview|Old title|2026-12-21T03:30:00.000Z",
    title: "Old title",
    dueAt,
    timezone,
    now: "2026-12-21T04:00:00.000Z",
  });
  await editable.edit({
    userId: "user-a",
    previousKey: "interview|Old title|2026-12-21T03:30:00.000Z",
    next: {
      userId: "user-a",
      recipient: "a@example.com",
      reminderKey: "interview|New title|2026-12-21T03:30:00.000Z",
      title: "New title",
      dueAt,
      timezone,
      now: "2026-12-21T04:00:00.000Z",
    },
  });
  assert.equal(editable.rows.find((row) => row.idempotencyKey === original.record.idempotencyKey)?.status, "cancelled");
  const titles: string[] = [];
  const edited = await runReminderBatch({
    store: editable,
    nowMs: ready,
    workerId: "edit",
    deliver: async (row) => {
      titles.push(row.title);
      return "in_app";
    },
  });
  assert.equal(edited.delivered, 1);
  assert.deepEqual(titles, ["New title"]);

  const quiet = new MemoryReminderStore();
  quiet.registerOwner({ userId: "user-a", recipient: "a@example.com", unsubscribedAt: null, emailEnabled: true });
  await quiet.enqueue({
    userId: "user-a",
    recipient: "a@example.com",
    reminderKey: "interview|Stop|2026-12-21T03:30:00.000Z",
    title: "Stop",
    dueAt,
    timezone,
    now: "2026-12-21T04:00:00.000Z",
  });
  await quiet.unsubscribe("user-a", "2026-12-21T04:00:00.000Z");
  const stopped = await runReminderBatch({ store: quiet, nowMs: ready, workerId: "stop", deliver });
  assert.equal(stopped.processed, 0);
  assert.equal(quiet.rows[0].status, "unsubscribed");

  const capped = new MemoryReminderStore();
  capped.registerOwner({ userId: "user-a", recipient: "a@example.com", unsubscribedAt: null, emailEnabled: true });
  for (let index = 0; index < 3; index += 1) {
    await capped.enqueue({
      userId: "user-a",
      recipient: "a@example.com",
      reminderKey: `interview|Cap ${index}|2026-12-21T03:30:00.000Z`,
      title: `Cap ${index}`,
      dueAt,
      timezone,
      now: "2026-12-21T04:00:00.000Z",
    });
  }
  const partial = await runReminderBatch({ store: capped, nowMs: ready, limit: 2, workerId: "cap", deliver: async () => "in_app" });
  assert.equal(partial.processed, 2);
  assert.equal(capped.rows.filter((row) => row.status === "queued").length, 1);

  const accepted = await handleReminderWorker(new Request("https://grow.example/api/agents/reminder-worker", {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: JSON.stringify({ limit: 20 }),
  }), { env: envOn, store: capped, nowMs: ready, deliver: async () => "in_app" });
  assert.equal(accepted.status, 200);
  const payload = await accepted.json();
  assert.equal(payload.persisted, true);
  assert.equal(payload.queue, "fixture");
  assert.equal(payload.delivered, 1);

  const withheld = new MemoryReminderStore();
  withheld.registerOwner({ userId: "user-a", recipient: "a@example.com", unsubscribedAt: null });
  await withheld.enqueue({
    userId: "user-a",
    recipient: "a@example.com",
    reminderKey: "interview|No consent|2026-12-21T03:30:00.000Z",
    title: "No consent",
    dueAt,
    timezone,
    now: "2026-12-21T04:00:00.000Z",
  });
  let withheldSends = 0;
  const blocked = await runReminderBatch({
    store: withheld,
    nowMs: ready,
    workerId: "consent",
    deliver: async () => {
      withheldSends += 1;
      return "sent";
    },
  });
  assert.equal(blocked.delivered, 0);
  assert.equal(withheldSends, 0);
  assert.equal(withheld.rows[0].status, "cancelled");
  assert.equal(withheld.rows[0].lastError, "email consent unverified");
});

test("sql reminder adapter keeps the server recipient and names its queue", async () => {
  const seen: string[] = [];
  const store = createSqlReminderQueue({
    async enqueue(args) {
      seen.push(JSON.stringify(args));
      return [{
        id: "row-1",
        user_id: args.p_user_id,
        idempotency_key: args.p_idempotency_key,
        reminder_key: args.p_reminder_key,
        recipient: "a@example.com",
        title: args.p_title,
        due_at: args.p_due_at,
        timezone: args.p_timezone,
        status: "queued",
        attempts: 0,
        next_attempt_at: args.p_due_at,
        last_error: null,
        claimed_at: null,
        claim_expires: null,
        claim_token: null,
        updated_at: args.p_due_at,
      }];
    },
    async cancel() { return []; },
    async unsubscribe() { return []; },
    async replace() { return []; },
    async setEmailPreference() { return undefined; },
    async consent() { return false; },
    async claim() { return []; },
    async settle() { return []; },
    async accountEmail() { return "a@example.com"; },
  }, "supabase");
  const queued = await store.enqueue({
    userId: "user-a",
    recipient: "attacker@evil.test",
    reminderKey: "interview|Check programme|2026-12-21T03:30:00.000Z",
    title: "Check programme",
    dueAt: "2026-12-21T09:00",
    timezone: "Asia/Kolkata",
    now: "2026-12-21T04:00:00.000Z",
  });
  assert.equal(queued.record.recipient, "a@example.com");
  assert.equal(seen.some((line) => line.includes("attacker@evil.test")), false);
  assert.equal(JSON.parse(seen[0]).p_due_at, "2026-12-21T03:30:00.000Z");
  assert.equal(store.queue, "supabase");
  const secret = "worker-secret-16ch";
  let sends = 0;
  const response = await handleReminderWorker(new Request("https://grow.example/api/agents/reminder-worker", {
    method: "POST",
    headers: { authorization: `Bearer ${secret}` },
  }), {
    env: { GROW_TRACK_REMINDER_WORKER_ENABLED: "true", GROW_TRACK_REMINDER_WORKER_SECRET: secret },
    store,
    deliver: async () => {
      sends += 1;
      return "in_app";
    },
  });
  const payload = await response.json();
  assert.equal(payload.queue, "supabase");
  assert.equal(payload.processed, 0);
  assert.equal(sends, 0);
});

test("email scheduling stays pending when the queue is missing or rejects the write", async () => {
  const reminder = { title: "Interview", dueAt: "2026-12-21T09:00", timezone: "Asia/Kolkata", kind: "interview" as const };
  const now = "2026-12-21T04:00:00.000Z";
  assert.equal(await synchronizeReminder({ queue: null, userId: "user-a", reminder, consent: true, now }), "pending");
  assert.equal(await synchronizeReminder({ queue: null, userId: "user-a", reminder, consent: false, now }), "in_app");
  assert.equal(await synchronizeReminder({ queue: null, userId: "user-a", reminder, consent: false, cancelOnly: true, now }), "cancel_pending");
  const queue = new MemoryReminderStore();
  queue.registerOwner({ userId: "user-a", recipient: "a@example.com", unsubscribedAt: null, emailEnabled: true });
  queue.enqueue = async () => {
    throw new Error("queue down");
  };
  assert.equal(await synchronizeReminder({ queue, userId: "user-a", reminder, consent: true, now }), "pending");
  queue.cancel = async () => {
    throw new Error("queue down");
  };
  assert.equal(await synchronizeReminder({ queue, userId: "user-a", reminder, consent: false, now }), "cancel_pending");
});

test("session, callback, and profile updates stay isolated", () => {
  assert.equal(sessionGate({ configured: true, signedIn: false, pathname: "/dashboard/settings" }), "/");
  assert.equal(sessionGate({ configured: true, signedIn: true, pathname: "/dashboard/settings" }), "next");
  assert.equal(sessionGate({ configured: true, signedIn: true, pathname: "/" }), "/dashboard");
  assert.equal(sessionGate({ configured: false, signedIn: false, pathname: "/dashboard" }), "/");
  assert.equal(authCallbackTarget({ configured: true, codeAccepted: true, otpAccepted: false }), "/dashboard");
  assert.equal(authCallbackTarget({ configured: true, codeAccepted: false, otpAccepted: false }), "/?error=auth_callback_failed");
  assert.equal(authCallbackTarget({ configured: false, codeAccepted: true, otpAccepted: true }), "/");
  const existing = {
    college: "NIT",
    mentorNote: "keep",
    resumeVersions: [{
      id: "v1",
      label: "base",
      savedAt: "2026-12-01T00:00:00.000Z",
      resume: { summary: "Ledger", skills: ["SQL"], experience: [{ role: "Engineer", company: "Grow", duration: "2026", highlights: ["Built the ledger"] }], education: [] },
    }],
    reminders: [],
  };
  const parsed = parseStudentProfile(existing);
  parsed.reminders = [{ id: "r1", title: "Interview", dueAt: "2026-12-21T09:00", timezone: "Asia/Kolkata", kind: "interview", status: "open" }];
  const saved = withPreservedProfileFields(existing, parsed) as typeof parsed & { mentorNote?: string };
  assert.equal(saved.college, "NIT");
  assert.equal(saved.mentorNote, "keep");
  assert.equal(saved.resumeVersions.length, 1);
  assert.equal(saved.resumeVersions[0].resume.experience[0].highlights[0], "Built the ledger");
  assert.equal(saved.reminders.length, 1);
  assert.equal(ownsRow({ role: "authenticated", sub: "alice" }, { userId: "bob" }), false);
});

test("fixture JWT ownership rejects anon and the other user", () => {
  const alice = { role: "authenticated" as const, sub: "alice" };
  const bob = { role: "authenticated" as const, sub: "bob" };
  const anon = { role: "anon" as const };
  for (const resource of OWNED_RESOURCES) {
    assert.equal(ownsRow(alice, { userId: "alice" }), true, resource);
    assert.equal(ownsRow(bob, { userId: "alice" }), false, resource);
    assert.equal(ownsRow(anon, { userId: "alice" }), false, resource);
    assert.equal(ownsRow({ role: "authenticated", sub: "" }, { userId: "alice" }), false, resource);
  }
});


test("IT discovery filters classify title families, reject unrelated roles and use allowlisted values", () => {
  assert.equal(isItTitle("Platform Engineer"), true);
  assert.equal(isItTitle("Staff Cybersecurity Engineer", "security"), true);
  assert.equal(isItTitle("Data Scientist", "security"), false);
  assert.equal(isItTitle("Software Sales Executive"), false);
  assert.equal(isItTitle("Finance Manager"), false);
  assert.equal(normalizeItFamily("security"), "security");
  assert.equal(normalizeItFamily("),title.ilike.%"), "");
  assert.equal(normalizeProvider("linkedin"), "");
  assert.equal(normalizeItLevel("internship"), "internship");
  assert.match(itTitleFilter("qa"), /title\.ilike\.%qa engineer%/);
});


test("account deletion requires a fresh verified authentication, not a token refresh", async () => {
  const { freshAuthentication } = await import("./account-deletion.ts");
  const now = Date.parse("2027-01-01T12:00:00Z");
  const stamp = now/1000;
  const good = { sub:"one",role:"authenticated",amr:[{method:"oauth",timestamp:stamp-60}] };
  assert.equal(freshAuthentication(good,"one",now),true);
  assert.equal(freshAuthentication(good,"two",now),false);
  assert.equal(freshAuthentication({...good,amr:[{method:"token_refresh",timestamp:stamp}] },"one",now),false);
  assert.equal(freshAuthentication({...good,amr:[{method:"oauth",timestamp:stamp-301}] },"one",now),false);
  assert.equal(freshAuthentication({...good,amr:[{method:"otp",timestamp:stamp+20}] },"one",now),false);
  assert.equal(freshAuthentication({...good,amr:undefined,iat:stamp},"one",now),false);
});
