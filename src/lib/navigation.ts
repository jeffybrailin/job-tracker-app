export const NAV_ITEMS = [
  { href: "/dashboard", label: "Overview" },
  { href: "/dashboard/live-jobs", label: "Find jobs" },
  { href: "/dashboard/internships", label: "Internships" },
  { href: "/dashboard/opportunities", label: "Student opportunities" },
  { href: "/dashboard/startups", label: "Startups" },
  { href: "/dashboard/tracker", label: "Applications" },
  { href: "/dashboard/copilot", label: "Career coach" },
  { href: "/dashboard/ats-studio", label: "Resume Studio" },
  { href: "/dashboard/mail-agents", label: "Email tracking" },
  { href: "/dashboard/alerts", label: "Job alerts" },
  { href: "/dashboard/profile", label: "My profile" },
  { href: "/dashboard/settings", label: "Settings" },
] as const;

export function isNavActive(pathname: string, href: string) {
  if (href === "/dashboard/live-jobs" && pathname === "/dashboard/portal-jobs") return true;
  return href === "/dashboard" ? pathname === href : pathname.startsWith(href);
}

export function pageTitle(pathname: string) {
  if (pathname === "/dashboard/portal-jobs") return "Live job portals";
  if (pathname.startsWith("/dashboard/organizations")) {
    return "Organizations";
  }
  if (pathname.startsWith("/dashboard/onboarding")) {
    return "Setup";
  }
  const match = NAV_ITEMS.find((item) => isNavActive(pathname, item.href));
  return match?.label ?? "Grow Track";
}
