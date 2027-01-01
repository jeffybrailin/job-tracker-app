import { runInNewContext } from "node:vm";
import { mailReminders, roundName, roundTime, type RoundEvent } from "./rounds.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assessIngestAuth, parseIngestRequest } from "./ingest-auth.ts";
import { openSecret, sealSecret, signBody } from "./integration-secret.ts";
import { RECRUITING_RULES, confirmReviewedEvent, planRecruitingUpdate } from "./recruiting.ts";
import type { TrackedApplication } from "./recruiting.ts";

const now = Date.parse("2026-12-22T12:00:00.000Z");
const stripe: TrackedApplication = {
  id: "app-stripe",
  status: "applied",
  company: "Stripe",
  title: "Software Engineer",
  notes: "",
};
const stripeDesign: TrackedApplication = {
  id: "app-stripe-design",
  status: "applied",
  company: "Stripe",
  title: "Product Designer",
  notes: "",
};

const fixtures = [
  {
    name: "application confirmation",
    text: "Thank you for applying to Stripe for the Software Engineer role. We received your application.",
    category: "application_confirmation",
    company: "Stripe",
    role: "Software Engineer",
    disposition: "linked",
    nextStatus: null,
    applications: [stripe],
  },
  {
    name: "online assessment",
    text: "Please complete the HackerRank online assessment for the Backend Engineer role at Razorpay by Friday.",
    category: "assessment",
    company: "Razorpay",
    role: "Backend Engineer",
    disposition: "linked",
    nextStatus: "assessment",
    applications: [{ ...stripe, id: "app-razorpay", company: "Razorpay", title: "Backend Engineer" }],
  },
  {
    name: "interview",
    text: "We would like to schedule a technical interview for the Product Designer position at Figma.",
    category: "interview",
    company: "Figma",
    role: "Product Designer",
    disposition: "linked",
    nextStatus: "interview",
    applications: [{ ...stripe, id: "app-figma", company: "Figma", title: "Product Designer" }],
  },
  {
    name: "reschedule",
    text: "Your interview for the Software Engineer role at Stripe has been rescheduled to Monday.",
    category: "reschedule",
    company: "Stripe",
    role: "Software Engineer",
    disposition: "linked",
    nextStatus: "interview",
    applications: [stripe],
  },
  {
    name: "rejection",
    text: "We regret to inform you that we will not be moving forward with your application for the Data Scientist role at Swiggy.",
    category: "rejection",
    company: "Swiggy",
    role: "Data Scientist",
    disposition: "linked",
    nextStatus: "rejected",
    applications: [{ ...stripe, id: "app-swiggy", company: "Swiggy", title: "Data Scientist", status: "interview" }],
  },
  {
    name: "offer",
    text: "We are pleased to offer you the Frontend Engineer role at Zoho. Please review the compensation package.",
    category: "offer",
    company: "Zoho",
    role: "Frontend Engineer",
    disposition: "linked",
    nextStatus: "offer",
    applications: [{ ...stripe, id: "app-zoho", company: "Zoho", title: "Frontend Engineer", status: "interview" }],
  },
  {
    name: "document request",
    text: "Please upload your transcripts for the Analyst role at Groww.",
    category: "document_request",
    company: "Groww",
    role: "Analyst",
    disposition: "linked",
    nextStatus: null,
    applications: [{ ...stripe, id: "app-groww", company: "Groww", title: "Analyst" }],
  },
  {
    name: "follow-up",
    text: "Just following up on your application for the Software Engineer role at Postman.",
    category: "follow_up",
    company: "Postman",
    role: "Software Engineer",
    disposition: "linked",
    nextStatus: null,
    applications: [{ ...stripe, id: "app-postman", company: "Postman", title: "Software Engineer" }],
  },
];

