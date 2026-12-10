"use client";

import { useState } from "react";

const tabs = [
  { id: "ats", label: "ATS match" },
  { id: "mail", label: "Mail parser" },
  { id: "india", label: "India feed" },
] as const;

type TabId = (typeof tabs)[number]["id"];

export function LandingPreview() {
  const [tab, setTab] = useState<TabId>("ats");

  return (
    <div className="mt-10 border border-rule bg-card">
      <div className="flex border-b border-rule" role="tablist" aria-label="Product preview">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`flex-1 px-3 py-2 font-mono text-[0.65rem] uppercase tracking-[0.14em] ${
              tab === item.id ? "bg-ink text-paper" : "text-muted"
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
          <p className="font-mono text-[0.65rem] uppercase tracking-[0.16em] text-muted">Razorpay · Backend</p>
          <p className="mt-2 font-display text-5xl tracking-tight text-fresh">82</p>
        </div>
        <p className="max-w-40 text-right text-xs leading-5 text-muted">Keyword 78 · Experience 84 · Proof 86</p>
      </div>
      <div className="mt-4 h-px bg-rule" />
      <div className="mt-4 flex flex-wrap gap-2">
        {["typescript", "postgres", "payments"].map((word) => (
          <span key={word} className="border border-fresh px-2 py-0.5 font-mono text-[0.68rem] text-fresh">
            {word}
          </span>
        ))}
        <span className="border border-warn px-2 py-0.5 font-mono text-[0.68rem] text-warn">kafka</span>
      </div>
    </div>
  );
}

function MailPreview() {
  const rows = [
    ["Extractor", "42ms", "Amazon · SDE I"],
    ["Classifier", "61ms", "assessment · 48h"],
    ["Pipeline Sync", "18ms", "Moved to assessment"],
  ];
  return (
    <ol className="divide-y divide-rule border border-rule">
      {rows.map(([agent, latency, summary]) => (
        <li key={agent} className="flex items-baseline justify-between gap-3 px-3 py-2">
          <span className="text-sm text-ink">{agent}</span>
          <span className="font-mono text-[0.68rem] text-muted">
            {latency} · {summary}
          </span>
        </li>
      ))}
    </ol>
  );
}

function IndiaPreview() {
  const rows = [
    ["Freshworks", "Frontend", "Chennai", "Direct", "20h"],
    ["Postman", "API", "Bengaluru", "Greenhouse", "1d"],
    ["Infosys", "Systems", "Hyderabad", "Naukri", "stale"],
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
