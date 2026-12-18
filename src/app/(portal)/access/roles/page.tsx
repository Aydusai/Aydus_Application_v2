import { redirect } from "next/navigation";
import { requireAccessManager } from "@/lib/access/guard";

export const dynamic = "force-dynamic";

// Job roles aren't used: people are onboarded by ticking their tools. The old
// matrix (./roles-client) stays in the code but has no page of its own, so an
// old link lands on Tool access instead of a screen nobody should use.
export default async function RolesPage() {
  await requireAccessManager();
  redirect("/access");
}
