import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { jobRequirements, assessCompatibility, compareVersions, recommendResume } from "./compatibility.ts";
import { compareTargets, interviewPrompts, listedCompanies, normalizeTarget, rememberExternalJob, skillRoadmap } from "../career/intelligence.ts";
import { sanitizeDocumentText } from "../resume/plain-text.ts";
import { extractResumeLocally } from "../resume/local.ts";
import { emptyResume } from "../records.ts";
import type { ParsedResume } from "../types/database.ts";

const jd = [
  "Backend engineer",
  "Required skills: Python, SQL, Java",
  "Preferred: Docker",
  "Bachelor degree required.",
  "Deadline: 2027-04-15",
].join("\n");

function resume(patch: Partial<ParsedResume> = {}): ParsedResume {
  return { ...emptyResume(), ...patch };
}

describe("compatibility", () => {
  it("matches exact skills, keeps synonyms partial, and ignores repeats", () => {
    const once = assessCompatibility(jd, resume({ skills: ["Python", "JS"], experience: [{ role: "Engineer", company: "Lab", duration: "", highlights: ["Used Python"] }] }));
    const stuffed = assessCompatibility(jd, resume({
      skills: ["Python", "Python", "Python", "Python"],
      experience: [{ role: "Engineer", company: "Lab", duration: "", highlights: ["Used Python"] }],
    }));
    assert.equal(once.overall, stuffed.overall);
    assert.ok(once.matched.includes("python"));
    assert.ok(once.missing.includes("java"));
    assert.equal(once.requirements.find((item) => item.term === "javascript"), undefined);
    const alias = assessCompatibility("Required skills: JavaScript", resume({ skills: ["JS"] }));
    assert.equal(alias.requirements[0]?.match, "partial");
    assert.ok(alias.suggestions.some((item) => /do not add a different skill/i.test(item.limit)));
  });

  it("does not treat Java as JavaScript and does not invent a missing skill", () => {
    const report = assessCompatibility("Required skills: Java, JavaScript", resume({ skills: ["JavaScript"] }));
    assert.equal(report.requirements.find((item) => item.term === "java")?.match, "missing");
    assert.equal(report.requirements.find((item) => item.term === "javascript")?.match, "exact");
    const suggestion = report.suggestions.find((item) => /\bjava\b/i.test(item.action) && !/javascript/i.test(item.action));
    assert.ok(suggestion);
    assert.match(suggestion.limit, /does not state it|Do not insert/i);
    assert.equal(assessCompatibility("Required skills: Python", emptyResume()).overall, 0);
  });

  it("states education only when the description asks, and reads an explicit deadline", () => {
    const report = assessCompatibility(jd, resume({ skills: ["Python"], education: [{ degree: "Bachelor of Engineering", institution: "College", year: "" }] }));
    assert.equal(report.categories.find((item) => item.id === "education")?.score, 100);
    const silent = assessCompatibility("Required skills: Python", resume({ skills: ["Python"] }));
    assert.equal(silent.categories.find((item) => item.id === "education")?.score, null);
    const normalized = normalizeTarget({
      source: "external",
      company: "Other Labs",
      title: "Backend engineer",
      description: jd,
      applyUrl: "https://jobs.example.com/1",
    });
    assert.ok("target" in normalized);
    if ("target" in normalized) assert.equal(normalized.target.deadline, "2027-04-15");
    assert.ok("error" in normalizeTarget({ source: "external", company: "Other Labs", title: "Role", description: jd, applyUrl: "http://jobs.example.com/1" }));
  });

  it("compares resumes and jobs without marking a tie as a winner", () => {
    const left = resume({ skills: ["Python", "SQL"] });
    const right = resume({ skills: ["Python"] });
    assert.deepEqual(compareVersions(right, left).skillsAdded, ["sql"]);
    const versions = [
      { id: "a", label: "General", savedAt: "2027-01-01", resume: right },
      { id: "b", label: "Backend", savedAt: "2027-01-02", resume: left },
    ];
    const pick = recommendResume(versions, "Required skills: Python, SQL");
    assert.equal(pick?.id, "b");
    assert.equal(pick?.tie, false);
    const same = recommendResume(
      versions.map((item) => ({ ...item, resume: left })),
      "Required skills: Python",
    );
    assert.equal(same?.tie, true);
    const rows = compareTargets(left, [
      { id: "1", title: "Backend", company: "A", description: "Required skills: Python, SQL" },
      { id: "2", title: "Mobile", company: "B", description: "Required skills: Kotlin, Swift" },
    ]);
    assert.ok(rows[0].score > rows[1].score);
  });

  it("builds interview prompts and a roadmap only from stated gaps", () => {
    const report = assessCompatibility(jd, resume({ skills: ["Python"] }));
    const prompts = interviewPrompts("Other Labs", "Backend engineer", report);
    assert.ok(prompts.some((item) => item.kind === "technical" && /sql/i.test(item.prompt)));
    assert.ok(prompts.every((item) => /already|resume/i.test(item.prompt)));
    const roadmap = skillRoadmap(report);
    assert.ok(roadmap[0].items.some((item) => item.term === "sql" && item.resource));
    assert.ok(roadmap.every((stage) => stage.items.every((item) => item.note.length > 0)));
  });
});

