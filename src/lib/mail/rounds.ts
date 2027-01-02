import { storedRejection, validatedScheduleLink } from "./schedule-excerpt.ts";

const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const month = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const ordinal = "\\d{1,2}(?:st|nd|rd|th)?";
const datePattern = new RegExp("\\b(?:today|tomorrow|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[./-]\\d{1,2}[./-]\\d{2,4}|\\d{4} "+month+",? "+ordinal+"|(?:"+ordinal+" "+month+"|"+month+" "+ordinal+")(?:,? \\d{4})?)\\b","gi");
const clockPattern = /\b(\d{1,2})(?:(?:[:.](\d{2}))\s*(a\.?m\.?|p\.?m\.?|hrs?|hours?)?|\s*(a\.?m\.?|p\.?m\.?|hrs?|hours?))\b/gi;
const explicitZones = /\b(India Standard Time|IST|UTC|GMT)\b/gi;
const unsupportedZone = /\b(?:PST|PDT|EST|EDT|CST|CDT|MST|MDT|CET|CEST|BST|SGT|JST|AEST|AEDT)\b|\b(?:UTC|GMT|IST)\s*[+-]\s*\d/i;
const campusContext = /\b(?:placement|campus|recruitment|assessment|interview|round|aptitude|shortlisted|hiring)\b/i;

// Sender domain is a contextual hint, not authentication of the sender. An
// inferred IST time is explicitly labeled in the UI; unsupported zones stay untimed.
function indiaCampus(sender:string, text:string) {
  return /@(?:[a-z0-9-]+\.)*(?:ac|edu)\.in$/i.test(sender.trim()) && campusContext.test(text);
}

