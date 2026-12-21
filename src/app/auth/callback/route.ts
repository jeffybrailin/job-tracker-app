import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { supabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

const OTP_TYPES = new Set<EmailOtpType>([
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
]);

// A relative Location preserves the browser origin and its newly issued session
// cookie even when a proxy rewrites the request URL to an internal host.
function redirectWithinApp(location: "/" | "/dashboard" | "/?error=auth_callback_failed") {
  return new NextResponse(null, { status: 303, headers: { Location: location } });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  if (!supabaseConfigured()) return redirectWithinApp("/");
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");
  const supabase = await createClient();

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return redirectWithinApp("/dashboard");
    }
  }

  if (tokenHash && type && OTP_TYPES.has(type as EmailOtpType)) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: type as EmailOtpType,
    });
    if (!error) {
      return redirectWithinApp("/dashboard");
    }
  }

  return redirectWithinApp("/?error=auth_callback_failed");
}
