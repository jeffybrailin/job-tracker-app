// Only a bounded recruitment excerpt is retained. Authentication secrets and
// candidate identifiers are never selected as schedule evidence.
const scheduleLine=/\b(?:date|time|schedule|reporting|test slot|deadline|postponed|cancelled|canceled|rescheduled|today|tomorrow|IST|UTC|GMT|Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\b|\b\d{1,4}[./-]\d{1,2}[./-]\d{2,4}\b|\b\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)\b/i;
const credentials=/\b(?:password|passcode|otp|access token|login id|user\s*name|candidate id|verification code|secret|pin)\b/i;
const marker=" [Schedule details incomplete; check email]";
const allowedHost=/^(?:meet\.google\.com|teams\.microsoft\.com|(?:[\w-]+\.)?zoom\.us|(?:[\w-]+\.)?hackerrank\.com|(?:[\w-]+\.)?hackerearth\.com|(?:[\w-]+\.)?shl\.com|(?:[\w-]+\.)?joinsuperset\.com|(?:[\w-]+\.)?codility\.com)$/i;

export function validatedScheduleLink(text:string):string|null {
  const found=new Set<string>();
  for(const match of text.matchAll(/https:\/\/[^\s<>"']+/gi)){
    const link=keepLink(match[0]);
    if(link)found.add(link);
  }
  return found.size===1?[...found][0]:null;
}

function keepLink(raw:string) {
  try {
    const url=new URL(raw.replace(/[),.;]+$/g,""));
    if(url.protocol!=="https:"||url.username||url.password||url.href.length>180)return null;
    if(!allowedHost.test(url.hostname))return null;
    return url.origin+url.pathname+url.search;
  } catch { return null; }
}

export function safeRecruitingExcerpt(raw:string,limit=400) {
  const text=raw.slice(0,24000)
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi," ")
    .replace(/<\/?(?:p|div|tr|td|li|br)\b[^>]*>/gi,"\n")
    .replace(/<[^>]+>/g," ")
    .replace(/&nbsp;|&#160;/gi," ").replace(/&amp;/gi,"&")
    .replace(/\r/g,"\n");
  const safe:string[]=[];
  let skipValue=false;
  for(const line of text.split("\n")){
    if(/^\s*>|^\s*On .+ wrote:/i.test(line))break;
    if(/^\s*-+\s*Forwarded message/i.test(line))continue;
    if(!line.trim())continue;
    if(skipValue){skipValue=false;if(!scheduleLine.test(line))continue;}
    if(credentials.test(line)){skipValue=/[:=]\s*$|^\s*(?:password|passcode|otp|login id|user\s*name|candidate id|verification code|access token|secret|pin)\s*$/i.test(line);continue;}
    const clean=line.replace(/https?:\/\/\S+/gi,(url)=>keepLink(url)??"[link omitted]").replace(/\s+/g," ").trim();
    if(clean)safe.push(clean);
  }
  const all=safe.join(" ");
  const link=validatedScheduleLink(all);
  const clip=(value:string)=>{
    if(value.length<=limit)return value;
    if(!link||link.length+1>=limit)return value.slice(0,limit);
    return (value.slice(0,limit-link.length-1).trim()+" "+link).slice(0,limit);
  };
  if(all.length<=limit&&raw.length<=24000)return all;
  const timing=safe.filter(line=>scheduleLine.test(line));
  const intro=safe.filter(line=>!scheduleLine.test(line)).join(" ").slice(0,145);
  const combined=[intro,...timing].filter(Boolean).join(" ");
  if(timing.length&&combined.length<=limit&&raw.length<=24000)return combined;
  if(timing.length||raw.length>24000)return clip(all.slice(0,limit-marker.length)+marker);
  return clip(all);
}

// Explicit outcomes outrank references to tests the candidate already attended.
export function nonSelection(text: string) {
  return /\b(?:you (?:have not been|haven't been|were not|weren't|are not|will not be)|your application (?:was not|has not been)) (?:selected|shortlisted)\b(?! yet)/i
    .test(text.replace(/’/g, "'").replace(/\s+/g," ").replace(/\b(?:if|unless|whether|in case) (?:you|your application) /gi, "conditional "));
}

export function storedRejection(row: { subject: string; raw_snippet?: string | null; agent_trace_json?: unknown }) {
  const meta = row.agent_trace_json;
  return !!meta && typeof meta === "object" && "source" in meta &&
    (meta.source === "gmail_oauth" || meta.source === "apps_script") &&
    nonSelection(row.subject + "\n" + (row.raw_snippet ?? ""));
}
