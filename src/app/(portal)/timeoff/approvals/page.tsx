import { redirect } from "next/navigation";

/**
 * Approvals now live at the top of /timeoff rather than on their own page.
 *
 * This route stays as a redirect because approval emails already sent link
 * here - those land in inboxes and get clicked days later, so the URL has to
 * keep working. New emails point at /timeoff directly.
 */
export default async function ApprovalsRedirect() {
  redirect("/timeoff");
}
