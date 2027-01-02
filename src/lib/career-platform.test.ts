import { documentMatch, groundedEdit, resumeCopy, targetTerms } from "./ats/tailoring.ts";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { describe, it } from "node:test";
import {
  acceptCopilotRewrite,
  careerAnswer,
  citedStartup,
  closureAlert,
  dedupeStartups,
  followUpSuggestion,
  indiaEligibilityText,
  interviewConversion,
  programmeWindow,
  rememberResume,
  resumeReadability,
  sameTrackedApplication,
  tailoredResumeText,
  weeklyActivity,
} from "./career-platform.ts";
import { docxToText } from "./resume/docx.ts";
import { emptyStudentProfile, scoreOpportunity, type OpportunityFacts } from "./opportunity.ts";
import { emptyResume } from "./records.ts";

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

function zipStore(name: string, data: Buffer) {
  const fileName = Buffer.from(name);
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(fileName.length, 26);
  header.writeUInt32LE(data.length, 18);
  header.writeUInt32LE(data.length, 22);
  return Buffer.concat([header, fileName, data]);
}

describe("career platform", () => {
  const now = Date.parse("2026-12-27T12:00:00Z");

  it("shows the weighted shares behind a match and leaves unstated funding out of the percent", () => {
    const profile = { ...emptyStudentProfile(), skills: ["Python"], graduationYear: "2027", fundingPreference: "stipend" };
    const score = scoreOpportunity(profile, role({ fundingDetails: "monthly stipend" }), now);
    assert.equal(score.blocked, false);
    assert.ok(score.percent !== null && score.percent < 100);
    assert.deepEqual(score.missing, ["SQL"]);
    assert.match(score.calculation.map((line) => `${line.label} ${line.detail}`).join(" "), /Skills .*1 of 2 stated skills/);
    assert.ok(score.calculation.some((line) => line.label === "Experience" && line.weight === 20));
    assert.match(score.reasons.join(" "), /Graduation year 2027/);
    assert.match(score.reasons.join(" "), /was not scored/);
    assert.match(score.reasons.join(" "), /not a probability of being hired/);
  });

  it("keeps an unverified programme uncertain and does not invent India eligibility", () => {
    assert.equal(programmeWindow({ availability: "requires_manual", listingStatus: "open", verificationStatus: "official_page" }), "uncertain");
    assert.equal(programmeWindow({ availability: "open", listingStatus: "open", verificationStatus: "verified_source" }), "open");
    assert.equal(programmeWindow({ availability: "upcoming", listingStatus: "upcoming", verificationStatus: "verified_source" }), "upcoming");
    assert.equal(programmeWindow({ availability: "open", listingStatus: "closed", verificationStatus: "verified_source" }), "closed");
    assert.match(indiaEligibilityText(null), /not stated/);
    assert.match(indiaEligibilityText("stated_restricted"), /not eligible/);
  });

  it("lists a startup only from cited evidence and merges duplicate names", () => {
    assert.equal(citedStartup({ organizationType: "employer", companyType: "Product Company" }), false);
    const rows = dedupeStartups([
      { name: "Linear", organizationType: "startup", companyType: "High-Growth Startup", industry: null, location: "Remote", careersUrl: null, verifiedAt: "2026-12-01", openVacancies: 1, fresher: 0, internships: 1, remote: 1, applyLinks: ["https://jobs.ashbyhq.com/linear/a"] },
      { name: "linear", organizationType: null, companyType: "High-Growth Startup", industry: "Software", location: null, careersUrl: "https://linear.app", verifiedAt: "2026-12-20", openVacancies: 2, fresher: 1, internships: 0, remote: 0, applyLinks: ["https://jobs.ashbyhq.com/linear/b"] },
      { name: "Stripe", organizationType: "employer", companyType: "Product Company", industry: null, location: null, careersUrl: null, verifiedAt: null, openVacancies: 4, fresher: 0, internships: 0, remote: 0, applyLinks: [] },
    ]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.openVacancies, 3);
    assert.equal(rows[0]?.industry, "Software");
    assert.equal(rows[0]?.applyLinks.length, 2);
  });

  it("does not invent interview conversion from saved roles and does not mark applied", () => {
    assert.equal(interviewConversion(["saved", "started"]), null);
    const conversion = interviewConversion(["applied", "interview", "rejected"]);
    assert.equal(conversion?.percent, 33);
    const suggestion = followUpSuggestion({ status: "started", updatedAt: "2026-12-20T00:00:00Z", now, availability: "open", listingStatus: "open" });
    assert.match(suggestion, /does not|only after you submit/i);
    assert.equal(closureAlert("applied", "closed", "open"), "The stored listing is closed, expired, or removed. Your application status was not changed.");
    assert.equal(sameTrackedApplication([{ company: "Zoho", title: "Software engineer" }], "zoho", "Software Engineer"), true);
  });

  it("counts only the current week and explains a recruitment email without changing status", () => {
    const buckets = weeklyActivity(["2026-12-27T01:00:00Z", "2026-12-20T01:00:00Z"], now);
    assert.equal(buckets.reduce((sum, bucket) => sum + bucket.count, 0), 1);
    const email = careerAnswer("explain_email", { email: "Thank you for applying. We have received your application." });
    assert.match(email.paragraphs.join(" "), /does not change an application/);
    const rewrite = acceptCopilotRewrite(["You are eligible and guaranteed selection."], "Python role");
    assert.equal(rewrite, null);
  });

  it("keeps an earlier resume and does not replace its experience in the export", () => {
    const original = { ...emptyResume(), summary: "Original summary", experience: [{ role: "Intern", company: "Lab", duration: "2025", highlights: ["Built a parser"] }] };
    const next = { ...original, summary: "Newer summary" };
    const versions = rememberResume([], { id: "1", label: "First", savedAt: "2026-12-01T00:00:00Z", resume: original });
    const stored = rememberResume(versions, { id: "2", label: "Second", savedAt: "2026-12-02T00:00:00Z", resume: next });
    assert.equal(stored.length, 2);
    assert.equal(stored[1]?.resume.summary, "Original summary");
    assert.equal(rememberResume(stored, stored[0]!).length, 2);
    const text = tailoredResumeText(original, { summary: "Draft only", bullets: [{ before: "Built a parser", after: "Built a parser for lab data" }, { before: "Invented job", after: "Led a team of 20" }] });
    assert.match(text, /Built a parser/);
    assert.match(text, /Draft: Built a parser for lab data/);
    assert.doesNotMatch(text, /Led a team of 20/);
    assert.deepEqual(resumeReadability(emptyResume()), ["No summary or experience section was extracted.", "No skills section was extracted.", "No education section was extracted."]);
  });

  it("reads DOCX text and refuses a file without document XML", () => {
    const xml = "<w:document><w:p><w:r><w:t>Skills</w:t></w:r></w:p><w:p><w:r><w:t>Python and SQL for data tools</w:t></w:r></w:p></w:document>";
    const stored = deflateRawSync(Buffer.from(xml));
    const fileName = Buffer.from("word/document.xml");
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(8, 8);
    header.writeUInt16LE(fileName.length, 26);
    header.writeUInt32LE(stored.length, 18);
    header.writeUInt32LE(xml.length, 22);
    const compressed = Buffer.concat([header, fileName, stored]);
    assert.match(docxToText(compressed), /Python and SQL/);
    assert.throws(() => docxToText(zipStore("other.xml", Buffer.from("not a resume document with enough text"))), /readable document text/);
  });
});

