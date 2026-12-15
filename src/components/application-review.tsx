"use client";

import { useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import { Bookmark, Check, ExternalLink, MoreHorizontal } from "lucide-react";
import { removeApplication, resolveApplicationReview, restoreApplication, type ProfileActionState } from "@/app/dashboard/actions";
import { IconButton } from "@/components/icon-button";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ACTION_LABELS } from "@/lib/health";
import { safeApplyUrl } from "@/lib/application-status";

const initial: ProfileActionState = {};

export function ApplicationReview({
  applicationId,
  applyUrl = null,
  variant = "applied",
}: {
  applicationId: string;
  applyUrl?: string | null;
  variant?: "applied" | "history";
}) {
  const [state, action, pending] = useActionState(resolveApplicationReview, initial);
  const [removed, removeAction, removePending] = useActionState(removeApplication, initial);
  const [restored, restoreAction, restorePending] = useActionState(restoreApplication, initial);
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
  const history = variant === "history";

  if (restored.saved) {
    return <p className="text-[13px] text-ink" role="status">{restored.message}</p>;
  }
  if (removed.saved) {
    return (
      <form action={restoreAction} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="application_id" value={applicationId} />
        <p className="text-[13px] text-ink" role="status">Removed from tracker.</p>
        <Button type="submit" variant="outline" size="sm" loading={restorePending}>Undo</Button>
      </form>
    );
  }
  if (state.saved) {
    return <p className="text-[13px] text-ink" role="status">{state.message}</p>;
  }

  return (
    <div ref={panel} className="relative mt-2 flex flex-wrap items-center gap-1">
      <p className="sr-only">
        {history
          ? "This bookmark still needs you to say whether the application site was opened."
          : "This applied status has no submission confirmation yet."}
      </p>
      {history ? (
        <form
          action={action}
          onSubmit={() => {
            if (safeUrl) window.open(safeUrl, "_blank", "noopener,noreferrer");
          }}
        >
          <input type="hidden" name="application_id" value={applicationId} />
          <input type="hidden" name="decision" value="opened" />
          <IconButton type="submit" label={ACTION_LABELS.open} disabled={pending}>
            <ExternalLink className="size-4" aria-hidden />
          </IconButton>
        </form>
      ) : safeUrl ? (
        <a href={safeUrl} target="_blank" rel="noreferrer" aria-label={ACTION_LABELS.open} title={ACTION_LABELS.open} className="inline-flex size-8 items-center justify-center rounded-lg text-ink hover:bg-surface">
          <ExternalLink className="size-4" aria-hidden />
        </a>
      ) : null}
      <IconButton type="button" label={ACTION_LABELS.confirm} aria-expanded={ask} onClick={() => { setAsk((value) => !value); setMenu(false); }}>
        <Check className="size-4" aria-hidden />
      </IconButton>
      {history ? (
        <form action={action}>
          <input type="hidden" name="application_id" value={applicationId} />
          <input type="hidden" name="decision" value="keep" />
          <IconButton type="submit" label="Leave as saved" disabled={pending}>
            <Bookmark className="size-4" aria-hidden />
          </IconButton>
        </form>
      ) : null}
      <IconButton type="button" label={ACTION_LABELS.more} aria-expanded={menu} aria-haspopup="menu" onClick={() => { setMenu((value) => !value); setAsk(false); }}>
        <MoreHorizontal className="size-4" aria-hidden />
      </IconButton>
      {ask ? (
        <form action={action} className="absolute left-0 top-10 z-20 w-56 rounded-lg border border-rule bg-elevated p-3 shadow-sm">
          <input type="hidden" name="application_id" value={applicationId} />
          <p className="text-sm text-ink">Did you submit your application?</p>
          <div className="mt-3 flex gap-2">
            <Button type="submit" name="decision" value="submitted" size="sm" loading={pending}>{ACTION_LABELS.submitted}</Button>
            {history ? (
              <Button type="button" size="sm" variant="outline" onClick={() => setAsk(false)}>{ACTION_LABELS.notYet}</Button>
            ) : (
              <Button type="submit" name="decision" value="not_submitted" size="sm" variant="outline" disabled={pending}>{ACTION_LABELS.notYet}</Button>
            )}
          </div>
        </form>
      ) : null}
      {menu ? (
        <div role="menu" className="absolute left-0 top-10 z-20 w-56 rounded-lg border border-rule bg-elevated p-3 text-sm shadow-sm">
          <a className="block text-primary" href={`/dashboard/tracker#application-${applicationId}`}>View application history</a>
          <a className="mt-2 block text-primary" href={`/dashboard/tracker#application-${applicationId}`}>Correct application status</a>
          <a className="mt-2 block text-primary" href={`/dashboard/tracker#application-${applicationId}`}>Add note</a>
          <button type="button" className="mt-3 text-stale" onClick={() => { setMenu(false); setConfirmRemove(true); }}>Remove from tracker</button>
        </div>
      ) : null}
      {state.error ? <p className="basis-full text-[13px] text-stale" role="alert">{state.error}</p> : null}
      <Dialog open={confirmRemove} title="Remove from tracker" onClose={() => setConfirmRemove(false)}>
        <p>The role leaves your list. You can undo it immediately after.</p>
        <form action={removeAction} className="mt-4 flex gap-2">
          <input type="hidden" name="application_id" value={applicationId} />
          <Button type="submit" variant="destructive" size="sm" loading={removePending}>Remove</Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setConfirmRemove(false)}>Cancel</Button>
        </form>
      </Dialog>
    </div>
  );
}
