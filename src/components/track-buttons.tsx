"use client";

import { useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import { Bookmark, Check, ExternalLink, MoreHorizontal } from "lucide-react";
import {
  confirmApplication,
  removeApplication,
  restoreApplication,
  saveJob,
  setApplicationStatus,
  startApplication,
  type ProfileActionState,
} from "@/app/dashboard/actions";
import { IconButton } from "@/components/icon-button";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { StatusBadge } from "@/components/ui/badge";
import { ACTION_LABELS } from "@/lib/health";
import { APPLICATION_STATUSES, canStartFromListing, safeApplyUrl, statusLabel } from "@/lib/application-status";
import type { ApplicationStatus } from "@/lib/types/database";

const initial: ProfileActionState = {};

export function TrackButtons({
  jobId,
  applicationId = null,
  status,
  applyUrl,
  availability,
  listingStatus,
}: {
  jobId: string;
  applicationId?: string | null;
  status: ApplicationStatus | null;
  applyUrl: string;
  availability?: string | null;
  listingStatus?: string | null;
  actionLabel?: string;
}) {
  const [saved, saveAction, savePending] = useActionState(saveJob, initial);
  const [started, startAction, startPending] = useActionState(startApplication, initial);
  const [confirmed, confirmAction, confirmPending] = useActionState(confirmApplication, initial);
  const [removed, removeAction, removePending] = useActionState(removeApplication, initial);
  const [restored, restoreAction, restorePending] = useActionState(restoreApplication, initial);
  const [statusState, statusAction, statusPending] = useActionState(setApplicationStatus, initial);
  const [ask, setAsk] = useState(false);
  const [menu, setMenu] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ask && !menu) {
      return;
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setAsk(false);
        setMenu(false);
      }
    }
    function onPointer(event: MouseEvent) {
      if (panel.current && !panel.current.contains(event.target as Node)) {
        setAsk(false);
        setMenu(false);
      }
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointer);
    };
  }, [ask, menu]);
  const safeUrl = safeApplyUrl(applyUrl);
  const canStart = canStartFromListing(availability, listingStatus);
  const pending = savePending || startPending || confirmPending;
  const message = confirmed.message ?? started.message ?? saved.message ?? restored.message;
  const error = confirmed.error ?? started.error ?? saved.error ?? removed.error;
  const tracked = Boolean(status) && !removed.saved;

  if (removed.saved && applicationId) {
    return (
      <form action={restoreAction} className="flex items-center gap-2">
        <input type="hidden" name="application_id" value={applicationId} />
        <p className="text-[13px] text-ink" role="status">Removed from tracker.</p>
        <Button type="submit" size="sm" variant="outline" loading={restorePending}>Undo</Button>
      </form>
    );
  }

  return (
    <div ref={panel} className="relative flex flex-wrap items-center gap-1">
      <form
        action={startAction}
        onSubmit={() => {
          if (safeUrl && canStart) window.open(safeUrl, "_blank", "noopener,noreferrer");
        }}
      >
        <input type="hidden" name="job_id" value={jobId} />
        <IconButton type="submit" label={ACTION_LABELS.open} disabled={!safeUrl || !canStart || (pending && !startPending)}>
          <ExternalLink className="size-4" aria-hidden />
        </IconButton>
      </form>
      <IconButton type="button" label={ACTION_LABELS.confirm} aria-expanded={ask} onClick={() => { setAsk((value) => !value); setMenu(false); }}>
        <Check className="size-4" aria-hidden />
      </IconButton>
      {tracked && status !== "saved" ? (
        <IconButton type="button" label={ACTION_LABELS.saved} disabled>
          <Bookmark className="size-4 fill-current" aria-hidden />
        </IconButton>
      ) : tracked && applicationId ? (
        <IconButton type="button" label={ACTION_LABELS.unsave} onClick={() => setConfirmRemove(true)}>
          <Bookmark className="size-4 fill-current" aria-hidden />
        </IconButton>
      ) : (
        <form action={saveAction}>
          <input type="hidden" name="job_id" value={jobId} />
          <IconButton type="submit" label={ACTION_LABELS.save} disabled={pending && !savePending}>
            <Bookmark className={`size-4 ${tracked ? "fill-current" : ""}`} aria-hidden />
          </IconButton>
        </form>
      )}
      <IconButton type="button" label={ACTION_LABELS.more} aria-expanded={menu} aria-haspopup="menu" onClick={() => { setMenu((value) => !value); setAsk(false); }}>
        <MoreHorizontal className="size-4" aria-hidden />
      </IconButton>
      {status ? <StatusBadge status={status} /> : null}
      {ask ? (
        <form action={confirmAction} className="absolute right-0 top-10 z-20 w-56 rounded-lg border border-rule bg-elevated p-3 shadow-sm">
          <input type="hidden" name="job_id" value={jobId} />
          <p className="text-sm text-ink">Did you submit your application?</p>
          <div className="mt-3 flex gap-2">
            <Button type="submit" name="submitted" value="yes" size="sm" loading={confirmPending}>{ACTION_LABELS.submitted}</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setAsk(false)}>{ACTION_LABELS.notYet}</Button>
          </div>
        </form>
      ) : null}
      {menu ? (
        <div role="menu" className="absolute right-0 top-10 z-20 w-64 rounded-lg border border-rule bg-elevated p-3 text-sm shadow-sm">
          {applicationId ? (
            <>
              <form action={statusAction} className="space-y-2">
                <input type="hidden" name="application_id" value={applicationId} />
                <label className="block text-ink">Correct application status
                  <select name="status" defaultValue={status ?? "saved"} className="mt-1 h-8 w-full rounded-lg border border-rule bg-card px-2 text-sm">
                    {APPLICATION_STATUSES.map((item) => <option key={item} value={item}>{statusLabel(item)}</option>)}
                  </select>
                </label>
                <Button type="submit" size="sm" variant="outline" loading={statusPending}>Save status</Button>
              </form>
              <a className="mt-3 block text-primary" href={`/dashboard/tracker#application-${applicationId}`}>View application history</a>
              <a className="mt-2 block text-primary" href={`/dashboard/tracker#application-${applicationId}`}>Add note</a>
              <button type="button" className="mt-3 text-stale" onClick={() => { setMenu(false); setConfirmRemove(true); }}>Remove from tracker</button>
            </>
          ) : (
            <a className="text-primary" href="/dashboard/tracker">Open Applications for history, notes, and removal</a>
          )}
          {statusState.error ? <p className="mt-2 text-stale" role="alert">{statusState.error}</p> : null}
        </div>
      ) : null}
      {message ? <p className="basis-full text-[13px] text-ink" role="status">{message}</p> : null}
      {error ? <p className="basis-full text-[13px] text-stale" role="alert">{error}</p> : null}
      {!safeUrl ? <p className="basis-full text-[13px] text-muted">This role has no verified application link.</p> : !canStart ? <p className="basis-full text-[13px] text-muted">Not accepting new applications.</p> : null}
      <Dialog open={confirmRemove} title="Remove from tracker" onClose={() => setConfirmRemove(false)}>
        <p>The role leaves your list. You can undo it immediately after.</p>
        {applicationId ? (
          <form action={removeAction} className="mt-4 flex gap-2">
            <input type="hidden" name="application_id" value={applicationId} />
            <Button type="submit" variant="destructive" size="sm" loading={removePending}>Remove</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setConfirmRemove(false)}>Cancel</Button>
          </form>
        ) : (
          <p className="mt-3 text-sm text-muted">Save the role before removing it.</p>
        )}
      </Dialog>
    </div>
  );
}
