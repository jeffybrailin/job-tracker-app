import type { NextRequest } from "next/server";
import { gmailContext, privateJson, attachGrant, clearGrant } from "@/lib/mail/gmail-http";
import { GmailApiError, refreshAccess, listRecruitingIds, getRecruitingMessage } from "@/lib/mail/gmail-api";
import { syncDue } from "@/lib/mail/gmail-oauth";
import { saveRecruitingMessages } from "@/lib/mail/save-recruiting";
import { createAdminClient } from "@/lib/supabase/admin";
import type { IngestMessage } from "@/lib/mail/ingest-auth";

export const maxDuration = 60;

export async function POST(request:NextRequest) {
  const {cfg,userId,error,grant} = await gmailContext(request,true);
  if (error || !cfg || !userId) return error ?? privateJson({error:"Unavailable"},503);
  if (!grant) return privateJson({connected:false});
  const now = Date.now();
  const manual = request.headers.get("x-grow-track-sync") === "manual";
  if (!syncDue(grant,manual,now)) return privateJson({connected:true, skipped:true,lastSuccess:grant.lastSuccess || null});
  grant.lastAttempt=now;
  try {
    // This cookie is bound to the authenticated Supabase user's id and to this preview origin.
    const tokens = await refreshAccess(cfg,grant.refreshToken);
    if (tokens.refresh_token) grant.refreshToken=tokens.refresh_token;
    const scanBefore = grant.scanBefore ?? now;
    const scanAfter = grant.scanAfter ?? Math.max(now-30*86400000,(grant.scanWatermark??0)-2*86400000);
    const {ids,nextPageToken} = await listRecruitingIds(tokens.access_token,
      {after:scanAfter,before:scanBefore,pageToken:grant.pageToken});
    const admin=createAdminClient();
    let unseen=ids;
    if (ids.length) {
      const {data,error:readError} = await admin.from("email_events").select("external_message_id").eq("user_id",userId).in("external_message_id",ids);
      if (readError) throw new Error("Could not read saved messages");
      const existing=new Set((data??[]).map(row=>row.external_message_id));
      unseen=ids.filter(id=>!existing.has(id));
    }
    const messages: IngestMessage[]=[];
    // Small, bounded groups; no attachment or full message bodies are retained.
    const batch=unseen.slice(0,10);
    for (let i=0;i<batch.length;i+=4) {
      const group=await Promise.all(batch.slice(i,i+4).map(id=>getRecruitingMessage(tokens.access_token,id,now)));
      messages.push(...group.filter((message):message is IngestMessage=>message!==null));
    }
    const results=messages.length ? await saveRecruitingMessages(admin,userId,messages,"gmail_oauth") : [];
    grant.lastSuccess = Date.now();
    grant.pageToken=nextPageToken;
    grant.scanAfter=nextPageToken?scanAfter:undefined;
    grant.scanBefore=nextPageToken?scanBefore:undefined;
    if(!nextPageToken) grant.scanWatermark=scanBefore;
    return attachGrant(privateJson({connected:true, imported:results.filter(r=>r.disposition!=="ignored"&&r.disposition!=="duplicate").length,
      more:!!nextPageToken, lastSuccess:grant.lastSuccess}),cfg,grant);
  } catch (e) {
    if (e instanceof GmailApiError && e.reconnect) return clearGrant(privateJson({connected:false,error:"Gmail permission expired. Connect again."},401),cfg);
    // Restart an expired provider page token next time; saved message ids deduplicate.
    grant.pageToken=undefined;
    grant.scanAfter=undefined;
    grant.scanBefore=undefined;
    return attachGrant(privateJson({connected:true,error:"Gmail sync could not finish. Try again shortly."},503),cfg,grant);
  }
}
