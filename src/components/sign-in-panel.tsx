"use client";

import { useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";

const googleEnabled = process.env.NEXT_PUBLIC_GOOGLE_SIGN_IN_ENABLED === "true";
const emailEnabled = process.env.NEXT_PUBLIC_HIDE_EMAIL_LOGIN !== "true";

export function SignInPanel() {
  const params = useSearchParams();
  const callbackFailed = params.get("error") === "auth_callback_failed";
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState<"email" | "github" | "google" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    callbackFailed
      ? "Sign-in could not finish. Try again or choose another sign-in method."
      : null,
  );

  function redirectTo() {
    return `${window.location.origin}/auth/callback`;
  }

  async function sendMagicLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending("email");
    setMessage(null);
    setError(null);

    const supabase = createClient();
    const { error: signInError } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: redirectTo() },
    });

    setPending(null);
    if (signInError) {
      setError(signInError.status === 429 ? "Email sign-in is temporarily limited. Try another method or come back later." : signInError.message);
      return;
    }
    setMessage("Check your inbox for a sign-in link.");
  }

  async function signInWithProvider(provider: "github" | "google") {
    setPending(provider);
    setMessage(null);
    setError(null);

    const supabase = createClient();
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: redirectTo() },
    });

    if (oauthError) {
      setPending(null);
      setError(oauthError.message);
    }
  }

  return (
    <section className="rounded-xl border border-rule bg-card p-6 sm:p-8">
      <h2 className="text-2xl font-semibold tracking-tight text-ink">Sign in to Grow Track</h2>
      {googleEnabled && (
        <Button variant="outline" type="button" className="mt-6 w-full"
          loading={pending === "google"} disabled={pending !== null}
          onClick={() => signInWithProvider("google")}>
          Continue with Google
        </Button>
      )}

      {emailEnabled && <form onSubmit={sendMagicLink} className="mt-6 space-y-4">
        {googleEnabled && <p className="text-center text-sm text-muted">or sign in by email</p>}
        <label className="block text-sm text-ink" htmlFor="email">
          Email address
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
          className="w-full border border-rule bg-paper px-3 py-2.5 text-sm text-ink outline-none placeholder:text-muted/70 focus:border-ink"
        />
        <Button type="submit" className="w-full" loading={pending === "email"} disabled={pending !== null && pending !== "email"}>
          Email me a link
        </Button>
      </form>}

      <Button variant="outline" type="button" className="mt-3 w-full" loading={pending === "github"} disabled={pending !== null && pending !== "github"} onClick={() => signInWithProvider("github")}>
        Sign in with GitHub
      </Button>

      {message ? (
        <p className="mt-6 border border-ink bg-paper px-4 py-3 text-sm leading-6 text-ink" role="status">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="mt-6 border border-accent px-4 py-3 text-sm leading-6 text-accent" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
