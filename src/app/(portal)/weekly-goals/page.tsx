import { redirect } from "next/navigation";
import { requireUser, ensureDefaultBoard } from "@/lib/core";

/** Old address: weekly goals now live on each person's Board at /<firstname>. */
export default async function WeeklyGoalsRedirect({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const user = await requireUser();
  const { p } = await searchParams;
  if (p) redirect(`/${encodeURIComponent(p)}`);
  if (user.userType === "EXTERNAL") redirect("/");
  const mine = await ensureDefaultBoard({ id: user.id, name: user.name, email: user.email ?? "" });
  redirect(mine.slug ? `/${mine.slug}` : "/kanban");
}
