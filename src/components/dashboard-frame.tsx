"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  Bell,
  Briefcase,
  FileText,
  GraduationCap,
  Trophy,
  Rocket,
  Sun,
  Moon,
  Monitor,
  LayoutDashboard,
  Mail,
  Menu,
  MessagesSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { signOut } from "@/app/dashboard/actions";
import { BrandMark } from "@/components/brand-mark";
import { Button } from "@/components/ui/button";
import { isNavActive, NAV_ITEMS, pageTitle } from "@/lib/navigation";
import {
  readCollapsed,
  readThemeChoice,
  resolveTheme,
  SIDEBAR_STORAGE_KEY,
  sidebarToggleLabel,
  THEME_STORAGE_KEY,
  toggleSidebarValue,
  type ThemeChoice,
} from "@/lib/ui-state";

const icons: Record<(typeof NAV_ITEMS)[number]["href"], LucideIcon> = {
  "/dashboard": LayoutDashboard,
  "/dashboard/live-jobs": Search,
  "/dashboard/internships": GraduationCap,
  "/dashboard/opportunities": Trophy,
  "/dashboard/startups": Rocket,
  "/dashboard/tracker": Briefcase,
  "/dashboard/copilot": MessagesSquare,
  "/dashboard/ats-studio": FileText,
  "/dashboard/mail-agents": Mail,
  "/dashboard/alerts": Bell,
  "/dashboard/profile": UserRound,
  "/dashboard/settings": Settings,
};

const sidebarListeners = new Set<() => void>();
const themeListeners = new Set<() => void>();

function emit(listeners: Set<() => void>) {
  listeners.forEach((listener) => listener());
}

function readCollapsedStore() {
  return readCollapsed(window.localStorage.getItem(SIDEBAR_STORAGE_KEY));
}

function readThemeStore() {
  return readThemeChoice(window.localStorage.getItem(THEME_STORAGE_KEY));
}

function subscribeSidebar(listener: () => void) {
  sidebarListeners.add(listener);
  return () => sidebarListeners.delete(listener);
}

function subscribeTheme(listener: () => void) {
  themeListeners.add(listener);
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const onMedia = () => {
    if (readThemeStore() === "system") {
      applyTheme("system");
    }
    emit(themeListeners);
  };
  media.addEventListener("change", onMedia);
  window.addEventListener("grow-track-theme", listener);
  return () => {
    themeListeners.delete(listener);
    media.removeEventListener("change", onMedia);
    window.removeEventListener("grow-track-theme", listener);
  };
}

