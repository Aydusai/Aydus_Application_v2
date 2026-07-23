import { requireUser, requirePermission } from "@/lib/core";
import { KanbanClient } from "./kanban-client";

export default async function KanbanPage() {
  const user = await requirePermission("kanban.view");
  return <KanbanClient user={user} />;
}
