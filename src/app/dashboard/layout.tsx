import { Suspense } from "react";
import { DashboardChrome } from "@/app/dashboard/chrome";

export default function DashboardLayout({
  children,
}: LayoutProps<"/dashboard">) {
  return (
    <Suspense fallback={<ShellFallback />}>
      <DashboardChrome>{children}</DashboardChrome>
    </Suspense>
  );
}

function ShellFallback() {
  return (
    <div className="px-6 py-8">
      <p className="font-display text-2xl">Job Tracker</p>
      <p className="mt-3 text-sm text-muted">Opening the command center…</p>
    </div>
  );
}
