import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSameOrigin } from "@/lib/request-policy";
import { portalQuery, type Portal, type PortalResult } from "@/lib/portals/model";
import { searchPortal } from "@/lib/portals/mcp";

type CacheEntry = { until: number; promise: Promise<PortalResult> };
const pending = new Map<string,CacheEntry>();
const attempts: Record<Portal,number[]> = {youth4work:[],jobsforce:[]};
function reply(body:object, status=200) {
  return NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
}

export async function POST(request:Request) {
  if (!isSameOrigin(request)) return reply({error:"Open job search in Grow Track."},403);
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if (!user) return reply({error:"Sign in required."},401);
  const reader=request.body?.getReader();
  if (!reader) return reply({error:"Enter search filters."},400);
  let bytes=0, raw="";
  const decoder=new TextDecoder();
  try {
    for (;;) {
      const next=await reader.read();
      if (next.done) break;
      bytes+=next.value.byteLength;
      if (bytes>2048) return reply({error:"Search is too long."},413);
      raw+=decoder.decode(next.value,{stream:true});
    }
  } finally { await reader.cancel().catch(()=>{}); }
  let input;
  try {input=portalQuery(JSON.parse(raw+decoder.decode()));} catch {input=null;}
  if (!input) return reply({error:"Choose a supported portal and valid search filters."},400);
  const now=Date.now();
  for (const [key,value] of pending) if (value.until<=now) pending.delete(key);
  const key=JSON.stringify(input);
  let entry=pending.get(key);
  if (!entry) {
    // Local backpressure: each MCP search makes three requests. Leave headroom
    // for provider limits; remote 429s/failures are not retried or bypassed.
    const recent=attempts[input.provider].filter(t=>now-t<60_000);
    if (recent.length>=12) return reply({error:"Portal is busy. Try again in a minute."},429);
    attempts[input.provider]=[...recent,now];
    if (pending.size>=80) pending.delete(pending.keys().next().value!);
    entry={until:now+45_000,promise:searchPortal(input)};
    pending.set(key,entry);
  }
  try {return reply(await entry.promise);} catch {
    pending.delete(key);
    return reply({error:"This portal could not answer right now. Try again later or use its website."},503);
  }
}
