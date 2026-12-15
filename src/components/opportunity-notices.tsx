import { markNoticeRead } from "@/app/dashboard/actions";
import { createClient } from "@/lib/supabase/server";

const KIND_LABEL: Record<string, string> = {
  listing_closed: "Vacancy closed",
  deadline_passed: "Deadline passed",
  link_broken: "Application link",
  link_changed: "Application link changed",
  saved_updated: "Saved opportunity",
  followed_company_hiring: "Followed organization",
};

export async function OpportunityNotices({ userId }: { userId: string }) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("opportunity_notices")
    .select("id, kind, summary, created_at, read_at, job_id")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) {
    throw new Error(error.message);
  }
  const notices = data ?? [];

  return (
    <section className="mb-8">
      <h2 className="text-lg font-semibold text-ink">Opportunity changes</h2>
      <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
        These stay in the app. Email is not configured, so Grow Track does not send a daily or weekly digest.
      </p>
      {notices.length === 0 ? (
        <p className="mt-3 text-sm text-muted">No verified changes yet. A notice appears only after the health check records a real change on a role you track or an organization you follow.</p>
      ) : (
        <ul className="mt-3 divide-y divide-rule border-y border-rule">
          {notices.map((notice) => (
            <li key={notice.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted">{KIND_LABEL[notice.kind] ?? notice.kind}</p>
                <p className="mt-1 text-sm text-ink">{notice.summary}</p>
                <p className="mt-1 font-mono text-[12px] text-muted">{notice.created_at.slice(0, 16).replace("T", " ")}{notice.read_at ? " · read" : ""}</p>
              </div>
              {notice.read_at ? null : (
                <form action={markNoticeRead}>
                  <input type="hidden" name="notice_id" value={notice.id} />
                  <button type="submit" className="text-sm text-primary">Mark read</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
