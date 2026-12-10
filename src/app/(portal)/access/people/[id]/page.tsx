import { notFound } from "next/navigation";
import { requireAccessManager } from "@/lib/access/guard";
import { getPersonAccess } from "@/lib/access/queries";
import { StudioHead } from "@/app/(portal)/studio";
import { StatusPill } from "@/app/(portal)/access/ui";
import { PersonAccess } from "./person-client";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function PersonAccessPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAccessManager();
  const { id } = await params;
  const data = await getPersonAccess(id);
  if (!data) notFound();
  return (
    <div className="studio-page" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <StudioHead
        title={data.person.name}
        tint="mint"
        subtitle={<span style={{ display: "inline-flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>{data.person.email} <StatusPill status={data.stage} /></span>}
        back={{ href: "/access", label: "Back to Access" }}
      >
        <a href={`/admin/employees/${data.person.id}`} className="btn btn-ghost" style={{ textDecoration: "none" }}>Employee record</a>
      </StudioHead>
      <PersonAccess data={data} />
    </div>
  );
}
