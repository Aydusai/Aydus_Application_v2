import { redirect } from "next/navigation";
import { requireUser } from "@/lib/core";

// Everyone has a personal Kanban board, so that's the default landing after
// login. (Role-specific areas are reached from the sidebar.)
export default async function Home() {
  await requireUser();
  redirect("/kanban");
}
