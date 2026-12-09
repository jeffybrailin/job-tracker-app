"use client";

import { useActionState } from "react";
import { trackJob, type ProfileActionState } from "@/app/dashboard/actions";
import type { ApplicationStatus } from "@/lib/types/database";

const initial: ProfileActionState = {};

export function TrackButtons({
  jobId,
  status,
}: {
  jobId: string;
  status: ApplicationStatus | null;
}) {
  const [state, action, pending] = useActionState(trackJob, initial);
  const label = state.message ?? (status ? `In pipeline · ${status}` : null);

  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="job_id" value={jobId} />
      <button
        type="submit"
        name="status"
        value="saved"
        disabled={pending}
        className="bg-ink px-3 py-1.5 text-xs text-paper disabled:opacity-60"
      >
        {pending ? "Saving…" : "Track"}
      </button>
      <button
        type="submit"
        name="status"
        value="applied"
        disabled={pending}
        className="border border-rule px-3 py-1.5 text-xs text-ink hover:border-ink disabled:opacity-60"
      >
        Applied
      </button>
      {label ? (
        <span className="text-xs text-ink" role="status">
          {label}
        </span>
      ) : null}
      {state.error ? (
        <span className="text-xs text-accent" role="alert">
          {state.error}
        </span>
      ) : null}
    </form>
  );
}
