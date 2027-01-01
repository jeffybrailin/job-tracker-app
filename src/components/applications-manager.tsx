"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useActionState } from "react";
import {
  addManualApplication,
  saveApplicationNotes,
  setApplicationStatus,
  type ProfileActionState,
} from "@/app/dashboard/actions";
import { ApplicationReview } from "@/components/application-review";
import { AvailabilityNote } from "@/components/availability-note";
import { KanbanBoard } from "@/components/kanban-board";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { StatusBadge } from "@/components/ui/badge";
import { APPLICATION_STATUSES, SOURCE_LABEL, safeApplyUrl, statusLabel } from "@/lib/application-status";
import { closureAlert, followUpSuggestion, interviewConversion, outcomeCounts } from "@/lib/career-platform";
import type { DeskCard } from "@/lib/dashboard-data";
import type { ApplicationStatus } from "@/lib/types/database";

const initial: ProfileActionState = {};

export type ManagedApplication = {
  id: string;
  status: ApplicationStatus;
  company: string;
  title: string;
  city: string;
  applyUrl: string | null;
  documents: string[];
  notes: string;
  updated: string;
  needsReview: boolean;
  needsHistoryReview: boolean;
  availability: string | null;
  listingStatus: string | null;
  deadline: string | null;
  history: { id: string; previous: string | null; next: string; source: string; at: string }[];
};

export function ApplicationsManager({ rows, now }: { rows: ManagedApplication[]; now: number }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<ApplicationStatus | "all">("all");
  const [sort, setSort] = useState<"updated" | "company" | "status">("updated");
  const [view, setView] = useState<"list" | "board">("list");
  const [adding, setAdding] = useState(false);
  const [added, addAction, addPending] = useActionState(addManualApplication, initial);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = rows.filter((row) => {
      if (status !== "all" && row.status !== status) {
        return false;
      }
      if (!needle) {
        return true;
      }
      return `${row.title} ${row.company} ${row.city} ${row.notes}`.toLowerCase().includes(needle);
    });
    return filtered.sort((a, b) => {
      if (sort === "company") {
        return a.company.localeCompare(b.company);
      }
      if (sort === "status") {
        return APPLICATION_STATUSES.indexOf(a.status) - APPLICATION_STATUSES.indexOf(b.status);
      }
      return b.updated.localeCompare(a.updated);
    });
  }, [query, rows, sort, status]);

  const cards: DeskCard[] = visible.map((row) => ({
    id: row.id,
    status: row.status,
    company: row.company,
    title: row.title,
    city: row.city,
    applyUrl: row.applyUrl,
    jobId: null,
    mailed: false,
    atsScore: null,
    needsReview: row.needsReview,
    needsHistoryReview: row.needsHistoryReview,
    availability: row.availability,
    listingStatus: row.listingStatus,
  }));

  const counts = outcomeCounts(rows.map((row) => row.status));
  const conversion = interviewConversion(rows.map((row) => row.status));
  return (
    <div className="mt-6">
      <p className="mb-3 text-sm text-muted">
        {conversion
          ? `Interview conversion is ${conversion.percent}% (${conversion.interviews} of ${conversion.considered} applications that reached Applied or later). Saved and started roles are not included.`
          : "Interview conversion is not shown yet. Saved and started roles are not counted as applied."}
        {` Offers ${counts.offer}. Rejections ${counts.rejected}.`}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {APPLICATION_STATUSES.map((item) => (
          <span key={item} className="rounded-full bg-surface px-2.5 py-1 text-xs text-muted">
            {statusLabel(item)} {rows.filter((row) => row.status === item).length}
          </span>
        ))}
        <Button className="ml-auto" size="sm" onClick={() => setAdding(true)}>Add application</Button>
      </div>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Search applications</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search company or role"
            className="h-10 w-full rounded-[9px] border border-rule bg-card px-3 text-sm"
          />
        </label>
        <select aria-label="Status" value={status} onChange={(event) => setStatus(event.target.value as ApplicationStatus | "all")} className="h-10 rounded-[9px] border border-rule bg-card px-3 text-sm">
          <option value="all">All statuses</option>
          {APPLICATION_STATUSES.map((item) => (
            <option key={item} value={item}>{statusLabel(item)}</option>
          ))}
        </select>
        <select aria-label="Sort" value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} className="h-10 rounded-[9px] border border-rule bg-card px-3 text-sm">
          <option value="updated">Recently updated</option>
          <option value="company">Company</option>
          <option value="status">Status</option>
        </select>
        <div className="flex rounded-[9px] border border-rule bg-card p-0.5">
          <Button type="button" size="sm" variant={view === "list" ? "secondary" : "ghost"} onClick={() => setView("list")}>List</Button>
          <Button type="button" size="sm" variant={view === "board" ? "secondary" : "ghost"} onClick={() => setView("board")}>Board</Button>
        </div>
      </div>
      {view === "board" ? (
        <div className="mt-4">
          <KanbanBoard cards={cards} />
        </div>
      ) : visible.length === 0 ? (
        <p className="mt-4 rounded-[10px] border border-rule bg-card px-4 py-8 text-sm text-muted">
          {rows.length === 0 ? <>Your tracker is empty. <Link href="/dashboard/live-jobs" className="font-semibold text-primary hover:underline">Find a job to save</Link></> : "No applications match this search."}
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-rule rounded-[10px] border border-rule bg-card">
          {visible.map((row) => (
            <ApplicationRow key={row.id} row={row} now={now} />
          ))}
        </ul>
      )}
      <Dialog open={adding} title="Add application" onClose={() => setAdding(false)}>
        {added.saved ? <p role="status" className="text-ink">{added.message}</p> : (
          <form action={addAction} className="space-y-3 text-ink">
            <label className="block">Company
              <input name="company" required className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-card px-3 text-sm" />
            </label>
            <label className="block">Role
              <input name="title" required className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-card px-3 text-sm" />
            </label>
            <label className="block">Listing link
              <input name="url" placeholder="https://" className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-card px-3 text-sm" />
            </label>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button type="submit" loading={addPending}>Add application</Button>
              <Button type="button" variant="outline" onClick={() => setAdding(false)}>Cancel</Button>
            </div>
            {added.error ? <p role="alert" className="text-stale">{added.error}</p> : null}
          </form>
        )}
      </Dialog>
    </div>
  );
}

