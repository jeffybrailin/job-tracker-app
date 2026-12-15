import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  confirmRecordedSubmission,
  confirmSubmitted,
  emailStatusTransition,
  portalTransition,
  revertUnconfirmedApplication,
  safeApplyUrl,
  stageChange,
  uniqueCompanyRoleMatch,
} from "./application-status.ts";

describe("portal transition", () => {
  it("starts a new application without marking it applied", () => {
    assert.deepEqual(portalTransition(null), {
      status: "started",
      prompt: true,
      source: "portal_opened",
    });
  });

  it("moves a saved role to started and leaves later statuses alone", () => {
    assert.equal(portalTransition("saved").status, "started");
    assert.equal(portalTransition("started").status, null);
    assert.equal(portalTransition("applied").status, null);
    assert.equal(portalTransition("applied").prompt, false);
    assert.equal(portalTransition("interview").status, null);
  });
});

describe("submission confirmation", () => {
  it("confirms applied only from saved or started", () => {
    assert.equal(confirmSubmitted("started").status, "applied");
    assert.equal(confirmSubmitted("saved").status, "applied");
    assert.equal(confirmSubmitted("applied").status, null);
    assert.equal(confirmSubmitted("interview").status, null);
  });

  it("lets the user correct an applied row that has no evidence", () => {
    assert.equal(confirmRecordedSubmission("applied")?.status, "applied");
    assert.equal(revertUnconfirmedApplication("applied")?.status, "saved");
    assert.equal(revertUnconfirmedApplication("applied")?.clearAppliedAt, true);
    assert.equal(revertUnconfirmedApplication("started"), null);
  });
});

describe("manual stages", () => {
  it("does not write a history event when the stage is unchanged", () => {
    assert.equal(stageChange("applied", "applied").status, null);
  });

  it("clears a submission timestamp when the user moves back before applied", () => {
    assert.equal(stageChange("applied", "saved").clearAppliedAt, true);
    assert.equal(stageChange("applied", "interview").clearAppliedAt, false);
    assert.equal(stageChange("saved", "applied").source, "manual_confirmation");
  });
});

describe("email matching", () => {
  it("does not downgrade or guess a status", () => {
    assert.equal(emailStatusTransition("interview", "applied", 95), null);
    assert.equal(emailStatusTransition("offer", "rejected", 99), null);
    assert.equal(emailStatusTransition("rejected", "offer", 99), null);
    assert.equal(emailStatusTransition("applied", "general_update", 99), null);
    assert.equal(emailStatusTransition("started", "applied", 70), null);
    assert.equal(emailStatusTransition("saved", "rejected", 95), null);
    assert.equal(emailStatusTransition("applied", "interview", 90), "interview");
  });

  it("matches one company and role, never the first row", () => {
    const rows = [
      { id: "1", company: "Figma", title: "Product Designer" },
      { id: "2", company: "Figma", title: "Product Support Specialist" },
      { id: "3", company: "Stripe", title: "Support" },
    ];
    assert.equal(uniqueCompanyRoleMatch(rows, "Figma", "")?.id, undefined);
    assert.equal(
      uniqueCompanyRoleMatch(rows, "Figma", "Product Support Specialist")?.id,
      "2",
    );
    assert.equal(uniqueCompanyRoleMatch(rows, "Stripe", "")?.id, "3");
    assert.equal(uniqueCompanyRoleMatch(rows, "Unknown company", "Support"), null);
  });
});

describe("apply urls", () => {
  it("accepts only https links", () => {
    assert.equal(safeApplyUrl("https://boards.greenhouse.io/figma/jobs/1"), "https://boards.greenhouse.io/figma/jobs/1");
    assert.equal(safeApplyUrl("http://example.com/jobs"), null);
    assert.equal(safeApplyUrl("javascript:alert(1)"), null);
    assert.equal(safeApplyUrl(""), null);
  });
});