function applyTheme(choice: ThemeChoice) {
  const resolved = resolveTheme(choice, window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
}

function chooseTheme(value: ThemeChoice) {
  window.localStorage.setItem(THEME_STORAGE_KEY, value);
  applyTheme(value);
  emit(themeListeners);
  window.dispatchEvent(new Event("grow-track-theme"));
}

function toggleSidebarStorage() {
  const collapsed = readCollapsedStore();
  window.localStorage.setItem(SIDEBAR_STORAGE_KEY, toggleSidebarValue(collapsed));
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
  const router = useRouter();

  // Warm one common read-only destination after the current page settles.
  // Settings can reconcile pending reminders, so never render it speculatively.
  useEffect(() => {
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (connection?.saveData || connection?.effectiveType?.includes("2g")) return;
    const target = pathname === "/dashboard" ? "/dashboard/ats-studio" : "/dashboard";
    const timer = window.setTimeout(() => {
      if (!document.hidden) router.prefetch(target, { kind: "full" });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [pathname, router]);
  const collapsed = useSyncExternalStore(subscribeSidebar, readCollapsedStore, () => false);
  const theme = useSyncExternalStore(subscribeTheme, readThemeStore, () => "light" as ThemeChoice);
  const [drawer, setDrawer] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    applyTheme(readThemeStore());
  }, [theme]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setDrawer(false);
        setAccountOpen(false);
      }
    }
    function onPointer(event: MouseEvent) {
      if (!accountRef.current?.contains(event.target as Node)) {
        setAccountOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointer);
    };
  }, []);

  useEffect(() => {
    if (!drawer) return;
    const trigger = menuTrigger.current;
    const region = drawerRef.current;
    if (!region) return;
    const focusable = () => [...region.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]')];
    focusable()[0]?.focus();
    function trap(event: KeyboardEvent) {
      if (event.key !== "Tab") return;
      const controls = focusable();
      const first = controls[0];
      const last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first && last) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last && first) {
        event.preventDefault();
        first.focus();
      }
    }
    region.addEventListener("keydown", trap);
    const desktop = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = (event: MediaQueryListEvent) => { if (event.matches) setDrawer(false); };
    desktop.addEventListener("change", closeOnDesktop);
    return () => {
      region.removeEventListener("keydown", trap);
      desktop.removeEventListener("change", closeOnDesktop);
      if (!desktop.matches) requestAnimationFrame(() => trigger?.focus());
    };
  }, [drawer]);

  const initials = name
    .split(" ")
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase() || "GT";

  return (
    <div className="flex h-dvh min-w-0 overflow-hidden bg-paper text-ink">
      <aside
        className={`hidden h-dvh shrink-0 flex-col border-r border-rule bg-card transition-[width] duration-200 ease-out motion-reduce:transition-none lg:flex ${collapsed ? "w-[68px]" : "w-[240px]"}`}
      >
        <div className={`flex h-16 shrink-0 items-center ${collapsed ? "justify-center" : "px-4"}`}>
          <Link href="/dashboard" prefetch={false} aria-label="Grow Track" className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-on-primary"><BrandMark size={22} /></span>
            {collapsed ? null : <span className="truncate font-wordmark text-lg font-semibold tracking-tight">Grow Track</span>}
          </Link>
        </div>
        <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-3" aria-label="Dashboard navigation">
          <MenuLinks pathname={pathname} collapsed={collapsed} />
        </nav>
        <div className="border-t border-rule p-2">
          <Button
            type="button"
            variant={collapsed ? "icon" : "ghost"}
            onClick={toggleSidebarStorage}
            aria-label={sidebarToggleLabel(collapsed)}
            aria-expanded={!collapsed}
            title={sidebarToggleLabel(collapsed)}
            icon={collapsed ? <PanelLeftOpen className="size-[18px]" /> : <PanelLeftClose className="size-[18px]" />}
            className={collapsed ? "" : "w-full justify-start text-muted"}
          >
            {collapsed ? "Expand sidebar" : "Collapse"}
          </Button>
        </div>
      </aside>

      {drawer ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button type="button" className="absolute inset-0 bg-ink/40" tabIndex={-1} aria-label="Close navigation" onClick={() => setDrawer(false)} />
          <aside ref={drawerRef} role="dialog" aria-modal="true" aria-label="Navigation" className="relative flex h-full w-[min(86vw,280px)] flex-col border-r border-rule bg-card">
            <div className="flex h-16 shrink-0 items-center justify-between px-4">
              <span className="font-wordmark text-lg font-semibold tracking-tight">Grow Track</span>
              <Button variant="icon" aria-label="Close navigation" icon={<X className="size-4" />} onClick={() => setDrawer(false)}>
                Close
              </Button>
            </div>
            <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-3" aria-label="Mobile navigation">
              <MenuLinks pathname={pathname} onNavigate={() => setDrawer(false)} />
            </nav>
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col" inert={drawer}>
        <header className="flex h-16 shrink-0 items-center gap-2 border-b border-rule bg-card px-3 sm:gap-3 sm:px-6">
          <Button ref={menuTrigger} variant="icon" className="lg:hidden" aria-label={drawer ? "Close menu" : "Open menu"} aria-expanded={drawer} icon={<Menu className="size-[18px]" />} onClick={() => setDrawer((value) => !value)}>
            Menu
          </Button>
          <p className="min-w-0 truncate text-[15px] font-semibold">{pageTitle(pathname)}</p>
          {pathname !== "/dashboard" && pathname !== "/dashboard/live-jobs" && pathname !== "/dashboard/portal-jobs" && <form action="/dashboard/live-jobs" className="ml-4 hidden min-w-0 flex-1 sm:block sm:max-w-sm">
            <label className="relative block">
              <span className="sr-only">Search roles</span>
              <Search className="pointer-events-none absolute left-2.5 top-3 size-4 text-muted" />
              <input type="hidden" name="category" value="all" />
              <input type="hidden" name="city" value="all" />
              <input
                name="q"
                placeholder="Search jobs and companies"
                className="h-10 w-full rounded-lg border border-rule bg-paper pl-8 pr-3 text-sm text-ink outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              />
            </label>
          </form>}
          <label className="relative ml-auto flex items-center [&>svg]:pointer-events-none [&>svg]:absolute [&>svg]:left-3 [&>svg]:text-primary">
            {theme === "system" ? <Monitor aria-hidden size={17} /> : theme === "dark" ? <Moon aria-hidden size={17} /> : <Sun aria-hidden size={17} />}
            <span className="sr-only">Appearance</span>
            <select
              aria-label="Appearance"
              value={theme}
              onChange={(event) => chooseTheme(event.target.value as ThemeChoice)}
              className="h-10 rounded-xl border border-rule bg-card pl-9 pr-1 text-sm text-ink"
            >
              <option value="light">Light</option>
              <option value="dark">Dark</option>
              <option value="system">System</option>
            </select>
          </label>
          <div className="relative" ref={accountRef}>
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={accountOpen}
              aria-label="Account"
              onClick={() => setAccountOpen((value) => !value)}
              className="flex size-10 items-center justify-center rounded-full bg-primary-soft text-sm font-medium text-primary"
            >
              {initials}
            </button>
            {accountOpen ? (
              <div role="menu" className="absolute right-0 z-40 mt-2 w-64 rounded-[10px] border border-rule bg-elevated p-2 shadow-lg">
                <p className="truncate px-2 py-1.5 text-sm font-medium">{name}</p>
                {email ? <p className="truncate px-2 pb-2 text-xs text-muted">{email}</p> : null}
                <form action={signOut}>
                  <Button type="submit" variant="ghost" className="w-full justify-start">
                    Sign out
                  </Button>
                </form>
              </div>
            ) : null}
          </div>
        </header>
        <main id="main-content" className="min-w-0 flex-1 overflow-y-auto">
          {children}
        </main>
        <nav aria-label="Quick navigation" className="grid shrink-0 grid-cols-5 border-t border-rule bg-card pb-[env(safe-area-inset-bottom)] lg:hidden">
          {shortcuts.map(({href, label}) => {
            const Icon = icons[href];
            const active = isNavActive(pathname, href);
            return <Link key={href} href={href} prefetch={false} aria-current={active ? "page" : undefined}
              className={`flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium ${active ? "text-primary bg-primary-soft" : "text-muted"}`}>
              <Icon aria-hidden size={21} />{label}
            </Link>;
          })}
        </nav>
      </div>
    </div>
  );
}