describe("synthetic recruiting mail", () => {
  for (const fixture of fixtures) {
    it(`classifies ${fixture.name} without guessing a second application`, () => {
      const plan = planRecruitingUpdate(fixture.text, fixture.applications);
      assert.equal(plan.category, fixture.category);
      assert.equal(plan.company, fixture.company);
      assert.equal(plan.role, fixture.role);
      assert.equal(plan.disposition, fixture.disposition);
      assert.equal(plan.nextStatus, fixture.nextStatus);
    });
  }

  it("leaves an interview in place when a later confirmation arrives", () => {
    const plan = planRecruitingUpdate(
      "Thank you for applying to Stripe for the Software Engineer role. We received your application.",
      [{ ...stripe, status: "interview" }],
    );
    assert.equal(plan.disposition, "linked");
    assert.equal(plan.nextStatus, null);
  });

  it("does not reject a saved application", () => {
    const plan = planRecruitingUpdate(
      "We regret to inform you that we will not be moving forward with your application for the Software Engineer role at Stripe.",
      [{ ...stripe, status: "saved" }],
    );
    assert.equal(plan.disposition, "linked");
    assert.equal(plan.nextStatus, null);
  });

  it("does not replace an offer with a rejection", () => {
    const plan = planRecruitingUpdate(
      "We regret to inform you that we will not be moving forward with your application for the Software Engineer role at Stripe.",
      [{ ...stripe, status: "offer" }],
    );
    assert.equal(plan.nextStatus, null);
  });

  it("queues two applications at the same company when the role is missing", () => {
    const plan = planRecruitingUpdate("Thank you for applying to Stripe. We received your application.", [stripe, stripeDesign]);
    assert.equal(plan.disposition, "review");
    assert.equal(plan.applicationId, null);
    assert.equal(plan.nextStatus, null);
  });

  it("matches the only application when the company is explicit and the role is not", () => {
    const plan = planRecruitingUpdate("Thank you for applying to Stripe. We received your application.", [stripe]);
    assert.equal(plan.disposition, "linked");
    assert.equal(plan.applicationId, stripe.id);
  });

  it("ignores a newsletter", () => {
    const plan = planRecruitingUpdate("Your weekly product newsletter is ready.", [stripe]);
    assert.equal(plan.disposition, "ignored");
  });
});

describe("mail ingest request checks", () => {
  const secret = "test-secret-value";
  const body = JSON.stringify({
    kind: "sync",
    messages: [
      {
        message_id: "aabbccddeeff0011",
        received_at: "2026-12-22T11:00:00.000Z",
        sender: "Recruiter <recruiter@stripe.com>",
        subject: "Application update",
        snippet: "Thank you for applying to Stripe for the Software Engineer role.",
      },
    ],
  });

  it("accepts a signed body and keeps only the email address", () => {
    const timestamp = String(Math.floor(now / 1000));
    const nonce = "nonce-value-0001";
    const decision = assessIngestAuth({
      timestamp,
      nonce,
      signature: signBody(secret, timestamp, nonce, body),
      rawBody: body,
      secret,
      status: "active",
      nowMs: now,
      nonceUsed: false,
      recentRequests: 0,
    });
    assert.equal(decision.ok, true);
    const parsed = parseIngestRequest(body, now);
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.messages[0]?.sender, "recruiter@stripe.com");
    }
  });

  it("rejects a stale timestamp, a bad signature, a replay, a pause, and a full body field", () => {
    const timestamp = String(Math.floor(now / 1000) - 301);
    const stale = assessIngestAuth({
      timestamp,
      nonce: "nonce-value-0001",
      signature: signBody(secret, timestamp, "nonce-value-0001", body),
      rawBody: body,
      secret,
      status: "active",
      nowMs: now,
      nonceUsed: false,
      recentRequests: 0,
    });
    assert.equal(stale.ok, false);
    if (!stale.ok) assert.equal(stale.status, 401);

    const current = String(Math.floor(now / 1000));
    const tampered = assessIngestAuth({
      timestamp: current,
      nonce: "nonce-value-0001",
      signature: signBody(secret, current, "nonce-value-0001", body),
      rawBody: `${body} `,
      secret,
      status: "active",
      nowMs: now,
      nonceUsed: false,
      recentRequests: 0,
    });
    assert.equal(tampered.ok, false);

    const replay = assessIngestAuth({
      timestamp: current,
      nonce: "nonce-value-0001",
      signature: signBody(secret, current, "nonce-value-0001", body),
      rawBody: body,
      secret,
      status: "active",
      nowMs: now,
      nonceUsed: true,
      recentRequests: 1,
    });
    assert.equal(replay.ok, false);
    if (!replay.ok) assert.equal(replay.status, 409);

    const paused = assessIngestAuth({
      timestamp: current,
      nonce: "nonce-value-0002",
      signature: signBody(secret, current, "nonce-value-0002", body),
      rawBody: body,
      secret,
      status: "paused",
      nowMs: now,
      nonceUsed: false,
      recentRequests: 1,
    });
    assert.equal(paused.ok, false);
    if (!paused.ok) assert.equal(paused.status, 403);

    const limited = assessIngestAuth({
      timestamp: current,
      nonce: "nonce-value-0003",
      signature: signBody(secret, current, "nonce-value-0003", body),
      rawBody: body,
      secret,
      status: "active",
      nowMs: now,
      nonceUsed: false,
      recentRequests: 30,
    });
    assert.equal(limited.ok, false);
    if (!limited.ok) assert.equal(limited.status, 429);

    const bulky = parseIngestRequest(JSON.stringify({ kind: "sync", messages: [], body: "full email" }), now);
    assert.equal(bulky.ok, false);
    if (!bulky.ok) assert.equal(bulky.status, 400);
  });

  it("seals the integration secret so the stored value is not the secret", () => {
    const sealed = sealSecret("plain-secret", "server-key");
    assert.equal(sealed.includes("plain-secret"), false);
    assert.equal(openSecret(sealed, "server-key"), "plain-secret");
    assert.equal(openSecret(sealed, "other-key"), null);
  });
});

