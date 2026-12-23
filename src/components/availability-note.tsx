import { statusLabel } from "@/lib/application-status";
import type { ApplicationStatus } from "@/lib/types/database";

export function AvailabilityNote({
  availability,
  listingStatus = null,
  status,
}: {
  availability: string | null;
  listingStatus?: string | null;
  status: ApplicationStatus;
}) {
  const health =
    availability === "closed" || availability === "expired" || availability === "paused" ? availability : null;
  const stored = listingStatus === "closed" || listingStatus === "expired" || listingStatus === "removed" ? listingStatus : null;
  if (!health && !stored) {
    return null;
  }
  let vacancy = "The stored listing is no longer in the active feed.";
  if (health === "closed") vacancy = "The vacancy is marked closed.";
  else if (health === "expired") vacancy = "The deadline has passed on the stored record.";
  else if (health === "paused") vacancy = "The listing is paused.";
  else if (stored === "removed") vacancy = "The source no longer lists this role.";
  else if (stored === "expired") vacancy = "The stored deadline has passed.";
  else if (stored === "closed" && availability === "requires_manual") {
    vacancy = "The stored listing is closed, and the latest check did not settle a conflict on the page.";
  } else if (stored === "closed") vacancy = "The stored listing is closed.";
  return (
    <p className="mt-2 text-[13px] text-warn" role="status">
      {vacancy} Your status stays {statusLabel(status)}.
    </p>
  );
}
