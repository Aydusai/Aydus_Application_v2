"use server";

import { requireUser } from "@/lib/core";
import { shownRoleNames } from "@/lib/access/queries";

/**
 * The roles a person can be given: exactly the roles Administration > Apps and
 * roles shows (roles someone has, that give apps, or that an open joining link
 * is for; see src/lib/access/role-list.ts). A person's current role is kept
 * selectable by RolePicker even when it isn't on this list, and "+ New role…"
 * adds one: it's created under Apps and roles when the person is saved.
 */
export async function roleOptionsAction(): Promise<string[]> {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") return [];
  return shownRoleNames();
}
