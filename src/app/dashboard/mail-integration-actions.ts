"use server";

import { revalidatePath } from "next/cache";
import { newIntegrationSecret, sealSecret } from "@/lib/mail/integration-secret";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export async function generateMailIntegration(): Promise<{ credential?: string; error?: string }> {
  const keyMaterial = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!keyMaterial) {
    return { error: "Mail ingestion is not configured on the server." };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { error: "Sign in required." };
  }

  const admin = createAdminClient();
  const { error: revokeError } = await admin
    .from("mail_integrations")
    .update({ status: "revoked", revoked_at: new Date().toISOString() })
    .eq("user_id", user.id)
    .in("status", ["active", "paused"]);
  if (revokeError) {
    return { error: "The previous credential could not be replaced." };
  }

  const secret = newIntegrationSecret();
  const { data, error } = await admin
    .from("mail_integrations")
    .insert({
      user_id: user.id,
      label: "GrowTrack",
      secret_ciphertext: sealSecret(secret, keyMaterial),
      status: "active",
    })
    .select("id")
    .single();
  if (error || !data) {
    return { error: "The credential could not be created." };
  }

  revalidatePath("/dashboard/settings");
  return { credential: `${data.id}.${secret}` };
}

export async function revokeMailIntegration(): Promise<{ error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { error: "Sign in required." };
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return { error: "Mail ingestion is not configured on the server." };
  const { error } = await createAdminClient()
    .from("mail_integrations")
    .update({ status: "revoked", revoked_at: new Date().toISOString() })
    .eq("user_id", user.id)
    .in("status", ["active", "paused"]);
  if (error) {
    return { error: "The credential could not be revoked." };
  }
  revalidatePath("/dashboard/settings");
  return {};
}
