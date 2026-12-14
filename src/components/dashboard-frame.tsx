"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { signOut } from "@/app/dashboard/actions";
import { GrowIcon, type GrowIconName } from "@/components/grow-icon";

const links: { href: string; label: string; icon: GrowIconName }[] = [
  { href: "/dashboard", label: "Overview", icon: "dashboard" },
  { href: "/dashboard/live-jobs", label: "Find jobs", icon: "briefcase" },
  { href: "/dashboard/tracker", label: "Applications", icon: "tracker" },
  { href: "/dashboard/ats-studio", label: "ATS studio", icon: "resume" },
  { href: "/dashboard/mail-agents", label: "Email tracking", icon: "mail" },
  { href: "/dashboard/alerts", label: "Job alerts", icon: "bell" },
  { href: "/dashboard/profile", label: "My profile", icon: "user" },
];

type Theme = "light" | "dark" | "system";

const SIDEBAR_KEY = "grow-track-sidebar";
const THEME_KEY = "grow-track-theme";
const sidebarListeners = new Set<() => void>();
const themeListeners = new Set<() => void>();

function emit(listeners: Set<() => void>) {
  listeners.forEach((listener) => listener());
}

function readCollapsed() {
  return window.localStorage.getItem(SIDEBAR_KEY) === "collapsed";
}

function readTheme(): Theme {
  const value = window.localStorage.getItem(THEME_KEY);
  return value === "dark" || value === "system" ? value : "light";
}

function subscribeSidebar(listener: () => void) {
  sidebarListeners.add(listener);
  return () => sidebarListeners.delete(listener);
}

function subscribeTheme(listener: () => void) {
  themeListeners.add(listener);
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const onMedia = () => {
    if (readTheme() === "system") applyTheme("system");
    emit(themeListeners);
  };
  media.addEventListener("change", onMedia);
  return () => {
    themeListeners.delete(listener);
    media.removeEventListener("change", onMedia);
  };
}

function applyTheme(choice: Theme) {
  const dark = choice === "dark" || (choice === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}

function chooseTheme(value: Theme) {
  window.localStorage.setItem(THEME_KEY, value);
  applyTheme(value);
  emit(themeListeners);
}

function toggleSidebarStorage() {
  window.localStorage.setItem(SIDEBAR_KEY, readCollapsed() ? "expanded" : "collapsed");
  emit(sidebarListeners);
}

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
  const collapsed = useSyncExternalStore(subscribeSidebar, readCollapsed, () => false);
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => "light" as Theme);
  const [drawer, setDrawer] = useState(false);

  useLayoutEffect(() => {
    applyTheme(readTheme());
  }, [theme]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setDrawer(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="flex min-h-screen min-w-0 flex-1 bg-paper text-ink">
      <aside
        className={`hidden shrink-0 flex-col border-r border-rule bg-card transition-[width] duration-200 ease-out lg:flex ${collapsed ? "w-[76px]" : "w-[248px]"}`}
      >
        <div className={`flex h-[76px] items-center ${collapsed ? "justify-center" : "justify-between px-4"}`}>
          <Link href="/dashboard" aria-label="Grow Track home" className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary font-display text-lg font-bold text-white shadow-sm">G</span>
            {!collapsed && <span className="truncate font-display text-lg font-bold tracking-tight">Grow Track</span>}
          </Link>
        </div>
        <nav className="flex flex-1 flex-col gap-1 px-3 py-3" aria-label="Dashboard navigation">
          {links.map((link) => <NavLink key={link.href} {...link} pathname={pathname} collapsed={collapsed} />)}
        </nav>
        <div className="border-t border-rule p-3">
          <button
            type="button"
            onClick={toggleSidebarStorage}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm text-muted transition-colors hover:bg-paper hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${collapsed ? "justify-center" : ""}`}
          >
            <GrowIcon name="panel" />
          </button>
        </div>
      </aside>

      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button className="absolute inset-0 bg-slate-950/40" aria-label="Close navigation" onClick={() => setDrawer(false)} />
          <aside className="relative flex h-full w-[min(85vw,300px)] flex-col border-r border-rule bg-card shadow-xl">
            <div className="flex items-center justify-between px-5 py-5">
              <span className="font-display text-xl font-bold">Grow Track</span>
              <button aria-label="Close navigation" onClick={() => setDrawer(false)} className="rounded-lg p-2 hover:bg-paper">✕</button>
            </div>
            <nav className="flex flex-col gap-1 px-3" aria-label="Mobile navigation">
              {links.map((link) => <NavLink key={link.href} {...link} pathname={pathname} onNavigate={() => setDrawer(false)} />)}
            </nav>
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex min-h-[72px] items-center justify-between gap-3 border-b border-rule bg-card/95 px-4 backdrop-blur-lg sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label={drawer ? "Close menu" : "Open menu"}
              aria-expanded={drawer}
              onClick={() => setDrawer(!drawer)}
              className="flex size-10 items-center justify-center rounded-xl border border-rule text-ink transition-colors hover:bg-paper lg:hidden"
            >
              <GrowIcon name="menu" />
            </button>
            <button
              type="button"
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!collapsed}
              onClick={toggleSidebarStorage}
              className="hidden size-10 items-center justify-center rounded-xl border border-rule text-muted transition-colors hover:bg-paper hover:text-ink lg:flex"
              title="Toggle sidebar"
            >
              <GrowIcon name="panel" />
            </button>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-muted">Your workspace</p>
              <p className="truncate font-display text-sm font-semibold sm:text-base">{name}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <label className="relative flex items-center" title="Appearance">
              <span className="sr-only">Appearance</span>
              <GrowIcon name={theme === "dark" ? "moon" : theme === "system" ? "monitor" : "sun"} size={17} className="pointer-events-none absolute left-3 text-primary" />
              <select
                aria-label="Appearance"
                value={theme}
                onChange={(event) => chooseTheme(event.target.value as Theme)}
                className="h-10 rounded-xl border border-rule bg-card pl-9 pr-2 text-xs font-medium text-ink outline-none focus-visible:ring-2 focus-visible:ring-primary sm:text-sm"
              >
                <option value="light">Light</option>
                <option value="dark">Dark</option>
                <option value="system">System</option>
              </select>
            </label>
            {email && <span className="hidden max-w-48 truncate text-xs text-muted xl:inline">{email}</span>}
            <form action={signOut}>
              <button type="submit" className="h-10 rounded-xl border border-rule bg-card px-3 text-xs font-medium text-ink transition-colors hover:bg-paper sm:px-4 sm:text-sm">Sign out</button>
            </form>
          </div>
        </header>
        <main id="main-content" className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}

function NavLink({
  href, pathname, label, icon, collapsed = false, onNavigate,
}: {
  href: string; pathname: string; label: string; icon: GrowIconName; collapsed?: boolean; onNavigate?: () => void;
}) {
  const active = href === "/dashboard" ? pathname === href : pathname.startsWith(href);
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-label={collapsed ? label : undefined}
      title={collapsed ? label : undefined}
      aria-current={active ? "page" : undefined}
      className={`group flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${collapsed ? "justify-center" : ""} ${active ? "bg-primary-soft text-primary" : "text-muted hover:bg-paper hover:text-ink"}`}
    >
      <GrowIcon name={icon} size={20} className="shrink-0" />
      {!collapsed && <span className="truncate">{label}</span>}
    </Link>
  );
}
