import { assertDisposableDatabase, requireFixtureContainerId } from "../../scripts/disposable-db-guard.ts";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bookmarkStatus,
  emailStatusTransition,
  existingApplicationBlocksCreate,
  historyReviewDecision,
  legacyMarkerIsConclusive,
  needsHistoryReview,
  needsSubmissionReview,
  uniqueCompanyRoleMatch,
  type StatusEventView,
} from "./application-status.ts";
import { alertPayload, deleteAlertRule, jobMatchesPreferences, setAlertRulePaused, upsertAlertRule } from "./records.ts";
import { NAV_ITEMS, isNavActive } from "./navigation.ts";
import {
  ownsRecord,
  readCollapsed,
  readThemeChoice,
  resolveTheme,
  saveButtonLabel,
  sidebarWidth,
  toggleSidebarValue,
} from "./ui-state.ts";
import type { AlertRule, Job } from "./types/database.ts";

const legacy: StatusEventView[] = [
  { source: "imported", new_status: "started", evidence: { legacy_marker: "[[gt:started]]" } },
  { source: "imported", new_status: "saved", evidence: { legacy_marker: "[[gt:started]]", reason: "legacy_marker_not_conclusive" } },
];

describe("historical application status", () => {
  it("treats an applied row with no confirmation event as needing review", () => {
    assert.equal(needsSubmissionReview("applied", []), true);
    assert.equal(needsSubmissionReview("applied", [{ source: "imported", new_status: "applied" }]), true);
    assert.equal(needsSubmissionReview("saved", []), false);
  });

  it("does not treat a legacy note as proof the portal was opened", () => {
    assert.equal(bookmarkStatus(), "saved");
    assert.equal(needsHistoryReview(legacy), true);
    assert.equal(legacyMarkerIsConclusive(legacy), false);
    assert.equal(needsHistoryReview([...legacy, { source: "user_correction", new_status: "saved" }]), false);
    assert.equal(legacyMarkerIsConclusive([...legacy, { source: "portal_opened", new_status: "started" }]), true);
  });

  it("keeps bookmark, portal, and correction as different decisions", () => {
    assert.deepEqual(historyReviewDecision("opened"), {
      status: "started",
      source: "user_correction",
      clearAppliedAt: true,
      sameStatusEvent: false,
    });
    assert.equal(historyReviewDecision("submitted").status, "applied");
    assert.equal(historyReviewDecision("submitted").source, "manual_confirmation");
    assert.equal(historyReviewDecision("keep").status, "saved");
    assert.equal(historyReviewDecision("keep").sameStatusEvent, true);
  });

  it("blocks a second active application for the same role", () => {
    assert.equal(existingApplicationBlocksCreate({ removed: false }), true);
    assert.equal(existingApplicationBlocksCreate({ removed: true }), false);
    assert.equal(existingApplicationBlocksCreate(null), false);
  });
});

describe("ambiguous email matching", () => {
  it("does not change status when the match or confidence is weak", () => {
    const rows = [
      { id: "zoho", company: "Zoho", title: "Software Engineer" },
      { id: "zoho-2", company: "Zoho", title: "Support Engineer" },
    ];
    assert.equal(uniqueCompanyRoleMatch(rows, "Zo", "Engineer"), null);
    assert.equal(uniqueCompanyRoleMatch(rows, "Zoho", "Engineer"), null);
    assert.equal(emailStatusTransition("saved", "applied", 79), null);
    assert.equal(emailStatusTransition("withdrawn", "interview", 99), null);
    assert.equal(emailStatusTransition(null, "applied", 90), "applied");
  });
});

describe("alert rule persistence", () => {
  const first: AlertRule = {
    id: "a",
    name: "Backend",
    roles: ["Backend"],
    experience: ["1-3 yrs"],
    locations: ["Bengaluru"],
    paused: false,
  };
  const second: AlertRule = {
    id: "b",
    name: "Design",
    roles: ["Design"],
    experience: [],
    locations: ["Remote India"],
    paused: false,
  };

  it("saves, pauses, and deletes one rule without crossing the other", () => {
    const saved = upsertAlertRule([], first);
    assert.equal(saved.rules.length, 1);
    assert.equal(saved.enabled, true);
    const both = upsertAlertRule(saved.rules, second);
    const paused = setAlertRulePaused(both.rules, "a", true);
    assert.equal(paused.rules.find((rule) => rule.id === "a")?.paused, true);
    assert.deepEqual(paused.roles, ["Design"]);
    const removed = deleteAlertRule(paused.rules, "b");
    assert.equal(removed.rules.some((rule) => rule.id === "b"), false);
  });

  it("does not match a role from one rule with a city from another", () => {
    const preferences = upsertAlertRule([first], second);
    const job = sampleJob({ role_category: "Backend", city: "Remote India" });
    assert.equal(jobMatchesPreferences(job, preferences, Date.parse(job.posted_at) + 1000), false);
    const ownCity = sampleJob({ role_category: "Backend", city: "Bengaluru" });
    assert.equal(jobMatchesPreferences(ownCity, preferences, Date.parse(ownCity.posted_at) + 1000), true);
  });

  it("collapses duplicate alert rows and lets a category-only rule match", () => {
    const rows = alertPayload("user", [
      { id: "job-1", reason: "Matches." },
      { id: "job-1", reason: "Matches again." },
      { id: "job-2", reason: "Other." },
    ]);
    assert.equal(rows.length, 2);
    assert.equal(rows[0]?.job_id, "job-1");
    const research = upsertAlertRule([], {
      id: "research",
      name: "Research",
      roles: [],
      experience: [],
      locations: [],
      categories: ["research_internship"],
      paused: false,
    });
    const match = sampleJob({ opportunity_type: "research_internship", role_category: "Not stated", city: "Geneva" });
    assert.equal(jobMatchesPreferences(match, research, Date.parse(match.posted_at) + 1000), true);
    const paused = setAlertRulePaused(research.rules, "research", true);
    assert.equal(jobMatchesPreferences(match, paused, Date.parse(match.posted_at) + 1000), false);
  });
});

