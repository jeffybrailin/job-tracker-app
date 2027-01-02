import { mailTiming } from "@/lib/mail/rounds";
import { receiptLabel, senderDomain } from "@/lib/mail/recruiting";
import { storedRejection } from "@/lib/mail/schedule-excerpt";
import Link from "next/link";
import { headers } from "next/headers";
import { Suspense } from "react";
import { matchStoredMail, createReminder, reconcileStoredReminders, setReminderEmailPreference, signOut, updateReminder } from "@/app/dashboard/actions";
import { emailScheduleLabel } from "@/lib/reminder-sync";
import { AccountDeletion } from "@/components/account-deletion";
import { GmailConnection } from "@/components/gmail-connection";
import { AppsScriptSettings } from "@/components/apps-script-settings";
import { MailReminders } from "@/components/mail-reminders";
import { ThemeChoiceControl } from "@/components/theme-choice";
import { loadProfile, requireUser } from "@/lib/dashboard-data";
import { PROPOSED_STATUS_LABEL } from "@/lib/mail/recruiting";
import { reminderDeliveryMode } from "@/lib/reminders";
import type { MailStage } from "@/lib/types/database";

export default function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Loading settings…</p>}>
      <Settings searchParams={searchParams} />
    </Suspense>
  );
}

async function Settings({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const notice = Array.isArray(params.notice) ? params.notice[0] : params.notice;
  const { supabase, user } = await requireUser();
  const [profile, mailSetup, headerStore] = await Promise.all([
    loadProfile(user.id), loadMailSetup(supabase, user.id), headers(),
  ]);
  const saved = profile?.student_profile_json;
  const needsSync = saved && (saved.reminderSync.length > 0 ||
    saved.reminders.some(item => item.emailSchedule === "pending" || item.emailSchedule === "cancel_pending"));
  const reconciled = needsSync ? await reconcileStoredReminders() : null;
  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host") ?? "localhost:3000";
  const proto = headerStore.get("x-forwarded-proto") ?? "http";
  const student = reconciled ?? profile?.student_profile_json;
  const reminders = student?.reminders ?? [];
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-6 sm:px-6">
      <h1 className="text-[1.75rem] font-semibold leading-9 text-ink">Settings</h1>
      {notice === "duplicate" ? <p className="text-sm text-warn">An open reminder with the same title and time already exists.</p> : null}
      {notice === "invalid" ? <p role="alert" className="text-sm text-warn">Add a title and a time that exists in the selected timezone.</p> : null}
      {notice === "limit" ? <p role="alert" className="text-sm text-warn">You have 30 reminders. Delete one to add another.</p> : null}
      {notice === "save" ? <p className="text-sm text-warn">The reminder could not be saved.</p> : null}
      {notice === "review" ? <p role="alert" className="text-sm text-warn">That review item could not be linked. The application status was left unchanged.</p> : null}
      {notice === "linked" ? <p className="text-sm text-muted">The recruitment update was linked. The status changes only when the proposed stage is allowed from the current status.</p> : null}
      {notice === "scheduled" ? <p className="text-sm text-muted">The reminder is saved in the app and the email delivery was scheduled. This screen does not confirm that a message was sent.</p> : null}
      {notice === "in-app" ? <p className="text-sm text-muted">The reminder is saved in the app. No email was scheduled.</p> : null}
      {notice === "queue" ? <p role="alert" className="text-sm text-warn">The reminder is saved in the app. Email was not scheduled because the delivery queue could not be confirmed.</p> : null}
      {notice === "queue-cancel" ? <p role="alert" className="text-sm text-warn">The reminder is saved in the app. Email cancellation could not be confirmed.</p> : null}
      {notice === "notifications" ? <p className="text-sm text-muted">Reminder email preference saved. Delivery stays in the app.</p> : null}
      {notice === "notifications-queue" ? <p role="alert" className="text-sm text-warn">The email preference was not saved because the delivery queue could not be confirmed.</p> : null}
      <section>
        <h2 className="text-lg font-semibold">Account</h2>
        <p className="mt-2 text-sm text-muted">{user.email}</p>
        <form action={signOut} className="mt-3">
          <button type="submit" className="h-9 border border-rule px-3 text-sm">Sign out</button>
        </form>
      </section>
      <section>
        <h2 className="text-lg font-semibold">Career preferences</h2>
        <p className="mt-2 text-sm text-muted">
          {student?.onboardingStatus === "completed" ? "Onboarding is saved." : student?.onboardingStatus === "skipped" ? "Onboarding was skipped." : "Onboarding has not been saved."}
        </p>
        <p className="mt-2 text-sm">
          <Link href="/dashboard/onboarding" className="text-primary">Edit onboarding</Link>
          <span className="text-muted"> · </span>
          <Link href="/dashboard/profile" className="text-primary">Edit profile</Link>
        </p>
      </section>
      <section>
        <h2 className="text-lg font-semibold">Appearance</h2>
        <div className="mt-3">
          <ThemeChoiceControl />
        </div>
      </section>
      <section>
        <h2 className="text-lg font-semibold">Notifications</h2>
        <p className="mt-2 text-sm text-muted">
          {reminderDeliveryMode({
            RESEND_API_KEY: process.env.RESEND_API_KEY,
            REMINDER_FROM_EMAIL: process.env.REMINDER_FROM_EMAIL,
          }) === "resend"
            ? "Outgoing reminder email can use the configured Resend sender when a reminder is saved. This screen does not confirm that a message was delivered. The in-app reminder remains either way."
            : "Outgoing reminder email is not configured. Reminders stay in the app. Mailbox synchronization and incoming recruitment tracking are separate."}
        </p>
        <Link href="/dashboard/alerts" className="mt-2 inline-block text-sm text-primary">Job alerts</Link>
        <p className="mt-3 text-sm text-muted">
          {student?.notificationPreferences.unsubscribedAt
            ? `Reminder email unsubscribed ${student.notificationPreferences.unsubscribedAt.slice(0, 10)}. Delivery stays in the app.`
            : "Reminder email is off. Saving a reminder records an in-app delivery and does not send mail."}
        </p>
        {student?.reminderQueue.some((item) => item.status === "failed") ? (
          <p className="mt-2 text-sm text-warn" role="status">
            {student.reminderQueue.filter((item) => item.status === "failed").length} reminder delivery attempt failed. Nothing was sent.
          </p>
        ) : null}
        <form action={setReminderEmailPreference} className="mt-3 flex flex-wrap gap-2">
          <button type="submit" name="intent" value="unsubscribe" className="h-9 border border-rule px-3 text-sm">Unsubscribe reminder email</button>
          <button type="submit" name="intent" value="in-app" className="h-9 border border-rule px-3 text-sm">Keep reminders in the app</button>
        </form>
      </section>
      <section>
        <h2 className="text-lg font-semibold">Connected accounts</h2>
        <div className="mt-3"><GmailConnection configuredHint={Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)} /></div>
        <p className="mt-2 text-sm text-muted">Apps Script background tracking stays below and is independent of Connect Gmail.</p>
      </section>
      <form action={matchStoredMail} className="mt-3 text-sm">
        <button type="submit" className="rounded-lg border border-rule px-4 py-2 font-semibold text-primary">Match previous emails</button>
        <p className="mt-2 text-muted">Sync checks older emails automatically. Only unique, high-confidence matches are linked. Application statuses stay unchanged.</p>
        {notice === "matched" && <p role="status">Emails linked this time: {Number(params.linked) || 0}. Uncertain matches stay in review.</p>}
        {notice === "match-error" && <p role="alert">Matching could not finish. Review the remaining emails below.</p>}
      </form>
      <AppsScriptSettings
        origin={`${proto}://${host}`}
        credentialActive={mailSetup.credentialActive}
        lastSuccess={mailSetup.lastSuccess}
        lastTest={mailSetup.lastTest}
        pending={mailSetup.pending}
        applications={mailSetup.applications}
        storedCount={mailSetup.storedCount}
        reviewCount={mailSetup.reviewCount}
        storageReady={mailSetup.storageReady}
      />
      <section>
        <h2 className="text-lg font-semibold">Privacy</h2>
        <p className="mt-2 text-sm text-muted">Applications, notes, and reminders are stored on your account. Visit the privacy notice for details about Gmail and optional AI processing.</p>
        <Link className="mt-2 inline-block text-sm text-primary" href="/privacy">Privacy notice</Link>
      </section>
      <section>
        <h2 className="text-lg font-semibold">Data</h2>
        <p className="mt-2 text-sm text-muted">Download your account records as a private JSON file. It may contain personal details, so store it safely. The export is bounded.</p>
        <a href="/api/account/export" download className="mt-3 inline-flex h-9 items-center border border-rule px-3 text-sm font-medium text-primary">Download my data</a>
        {process.env.GROW_TRACK_ACCOUNT_DELETION_ENABLED==="true"&&process.env.SUPABASE_SERVICE_ROLE_KEY?<AccountDeletion/>:<p className="mt-3 text-sm text-muted">Self-service deletion is not enabled yet.</p>}
      </section>
      <section>
        <h2 className="text-lg font-semibold">Resume</h2>
        <Link href="/dashboard/ats-studio" className="mt-2 inline-block text-sm text-primary">Resume Studio</Link>
      </section>
      <section id="reminders">
        <h2 className="text-lg font-semibold">Reminders</h2>
        <div className="mt-3"><MailReminders mode="settings" /></div>
        <details className="mt-4 rounded-lg border border-rule bg-card p-3">
          <summary className="cursor-pointer text-sm font-medium text-ink">Add a personal reminder (optional)</summary>
        <form action={createReminder} className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="text-sm sm:col-span-2">Title
            <input name="title" required className="mt-1 h-10 w-full border border-rule bg-paper px-3 text-sm" />
          </label>
          <label className="text-sm">When
            <input name="due_at" type="datetime-local" required className="mt-1 h-10 w-full border border-rule bg-paper px-3 text-sm" />
          </label>
          <label className="text-sm">Timezone
            <select name="timezone" defaultValue="Asia/Kolkata" className="mt-1 h-10 w-full border border-rule bg-paper px-2 text-sm">
              <option value="Asia/Kolkata">Asia/Kolkata</option>
              <option value="UTC">UTC</option>
              <option value="Europe/London">Europe/London</option>
              <option value="America/New_York">America/New_York</option>
            </select>
          </label>
          <label className="text-sm sm:col-span-2">Type
            <select name="kind" className="mt-1 h-10 w-full border border-rule bg-paper px-2 text-sm">
              <option value="deadline">Application deadline</option>
              <option value="interview">Interview</option>
              <option value="assessment">Assessment</option>
              <option value="follow_up">Follow-up</option>
              <option value="document">Document</option>
              <option value="research">Research deadline</option>
            </select>
          </label>
          <button type="submit" className="h-9 bg-primary px-3 text-sm text-on-primary sm:col-span-2 sm:w-fit">Add reminder</button>
        </form>
        </details>
        {reminders.length>0&&<h3 className="mt-4 text-sm font-semibold">Personal reminders</h3>}
        <ul className="mt-4 divide-y divide-rule border border-rule">
          {reminders.length === 0 ? <li className="px-4 py-3 text-sm text-muted">No personal reminders.</li> : null}
          {reminders.map((reminder) => (
            <li key={reminder.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div>
                <p className="text-sm text-ink">{reminder.title}</p>
                <p className="text-[13px] text-muted">{reminder.kind} · {reminder.dueAt.replace("T", " ")} · {reminder.timezone} · {reminder.status} · {emailScheduleLabel(reminder.emailSchedule)}</p>
              </div>
              <div className="flex flex-wrap items-start gap-2">
                <details className="text-sm">
                  <summary className="flex h-9 cursor-pointer items-center border border-rule px-3">Edit</summary>
                  <form action={updateReminder} className="mt-2 grid w-64 max-w-full gap-2">
                    <input type="hidden" name="id" value={reminder.id} />
                    <input type="hidden" name="intent" value="edit" />
                    <input aria-label="Reminder title" name="title" required defaultValue={reminder.title} className="h-10 border border-rule bg-paper px-3 text-sm" />
                    <input aria-label="Reminder time" name="due_at" type="datetime-local" required defaultValue={reminder.dueAt.slice(0, 16)} className="h-10 border border-rule bg-paper px-3 text-sm" />
                    <select aria-label="Reminder timezone" name="timezone" defaultValue={reminder.timezone} className="h-10 border border-rule bg-paper px-2 text-sm">
                      <option value="Asia/Kolkata">Asia/Kolkata</option>
                      <option value="UTC">UTC</option>
                      <option value="Europe/London">Europe/London</option>
                      <option value="America/New_York">America/New_York</option>
                    </select>
                    <select aria-label="Reminder type" name="kind" defaultValue={reminder.kind} className="h-10 border border-rule bg-paper px-2 text-sm">
                      <option value="deadline">Application deadline</option>
                      <option value="interview">Interview</option>
                      <option value="assessment">Assessment</option>
                      <option value="follow_up">Follow-up</option>
                      <option value="document">Document</option>
                      <option value="research">Research deadline</option>
                    </select>
                    <button type="submit" className="h-9 bg-primary px-3 text-sm text-on-primary">Save reminder</button>
                  </form>
                </details>
                <form action={updateReminder}>
                  <input type="hidden" name="id" value={reminder.id} />
                  <input type="hidden" name="intent" value={reminder.status === "done" ? "open" : "done"} />
                  <button type="submit" className="h-9 border border-rule px-3 text-sm">{reminder.status === "done" ? "Reopen" : "Complete"}</button>
                </form>
                <form action={updateReminder}>
                  <input type="hidden" name="id" value={reminder.id} />
                  <input type="hidden" name="intent" value="delete" />
                  <button type="submit" className="h-9 px-3 text-sm text-stale">Delete</button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

async function loadMailSetup(
  supabase: Awaited<ReturnType<typeof requireUser>>["supabase"],
  userId: string,
) {
  const [
    { data: integration, error: integrationError },
    { data: rows, error: pendingError },
    { count: storedCount, error: storedError },
    { count: reviewCount, error: reviewError },
    { data: applicationRows, error: applicationError },
  ] = await Promise.all([
    supabase
      .from("mail_integrations")
      .select("id, status, last_success_at, last_test_at")
      .eq("user_id", userId)
      .in("status", ["active", "paused"])
      .maybeSingle(),
    supabase
      .from("email_events")
      .select("id, subject, sender, raw_snippet, detected_company, detected_role, classified_stage, deadline_at, agent_trace_json, created_at")
      .eq("user_id", userId)
      .is("application_id", null)
      .not("external_message_id", "is", null)
      .order("agent_trace_json->>received_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("email_events")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .not("external_message_id", "is", null),
    supabase
      .from("email_events")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .is("application_id", null)
      .not("external_message_id", "is", null),
    supabase
      .from("applications")
      .select("id, status, manual_company, manual_title, jobs(company, title)")
      .eq("user_id", userId)
      .is("removed_at", null)
      .order("last_updated", { ascending: false })
      .limit(40),
  ]);
  const pending = (rows ?? []).flatMap((row) => {
    const trace = row.agent_trace_json;
    const category = storedRejection(row) ? "rejection" : trace && typeof trace === "object" && "category" in trace ? String(trace.category ?? "review") : "review";
    const source = trace && typeof trace === "object" && "source" in trace ? trace.source : null;
    if (source !== "apps_script" && source !== "gmail_oauth") return [];
    const stage = storedRejection(row) ? "rejected" : String(row.classified_stage || "general_update") as MailStage;
    const listings = trace && typeof trace === "object" && "listings" in trace && Array.isArray(trace.listings)
      ? trace.listings.flatMap((item: unknown) => {
          if (!item || typeof item !== "object") return [];
          const row = item as Record<string, unknown>;
          const applyUrl = typeof row.applyUrl === "string" && row.applyUrl.startsWith("https://") ? row.applyUrl : "";
          return [{
            company: typeof row.company === "string" ? row.company : "",
            title: typeof row.title === "string" ? row.title : "",
            location: typeof row.location === "string" ? row.location : "",
            applyUrl,
            publishedAt: typeof row.publishedAt === "string" ? row.publishedAt : "",
            source: typeof row.source === "string" ? row.source : "",
          }];
        }).slice(0, 20)
      : [];
    return [{
      id: String(row.id),
      subject: String(row.subject || "Recruitment email"),
      company: receiptLabel(row) || (senderDomain(row.sender) ? "From " + senderDomain(row.sender) : "Company not confirmed"),
      role: String(row.detected_role || "Role not stated"),
      proposedStatus: category === "job_alert" ? "Job alert, not an application" : PROPOSED_STATUS_LABEL[stage] ?? "Ambiguous recruitment update",
      category,
      listings,
      timing: mailTiming(row),
    }];
  });
  const applications = (applicationRows ?? []).map((row) => {
    const job = Array.isArray(row.jobs) ? row.jobs[0] : row.jobs;
    const company = String(job?.company || row.manual_company || "Unknown company");
    const role = String(job?.title || row.manual_title || "Untitled role");
    return { id: String(row.id), label: `${company} · ${role} · ${row.status}` };
  });
  return {
    storageReady: !integrationError && !pendingError && !storedError && !reviewError && !applicationError,
    credentialActive: Boolean(integration && integration.status !== "revoked"),
    lastSuccess: formatStamp(integration?.last_success_at ?? null),
    lastTest: formatStamp(integration?.last_test_at ?? null),
    storedCount: storedCount ?? 0,
    reviewCount: reviewCount ?? 0,
    pending,
    applications,
  };
}

function formatStamp(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date) + " IST";
}
