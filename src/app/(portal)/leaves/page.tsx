import { redirect } from "next/navigation";

/**
 * Leaves & WFH now lives on the Attendance page: Apply (with your balance and
 * requests), approvals at the top, and the admin's team views under Team.
 * Old links and bookmarks land in the right place.
 */
export default async function LeavesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  if (tab === "team-balances") redirect("/attendance?tab=team&view=balances");
  if (tab === "team-records") redirect("/attendance?tab=team&view=records");
  if (tab === "approve") redirect("/attendance");
  redirect("/attendance?tab=apply");
}
