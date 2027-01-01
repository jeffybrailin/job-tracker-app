import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { sessionGate } from "@/lib/account-isolation";
import { getSupabaseEnv, supabaseConfigured } from "@/lib/supabase/env";

function redirectWithSession(
  request: NextRequest,
  response: NextResponse,
  pathname: string,
) {
  const redirectUrl = request.nextUrl.clone();
  redirectUrl.pathname = pathname;
  redirectUrl.search = "";
  const redirectResponse = NextResponse.redirect(redirectUrl);
  response.cookies.getAll().forEach((cookie) => {
    redirectResponse.cookies.set(cookie.name, cookie.value);
  });
  return redirectResponse;
}

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  // The public configuration-only health route never reads account data.
  if (path === "/api/ready" || path === "/privacy" || path === "/terms") return NextResponse.next();
  if (!supabaseConfigured()) {
    const decision = sessionGate({ configured: false, signedIn: false, pathname: path });
    if (decision === "next") return NextResponse.next();
    const landing = request.nextUrl.clone();
    landing.pathname = decision;
    landing.search = "";
    return NextResponse.redirect(landing);
  }
  const { url, key } = getSupabaseEnv();
  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  const { data } = await supabase.auth.getClaims();
  const decision = sessionGate({
    configured: true,
    signedIn: Boolean(data?.claims?.sub),
    pathname: path,
  });
  if (decision === "/") return redirectWithSession(request, response, "/");
  if (decision === "/dashboard") return redirectWithSession(request, response, "/dashboard");
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
