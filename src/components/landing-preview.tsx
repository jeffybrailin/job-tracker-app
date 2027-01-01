"use client";

import { useState } from "react";

const tabs = [
  { id: "ats", label: "Resume" },
  { id: "mail", label: "Email" },
  { id: "india", label: "Jobs" },
] as const;

type TabId = (typeof tabs)[number]["id"];

export function LandingPreview() {
  const [tab, setTab] = useState<TabId>("ats");

  return (
    <div className="mt-5 overflow-hidden rounded-2xl border border-rule bg-card">
      <p className="px-5 py-3 text-xs font-semibold uppercase tracking-wider text-muted">Product preview · Sample data</p>
      <div className="flex border-b border-rule" role="tablist" aria-label="Product preview">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`h-10 flex-1 px-3 text-sm font-medium ${
              tab === item.id ? "bg-primary-soft text-primary" : "text-muted"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="p-5" role="tabpanel">
        {tab === "ats" ? <AtsPreview /> : null}
        {tab === "mail" ? <MailPreview /> : null}
        {tab === "india" ? <IndiaPreview /> : null}
      </div>
    </div>
  );
}

function AtsPreview() {
  return (
    <div>
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted">Skills comparison</p>
          <p className="mt-2 text-2xl font-semibold text-ink">Estimated match</p>
        </div>
        <p className="max-w-40 text-right text-xs leading-5 text-muted">Keyword 78 · Experience 84 · Proof 86</p>
      </div>
      <div className="mt-4 h-px bg-rule" />
      <div className="mt-4 flex flex-wrap gap-2">
        {["typescript", "postgres", "payments"].map((word) => (
          <span key={word} className="rounded-lg bg-surface px-2 py-0.5 font-mono text-[0.68rem] text-fresh">
            {word}
          </span>
        ))}
        <span className="rounded-lg bg-surface px-2 py-0.5 font-mono text-[0.68rem] text-warn">kafka</span>
      </div>
    </div>
  );
}

function MailPreview() {
  const rows = [
    ["Company", "Amazon"],
    ["Stage", "Assessment"],
    ["Result", "Needs your review"],
  ];
  return (
    <ol className="divide-y divide-rule border border-rule">
      {rows.map(([agent, summary]) => (
        <li key={agent} className="flex items-baseline justify-between gap-3 px-3 py-2">
          <span className="text-sm text-ink">{agent}</span>
          <span className="text-xs text-muted">{summary}</span>
        </li>
      ))}
    </ol>
  );
}

function IndiaPreview() {
  const rows = [
    ["Freshworks", "Frontend", "Chennai", "Career page", "20h"],
    ["Postman", "API", "Bengaluru", "Greenhouse", "1d"],
    ["Razorpay", "Backend", "Bengaluru", "Greenhouse", "2d"],
  ];
  return (
    <ul className="divide-y divide-rule border border-rule">
      {rows.map(([company, role, city, source, age]) => (
        <li key={company} className="flex items-baseline justify-between gap-3 px-3 py-2 text-sm">
          <span>
            {company} <span className="text-muted">· {role}</span>
          </span>
          <span className="font-mono text-[0.68rem] text-muted">
            {city} · {source} · {age}
          </span>
        </li>
      ))}
    </ul>
  );
}
