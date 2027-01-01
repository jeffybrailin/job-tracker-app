import assert from "node:assert/strict";
import test from "node:test";
import { followedOrgUpdates, openRemindersDue, savedClosingSoon } from "./home-queues.ts";

const now = Date.parse("2026-12-21T00:00:00.000Z");

test("keeps a saved role that closes within two weeks", () => {
  const rows = savedClosingSoon(
    [
      {
        id: "app-1",
        status: "saved",
        job: {
          id: "job-1",
          title: "Designer",
          company: "Figma",
          applicationDeadline: "2026-12-28T00:00:00.000Z",
          availability: "open",
          listingStatus: "open",
        },
      },
    ],
    now,
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.jobId, "job-1");
});

test("leaves a closed listing and a started application out of the closing list", () => {
  const rows = savedClosingSoon(
    [
      {
        id: "app-closed",
        status: "saved",
        job: {
          id: "job-closed",
          title: "Old role",
          company: "Stripe",
          applicationDeadline: "2026-12-25T00:00:00.000Z",
          availability: "closed",
          listingStatus: "closed",
        },
      },
      {
        id: "app-started",
        status: "started",
        job: {
          id: "job-started",
          title: "Engineer",
          company: "Zoho",
          applicationDeadline: "2026-12-25T00:00:00.000Z",
          availability: "open",
          listingStatus: "open",
        },
      },
    ],
    now,
  );
  assert.equal(rows.length, 0);
});

test("shows a followed-organization notice and a newly listed opening", () => {
  const updates = followedOrgUpdates(
    [{ id: "notice-1", summary: "Instacart listed a new role", jobId: "job-9" }],
    [
      {
        id: "job-9",
        title: "Duplicate",
        company: "Instacart",
        discoveredAt: "2026-12-20T00:00:00.000Z",
      },
      {
        id: "job-10",
        title: "Analyst",
        company: "Groww",
        discoveredAt: "2026-12-19T00:00:00.000Z",
      },
    ],
    now,
  );
  assert.equal(updates.length, 2);
  assert.equal(updates[0]?.href, "/dashboard/live-jobs/job-9");
  assert.equal(updates[1]?.title, "Analyst");
});

test("keeps an open reminder that is due inside two weeks", () => {
  const due = openRemindersDue(
    [
      { id: "done", title: "Finished", dueAt: "2026-12-22T00:00:00.000Z", status: "done" },
      { id: "soon", title: "Portfolio review", dueAt: "2026-12-24T00:00:00.000Z", status: "open" },
      { id: "later", title: "Far away", dueAt: "2027-02-01T00:00:00.000Z", status: "open" },
    ],
    now,
  );
  assert.deepEqual(due.map((row) => row.id), ["soon"]);
});