describe("Resume tailoring", () => {
  it("scores actual document terms and evidence without rewarding duplicates", () => {
    const terms = targetTerms("Required skills: Python, SQL, C++ and C#.");
    assert.equal(documentMatch("", terms).score, 0);
    assert.equal(documentMatch("Python SQL C++ C#", terms).score, 75);
    assert.equal(documentMatch("- Python SQL C++ C# Python", terms).score, 100);
    assert.equal(documentMatch("JavaScript", ["java"]).score, 0);
    assert.equal(documentMatch("", []).score, null);
  });
  it("refuses invented tools, changed numbers and stripped qualifications", () => {
    assert.equal(groundedEdit("Used SQL", "Used AWS"), false);
    assert.equal(groundedEdit("Saved 4%", "Saved 40%"), false);
    assert.equal(groundedEdit("Helped build API", "Build API"), false);
    assert.equal(groundedEdit("Built a SQL parser", "Built SQL parser"), true);
  });
  it("prioritizes matching projects without changing the source or adding a missing skill", () => {
    const resume = { ...emptyResume(), skills: ["Rust","Python"], projects: [
      {name:"CLI",tech_stack:["Rust"],description:"Compiled tools"},
      {name:"Web",tech_stack:["Python"],description:"Built APIs"},
    ] };
    const copy = resumeCopy(resume, ["python","aws"], {summary:"", bullets:[]});
    assert.ok(copy.includes("Python, Rust") && copy.indexOf("Web") < copy.indexOf("CLI"));
    assert.doesNotMatch(copy,/aws|draft/i);
    assert.equal(resume.projects[0].name, "CLI");
  });
});