describe("custom jobs", () => {
  it("keeps an other-company job on the account list and strips control characters", () => {
    assert.deepEqual(listedCompanies(["Beta", "Alpha", "Beta", " "]), ["Alpha", "Beta"]);
    const saved = rememberExternalJob(
      [{ company: "Other Labs", title: "Backend engineer", description: "old" }],
      { company: "Other Labs", title: "Backend engineer", description: "next" },
    );
    assert.equal(saved.length, 1);
    assert.equal(saved[0]?.description, "next");
    assert.equal(sanitizeDocumentText("SQL\u0000 and Python\n\n\n required"), "SQL and Python\n\n required");
    const normalized = normalizeTarget({
      source: "external",
      company: "Other Labs",
      title: "Backend engineer",
      description: jd,
    });
    assert.ok("target" in normalized);
    if ("target" in normalized) assert.equal(normalized.target.source, "external");
  });
});

describe("resume sections", () => {
  it("keeps certifications and one explicit email, and still ignores unlabeled skills", () => {
    const parsed = extractResumeLocally([
      "Phone: +91 90000 00000",
      "Location: Chennai",
      "ada@example.com",
      "Summary",
      "Engineer who writes tests.",
      "Skills: Python",
      "Certifications",
      "AWS Cloud Practitioner",
      "Achievements",
      "College hackathon finalist",
      "Languages",
      "Tamil",
    ].join("\n"));
    assert.deepEqual(parsed.certifications, ["AWS Cloud Practitioner"]);
    assert.deepEqual(parsed.achievements, ["College hackathon finalist"]);
    assert.equal(parsed.contact?.email, "ada@example.com");
    assert.equal(parsed.contact?.location, "Chennai");
    assert.equal(parsed.skills.includes("Tamil"), false);
  });
});

it("separates required and preferred skills in pasted paragraphs", () => {
  const rows = jobRequirements("Required skills: Python, FastAPI, PostgreSQL and REST APIs. Build and test backend services for a forecasting platform. Preferred skills: Redis and Kubernetes.");
  assert.deepEqual(rows.map(r => [r.term, r.priority]), [
    ["python", "required"], ["fastapi", "required"], ["postgresql", "required"],
    ["restapi", "required"], ["redis", "preferred"], ["kubernetes", "preferred"],
  ]);
  assert.equal(rows.at(-1)?.evidence, "Preferred skills: Redis and Kubernetes.");
});

it("keeps dotted names and requirements beyond the evidence preview", () => {
  const rows = jobRequirements("Required: Node.js, Next.js; Preferred: " + "team ".repeat(70) + "Docker.");
  assert.deepEqual(rows.map(r => r.term), ["node.js", "next.js", "docker"]);
  assert.equal(rows.at(-1)?.priority, "preferred");
});
