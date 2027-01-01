const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const month = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const datePattern = new RegExp("\\b(?:today|tomorrow|\\d{4}-\\d{2}-\\d{2}|(?:\\d{1,2}(?:st|nd|rd|th)? " + month + "|" + month + " \\d{1,2}(?:st|nd|rd|th)?),? \\d{4})\\b", "gi");

export function roundName(text: string) {
  const n = text.match(/\bround\s*[-:#]?\s*(\d{1,2})\b/i)?.[1];
  if (n) return "Round " + Number(n);
  const ordinal = text.match(/\b(first|second|third|final|1st|2nd|3rd)[ -]round\b/i)?.[1].toLowerCase();
  if (!ordinal) return "";
  if (ordinal === "final") return "Final round";
  return "Round " + ({ first: 1, second: 2, third: 3 }[ordinal] ?? ordinal[0]);
}

export function cancelled(text: string) {
  return /\b(?:cancelled|canceled|postponed|called off)\b/i.test(text);
}

// Never use the server clock for "today". A single date, clock and supported zone
// must agree. Uncertain invitations still have a visible review card.
export function roundTime(input: string, received: string): string | null {
  const text = input.replace(/\s+/g, " ");
  if (cancelled(text)) return null;
  const dates = text.match(datePattern);
  const clocks = [...text.matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*\(?(IST|UTC|GMT|India Standard Time)\b/gi)];
  if (dates?.length !== 1 || clocks.length !== 1 || /\b(?:UTC|GMT|IST)\s*[+-]\s*\d/i.test(text)) return null;
  const [, h, m, period, zone] = clocks[0];
  if ((!period && !m) || Number(m ?? 0) > 59 || (period ? +h < 1 || +h > 12 : +h > 23)) return null;
  if ((text.match(/\b\d{1,2}(?::\d{2}\s*(?:am|pm)?|\s*(?:am|pm))\b/gi) ?? []).length !== 1) return null;
  const offset = /^(IST|India Standard Time)$/i.test(zone) ? 330 : 0;
  const hour = period ? +h % 12 + (period.toLowerCase() === "pm" ? 12 : 0) : +h;
  const date = dates[0].toLowerCase();
  let year, mon, day;
  if (date === "today" || date === "tomorrow") {
    const local = new Date(Date.parse(received) + offset * 60000 + (date === "tomorrow" ? 86400000 : 0));
    year = local.getUTCFullYear();
    mon = local.getUTCMonth() + 1;
    day = local.getUTCDate();
  } else if (date.includes("-")) {
    [year, mon, day] = date.split("-").map(Number);
  } else {
    const parts = date.match(/\d+/g)!;
    year = Number(parts[1]);
    day = Number(parts[0]);
    mon = months.indexOf(date.match(/[a-z]{3}/)![0]) + 1;
  }
  const local = new Date(Date.UTC(year, mon - 1, day, hour, Number(m ?? 0)));
  if (local.getUTCFullYear() !== year || local.getUTCMonth() !== mon - 1 || local.getUTCDate() !== day) return null;
  return new Date(local.getTime() - offset * 60000).toISOString();
}

export type RoundEvent = {
  id: string; application_id: string | null; subject: string; detected_company: string;
  classified_stage: string; deadline_at: string | null; created_at: string;
  agent_trace_json: { thread_id?: string; source?: string; received_at?: string; round?: string; cancelled?: boolean; category?: string } | null;
};

export function isGmailSource(source: unknown) {
  return source === "apps_script" || source === "gmail_oauth";
}

export function mailReminders(events: RoundEvent[], now: number) {
  const received = (e: RoundEvent) => Date.parse(e.agent_trace_json?.received_at || e.created_at);
  const stopped = new Set<string>();
  const seen = new Set<string>();
  const results = [];
  for (const e of [...events].sort((a,b) => received(b) - received(a))) {
    const meta = e.agent_trace_json;
    if (!meta || !isGmailSource(meta.source)) continue;
    const thread = meta.thread_id ? "thread/" + meta.thread_id : null;
    if (thread && stopped.has(thread)) continue;
    const app = e.application_id || thread;
    if (app && stopped.has(app)) continue;
    if (thread && (meta.cancelled || meta.category === "reschedule" || ["offer", "rejected"].includes(e.classified_stage))) stopped.add(thread);
    if (app && ["offer", "rejected"].includes(e.classified_stage)) stopped.add(app);
    const round = meta.round || roundName(e.subject);
    const stage = e.classified_stage;
    const meeting = stage === "assessment" || stage === "interview";
    if (!meeting && !meta.cancelled && stage !== "applied") continue;
    const key = app ? app + "/" + (round || stage) : e.id;
    if (seen.has(key)) continue;
    seen.add(key);
    if (app && (meta.cancelled || meta.category === "reschedule") && !round) stopped.add(app);
    const due = e.deadline_at && !meta.cancelled ? Date.parse(e.deadline_at) : null;
    if (due !== null ? due < now - 60 * 60000 : received(e) < now - 7 * 86400000) continue;
    const title = meta.cancelled ? "Schedule changed" : stage === "applied" ? "Application received" :
      [round, stage === "assessment" ? "Assessment" : "Interview"].filter(Boolean).join(" · ");
    results.push({ id: e.id, title, company: e.detected_company === "Unknown company" ? e.subject : e.detected_company,
      due, review: !e.application_id, checkTime: meeting && !due, changed: !!meta.cancelled });
  }
  return results.sort((a,b) => (a.due ?? Infinity) - (b.due ?? Infinity));
}
