import { mailReceivedAt, mergeRecentMail } from "./recent.ts";
import { runInNewContext } from "node:vm";
import { mailReminders, roundName, roundSchedule, roundTime, type RoundEvent } from "./rounds.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assessIngestAuth, parseIngestRequest } from "./ingest-auth.ts";
import { openSecret, sealSecret, signBody } from "./integration-secret.ts";
import { safeRecruitingExcerpt, validatedScheduleLink } from "./schedule-excerpt.ts";
import { historicalMatch, RECRUITING_RULES, confirmReviewedEvent, planRecruitingUpdate } from "./recruiting.ts";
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

  it("parses Indian placement coordinator dates, explicit recruiter times, and named-date rollover",()=>{
    const sent="2026-12-30T08:00:00.000Z";
    const sender="placements@college.ac.in";
    for(const text of ["Technical round 2: 06/01/2027 at 10 AM","Campus placement: 06.01.27 10:00 AM","Interview on 6th January at 10 AM","Recruitment: Jan 6 at 10 AM"]){
      const result=roundSchedule(text,sent,sender);
      assert.equal(result.due,"2027-01-06T04:30:00.000Z",text);
      assert.equal(result.assumedIst,true);
    }
    assert.equal(roundTime("Interview: 06 Jan 2027 14:00 IST",sent,"hr@example.com"),"2027-01-06T08:30:00.000Z");
    assert.equal(roundTime("Group discussion 06/01/2027 at 10 AM IST",sent), "2027-01-06T04:30:00.000Z");
    assert.equal(roundTime("Interview 06/01/2027 at 10 AM UTC",sent),null);
    assert.equal(roundTime("Interview 6 January 2027 10 AM",sent,"hr@example.com"),null);
    assert.equal(roundSchedule("Interview 6 Jan 2027",sent,sender).date,"2027-01-06");
    assert.equal(roundSchedule("Interview 6 Jan 2027 10 AM PST",sent,sender).due,null);
    assert.equal(roundTime("Campus placement on 6 Jan 2027 and 7 Jan 2027 at 10 AM",sent,sender),null);
    assert.equal(roundTime("Campus placement 6 Jan 2027 at 10 AM or 11 AM",sent,sender),null);
    assert.equal(roundTime("Interview 6 Jan 2027 postponed",sent,sender),null);
    assert.equal(planRecruitingUpdate("Campus placement: Online aptitude test shortlisted candidates",[]).stage,"assessment");
    assert.equal(planRecruitingUpdate("HR round scheduled",[]).stage,"interview");
  });

  it("recognizes provider-specific IBM and Superset application receipts and avoids mismatched requisitions",()=>{
    const ibm=planRecruitingUpdate("You have successfully submitted your IBM job application - 654321 - Associate System Engineer\nThank you for applying.",[],"talent@ibm.com");
    assert.equal(ibm.stage,"applied");assert.equal(ibm.company,"IBM");assert.equal(ibm.role,"Associate System Engineer");assert.equal(ibm.reference,"654321");
    const cap=planRecruitingUpdate("Application submitted: Capgemini's Software Engineer || Graduate Hiring\nYour application has been submitted successfully.",[],"notifications@joinsuperset.com");
    assert.equal(cap.stage,"applied");assert.equal(cap.company,"Capgemini");assert.equal(cap.role,"Software Engineer");
    const test=planRecruitingUpdate("Capgemini || Communication Assessment Test || Login Credentials\nStart Date & Time: 2027 January, 6, 04:00 PM IST",[],"notifications@joinsuperset.com");
    assert.equal(test.stage,"assessment");assert.equal(test.company,"Capgemini");
    assert.equal(roundTime("Start Date & Time: 2027 January, 6, 04:00 PM IST","2027-01-01T10:00:00Z","notifications@joinsuperset.com"),"2027-01-06T10:30:00.000Z");
    const old={id:"ibm-old",company:"IBM",title:"Associate System Engineer",status:"applied" as const,notes:"Recruiting reference: 123456"};
    const rejected=planRecruitingUpdate("Your IBM Application Status\nRef: 654321 - Associate System Engineer Dear candidate, We regret to inform you.",[old],"talent@ibm.com");
    assert.equal(rejected.applicationId,null);assert.equal(rejected.nextStatus,null);
    const correct=planRecruitingUpdate("Your IBM Application Status\nRef: 123456 - Associate System Engineer Dear candidate, We regret to inform you.",[old],"talent@ibm.com");
    assert.equal(correct.applicationId,old.id);assert.equal(correct.nextStatus,"rejected");
    const spoof=planRecruitingUpdate("Application submitted: Capgemini's Software Engineer || Graduate Hiring",[],"unrelated@example.invalid");
    assert.notEqual(spoof.company,"Capgemini");
    const incomplete=planRecruitingUpdate("Your IBM Application\nThank you.",[],"talent@ibm.com");
    assert.equal(incomplete.company,"IBM");
    assert.equal(incomplete.role,"");
    assert.equal(incomplete.stage,"applied");
    assert.equal(incomplete.disposition,"review");
    assert.equal(incomplete.nextStatus,null);
    const capRole=planRecruitingUpdate("Capgemini || Communication Assessment Test\nStart Date & Time: 2027 January, 6, 04:00 PM IST",[],"notifications@joinsuperset.com");
    assert.equal(capRole.company,"Capgemini");
    assert.equal(capRole.role,"");
    assert.equal(capRole.nextStatus,null);
  });

  it("keeps campus forwards, same-company requisitions, and uncertain mail apart", () => {
    const forwarded = "Fwd: You have successfully submitted your IBM job application - 654321 - Associate System Engineer\n---------- Forwarded message ---------\nFrom: Talent <talent@ibm.com>\nThank you for applying.";
    const ibm = planRecruitingUpdate(forwarded, [], "placements@college.ac.in");
    assert.equal(ibm.company, "IBM");
    assert.equal(ibm.role, "Associate System Engineer");
    assert.equal(ibm.reference, "654321");
    assert.equal(ibm.disposition, "review");
    assert.equal(ibm.nextStatus, null);
    const cap = planRecruitingUpdate("Fwd: Application submitted: Capgemini's Analyst || 2027\n---------- Forwarded message ---------\nFrom: Superset <notifications@joinsuperset.com>", [], "coordinator@college.ac.in");
    assert.equal(cap.company, "Capgemini");
    assert.equal(cap.role, "Analyst");
    const unlabeled = planRecruitingUpdate("Fwd: Campus placement update\n---------- Forwarded message ---------\nPlease check the notice.", [], "placements@college.ac.in");
    assert.equal(unlabeled.company, "Unknown company");
    assert.equal(unlabeled.disposition, "review");
    assert.equal(unlabeled.nextStatus, null);
    const first = { id: "tcs-1", company: "TCS", title: "Systems Engineer", status: "applied" as const, notes: "" };
    const second = { id: "tcs-2", company: "TCS", title: "Digital Engineer", status: "interview" as const, notes: "" };
    const tcs = planRecruitingUpdate("Application received for the Systems Engineer role at TCS.", [first, second], "careers@tcs.com");
    assert.equal(tcs.applicationId, "tcs-1");
    assert.notEqual(tcs.applicationId, "tcs-2");
    const other = planRecruitingUpdate("Application received for the Digital Engineer role at TCS.", [first, second], "careers@tcs.com");
    assert.equal(other.applicationId, "tcs-2");
    const missingRole = planRecruitingUpdate("Application received\nThank you for applying.", [first, second], "careers@tcs.com");
    assert.equal(missingRole.company, "TCS");
    assert.equal(missingRole.role, "");
    assert.equal(missingRole.applicationId, null);
    assert.equal(missingRole.nextStatus, null);
    for (const [sender, company] of [
      ["talent@infosys.com", "Infosys"],
      ["jobs@zohocorp.com", "Zoho"],
      ["campus@accenture.com", "Accenture"],
      ["hiring@cognizant.com", "Cognizant"],
      ["tests@hackerrank.com", "HackerRank"],
      ["tests@hackerearth.com", "HackerEarth"],
      ["assessments@shl.com", "SHL"],
    ] as const) {
      const plan = planRecruitingUpdate("Your coding assessment is ready. Complete the online assessment.", [], sender);
      assert.equal(plan.company, company, sender);
      assert.equal(plan.stage, "assessment");
      assert.equal(plan.nextStatus, null);
    }
    const shortlist = planRecruitingUpdate("You have been shortlisted for the Analyst role at Infosys.", [], "placements@college.edu.in");
    assert.equal(shortlist.company, "Infosys");
    assert.equal(shortlist.category, "shortlist");
    assert.equal(shortlist.nextStatus, null);
    const documents = planRecruitingUpdate("Please submit your documents by 6 January 2027, 5:00 PM IST.", [], "hr@example.com");
    assert.equal(documents.category, "document_request");
    assert.equal(documents.nextStatus, null);
    assert.equal(roundTime("Please submit your documents by 6 January 2027, 5:00 PM IST.", "2027-01-01T10:00:00Z", "hr@example.com"), "2027-01-06T11:30:00.000Z");
    const moved = planRecruitingUpdate("Your interview was rescheduled to 8 January 2027 at 11:00 AM IST.", [first], "careers@tcs.com");
    assert.equal(moved.category, "reschedule");
    assert.equal(moved.applicationId, first.id);
    assert.equal(moved.nextStatus, "interview");
    assert.equal(roundTime("Your interview was rescheduled to 8 January 2027 at 11:00 AM IST.", "2027-01-01T10:00:00Z", "careers@tcs.com"), "2027-01-08T05:30:00.000Z");
    const cancelled = planRecruitingUpdate("The coding test scheduled for 6 January 2027 at 10:00 AM IST is cancelled.", [], "tests@hackerrank.com");
    assert.equal(cancelled.nextStatus, null);
    assert.equal(roundTime("The coding test scheduled for 6 January 2027 at 10:00 AM IST is cancelled.", "2027-01-01T10:00:00Z", "tests@hackerrank.com"), null);
    const excerpt = safeRecruitingExcerpt("Fwd: assessment\n---------- Forwarded message ---------\nFrom: Talent <talent@ibm.com>\nInterview link https://meet.google.com/abc-defg-hij\nPassword: secret-fixture\nhttps://evil.example/private");
    assert.match(excerpt, /meet\.google\.com\/abc-defg-hij/);
    assert.doesNotMatch(excerpt, /secret-fixture|evil\.example/);
    assert.equal(validatedScheduleLink(excerpt), "https://meet.google.com/abc-defg-hij");
    assert.equal(validatedScheduleLink("https://meet.google.com/a https://zoom.us/j/1"), null);
    assert.equal(roundTime("Interview soon", "2027-01-01T10:00:00Z"), null);
  });

  it("finds late schedule lines in a bounded excerpt and never retains credentials or links",()=>{
    const raw="Communication assessment details\n"+"General information ".repeat(50)+"\n<div>Start Date &amp; Time: 2027 January, 6, 04:00 PM IST</div>\nPassword: secret-fixture\nLogin ID: test-fixture\nhttps://example.invalid/private";
    const excerpt=safeRecruitingExcerpt(raw);
    assert.ok(excerpt.length<=400);assert.doesNotMatch(excerpt,/secret-fixture|test-fixture|https:\/\//);
    assert.match(excerpt,/Start Date & Time/);
    assert.equal(roundTime(excerpt,"2027-01-01T10:00:00Z","notifications@joinsuperset.com"),"2027-01-06T10:30:00.000Z");
  });

  it("backfills schedules from old saved snippets, for both Gmail sources, without application matching",()=>{
    const sent="2027-01-01T10:00:00.000Z";
    const messages:RoundEvent[]=[
      {...base,id:"a",deadline_at:null,created_at:sent,sender:"placements@college.ac.in",subject:"IBM Round 2 Technical interview",
        raw_snippet:"6 Jan at 10 AM",agent_trace_json:{source:"apps_script",received_at:sent,thread_id:"threadabc"}},
      {...base,id:"b",deadline_at:null,created_at:sent,sender:"hr@example.com",subject:"Other recruiter assessment",
        raw_snippet:"7 Jan 2027 09:30 UTC",agent_trace_json:{source:"gmail_oauth",received_at:sent,thread_id:"threadddd"}},
      {...base,id:"c",deadline_at:null,created_at:sent,subject:"Date only interview",raw_snippet:"8 January 2027",
        agent_trace_json:{source:"gmail_oauth",received_at:sent,thread_id:"threadeee"}}
    ];
    const items=mailReminders(messages,Date.parse(sent));
    assert.equal(items[0].due,Date.parse("2027-01-06T04:30:00.000Z"));
    assert.equal(items[0].assumedIst,true);
    assert.equal(items[1].due,Date.parse("2027-01-07T09:30:00.000Z"));
    assert.equal(items[2].due,null);assert.equal(items[2].scheduledDate,"2027-01-08");
    assert.ok(items.every(i=>i.review));
    const later={...messages[0],id:"rescheduled",deadline_at:null,created_at:"2027-01-02T00:00:00Z",raw_snippet:"7 Jan at 11 AM",agent_trace_json:{source:"apps_script",received_at:"2027-01-02T00:00:00Z",thread_id:"threadabc",category:"reschedule"}};
    const updated=mailReminders([messages[0],later],Date.parse(sent));
    assert.equal(updated.length,1);assert.equal(updated[0].due,Date.parse("2027-01-07T05:30:00.000Z"));
    const cancelled={...later,id:"cancelled",agent_trace_json:{...later.agent_trace_json,cancelled:true}};
    assert.equal(mailReminders([messages[0],cancelled],Date.parse(sent))[0].due,null);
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


it("background sync freshness flags a missed trigger without claiming a message was found", async () => {
  const { backgroundSyncFreshness } = await import("./sync-health.ts");
  const now = Date.parse("2027-01-01T12:00:00Z");
  assert.equal(backgroundSyncFreshness(null, now), "never");
  assert.equal(backgroundSyncFreshness("invalid", now), "stale");
  assert.equal(backgroundSyncFreshness("2027-01-01T12:03:00Z", now), "stale");
  assert.equal(backgroundSyncFreshness("2027-01-01T11:15:00Z", now), "recent");
  assert.equal(backgroundSyncFreshness("2027-01-01T11:14:00Z", now), "stale");
});

it("recognizes a negative decision after a past test and suppresses legacy schedule entries", () => {
  const subject="DeltaX / Telephonic Interview Update";
  const raw_snippet="Thanks for attending our online aptitude test and interview. You have not been selected for the next round.";
  const decision=planRecruitingUpdate(subject+"\n"+raw_snippet, [], "campus@mg.deltax.com");
  assert.equal(decision.company,"DeltaX");
  assert.equal(decision.stage,"rejected");
  assert.equal(decision.nextStatus,null);
  for(const source of ["gmail_oauth","apps_script"]){
    const old:RoundEvent={id:"old",subject,raw_snippet,application_id:null,detected_company:"Unknown company",
      classified_stage:"assessment",created_at:new Date(now).toISOString(),deadline_at:null,agent_trace_json:{source,thread_id:"test"}};
    assert.deepEqual(mailReminders([old], now),[]);
    assert.equal(mailReminders([{...old,raw_snippet:"If you are not selected, please contact us."}],now).length,1);
  }
});

it("recovers receipt labels for display without guessing from a shared sender", async () => {
  const {receiptLabel,senderDomain} = await import("./recruiting.ts");
  const receipt = {subject:"Application received", sender:"jobs@example.org", detected_company:"Unknown company"};
  assert.equal(receiptLabel(receipt),"");
  assert.equal(senderDomain(receipt.sender),"example.org");
  assert.equal(receiptLabel({...receipt,subject:"Your application at Example Labs for Software Engineer"}),"Example Labs");
  assert.equal(receiptLabel({...receipt,sender:"campus@mg.deltax.com"}),"DeltaX");
  assert.equal(receiptLabel({...receipt,detected_company:"Acme"}),"Acme");
});

it("shows explicit receipt employers even on historical unknown rows", async () => {
  const {receiptLabel,companyName}=await import("./recruiting.ts");
  const row={subject:"Your application for Developer at Example Labs",detected_company:"UNKNOWN COMPANY "};
  assert.equal(receiptLabel(row),"Example Labs");
  assert.equal(receiptLabel({...row,subject:"Receipt",raw_snippet:"Your application was sent to Bright Labs."}),"Bright Labs");
  assert.equal(companyName(" Unknown  Company "),"");
  assert.equal(receiptLabel({...row,detected_company:"Confirmed Ltd"}),"Confirmed Ltd");
});

it("shows receipt and interview times without import time even during a late backfill", async () => {
  const {mailTiming}=await import("./rounds.ts");
  const row={subject:"Interview tomorrow at 3 PM IST",classified_stage:"interview",
    agent_trace_json:{received_at:"2027-01-01T05:00:00Z"},created_at:"2027-01-10T06:00:00Z",deadline_at:null};
  const result=mailTiming(row);
  assert.equal(result.due,"2027-01-02T09:30:00.000Z");
  assert.equal("imported" in result, false);
  assert.ok(result.received);
  assert.match(result.schedule,/Interview .*IST/);
  const legacy=mailTiming({...row,agent_trace_json:null});
  assert.equal(legacy.received,null);
  assert.equal(legacy.due,null);
  assert.match(legacy.schedule,/Schedule not confirmed/);
  assert.equal(mailTiming({...row,classified_stage:"rejected",deadline_at:result.due}).schedule,"");
  assert.match(mailTiming({...row,subject:"Interview cancelled",deadline_at:result.due}).schedule,/Schedule changed/);
});

it("keeps a job alert private and does not mark an application", () => {
  const existing = { id: "stripe-1", company: "Example Labs", title: "Embedded Engineer", status: "saved" as const, notes: "" };
  const alert = planRecruitingUpdate(
    "New jobs for you\nTitle: Embedded Engineer\nCompany: Example Labs\nLocation: Kochi\nhttps://www.linkedin.com/jobs/view/123\nhttps://www.linkedin.com/comm/feed/unsubscribe",
    [existing],
    "jobs-noreply@linkedin.com",
  );
  assert.equal(alert.category, "job_alert");
  assert.equal(alert.stage, "general_update");
  assert.equal(alert.nextStatus, null);
  assert.equal(alert.applicationId, null);
  assert.equal(alert.company, "Example Labs");
  assert.equal(alert.role, "Embedded Engineer");
  assert.equal(alert.listings?.length, 1);
  assert.equal(alert.listings?.[0].location, "Kochi");
  assert.equal(alert.listings?.[0].applyUrl, "https://www.linkedin.com/jobs/view/123");
  assert.equal(alert.listings?.[0].publishedAt, null);
  assert.equal(alert.listings?.[0].source, "linkedin");
  const dated = planRecruitingUpdate(
    "Job alert from LinkedIn\nTitle: Analyst\nCompany: Acme\nPosted: 2027-01-02\nhttps://www.linkedin.com/jobs/view/9",
    [],
    "jobs-noreply@linkedin.com",
  );
  assert.equal(dated.listings?.[0].publishedAt, "2027-01-02");
  const invented = planRecruitingUpdate("Job alert from LinkedIn\nPosted: 2027-13-40\nhttps://www.linkedin.com/jobs/view/9", [], "jobs-noreply@linkedin.com");
  assert.equal(invented.listings?.[0].publishedAt, null);
  const mixed = planRecruitingUpdate("Your job alert\nSenior Engineer role in Bengaluru\nhttps://www.linkedin.com/jobs/view/9", [existing], "jobs-noreply@linkedin.com");
  assert.equal(mixed.category, "job_alert");
  assert.equal(mixed.applicationId, null);
  assert.equal(mixed.nextStatus, null);
  const interview = planRecruitingUpdate("Your interview is confirmed for Monday.", [existing], "jobs-noreply@linkedin.com");
  assert.equal(interview.category, "interview");
  const receipt = planRecruitingUpdate("Thank you for applying to Stripe. We received your application.", [existing], "jobs-noreply@linkedin.com");
  assert.equal(receipt.stage, "applied");
  assert.notEqual(receipt.category, "job_alert");
});

it("backfills only unique exact historical mail matches without replaying status", () => {
  const trace = {source:"apps_script", category:"application_confirmation"};
  const event = {detected_company:"Stripe", detected_role:"software engineer", confidence_score:92, agent_trace_json:trace};
  assert.equal(historicalMatch(event, [stripe, stripeDesign]), stripe.id);
  assert.equal(historicalMatch(event, [stripe, {...stripe, id:"duplicate"}]), null);
  assert.equal(historicalMatch({...event, detected_role:""}, [stripe]), null);
  assert.equal(historicalMatch({...event, confidence_score:60}, [stripe]), null);
  assert.equal(historicalMatch({...event, detected_company:"Stripe UK"}, [stripe]), null);
  assert.equal(historicalMatch(event, [{...stripe,status:"saved"}]), null);
  assert.equal(historicalMatch({...event,agent_trace_json:{...trace,category:"job_alert"}}, [stripe]), null);
  const ref = {...event,agent_trace_json:{...trace,requisition:"123"}};
  assert.equal(historicalMatch(ref, [{...stripe,notes:"Recruiting reference: 1234"}]), null);
  assert.equal(historicalMatch(ref, [{...stripe,notes:"Recruiting reference: 123"}]), stripe.id);
});


it("prioritizes received mail over later-imported history and keeps manual events", () => {
  const newReceipt = { id: "new", created_at: "2027-01-01T03:00:00Z", agent_trace_json: { received_at: "2026-12-28T08:00:00Z" } };
  const historical = Array.from({length:60}, (_, i) => ({ id: "old-"+i, created_at: "2027-01-02T04:00:00Z", agent_trace_json: { received_at: "2026-11-01T08:00:00Z" } }));
  const manual = { id: "manual", created_at: "2026-12-29T08:00:00Z", agent_trace_json: {} };
  const invalid = { id: "legacy", created_at: "2026-12-30T08:00:00Z", agent_trace_json: { received_at: "unknown" } };
  assert.equal(mailReceivedAt(invalid), invalid.created_at);
  assert.deepEqual(mergeRecentMail([newReceipt, ...historical.slice(0,49)], [manual, newReceipt, invalid, ...historical.slice(0,47)], 50).slice(0,3).map(row=>row.id), ["legacy","manual","new"]);
  assert.equal(mergeRecentMail([newReceipt], [newReceipt], 50).length, 1);
});
