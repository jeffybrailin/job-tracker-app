"use client";

import { useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export function SignInPanel() {
  const params = useSearchParams();
  const callbackFailed = params.get("error") === "auth_callback_failed";
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState<"email" | "github" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    callbackFailed
      ? "That sign-in link expired or was already used. Request a new one."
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
      setError(signInError.message);
      return;
    }
    setMessage("Check your inbox for a sign-in link.");
  }

  async function signInWithGitHub() {
    setPending("github");
    setMessage(null);
    setError(null);

    const supabase = createClient();
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: "github",
      options: { redirectTo: redirectTo() },
    });

    if (oauthError) {
      setPending(null);
      setError(oauthError.message);
    }
  }

  return (
    <section className="border border-rule bg-card p-6 sm:p-8">
      <p className="text-[0.7rem] uppercase tracking-[0.22em] text-muted">
        Sign in
      </p>
      <h2 className="mt-3 font-display text-3xl tracking-tight text-ink">
        Open your folio
      </h2>
      <p className="mt-3 text-sm leading-6 text-muted">
        Use GitHub, or ask for a magic link by email.
      </p>

      <button
        type="button"
        disabled={pending !== null}
        onClick={signInWithGitHub}
        className="mt-8 w-full bg-ink px-4 py-2.5 text-sm text-paper disabled:opacity-60"
      >
        {pending === "github" ? "Redirecting…" : "Sign in with GitHub"}
      </button>

      <form onSubmit={sendMagicLink} className="mt-8 space-y-3 border-t border-rule pt-8">
        <label className="block text-sm text-ink" htmlFor="email">
          Email magic link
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
        <button
          type="submit"
          disabled={pending !== null}
          className="w-full border border-rule px-4 py-2.5 text-sm text-ink hover:border-ink disabled:opacity-60"
        >
          {pending === "email" ? "Sending…" : "Email me a link"}
        </button>
      </form>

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