describe("interface state", () => {
  it("labels the alert button from the server result, not before it", () => {
    assert.equal(saveButtonLabel(true, true), "Saving");
    assert.equal(saveButtonLabel(false, true), "Saved");
    assert.equal(saveButtonLabel(false, false), "Save alert rule");
  });

  it("defaults to light and remembers an explicit choice", () => {
    assert.equal(readThemeChoice(null), "light");
    assert.equal(readThemeChoice("nope"), "light");
    assert.equal(readThemeChoice("dark"), "dark");
    assert.equal(resolveTheme("system", true), "dark");
    assert.equal(resolveTheme("system", false), "light");
    assert.equal(resolveTheme("light", true), "light");
  });

  it("persists a collapsed sidebar and keeps its icons in a narrow rail", () => {
    assert.equal(readCollapsed(null), false);
    assert.equal(readCollapsed("collapsed"), true);
    assert.equal(sidebarWidth(false), 240);
    assert.equal(sidebarWidth(true), 68);
    assert.equal(toggleSidebarValue(false), "collapsed");
    assert.equal(toggleSidebarValue(true), "expanded");
  });

  it("keeps the mobile destinations and isolates another user's record", () => {
    assert.deepEqual(NAV_ITEMS.map((item) => item.label), [
      "Overview",
      "Find jobs",
      "Internships",
      "Student opportunities",
      "Startups",
      "Applications",
      "Career coach",
      "Resume Studio",
      "Email tracking",
      "Job alerts",
      "My profile",
      "Settings",
    ]);
    assert.equal(isNavActive("/dashboard", "/dashboard"), true);
    assert.equal(isNavActive("/dashboard/tracker", "/dashboard"), false);
    assert.equal(isNavActive("/dashboard/tracker/1", "/dashboard/tracker"), true);
    assert.equal(ownsRecord("user-a", "user-a"), true);
    assert.equal(ownsRecord("user-a", "user-b"), false);
    assert.equal(ownsRecord(null, "user-a"), false);
  });
});

function sampleJob(patch: Partial<Job>): Job {
  return {
    id: "job",
    external_id: "ext",
    company: "Example",
    title: "Engineer",
    location: "Bengaluru, India",
    apply_url: "https://example.com/jobs/1",
    source_ats: "greenhouse",
    description_snippet: "Stored description",
    posted_at: "2026-12-15T00:00:00.000Z",
    is_stale: false,
    created_at: "2026-12-15T00:00:00.000Z",
    role_category: "Backend",
    experience_band: "1-3 yrs",
    city: "Bengaluru",
    company_type: "Product",
    source_portal: "Greenhouse",
    freshness_status: "New (<24h)",
    opportunity_type: "job",
    country: "India",
    work_arrangement: "onsite",
    remote_eligibility: null,
    eligibility_for_india: null,
    education_level: null,
    published_at: null,
    discovered_at: "2026-12-15T00:00:00.000Z",
    last_verified_at: null,
    application_deadline: null,
    duration_text: null,
    funding_details: null,
    compensation_type: null,
    stipend_min: null,
    stipend_max: null,
    compensation_currency: null,
    listing_status: "open",
    verification_status: "verified_source",
    research_fields: [],
    required_skills: [],
    ...patch,
  };
}


it("production database URLs cannot enter destructive integration fixtures", () => {
  const safe = "postgres://postgres:fixture@127.0.0.1:5432/reminder_queue";
  assert.equal(assertDisposableDatabase(safe, "true").hostname, "127.0.0.1");
  for (const blocked of [
    "postgres://postgres:fixture@db.example.invalid:5432/reminder_queue",
    "postgres://postgres:fixture@localhost:5432/postgres",
    "postgres://postgres:fixture@localhost:5432/reminder_queue?host=db.example.invalid",
    "postgres://postgres:fixture@localhost/reminder_queue"
  ]) assert.throws(() => assertDisposableDatabase(blocked, "true"), /Refusing database integration test/);
  assert.throws(() => assertDisposableDatabase(safe, undefined), /Refusing database integration test/);
  assert.throws(() => requireFixtureContainerId("postgres"), /explicitly selected/);
  assert.equal(requireFixtureContainerId("123456abcdef"), "123456abcdef");
});
