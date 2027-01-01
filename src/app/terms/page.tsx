import type { Metadata } from "next";
import { PolicyPage } from "@/components/policy-page";

export const metadata: Metadata = { title: "Terms | Grow Track" };

export default function TermsPage() {
  return <PolicyPage title="Using Grow Track">
    <p>Grow Track helps you discover opportunities and manage your own job and internship search. The service is in development; availability, completeness and notification delivery are not guaranteed.</p>
    <section><h2>Applying for opportunities</h2><p>Employers and institutes control their listings, deadlines and recruitment decisions. Confirm eligibility and submit applications directly on their official sites. Opening a listing is not a submission. A saved or inferred application status may need your review.</p></section>
    <section><h2>Account and acceptable use</h2><p>Use your own account and connect only a mailbox you are authorized to access. Do not upload malicious files, attempt to access another person’s account, abuse the service or send unsolicited recruitment messages through it. Keep login links and integration credentials private.</p></section>
    <section><h2>Reminders and career guidance</h2><p>Keep checking the original placement or recruiter emails. The tracker can misunderstand dates, miss messages or become unavailable. Resume comparisons and AI-assisted suggestions are informational, not guarantees of acceptance, employment or compensation.</p></section>
    <section><h2>Privacy</h2><p>Optional mailbox tracking and AI features require your choice. See the privacy notice for how account information is handled and what controls are available.</p></section>
  </PolicyPage>;
}
