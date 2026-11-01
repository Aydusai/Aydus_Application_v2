import { redirect } from "next/navigation";
import { requireUser, isAdminAccess } from "@/lib/core";
import { StudioHead } from "../../studio";
import { AdminNav } from "../admin-client";
import { HolidaysClient } from "./holidays-client";

/**
 * Admin-only: the company's Public Holiday calendar, excluded from every
 * leave type's working-day count. New, standalone — see
 * src/lib/leave-engine.ts (publicHolidaySet).
 */
export default async function HolidaysPage() {
  const user = await requireUser();
  if (!isAdminAccess(user)) redirect("/?denied=1");

  return (
    <div className="studio-page" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <StudioHead title="Public holidays" tint="peach" subtitle="Dates excluded from every leave type's working-day count.">
        <AdminNav userPermissions={user.permissions} />
      </StudioHead>
      <HolidaysClient />
    </div>
  );
}
