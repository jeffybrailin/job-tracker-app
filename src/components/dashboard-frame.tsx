"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { signOut } from "@/app/dashboard/actions";

const links = [
  { href: "/dashboard", label: "Overview" },
  { href: "/dashboard/alerts", label: "India alerts" },
  { href: "/dashboard/profile", label: "Profile" },
  { href: "/dashboard/tracker", label: "Tracker" },
];

export function DashboardFrame({
  email,
  name,
  children,
}: {
  email: string | null;
  name: string;
  children: ReactNode;
}) {
  const pathname = usePathname();

  return (
    <div className="flex min-h-full flex-1">
      <aside className="hidden w-56 shrink-0 flex-col border-r border-rule bg-card lg:flex">
        <Link href="/dashboard" className="px-5 py-6 font-display text-2xl tracking-tight">
          Job Tracker
        </Link>
        <nav className="flex flex-1 flex-col gap-1 px-3" aria-label="Dashboard">
          {links.map((link) => (
            <NavLink key={link.href} href={link.href} pathname={pathname} label={link.label} />
          ))}
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-4 border-b border-rule px-4 py-4 sm:px-6">
          <div>
            <p className="text-[0.7rem] uppercase tracking-[0.22em] text-muted">Command</p>
            <p className="text-sm text-ink">{name}</p>
          </div>
          <form action={signOut} className="flex items-center gap-4">
            {email ? <span className="hidden text-sm text-muted sm:inline">{email}</span> : null}
            <button
              type="submit"
              className="border border-rule px-3 py-1.5 text-sm text-ink hover:border-ink"
            >
              Sign out
            </button>
          </form>
        </header>
        <nav className="flex gap-2 overflow-x-auto border-b border-rule px-4 py-2 lg:hidden" aria-label="Dashboard">
          {links.map((link) => (
            <NavLink key={link.href} href={link.href} pathname={pathname} label={link.label} />
          ))}
        </nav>
        <div className="flex-1">{children}</div>
      </div>
    </div>
  );
}

function NavLink({
  href,
  pathname,
  label,
}: {
  href: string;
  pathname: string;
  label: string;
}) {
  const active = href === "/dashboard" ? pathname === href : pathname.startsWith(href);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`px-3 py-2 text-sm ${
        active ? "bg-ink text-paper" : "text-muted hover:text-ink"
      }`}
    >
      {label}
    </Link>
  );
}