describe("review confirmation", () => {
  it("links only the application the user chose and does not move status backward", () => {
    const confirmed = confirmReviewedEvent({
      eventOwned: true,
      alreadyLinked: false,
      applicationOwned: true,
      currentStatus: "applied",
      stage: "interview",
      confidence: 92,
    });
    assert.equal(confirmed.ok, true);
    if (confirmed.ok) assert.equal(confirmed.nextStatus, "interview");

    const regression = confirmReviewedEvent({
      eventOwned: true,
      alreadyLinked: false,
      applicationOwned: true,
      currentStatus: "interview",
      stage: "applied",
      confidence: 92,
    });
    assert.equal(regression.ok, true);
    if (regression.ok) assert.equal(regression.nextStatus, null);

    const ambiguous = confirmReviewedEvent({
      eventOwned: true,
      alreadyLinked: false,
      applicationOwned: true,
      currentStatus: "applied",
      stage: "general_update",
      confidence: 92,
    });
    assert.equal(ambiguous.ok, true);
    if (ambiguous.ok) assert.equal(ambiguous.nextStatus, null);

    assert.equal(confirmReviewedEvent({
      eventOwned: true,
      alreadyLinked: true,
      applicationOwned: true,
      currentStatus: "applied",
      stage: "interview",
      confidence: 92,
    }).ok, false);
    assert.equal(confirmReviewedEvent({
      eventOwned: false,
      alreadyLinked: false,
      applicationOwned: true,
      currentStatus: "applied",
      stage: "offer",
      confidence: 99,
    }).ok, false);
  });
});

