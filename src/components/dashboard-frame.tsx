"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { signOut } from "@/app/dashboard/actions";

const links = [
  { href: "/dashboard", label: "Overview" },
  { href: "/dashboard/live-jobs", label: "Live India" },
  { href: "/dashboard/mail-agents", label: "Mail agents" },
  { href: "/dashboard/ats-studio", label: "ATS studio" },
  { href: "/dashboard/alerts", label: "Alert rules" },
  { href: "/dashboard/profile", label: "Profile" },
  { href: "/dashboard/tracker", label: "Ledger" },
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
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setDrawer(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="flex min-h-full flex-1 bg-paper">
      <aside
        className={`hidden shrink-0 flex-col border-r border-rule bg-card lg:flex ${
          collapsed ? "w-0 overflow-hidden border-r-0" : "w-60"
        }`}
      >
        <div className="px-5 py-6">
          <Link href="/dashboard" className="font-display text-2xl tracking-tight text-ink">
            Grow Track
          </Link>
          <p className="mt-1 text-[0.68rem] leading-5 text-muted">Verified career ledger</p>
        </div>
        <nav className="flex flex-1 flex-col gap-0.5 px-3" aria-label="Dashboard">
          {links.map((link) => (
            <NavLink key={link.href} href={link.href} pathname={pathname} label={link.label} />
          ))}
        </nav>
      </aside>
      {drawer ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-ink/30"
            onClick={() => setDrawer(false)}
          />
          <aside className="relative flex h-full w-60 flex-col border-r border-rule bg-card">
            <div className="px-5 py-6">
              <p className="font-display text-2xl tracking-tight">Grow Track</p>
            </div>
            <nav className="flex flex-col gap-0.5 px-3" aria-label="Dashboard">
              {links.map((link) => (
                <NavLink
                  key={link.href}
                  href={link.href}
                  pathname={pathname}
                  label={link.label}
                  onNavigate={() => setDrawer(false)}
                />
              ))}
            </nav>
          </aside>
        </div>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-rule bg-card px-4 py-3 sm:px-5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="border border-rule px-2 py-1 font-mono text-[0.68rem] uppercase tracking-[0.14em] text-ink lg:hidden"
              aria-expanded={drawer}
              onClick={() => setDrawer(true)}
            >
              Menu
            </button>
            <button
              type="button"
              className="hidden border border-rule px-2 py-1 font-mono text-[0.68rem] uppercase tracking-[0.14em] text-ink lg:inline"
              aria-expanded={!collapsed}
              onClick={() => setCollapsed((value) => !value)}
            >
              {collapsed ? "Show nav" : "Hide nav"}
            </button>
            <div>
              <p className="font-mono text-[0.65rem] uppercase tracking-[0.16em] text-muted">Command</p>
              <p className="text-sm text-ink">{name}</p>
            </div>
          </div>
          <form action={signOut} className="flex items-center gap-4">
            {email ? <span className="hidden font-mono text-xs text-muted sm:inline">{email}</span> : null}
            <button type="submit" className="border border-rule px-3 py-1.5 text-sm text-ink hover:border-ink">
              Sign out
            </button>
          </form>
        </header>
        <div className="flex-1">{children}</div>
      </div>
    </div>
  );
}

function NavLink({
  href,
  pathname,
  label,
  onNavigate,
}: {
  href: string;
  pathname: string;
  label: string;
  onNavigate?: () => void;
}) {
  const active = href === "/dashboard" ? pathname === href : pathname.startsWith(href);
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={`px-3 py-2 text-sm ${active ? "bg-ink text-paper" : "text-muted hover:text-ink"}`}
    >
      {label}
    </Link>
  );
}
