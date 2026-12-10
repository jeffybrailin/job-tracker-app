"use client";

import { useActionState } from "react";
import { setApplicationStatus, type ProfileActionState } from "@/app/dashboard/actions";
import type { DeskCard } from "@/lib/dashboard-data";
import type { ApplicationStatus } from "@/lib/types/database";

const COLUMNS: { status: ApplicationStatus; label: string }[] = [
  { status: "saved", label: "Saved" },
  { status: "applied", label: "Applied" },
  { status: "assessment", label: "Assessment" },
  { status: "interview", label: "Interview" },
  { status: "offer", label: "Offer" },
  { status: "rejected", label: "Rejected" },
];

export function KanbanBoard({ cards }: { cards: DeskCard[] }) {
  return (
    <div className="grid gap-px border border-rule bg-rule md:grid-cols-3 xl:grid-cols-6">
      {COLUMNS.map((column) => {
        const items = cards.filter((card) => card.status === column.status);
        return (
          <section key={column.status} className="min-h-48 bg-paper p-3">
            <header className="flex items-baseline justify-between">
              <h2 className="font-mono text-[0.65rem] uppercase tracking-[0.14em] text-muted">{column.label}</h2>
              <span className="font-mono text-xs text-ink">{items.length}</span>
            </header>
            <div className="mt-3 flex flex-col gap-2">
              {items.map((card) => (
                <article key={card.id} className="border border-rule bg-card p-3">
                  <h3 className="font-display text-lg leading-tight tracking-tight">{card.title}</h3>
                  <p className="mt-1 text-xs text-muted">
                    {card.company}
                    {card.city ? ` · ${card.city}` : ""}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {card.atsScore !== null ? (
                      <span className="border border-fresh px-1.5 py-0.5 font-mono text-[0.65rem] text-fresh">
                        ATS {card.atsScore}
                      </span>
                    ) : null}
                    {card.mailed ? (
                      <span className="border border-ink px-1.5 py-0.5 font-mono text-[0.65rem]">Mail sync</span>
                    ) : null}
                  </div>
                  <StageSelect id={card.id} status={card.status} />
                </article>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function StageSelect({ id, status }: { id: string; status: ApplicationStatus }) {
  const [state, action, pending] = useActionState(setApplicationStatus, {} as ProfileActionState);
  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="application_id" value={id} />
      <label className="sr-only" htmlFor={`stage-${id}`}>
        Stage
      </label>
      <select
        id={`stage-${id}`}
        name="status"
        defaultValue={status}
        disabled={pending}
        onChange={(event) => event.currentTarget.form?.requestSubmit()}
        className="w-full border border-rule bg-card px-2 py-1 font-mono text-[0.68rem] text-ink"
      >
        {COLUMNS.map((column) => (
          <option key={column.status} value={column.status}>
            {column.label}
          </option>
        ))}
      </select>
      {state.error ? <p className="mt-1 text-xs text-stale">{state.error}</p> : null}
    </form>
  );
}
