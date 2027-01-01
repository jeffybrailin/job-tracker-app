import Link from "next/link";
import type { ReactNode } from "react";

export function PolicyPage({ title, children }: { title: string; children: ReactNode }) {
  return <main className="mx-auto w-full max-w-3xl px-5 py-9 sm:px-8 sm:py-14">
    <Link href="/" className="text-sm font-medium text-primary">← Grow Track</Link>
    <h1 className="mt-6 text-3xl font-semibold tracking-tight text-ink">{title}</h1>
    <div className="mt-6 space-y-6 text-[15px] leading-7 text-muted [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-ink [&_p]:mt-2">{children}</div>
    <nav className="mt-10 flex gap-5 border-t border-rule pt-5 text-sm text-primary"><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="/dashboard/settings">Settings</Link></nav>
  </main>;
}
