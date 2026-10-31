import { redirect } from "next/navigation";
import { requireUser, isAdminAccess } from "@/lib/core";
import { StudioHead } from "../../studio";
import { AdminNav } from "../admin-client";
import { AttendanceExportClient } from "./attendance-export-client";

/**
 * Admin-only: export online attendance (clock events) as an .xlsx in the
 * same shape as the office's badge-access export. New, standalone — see
 * src/lib/attendance-leave.ts (buildAttendanceExport).
 */
export default async function AdminAttendanceExportPage() {
  const user = await requireUser();
  if (!isAdminAccess(user)) redirect("/?denied=1");

  return (
    <div className="studio-page" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <StudioHead title="Export attendance" tint="mint" subtitle="Download online clock-in/out events for one or more people, for any date range.">
        <AdminNav userPermissions={user.permissions} />
      </StudioHead>
      <AttendanceExportClient />
    </div>
  );
}