function ApplicationRow({ row, now }: { row: ManagedApplication; now: number }) {
  const [open, setOpen] = useState(false);
  const [statusState, statusAction, statusPending] = useActionState(setApplicationStatus, initial);
  const [noteState, noteAction, notePending] = useActionState(saveApplicationNotes, initial);
  const link = safeApplyUrl(row.applyUrl);
  const closed = closureAlert(row.status, row.availability, row.listingStatus);
  const suggestion = followUpSuggestion({ status: row.status, updatedAt: row.updated, now, availability: row.availability, listingStatus: row.listingStatus });
  return (
    <li id={`application-${row.id}`} className="px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold leading-5">{row.title}</h2>
          <p className="mt-1 text-[13px] text-muted">{row.company}{row.city ? ` · ${row.city}` : ""}</p>
        </div>
        <StatusBadge status={row.status} />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen((value) => !value)}>{open ? "Hide details" : "View details"}</Button>
        {link ? <a href={link} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center rounded-[9px] px-3 text-sm font-medium text-primary">Open listing</a> : null}
      </div>
      <AvailabilityNote availability={row.availability} listingStatus={row.listingStatus} status={row.status} />
      {closed ? <p className="mt-1 text-[13px] text-stale">{closed}</p> : null}
      <p className="mt-1 text-[13px] text-muted">{suggestion}</p>
      {row.deadline ? <p className="mt-1 font-mono text-[12px] text-muted">Deadline {row.deadline.slice(0, 10)}</p> : null}
      {row.needsReview ? <ApplicationReview applicationId={row.id} applyUrl={row.applyUrl} /> : null}
      {row.needsHistoryReview ? <ApplicationReview applicationId={row.id} applyUrl={row.applyUrl} variant="history" /> : null}
      {open ? (
        <div className="mt-3 space-y-4 border-t border-rule pt-3">
          <form action={statusAction} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="application_id" value={row.id} />
            <label className="text-sm">Status
              <select name="status" defaultValue={row.status} className="ml-2 h-8 rounded-[9px] border border-rule bg-card px-2 text-sm">
                {APPLICATION_STATUSES.map((item) => <option key={item} value={item}>{statusLabel(item)}</option>)}
              </select>
            </label>
            <Button type="submit" size="sm" variant="outline" loading={statusPending}>Update status</Button>
            {statusState.error ? <p className="text-[13px] text-stale" role="alert">{statusState.error}</p> : null}
            {statusState.saved ? <p className="text-[13px] text-ink" role="status">{statusState.message}</p> : null}
          </form>
          <div>
            <h3 className="text-sm font-semibold">Document checklist</h3>
            <p className="mt-1 text-[13px] text-muted">Uploading a file in Grow Track does not submit it to the institution.</p>
            {row.documents.length === 0 ? (
              <p className="mt-1 text-[13px] text-muted">The stored listing does not say which documents are required. Treat every document as unknown until you read the official page.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-[13px] text-muted">
                {row.documents.map((item) => <li key={item}>{item} — required on the source. Not marked submitted.</li>)}
              </ul>
            )}
          </div>
          <form action={noteAction}>
            <input type="hidden" name="application_id" value={row.id} />
            <label className="block text-sm">Notes
              <textarea name="notes" defaultValue={row.notes} rows={3} className="mt-1 w-full rounded-[9px] border border-rule bg-card px-3 py-2 text-sm" />
            </label>
            <Button type="submit" size="sm" variant="outline" className="mt-2" loading={notePending}>Save notes</Button>
            {noteState.error ? <p className="mt-2 text-[13px] text-stale" role="alert">{noteState.error}</p> : null}
            {noteState.saved ? <p className="mt-2 text-[13px]" role="status">{noteState.message}</p> : null}
          </form>
          <div>
            <h3 className="text-sm font-semibold">Status history</h3>
            {row.history.length === 0 ? <p className="mt-1 text-[13px] text-muted">No status history yet.</p> : (
              <ul className="mt-2 space-y-1 text-[13px] text-muted">
                {row.history.map((event) => (
                  <li key={event.id}>
                    {event.previous ? `${statusLabel(event.previous)} to ` : ""}{statusLabel(event.next)} · {SOURCE_LABEL[event.source] ?? event.source} · {event.at.slice(0, 16).replace("T", " ")}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </li>
  );
}
