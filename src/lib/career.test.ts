import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emptyStudentProfile, parseStudentProfile, scoreOpportunity, withPreservedProfileFields, type OpportunityFacts } from "./opportunity.ts";
import { addReminder } from "./reminders.ts";

function role(patch: Partial<OpportunityFacts> = {}): OpportunityFacts {
  return {
    title: "Backend engineer",
    company: "Example",
    opportunityType: "job",
    country: "India",
    city: "Bengaluru",
    roleCategory: "Software Engineering",
    experienceBand: "Fresher / 0-1 yr",
    skills: ["Python", "SQL"],
    researchFields: [],
    educationLevel: null,
    eligibleCountries: null,
    eligibilityForIndia: null,
    academicYears: null,
    workArrangement: "remote",
    remoteEligibility: "india",
    fundingDetails: null,
    applicationDeadline: null,
    listingStatus: "open",
    companyType: "employer",
    isStale: false,
    description: "Python services",
    ...patch,
  };
}

describe("personalized scoring", () => {
  const now = Date.parse("2026-12-21T00:00:00Z");

  it("scores stated skills without treating missing experience as a failure", () => {
    const profile = { ...emptyStudentProfile(), skills: ["Python", "SQL"] };
    const score = scoreOpportunity(profile, role(), now);
    assert.equal(score.blocked, false);
    assert.equal(score.excluded, false);
    assert.equal(score.percent, 100);
    assert.match(score.reasons.join(" "), /not a probability of being hired/i);
  });

  it("drops the percentage when a stated eligibility rule conflicts", () => {
    const profile = { ...emptyStudentProfile(), skills: ["Python", "SQL"], nationality: "India" };
    const score = scoreOpportunity(profile, role({ eligibilityForIndia: "stated_restricted" }), now);
    assert.equal(score.blocked, true);
    assert.equal(score.percent, null);
    assert.match(score.reasons.join(" "), /Eligibility conflict/);
  });

  it("leaves a closed listing out of recommendations", () => {
    const profile = { ...emptyStudentProfile(), skills: ["Python"] };
    const score = scoreOpportunity(profile, role({ listingStatus: "closed" }), now);
    assert.equal(score.excluded, true);
    assert.equal(score.percent, null);
  });

  it("does not invent a score when the profile has no comparable details", () => {
    const score = scoreOpportunity(emptyStudentProfile(), role({ skills: [] }), now);
    assert.equal(score.percent, null);
  });

  it("keeps onboarding progress and reminders in the stored profile", () => {
    const parsed = parseStudentProfile({
      skills: ["Python"],
      careerStage: "college",
      lookingFor: ["internships"],
      onboardingStatus: "completed",
      reminders: [{ id: "r1", title: "Submit form", dueAt: "2026-12-30T09:00", timezone: "Asia/Kolkata", kind: "deadline", status: "open" }],
    });
    assert.equal(parsed.onboardingStatus, "completed");
    assert.deepEqual(parsed.lookingFor, ["internships"]);
    assert.equal(parsed.reminders.length, 1);
    const stored = withPreservedProfileFields(
      { skills: ["SQL"], catalogNote: "keep-me", resumeVersions: parsed.resumeVersions },
      { ...parsed, skills: ["Python"] },
    );
    assert.deepEqual(stored.skills, ["Python"]);
    assert.equal(stored.catalogNote, "keep-me");
    assert.equal(stored.onboardingStatus, "completed");
    assert.equal(stored.reminders.length, 1);
  });
});

describe("reminders", () => {
  it("rejects a duplicate open reminder", () => {
    const reminder = {
      id: "a",
      title: "Interview",
      dueAt: "2026-12-30T09:00",
      timezone: "Asia/Kolkata",
      kind: "interview" as const,
      status: "open" as const,
    };
    const first = addReminder([], reminder);
    const second = addReminder(first.reminders, { ...reminder, id: "b" });
    assert.equal(second.error?.length ? true : false, true);
    assert.equal(second.reminders.length, 1);
  });
});
