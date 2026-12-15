"use client";

import { useActionState } from "react";
import { setApplicationStatus, type ProfileActionState } from "@/app/dashboard/actions";
import { ApplicationReview } from "@/components/application-review";
import { Button } from "@/components/ui/button";
import { APPLICATION_STATUSES, statusLabel } from "@/lib/application-status";
import { AvailabilityNote } from "@/components/availability-note";
import type { DeskCard } from "@/lib/dashboard-data";
import type { ApplicationStatus } from "@/lib/types/database";

export function KanbanBoard({ cards }: { cards: DeskCard[] }) {
  return (
    <div className="flex gap-3 overflow-x-auto pb-2">
      {APPLICATION_STATUSES.map((status) => {
        const items = cards.filter((card) => card.status === status);
        return (
          <section key={status} className="w-64 shrink-0 rounded-xl bg-surface p-3">
            <header className="flex items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-ink">{statusLabel(status)}</h3>
              <span className="text-[13px] text-muted">{items.length}</span>
            </header>
            <div className="mt-3 flex flex-col gap-2">
              {items.map((card) => (
                <article key={card.id} className="rounded-lg border border-rule bg-card p-3">
                  <h4 className="text-[15px] font-semibold leading-5 text-ink">{card.title}</h4>
                  <p className="mt-1 text-[13px] text-muted">
                    {card.company}
                    {card.city ? ` · ${card.city}` : ""}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2 text-[12px] text-muted">
                    {card.atsScore !== null ? <span>Match {card.atsScore}</span> : null}
                    {card.mailed ? <span>Email linked</span> : null}
                  </div>
                  {card.needsReview ? <ApplicationReview applicationId={card.id} applyUrl={card.applyUrl} /> : null}
                  {card.needsHistoryReview ? <ApplicationReview applicationId={card.id} applyUrl={card.applyUrl} variant="history" /> : null}
                  <AvailabilityNote availability={card.availability} listingStatus={card.listingStatus} status={card.status} />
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
        Status
      </label>
      <select
        id={`stage-${id}`}
        name="status"
        defaultValue={status}
        disabled={pending}
        className="w-full rounded-lg border border-rule bg-card px-2 py-1.5 text-[13px] text-ink"
      >
        {APPLICATION_STATUSES.map((value) => (
          <option key={value} value={value}>
            {statusLabel(value)}
          </option>
        ))}
      </select>
      <Button type="submit" size="sm" variant="outline" className="mt-2 w-full" loading={pending}>Update</Button>
      {state.error ? <p className="mt-1 text-[13px] text-stale">{state.error}</p> : null}
    </form>
  );
}
