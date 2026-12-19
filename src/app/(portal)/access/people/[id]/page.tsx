import { notFound } from "next/navigation";
import { requireAccessManager } from "@/lib/access/guard";
import { getPersonAccess } from "@/lib/access/queries";
import { AccessHead } from "@/app/(portal)/access/access-nav";
import { Icon, StatusPill } from "@/app/(portal)/access/bits";
import { PersonAccess } from "./person-client";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function PersonAccessPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAccessManager();
  const { id } = await params;
  const data = await getPersonAccess(id);
  if (!data) notFound();
  return (
    <div className="pg">
      <AccessHead
        title={data.person.name}
        subtitle={<>{data.person.email} <StatusPill status={data.stage} /></>}
        back={{ href: "/access", label: "Back to Access" }}
        actions={<a href={`/admin/employees/${data.person.id}`} className="pg-btn">{Icon.personSm}Employee record</a>}
      />
      <div className="pg-body">
        <PersonAccess data={data} />
      </div>
    </div>
  );
}