const shortcuts = [
  { href: "/dashboard", label: "Home" },
  { href: "/dashboard/live-jobs", label: "Jobs" },
  { href: "/dashboard/internships", label: "Internships" },
  { href: "/dashboard/ats-studio", label: "Resume" },
  { href: "/dashboard/tracker", label: "Tracker" },
] as const;

const groups: Record<string, string> = {
  "/dashboard/live-jobs": "Discover",
  "/dashboard/tracker": "My tools",
  "/dashboard/profile": "Account",
};

function MenuLinks({ pathname, collapsed, onNavigate }: {pathname: string; collapsed?: boolean; onNavigate?: () => void}) {
  return NAV_ITEMS.map(({href, label}) => (
    <div key={href}>
      {groups[href] && (collapsed ? <hr className="my-2 border-rule" /> :
        <p className="px-3 pt-5 pb-2 text-[11px] font-semibold uppercase tracking-[.12em] text-muted">{groups[href]}</p>)}
      <NavLink href={href} label={label} pathname={pathname} collapsed={collapsed} onNavigate={onNavigate} />
    </div>
  ));
}

function NavLink({
  href,
  pathname,
  label,
  collapsed = false,
  onNavigate,
}: {
  href: string;
  pathname: string;
  label: string;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const active = isNavActive(pathname, href);
  const [intent, setIntent] = useState(false);
  const Icon = icons[href as keyof typeof icons];
  return (
    <Link
      href={href}
      prefetch={intent && !active && ["/dashboard", "/dashboard/ats-studio", "/dashboard/tracker", "/dashboard/copilot", "/dashboard/live-jobs", "/dashboard/internships"].includes(href)}
      onMouseEnter={() => setIntent(true)}
      onFocus={() => setIntent(true)}
      onMouseLeave={() => setIntent(false)}
      onBlur={() => setIntent(false)}
      onClick={onNavigate}
      aria-label={collapsed ? label : undefined}
      title={collapsed ? label : undefined}
      aria-current={active ? "page" : undefined}
      className={`flex h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${collapsed ? "justify-center" : ""} ${active ? "bg-primary-soft text-primary" : "text-muted hover:bg-surface hover:text-ink"}`}
    >
      <Icon className="size-5 shrink-0" strokeWidth={1.75} />
      {collapsed ? null : <span className="truncate">{label}</span>}
    </Link>
  );
}
