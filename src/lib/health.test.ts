import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ACTION_LABELS,
  classifyOpportunityHealth,
  discoveryWindowKind,
  explainMatch,
  freshnessWindow,
  publicationSince,
  healthSummary,
  referralDraft,
  sourceProvenance,
} from "./health.ts";

const now = Date.parse("2026-12-15T00:00:00.000Z");

function check(patch: Partial<Parameters<typeof classifyOpportunityHealth>[0]> = {}) {
  return classifyOpportunityHealth({
    httpStatus: 200,
    timedOut: false,
    networkError: false,
    captcha: false,
    redirect: "none",
    bodyText: "",
    providerActive: null,
    deadline: null,
    now,
    previousAvailability: "open",
    ...patch,
  });
}

describe("opportunity health", () => {
  it("keeps an active page open when the provider still lists it", () => {
    const result = check({ providerActive: true, bodyText: "Apply for this job" });
    assert.equal(result.availability, "open");
    assert.equal(result.linkHealth, "working");
    assert.equal(result.hideFromActiveFeed, false);
  });

  it("marks an explicit closed message as closed", () => {
    const result = check({ bodyText: "This position is closed." });
    assert.equal(result.availability, "closed");
    assert.equal(result.linkHealth, "working");
    assert.equal(result.confidence, "high");
    assert.equal(result.hideFromActiveFeed, true);
  });

  it("does not treat a closed phrase as final when the provider still lists the job", () => {
    const result = check({ providerActive: true, bodyText: "This position is closed." });
    assert.equal(result.availability, "requires_manual");
    assert.equal(result.hideFromActiveFeed, false);
  });

  it("records a same-site redirect without calling the vacancy closed", () => {
    const result = check({ redirect: "same_site", providerActive: true, httpStatus: 200 });
    assert.equal(result.linkHealth, "redirected");
    assert.equal(result.availability, "open");
  });

  it("keeps a provider listing open when the public page is unusable", () => {
    const missingPage = check({ providerActive: true, httpStatus: 404, bodyText: "This position is closed." });
    assert.equal(missingPage.availability, "open");
    assert.equal(missingPage.linkHealth, "broken");
    assert.equal(missingPage.confidence, "high");
    assert.equal(missingPage.hideFromActiveFeed, false);
    const blocked = check({ providerActive: true, httpStatus: null, timedOut: true });
    assert.equal(blocked.availability, "open");
    assert.equal(blocked.linkHealth, "timed_out");
    assert.equal(check({ providerActive: false, httpStatus: 404 }).availability, "requires_manual");
  });

  it("does not close a vacancy on HTTP 404, 403, 500, timeout, or captcha", () => {
    for (const sample of [
      check({ httpStatus: 404 }),
      check({ httpStatus: 403 }),
      check({ httpStatus: 500 }),
      check({ httpStatus: null, timedOut: true }),
      check({ captcha: true, bodyText: "verify you are human" }),
    ]) {
      assert.notEqual(sample.availability, "closed");
      assert.notEqual(sample.availability, "expired");
      assert.equal(sample.hideFromActiveFeed, false);
    }
    assert.equal(check({ httpStatus: 404 }).linkHealth, "broken");
    assert.equal(check({ httpStatus: 403 }).linkHealth, "access_restricted");
    assert.equal(check({ httpStatus: null, timedOut: true }).linkHealth, "timed_out");
    assert.equal(check({ httpStatus: null, timedOut: true }).evidence.includes("not confirmed"), true);
  });

  it("does not expire a past deadline when the page still says applications are open", () => {
    const result = check({
      deadline: "2026-07-09",
      bodyText: "Applications currently open.",
    });
    assert.equal(result.availability, "requires_manual");
    assert.equal(result.hideFromActiveFeed, false);
  });

  it("expires a passed deadline only when the page does not keep the call open", () => {
    const result = check({ deadline: "2026-07-09", bodyText: "Program description without an open statement." });
    assert.equal(result.availability, "expired");
    assert.equal(result.hideFromActiveFeed, true);
  });

  it("flags a suspicious redirect instead of reading it as the vacancy", () => {
    const result = check({ redirect: "suspicious", bodyText: "This position is closed." });
    assert.equal(result.linkHealth, "suspicious_redirect");
    assert.equal(result.availability, "requires_manual");
  });

  it("does not describe a skill overlap as a hiring probability", () => {
    const match = explainMatch({
      profileSkills: ["Python"],
      degree: "undergraduate",
      preferredCountries: ["Switzerland"],
      interests: ["Physics"],
      title: "Summer student",
      description: "Students study physics. Python and Rust required.",
      requiredSkills: ["Python", "Rust", "python"],
      researchFields: ["Physics"],
      educationLevel: "undergraduate",
      country: "Switzerland",
    });
    assert.equal(match.percent, 50);
    assert.deepEqual(match.missingSkills, ["Rust"]);
    assert.equal(match.notes.some((note) => note.includes("not a probability")), true);
  });

  it("does not suggest a score when there is no profile evidence", () => {
    const input = {profileSkills: [] as string[], degree: "", preferredCountries: [], interests: [],
      title: "Developer", description: "C, Rust and R required", requiredSkills: ["C", "Rust", "R"],
      researchFields: [], educationLevel: null, country: null};
    assert.equal(explainMatch(input).percent, null);
    assert.equal(explainMatch({...input, profileSkills: ["C", "R"]}).percent, 67);
  });

  it("separates source date windows from an explicit older search", () => {
    assert.equal(freshnessWindow("today", now).stale, "hide");
    assert.equal(freshnessWindow("3d", now).stale, "hide");
    assert.equal(freshnessWindow("older", now).stale, "only");
    assert.equal(freshnessWindow("any", now).stale, "include");
    assert.equal(publicationSince("active", now), null);
    assert.equal(publicationSince("today", Date.parse("2026-12-27T15:04:00.000Z")), "2026-12-26T18:30:00.000Z");
    assert.equal(publicationSince("today", Date.parse("2027-01-01T18:29:59Z")), "2026-12-31T18:30:00.000Z");
    assert.equal(publicationSince("today", Date.parse("2027-01-01T18:30:00Z")), "2027-01-01T18:30:00.000Z");
    assert.equal(publicationSince("24h", Date.parse("2026-12-27T15:04:00.000Z")), "2026-12-26T15:04:00.000Z");
    assert.equal(discoveryWindowKind("discovered"), "today");
    assert.equal(discoveryWindowKind("discovered7d"), "7d");
    assert.equal(discoveryWindowKind("today"), null);
    assert.equal(publicationSince(discoveryWindowKind("discovered") || "active", Date.parse("2027-01-02T02:22:00Z")), "2027-01-01T18:30:00.000Z");
    assert.equal(sourceProvenance({ sourceAts: "greenhouse", verificationStatus: "verified_source", organizationType: "employer" }), "Authorized job provider");
    assert.equal(sourceProvenance({ sourceAts: "official_page", verificationStatus: "verified_source", organizationType: "university" }), "Official university announcement");
    const summary = healthSummary({
      availability: "open",
      linkHealth: "working",
      checkedAt: new Date(now - 2 * 60 * 60 * 1000).toISOString(),
      evidence: "Checked against the official provider listing, which still includes this posting.",
      deadline: null,
      now,
    });
    assert.equal(summary?.label, "Verified open");
    const removed = healthSummary({
      availability: "requires_manual",
      linkHealth: "working",
      checkedAt: new Date(now).toISOString(),
      evidence: "The source no longer lists this posting.",
      deadline: null,
      now,
      listingStatus: "removed",
    });
    assert.equal(removed?.label, "Removed");
    const review = healthSummary({
      availability: "requires_manual",
      linkHealth: "requires_verification",
      checkedAt: new Date(now).toISOString(),
      evidence: "The official list was complete and did not include this posting.",
      deadline: null,
      now,
    });
    assert.equal(review?.label, "Needs review");
    assert.equal(ACTION_LABELS.confirm, "Confirm submission");
    assert.equal(ACTION_LABELS.notYet, "Not yet");
    const draft = referralDraft({ title: "Summer student", company: "Example Lab", skills: ["Python", "Rust", "Go", "SQL"] });
    assert.equal(draft.includes("Example Lab"), true);
    assert.equal(draft.includes("Python, Rust, Go"), true);
    assert.equal(draft.includes("SQL"), false);
    assert.equal(draft.includes("@"), false);
    assert.equal(draft.includes("A referral is not expected."), true);
  });
});
