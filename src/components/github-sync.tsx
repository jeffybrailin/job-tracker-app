"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { GitHubData } from "@/lib/types/database";

export function GitHubSync({ initial }: { initial: GitHubData }) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sync() {
    setPending(true);
    setError(null);
    const response = await fetch("/api/connectors/github", { method: "POST" });
    const body = (await response.json()) as GitHubData & { error?: string };
    setPending(false);
    if (!response.ok) {
      setError(body.error ?? "GitHub sync failed.");
      return;
    }
    setData(body);
    router.refresh();
  }

  return (
    <section className="border border-rule bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[0.7rem] uppercase tracking-[0.22em] text-muted">GitHub</p>
          <h2 className="mt-2 font-display text-3xl tracking-tight">Proof of work, live.</h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted">
            {data.username
              ? `${data.username} · ${data.public_repos} public repos · ${data.followers} followers`
              : "Sync pulls the public profile and the six strongest non-fork repositories."}
          </p>
        </div>
        <button
          type="button"
          onClick={sync}
          disabled={pending}
          className="bg-ink px-4 py-2 text-sm text-paper disabled:opacity-60"
        >
          {pending ? "Syncing…" : "Sync GitHub now"}
        </button>
      </div>
      {error ? (
        <p className="mt-4 text-sm text-accent" role="alert">
          {error}
        </p>
      ) : null}
      {data.bio ? <p className="mt-4 text-sm leading-6 text-ink">{data.bio}</p> : null}
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {data.repos.map((repo) => (
          <a
            key={repo.html_url || repo.name}
            href={repo.html_url || undefined}
            target="_blank"
            rel="noreferrer"
            className="border border-rule bg-paper p-4"
          >
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="font-display text-xl tracking-tight">{repo.name}</h3>
              <span className="font-mono text-xs text-muted">{repo.stars} stars</span>
            </div>
            <p className="mt-2 text-sm leading-6 text-muted">{repo.description || "No description."}</p>
            <p className="mt-3 text-xs uppercase tracking-[0.14em] text-ink">
              {repo.language || "Language unset"}
            </p>
          </a>
        ))}
      </div>
    </section>
  );
}