export function roundName(text:string) {
  const n=text.match(/\bround\s*[-:#]?\s*(\d{1,2})\b/i)?.[1];
  if(n)return "Round "+Number(n);
  const reversed=text.match(/\b(\d{1,2})(?:st|nd|rd|th)\s+round\b/i)?.[1];
  if(reversed)return "Round "+Number(reversed);
  const name=text.match(/\b(first|second|third|final|1st|2nd|3rd)[ -]round\b/i)?.[1].toLowerCase();
  if(!name)return "";
  if(name==="final")return "Final round";
  return "Round "+({first:1,second:2,third:3}[name]??name[0]);
}
export function cancelled(text:string) {
  return /\b(?:cancelled|canceled|postponed|called off)\b/i.test(text);
}
export type RoundSchedule={due:string|null;date:string|null;assumedIst:boolean};
const emptySchedule:RoundSchedule={due:null,date:null,assumedIst:false};
const dayMs=86400000;

function calendarDate(year:number,mon:number,day:number):string|null {
  if(year<2000||year>2100)return null;
  const date=new Date(Date.UTC(year,mon-1,day));
  return date.getUTCFullYear()===year&&date.getUTCMonth()===mon-1&&date.getUTCDate()===day?date.toISOString().slice(0,10):null;
}
function parseDate(raw:string,received:number,offset:number|null,india:boolean):string|null {
  const local=new Date(received+(offset??0)*60000);
  const text=raw.toLowerCase();
  if(text==="today"||text==="tomorrow") {
    if(offset===null)return null;
    return new Date(local.getTime()+(text==="tomorrow"?dayMs:0)).toISOString().slice(0,10);
  }
  if(/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const [y,m,d]=text.split("-").map(Number);
    return calendarDate(y,m,d);
  }
  const numeric=text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
  if(numeric){
    const n=Number(numeric[1]),m=Number(numeric[2]);
    let y=Number(numeric[3]);
    if(numeric[3].length===2)y+=2000;
    if(Math.abs(y-local.getUTCFullYear())>1&&numeric[3].length===2)return null;
    // Prefer DMY only in an Indian context or when the first field exceeds 12.
    // US-style dates with a second field above 12 are unambiguous, too.
    if(india||n>12)return calendarDate(y,m,n);
    if(m>12)return calendarDate(y,n,m);
    return null;
  }
  const mon=months.indexOf(text.match(/[a-z]{3}/)?.[0]??"")+1;
  const nums=text.match(/\d+/g)?.map(Number)??[];
  if(!mon||nums.length<1)return null;
  if(nums.length>1)return /^\d{4}\b/.test(text)?calendarDate(nums[0],mon,nums[1]):calendarDate(nums[1],mon,nums[0]);
  // A year omitted from a named date is inferred only for a near-future date,
  // from the original receipt timestamp (not the current server clock).
  if(offset===null)return null;
  const today=Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate());
  let candidate=calendarDate(local.getUTCFullYear(),mon,nums[0]);
  if(candidate&&Date.parse(candidate)<today)candidate=calendarDate(local.getUTCFullYear()+1,mon,nums[0]);
  return candidate&&Date.parse(candidate)-today>=0&&Date.parse(candidate)-today<=120*dayMs?candidate:null;
}

export function roundSchedule(input:string,received:string,sender=""):RoundSchedule {
  const text=input.replace(/\s+/g," ").trim();
  const receivedMs=Date.parse(received);
  if(!Number.isFinite(receivedMs)||cancelled(text)||/schedule details incomplete/i.test(text))return emptySchedule;
  const zones=[...text.matchAll(explicitZones)].map(match=>/^(IST|India Standard Time)$/i.test(match[0])?"IST":"UTC");
  const distinct=new Set(zones);
  const assumed=!zones.length&&indiaCampus(sender,text)&&!unsupportedZone.test(text);
  const offset=unsupportedZone.test(text)||distinct.size>1?null:distinct.has("IST")||assumed?330:distinct.has("UTC")?0:null;
  const scheduleText=text.replace(/\bround\s*[-:#]?\s*\d{1,2}\b/gi,"round");
  const dates=[...scheduleText.matchAll(datePattern)];
  // Fail closed on inconsistent/invalid dates. Repeated equal dates are fine.
  const parsed=dates.map(m=>parseDate(m[0],receivedMs,offset,offset===330));
  if(!parsed.length||parsed.some(d=>!d)||new Set(parsed).size!==1)return emptySchedule;
  const date=parsed[0]!;
  if(offset===null)return {due:null,date,assumedIst:false};
  // Strip dates before looking for clocks so numeric dates are never clock values.
  const clocks=[...scheduleText.replace(datePattern," ").matchAll(clockPattern)];
  if(!clocks.length)return {due:null,date,assumedIst:assumed};
  const times=clocks.map(m=>{
    const h=Number(m[1]),minute=Number(m[2]??0);
    const suffix=(m[3]??m[4]??"").replace(/\./g,"").toLowerCase();
    if(minute>59)return null;
    if(suffix==="am"||suffix==="pm")return h>=1&&h<=12?(h%12+(suffix==="pm"?12:0))*60+minute:null;
    // A colon denotes a 24-hour clock only when midnight/leading zero, >12,
    // or explicitly marked hours. Otherwise the omitted AM/PM is ambiguous.
    // Explicit zones support the existing HH:mm convention.
    if(h>23||(!(m[2]||suffix.startsWith("h"))))return null;
    if(!zones.length&&!suffix.startsWith("h")&&h>=1&&h<=12&&!m[1].startsWith("0"))return null;
    return h*60+minute;
  });
  if(times.some(t=>t===null)||new Set(times).size!==1)return {due:null,date,assumedIst:assumed};
  const local=Date.parse(date)+times[0]!*60000;
  return {due:new Date(local-offset*60000).toISOString(),date,assumedIst:assumed};
}
export function roundTime(input:string,received:string,sender=""):string|null {
  return roundSchedule(input,received,sender).due;
}
export function isGmailSource(source:unknown) {return source==="apps_script"||source==="gmail_oauth";}
export type RoundEvent={
  id:string;application_id:string|null;subject:string;detected_company:string;
  classified_stage:string;deadline_at:string|null;created_at:string;
  sender?:string|null;raw_snippet?:string|null;
  agent_trace_json:{thread_id?:string;source?:string;received_at?:string;round?:string;cancelled?:boolean;category?:string}|null;
};
export function mailReminders(events:RoundEvent[],now:number) {
  const received=(e:RoundEvent)=>Date.parse(e.agent_trace_json?.received_at||e.created_at);
  const stopped=new Set<string>(),seen=new Set<string>();
  const results=[];
  for(const e of [...events].sort((a,b)=>received(b)-received(a))){
    const meta=e.agent_trace_json;
    if(!meta||!isGmailSource(meta.source))continue;
    const thread=meta.thread_id?"thread/"+meta.thread_id:null;
    if(thread&&stopped.has(thread))continue;
    const app=e.application_id||thread;
    if(app&&stopped.has(app))continue;
    if(e.classified_stage==="rejected" || storedRejection(e)) {
      if(thread) stopped.add(thread);
      if(app) stopped.add(app);
      continue;
    }
    if(thread&&(meta.cancelled||meta.category==="reschedule"||["offer","rejected"].includes(e.classified_stage)))stopped.add(thread);
    if(app&&["offer","rejected"].includes(e.classified_stage))stopped.add(app);
    const round=meta.round||roundName(e.subject);
    const stage=e.classified_stage;
    const meeting=stage==="assessment"||stage==="interview";
    const documentDue=meta.category==="document_request";
    const shortlist=meta.category==="shortlist";
    if(!meeting&&!meta.cancelled&&stage!=="applied"&&!documentDue&&!shortlist)continue;
    const key=app?app+"/"+(round||stage):e.id;
    if(seen.has(key))continue;
    seen.add(key);
    if(app&&(meta.cancelled||meta.category==="reschedule")&&!round)stopped.add(app);
    // Recover date/time from already-synced snippets without reading Gmail again
    // or duplicating manual reminder rows. Stored exact legacy times remain valid.
    const evidence=e.subject+"\n"+(e.raw_snippet??"");
    const schedule=(meeting||documentDue||shortlist)&&!meta.cancelled?roundSchedule(evidence,meta.received_at||e.created_at,e.sender??""):emptySchedule;
    const stored=e.deadline_at&&!meta.cancelled?Date.parse(e.deadline_at):NaN;
    const due=schedule.due?Date.parse(schedule.due):Number.isFinite(stored)?stored:null;
    if(due!==null?due<now-60*60000:schedule.date?Date.parse(schedule.date+"T23:59:59+05:30")<now:received(e)<now-7*dayMs)continue;
    const title=meta.cancelled?"Schedule changed":stage==="applied"?"Application received":documentDue?"Document deadline":shortlist?[round,"Shortlisted"].filter(Boolean).join(" · "):[round,stage==="assessment"?"Assessment":"Interview"].filter(Boolean).join(" · ");
    const link=validatedScheduleLink(evidence);
    results.push({id:e.id,title,company:e.detected_company==="Unknown company"?e.subject:e.detected_company,
      due,scheduledDate:schedule.date,assumedIst:!!(schedule.assumedIst&&schedule.due),kind:stage,
      review:!e.application_id,checkTime:(meeting||documentDue)&&due===null,changed:!!meta.cancelled,link});
  }
  return results.sort((a,b)=>(a.due??(a.scheduledDate?Date.parse(a.scheduledDate):Infinity))-(b.due??(b.scheduledDate?Date.parse(b.scheduledDate):Infinity)));
}

const istStamp = new Intl.DateTimeFormat("en-IN", {
  dateStyle:"medium", timeStyle:"short", timeZone:"Asia/Kolkata"
});
function stamp(value?:string|null) {
  return value && Number.isFinite(Date.parse(value)) ? istStamp.format(new Date(value))+" IST" : null;
}

export function mailTiming(row: Omit<RoundEvent,"application_id"|"id"|"detected_company">) {
  const meta = row.agent_trace_json;
  const received = stamp(meta?.received_at);
  const imported = stamp(row.created_at);
  const evidence = row.subject + "\n" + (row.raw_snippet ?? "");
  const meeting = ["assessment","interview"].includes(row.classified_stage);
  const rejected = row.classified_stage === "rejected" || storedRejection(row);
  const changed = meta?.cancelled || cancelled(evidence);
  const parsed = meeting && received && !changed && !rejected
    ? roundSchedule(evidence,meta?.received_at ?? "",row.sender ?? "") : emptySchedule;
  const due = rejected || changed ? null : parsed.due ?? (stamp(row.deadline_at) ? row.deadline_at : null);
  const label = meeting ? (row.classified_stage==="assessment" ? "Assessment" : "Interview") : "Deadline";
  let schedule = "";
  if (!rejected && changed) schedule = "Schedule changed — check original email";
  else if (due) schedule = label+(meeting ? " scheduled" : "")+" · "+stamp(due)+(parsed.assumedIst ? " (IST assumed — verify)" : "");
  else if (parsed.date) schedule = label+" · "+parsed.date+" · Time not confirmed — check original email";
  else if (meeting && !rejected) schedule = "Schedule not confirmed — check original email";
  return { received, imported, schedule, due };
}
