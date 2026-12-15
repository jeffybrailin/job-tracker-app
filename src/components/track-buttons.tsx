"use client";

import { useActionState } from "react";
import {
  confirmApplication,
  saveJob,
  startApplication,
  type ProfileActionState,
} from "@/app/dashboard/actions";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { safeApplyUrl } from "@/lib/application-status";
import type { ApplicationStatus } from "@/lib/types/database";

const initial: ProfileActionState = {};

export function TrackButtons({
  jobId,
  status,
  applyUrl,
  actionLabel = "Apply",
}: {
  jobId: string;
  status: ApplicationStatus | null;
  applyUrl: string;
  actionLabel?: string;
}) {
  const [saved, saveAction, savePending] = useActionState(saveJob, initial);
  const [started, startAction, startPending] = useActionState(startApplication, initial);
  const [confirmed, confirmAction, confirmPending] = useActionState(confirmApplication, initial);
  const pending = savePending || startPending || confirmPending;
  const safeUrl = safeApplyUrl(applyUrl);
  const showPrompt = Boolean(started.prompt) && !confirmed.message;
  const message = confirmed.message ?? started.message ?? saved.message;
  const error = confirmed.error ?? started.error ?? saved.error;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <form action={saveAction}>
          <input type="hidden" name="job_id" value={jobId} />
          <Button type="submit" variant="outline" size="sm" loading={savePending} disabled={pending && !savePending}>
            Save job
          </Button>
        </form>
        <form
          action={startAction}
          onSubmit={() => {
            if (safeUrl) {
              window.open(safeUrl, "_blank", "noopener,noreferrer");
            }
          }}
        >
          <input type="hidden" name="job_id" value={jobId} />
          <Button type="submit" size="sm" loading={startPending} disabled={!safeUrl || (pending && !startPending)}>
            {actionLabel}
          </Button>
        </form>
        {status ? <StatusBadge status={status} /> : null}
      </div>
      {safeUrl ? null : (
        <p className="text-[13px] text-muted">This role has no verified application link.</p>
      )}
      {showPrompt ? (
        <form action={confirmAction} className="rounded-[10px] bg-surface px-3 py-3">
          <input type="hidden" name="job_id" value={jobId} />
          <p className="text-sm text-ink">Did you submit this application?</p>
          <p className="mt-1 text-[13px] leading-5 text-muted">
            Opening the career site does not mean it was submitted. Grow Track cannot see that page.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="submit" name="submitted" value="yes" size="sm" loading={confirmPending}>
              Yes, I submitted it
            </Button>
            <Button type="submit" name="submitted" value="no" size="sm" variant="outline" disabled={confirmPending}>
              Not yet
            </Button>
          </div>
        </form>
      ) : null}
      {message ? (
        <p className="text-[13px] text-ink" role="status">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="text-[13px] text-stale" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
