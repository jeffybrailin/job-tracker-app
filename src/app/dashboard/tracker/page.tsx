import { Suspense } from "react";
import { requireUser } from "@/lib/dashboard-data";
import { createClient } from "@/lib/supabase/server";
import type { ApplicationStatus } from "@/lib/types/database";

const STATUSES: ApplicationStatus[] = [
  "saved",
  "applied",
  "assessment",
  "interview",
  "offer",
  "rejected",
];

export default function TrackerPage() {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Opening the pipeline…</p>}>
      <Tracker />
    </Suspense>
  );
}

async function Tracker() {
  const { user } = await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("applications")
    .select(
      "id, status, notes, last_updated, jobs ( title, company, city, apply_url, freshness_status )",
    )
    .eq("user_id", user.id)
    .order("last_updated", { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  const rows = data ?? [];

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      <p className="text-[0.7rem] uppercase tracking-[0.22em] text-muted">Tracker</p>
      <h1 className="mt-3 font-display text-5xl leading-[0.98] tracking-tight">
        The pipeline, in one column.
      </h1>
      <div className="mt-8 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {STATUSES.map((status) => (
          <div key={status} className="border border-rule px-3 py-3">
            <p className="text-[0.65rem] uppercase tracking-[0.14em] text-muted">{status}</p>
            <p className="mt-2 font-display text-3xl">
              {rows.filter((row) => row.status === status).length}
            </p>
          </div>
        ))}
      </div>
      <div className="mt-8 divide-y divide-rule border border-rule">
        {rows.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted">
            Track a role from the India desk and it will land here.
          </p>
        ) : (
          rows.map((row) => {
            const job = firstJob(row.jobs);
            return (
              <article key={row.id} className="flex flex-wrap items-baseline justify-between gap-3 px-4 py-4">
                <div>
                  <h2 className="font-display text-2xl tracking-tight">{job?.title ?? "Role"}</h2>
                  <p className="text-sm text-muted">
                    {job?.company ?? "Company"} · {job?.city ?? "India"}
                  </p>
                </div>
                <p className="border border-rule px-2 py-1 text-xs uppercase tracking-[0.14em]">
                  {row.status}
                </p>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}

function firstJob(
  value:
    | { title: string; company: string; city: string; apply_url: string; freshness_status: string }
    | { title: string; company: string; city: string; apply_url: string; freshness_status: string }[]
    | null,
) {
  if (!value) {
    return null;
  }
  return Array.isArray(value) ? value[0] : value;
}
