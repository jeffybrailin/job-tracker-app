"use client";

import { useState } from "react";
import { useActionState } from "react";
import { removeApplication, resolveApplicationReview, restoreApplication, type ProfileActionState } from "@/app/dashboard/actions";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

const initial: ProfileActionState = {};

export function ApplicationReview({
  applicationId,
  variant = "applied",
}: {
  applicationId: string;
  variant?: "applied" | "history";
}) {
  const [state, action, pending] = useActionState(resolveApplicationReview, initial);
  const [removed, removeAction, removePending] = useActionState(removeApplication, initial);
  const [restored, restoreAction, restorePending] = useActionState(restoreApplication, initial);
  const [confirmRemove, setConfirmRemove] = useState(false);

  if (restored.saved) {
    return <p className="mt-3 text-[13px] text-ink" role="status">{restored.message}</p>;
  }
  if (removed.saved) {
    return (
      <form action={restoreAction} className="mt-3 flex flex-wrap items-center gap-2">
        <input type="hidden" name="application_id" value={applicationId} />
        <p className="text-[13px] text-ink" role="status">Removed from tracker.</p>
        <Button type="submit" variant="outline" size="sm" loading={restorePending}>Undo</Button>
      </form>
    );
  }
  if (state.saved) {
    return <p className="mt-3 text-[13px] text-ink" role="status">{state.message}</p>;
  }

  const history = variant === "history";
  return (
    <div className="mt-3 rounded-lg bg-surface px-3 py-3">
      <p className="text-[13px] leading-5 text-ink">
        {history
          ? "This was bookmarked. An old note is not proof that the application site was opened, so it stays saved until you say what happened."
          : "This is marked Applied, but there is no record that you confirmed the submission."}
      </p>
      <form action={action} className="mt-3 flex flex-wrap gap-2">
        <input type="hidden" name="application_id" value={applicationId} />
        {history ? (
          <Button type="submit" name="decision" value="opened" size="sm" variant="outline" loading={pending}>
            I opened the site
          </Button>
        ) : null}
        <Button type="submit" name="decision" value="submitted" size="sm" loading={pending}>
          I submitted this
        </Button>
        {history ? (
          <Button type="submit" name="decision" value="keep" size="sm" variant="outline" loading={pending}>
            Leave as saved
          </Button>
        ) : (
          <Button type="submit" name="decision" value="not_submitted" size="sm" variant="outline" loading={pending}>
            I didn’t submit this
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmRemove(true)}>
          Remove from tracker
        </Button>
      </form>
      {state.error ? <p className="mt-2 text-[13px] text-stale" role="alert">{state.error}</p> : null}
      <Dialog open={confirmRemove} title="Remove from tracker" onClose={() => setConfirmRemove(false)}>
        <p>The role leaves your list. You can undo it immediately after.</p>
        <form action={removeAction} className="mt-4 flex gap-2">
          <input type="hidden" name="application_id" value={applicationId} />
          <Button type="submit" variant="destructive" size="sm" loading={removePending}>Remove</Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setConfirmRemove(false)}>Cancel</Button>
        </form>
        {removed.error ? <p className="mt-2 text-stale" role="alert">{removed.error}</p> : null}
      </Dialog>
    </div>
  );
}
