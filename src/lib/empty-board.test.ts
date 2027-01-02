import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { explainEmptyResult, type EmptyFilters } from "./empty-board.ts";

const filters: EmptyFilters = {
  q: "",
  city: "india",
  experience: "",
  freshness: "today",
  category: "it",
  country: "",
  provider: "",
  availability: "",
  stipend: "",
  starts: "",
  verified: "",
  arrangement: "",
  direct: "",
  company: "",
  itFamily: "",
  itLevel: "",
  eligibility: "",
  outside: "",
  paid: "",
};

describe("empty job filters", () => {
  it("names the India and published-today filters without changing them", () => {
    const explained = explainEmptyResult(filters);
    assert.equal(explained.reasons.some((reason) => reason.includes("IT jobs")), true);
    assert.equal(explained.reasons.some((reason) => reason.includes("Location is India")), true);
    assert.equal(explained.reasons.some((reason) => reason.includes("Published today")), true);
    assert.equal(explained.alternatives.some((item) => item.patch.freshness === "discovered"), true);
    assert.equal(explained.alternatives.some((item) => item.patch.city === "all"), true);
    assert.equal(explained.alternatives.some((item) => item.label.startsWith("Clear")), false);
  });

  it("says a program year is only a stated source year", () => {
    const explained = explainEmptyResult({ ...filters, freshness: "active", starts: "2027", category: "all", city: "all" });
    assert.equal(explained.reasons.some((reason) => reason.includes("not a graduating-batch guess")), true);
  });
});
