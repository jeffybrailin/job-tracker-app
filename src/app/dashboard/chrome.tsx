import { GmailAutoSync } from "@/components/gmail-connection";
import { DashboardFrame } from "@/components/dashboard-frame";
import { requireUser } from "@/lib/dashboard-data";
import type { ReactNode } from "react";

export async function DashboardChrome({ children }: { children: ReactNode }) {
  const { user } = await requireUser();
  const metaName =
    typeof user.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name.trim()
      : "";

  return (
    <DashboardFrame email={user.email ?? null} name={metaName || user.email || "Signed in"}>
      <GmailAutoSync />
      {children}
    </DashboardFrame>
  );
}
