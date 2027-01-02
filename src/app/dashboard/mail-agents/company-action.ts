"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { companyName } from "@/lib/mail/recruiting";

export async function saveReceiptCompany(_previous:string, form:FormData): Promise<string> {
  const id = String(form.get("id") ?? "");
  const company = companyName(String(form.get("company") ?? ""));
  if (!company || company.length > 80 || !/[\p{L}\p{N}]/u.test(company)) return "Enter a company name.";
  const db = await createClient();
  const {data:{user}} = await db.auth.getUser();
  if (!user) return "Sign in again.";
  const {data:row} = await db.from("email_events").select("detected_company")
    .eq("user_id",user.id).eq("id",id).in("agent_trace_json->>source",["gmail_oauth","apps_script"]).maybeSingle();
  if (!row || companyName(row.detected_company)) return "Refresh to see the latest email.";
  const update = db.from("email_events").update({detected_company:company})
    .eq("user_id",user.id).eq("id",id).in("agent_trace_json->>source",["gmail_oauth","apps_script"]);
  const { data, error } = await (row.detected_company == null ? update.is("detected_company",null) :
    update.eq("detected_company",row.detected_company)).select("id");
  if (error || data?.length !== 1) return "Could not save. Refresh and try again.";
  revalidatePath("/dashboard","layout");
  return "";
}
