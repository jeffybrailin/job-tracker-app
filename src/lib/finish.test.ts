import assert from "node:assert/strict";
import { isItTitle, itTitleFilter, normalizeItFamily, normalizeProvider, normalizeItLevel } from "./it-discovery.ts";
import test from "node:test";
import { canStartFromListing, safeApplyUrl } from "./application-status.ts";
import { localAtsDraft } from "./ats/score.ts";
import { openRemindersDue } from "./home-queues.ts";
import { deliverReminder } from "./reminder-delivery.ts";
import { attemptDelivery, cancelDelivery, claimDue, compactQueue, enqueueDelivery, emptyNotificationPreferences, parseReminderQueue, unsubscribe, type DeliveryRecord } from "./reminder-queue.ts";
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
