import { ReceiptCompany } from "./receipt-company";
import Link from "next/link";
import { Mail } from "lucide-react";
import type { MailRow } from "@/lib/dashboard-data";

export function MailConsole({events,now}:{events:(MailRow & {senderHost?:string})[];now:number}) {
  const linked=new Set(events.flatMap(event=>event.applicationId?[event.applicationId]:[]));
  const deadlines=events.filter(event=>event.deadline&&new Date(event.deadline).getTime()>=now);
  const review=events.filter(event=>!event.applicationId||event.confidence<80);
  return <div className="space-y-5" data-testid="mail-events-ready">
    <section aria-label="Recent recruitment activity" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <Stat label="Recent updates" value={events.length}/>
      <Stat label="Applications linked" value={linked.size}/>
      <Stat label="Upcoming deadlines" value={deadlines.length}/>
      <Stat label="Needs review" value={review.length}/>
    </section>
    <section className="rounded-[10px] border border-rule bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-ink">Recruitment updates</h2>
        {review.length>0&&<Link prefetch={false} href="/dashboard/settings" className="text-sm font-medium text-primary">Review uncertain matches →</Link>}
      </div>
      {events.length===0?<div className="flex items-start gap-3 py-8">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface"><Mail className="size-5 text-muted" aria-hidden/></span>
        <div><p className="text-sm font-medium text-ink">No recruitment updates yet</p>
          <p className="mt-1 text-sm text-muted">New application receipts, assessments and interviews appear automatically after a mailbox sync.</p></div>
      </div>:<ul className="mt-3 divide-y divide-rule">
        {events.map(event=>{
          const unknown=!event.company||/^unknown(?: company)?$/i.test(event.company.trim());
          const uncertain=unknown||!event.applicationId||event.confidence<80;
          return <li key={event.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 [overflow-wrap:anywhere]"><p className="text-sm font-medium text-ink">{unknown ? (event.subject && !/^unknown(?: company)?$/i.test(event.subject.trim()) ? event.subject : "Recruitment email") : event.company}{event.role?" · "+event.role:""}</p>
              <p className="mt-1 text-sm text-muted">{unknown ? (event.action ? event.action + " · " : "") + "Company not confirmed" + (event.senderHost ? " · From " + event.senderHost : "") : event.action||event.subject}</p>
              <p className="mt-1 text-xs text-muted">{new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"}).format(new Date(event.created_at))} IST</p>
              {unknown && event.fromGmail && <ReceiptCompany id={event.id} />}
            </div>
            <div className="shrink-0 text-[13px] text-muted sm:text-right"><p>{uncertain?"Needs review":event.stage}</p>
              {event.deadline&&<p>{event.fromGmail?"Mail time":"Due"} · {new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"}).format(new Date(event.deadline))} IST</p>}
            </div>
          </li>;
        })}
      </ul>}
    </section>
  </div>;
}
function Stat({label,value}:{label:string;value:number}) {
  return <div className="rounded-[10px] border border-rule bg-card px-4 py-3">
    <p className="text-[13px] text-muted">{label}</p><p className="mt-1 text-xl font-semibold text-ink">{value}</p>
  </div>;
}
