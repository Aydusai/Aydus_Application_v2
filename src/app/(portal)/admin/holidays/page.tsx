import { redirect } from "next/navigation";
import { requireUser, isAdminAccess } from "@/lib/core";
import { AdminHead } from "../admin-client";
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
    <div className="studio-page fl-page" style={{ maxWidth: 980 }}>
      <AdminHead userPermissions={user.permissions} sub="Dates excluded from every leave type's working-day count." />
      <HolidaysClient />
    </div>
  );
}
