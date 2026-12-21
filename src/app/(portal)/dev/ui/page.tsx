import { notFound } from "next/navigation";
import { requireUser } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { UiDemo } from "./demo";

// A sandbox for the shared pickers in src/app/(portal)/ui/. Development only.
export default async function DevUiPage() {
  if (process.env.NODE_ENV === "production") notFound();
  await requireUser();
  const people = await prisma.user.findMany({ where: { status: "ACTIVE" }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" }, take: 40 });
  return (
    <div className="pg">
      <div className="pg-head"><h1 className="pg-title">UI pickers</h1></div>
      <div className="pg-body">
        <UiDemo people={people.map((p) => ({ id: p.id, name: p.name ?? p.email, hint: p.email }))} />
      </div>
    </div>
  );
}