describe("Apps Script source", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  const script = readFileSync(join(root, "integrations", "google-apps-script", "Code.gs"), "utf8");
  const manifest = readFileSync(join(root, "integrations", "google-apps-script", "appsscript.json"), "utf8");

  it("keeps the local phrase list and read-only Gmail scope", () => {
    for (const rule of RECRUITING_RULES) {
      for (const phrase of rule.phrases) {
        assert.equal(script.includes(phrase), true, phrase);
      }
    }
    assert.match(manifest, /gmail\.readonly/);
    assert.doesNotMatch(manifest, /gmail\.(send|modify|compose)/);
    assert.doesNotMatch(script, /SUPABASE_SERVICE_ROLE|service_role|GmailApp\.send|moveToTrash|\.forward\(|\.reply\(|MailApp/);
    assert.match(script, /everyMinutes\(15\)/);
    assert.match(script, /GrowTrack/);
    assert.match(script, /function pause\(/);
    assert.match(script, /function disconnect\(/);
    assert.match(script, /function setPreviewBypass\(/);
    assert.match(script, /VERCEL_BYPASS_SECRET/);
    assert.ok(script.indexOf("if (!isTrustedPreviewEndpoint_(endpoint)) return \"\";") < script.indexOf("VERCEL_BYPASS_SECRET"));
    assert.match(script, /getScriptProperties\(\)/);
    assert.match(script, /x-vercel-protection-bypass/);
    const hosts = script.match(/var TRUSTED_PREVIEW_HOSTS = \[([\s\S]*?)\];/);
    assert.ok(hosts);
    assert.match(hosts[1], /grow-track-git-feat-grow-track-ux-93a80d-jeffybrailins-projects\.vercel\.app/);
    assert.doesNotMatch(hosts[1], /grow-track-go\.vercel\.app/);
    assert.doesNotMatch(hosts[1], /grow-track-git-main-/);
    assert.doesNotMatch(script, /GROW_TRACK_VERCEL_BYPASS"\s*,\s*"[A-Za-z0-9_-]{16,}"/);
  });
});

describe("Gmail dashboard reminders", () => {
  const received = "2027-01-04T19:00:00.000Z";
  const base: RoundEvent = {
    id: "1", subject: "IBM Round 1", detected_company: "Unknown company", application_id: null,
    created_at: received, classified_stage: "assessment", deadline_at: "2027-01-05T09:30:00.000Z",
    agent_trace_json: { source: "apps_script", thread_id: "abcd1234" },
  };

  it("anchors relative dates to the received instant in the mail zone", () => {
    for (const date of ["today", "January 5, 2027", "5th Jan 2027", "2027-01-05"]) {
      assert.equal(roundTime("Round 1 " + date + " at 3 PM IST", received), base.deadline_at);
    }
    assert.equal(roundTime("tomorrow 09:30 UTC", received), base.deadline_at);
    assert.equal(roundTime("Today 12:00 AM IST", received), "2027-01-04T18:30:00.000Z");
    assert.equal(roundName("First round"), "Round 1");
  });

  it("leaves uncertain dates and postponed meetings untimed", () => {
    for (const text of ["31 February 2027 5 PM IST", "today 4 PM", "tomorrow at 3 PM UTC+8",
      "tomorrow 27:00 IST", "today 3 PM to 4 PM IST", "today 3 PM IST postponed", "today or tomorrow 3 PM IST"]) {
      assert.equal(roundTime(text, received), null, text);
    }
  });

  it("shows untracked invites and receipts without creating an application", () => {
    const plan = planRecruitingUpdate("IBM Round 1 invitation. Please attend today at 3 PM IST", []);
    assert.equal(plan.disposition, "review");
    assert.equal(plan.nextStatus, null);
    const [item] = mailReminders([base], Date.parse(received));
    assert.equal(item.title, "Round 1 · Assessment");
    assert.equal(item.review, true);
    assert.equal(item.company, "IBM Round 1");
    assert.equal(mailReminders([{ ...base, classified_stage: "applied", deadline_at: null }], Date.parse(received))[0].title, "Application received");
  });

  it("hides superseded times in a thread and drops past rounds", () => {
    const later = { ...base, id: "2", created_at: "2027-01-05T01:00:00Z", agent_trace_json: { ...base.agent_trace_json, cancelled: true } };
    const items = mailReminders([base, later], Date.parse(later.created_at));
    assert.equal(items.length, 1);
    assert.equal(items[0].due, null);
    assert.equal(mailReminders([base], Date.parse("2027-01-06T00:00Z")).length, 0);
    assert.equal(mailReminders([{ ...base, agent_trace_json: null }], Date.parse(received)).length, 0);
  });

  it("reads inbound candidates individually, skips processed messages and sends bounded snippets", () => {
    const script = readFileSync(new URL("../../../integrations/google-apps-script/Code.gs", import.meta.url), "utf8");
    const saved = new Map([["GROW_TRACK_ENABLED","true"], ["GROW_TRACK_SECRET","test"]]);
    const sent: IngestMessageForTest[] = [];
    type IngestMessageForTest = { subject: string; snippet: string; thread_id: string };
    const context = {
      Gmail: { Users: { Messages: {
        list: () => ({ messages: [{ id: "12345678" }] }),
        get: () => ({ threadId: "abcd1234", internalDate: Date.now(), payload: { headers: [
          { name: "Subject", value: "IBM Round 1 invitation" }, { name: "From", value: "jobs@example.org" },
        ] }, snippet: "Please attend today 3 PM IST " + "x".repeat(500) }),
      } } },
      Logger: { log() {} }, Session: { getScriptTimeZone: () => "Asia/Kolkata" }, Utilities: { formatDate: () => "2027/01/01" },
      LockService: { getUserLock: () => ({ tryLock: () => true, releaseLock() {} }) },
      PropertiesService: { getUserProperties: () => ({ getProperty: saved.get.bind(saved), setProperty: saved.set.bind(saved) }) },
      capture: (payload: { messages: IngestMessageForTest[] }) => { sent.push(...payload.messages); return { code: 200 }; },
    };
    runInNewContext(script + "\npostJson_ = capture; syncRecruitingMail(); syncRecruitingMail();", context);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].snippet.length, 400);
    assert.equal(sent[0].thread_id, "abcd1234");
  });
});
