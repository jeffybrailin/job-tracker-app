"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "@/app/dashboard/actions";

const tabs = [
  { href: "/dashboard", label: "Master Profile" },
  { href: "/dashboard/feed", label: "Job Feed" },
  { href: "/dashboard/tracker", label: "Tracker" },
];

export function DashboardNav({
  email,
  name,
}: {
  email: string | null;
  name: string;
}) {
  const pathname = usePathname();

  return (
    <header className="border-b border-rule">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-5">
        <Link href="/dashboard" className="font-display text-2xl tracking-tight text-ink">
          Job Tracker
        </Link>
        <div className="flex items-center gap-4">
          <p className="text-sm text-ink">
            {name}
            {email && name !== email ? (
              <span className="text-muted"> · {email}</span>
            ) : null}
          </p>
          <form action={signOut}>
            <button
              type="submit"
              className="text-sm text-ink underline decoration-rule underline-offset-4 hover:decoration-ink"
            >
              Sign out
            </button>
          </form>
        </div>
      </div>
      <nav className="mx-auto flex max-w-5xl gap-6 px-6" aria-label="Dashboard">
        {tabs.map((tab) => {
          const active =
            tab.href === "/dashboard"
              ? pathname === "/dashboard"
              : pathname.startsWith(tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={`border-b-2 py-3 text-sm ${
                active
                  ? "border-ink text-ink"
                  : "border-transparent text-muted hover:text-ink"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
