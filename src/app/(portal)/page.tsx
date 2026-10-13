import { redirect } from "next/navigation";
import { requireUser } from "@/lib/core";

// Everyone has a personal Kanban board, so that's the default landing after
// login. (Role-specific areas are reached from the sidebar.)
export default async function Home() {
  const user = await requireUser();
  // External logins have no personal board - send them to their Spaces.
  if (user.userType === "EXTERNAL") redirect("/projects");
  redirect("/kanban");
}
