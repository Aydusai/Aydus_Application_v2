import { redirect } from "next/navigation";
import { requireUser, can, parseSheetUrl } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { SheetsBrowser, AddSheetForm, type Campaign, type SheetItem } from "./sheets-client";

export default async function SheetsPage({
  searchParams,
}: {
  searchParams: Promise<{ campaign?: string }>;
}) {
  const user = await requireUser();
  if (!can(user, "sheets.view") && !can(user, "sheets.manage")) redirect("/?denied=1");
  const canManage = can(user, "sheets.manage");
  const { campaign } = await searchParams;

  const rows = await prisma.sheet.findMany({ orderBy: [{ category: "asc" }, { title: "asc" }] });

  // Group sheets by campaign (category).
  const groups = new Map<string, SheetItem[]>();
  for (const s of rows) {
    const p = parseSheetUrl(s.url);
    const item: SheetItem = { id: s.id, title: s.title, description: s.description, embedUrl: p.embedUrl, editUrl: p.editUrl };
    const key = s.category?.trim() || "Uncategorized";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }
  const campaigns: Campaign[] = [...groups.entries()].map(([name, sheets]) => ({ name, sheets }));

  return (
    <div style={{ maxWidth: 980 }}>
      <div className="eyebrow"><span>Aydus</span><span className="dot" /><span>Sheets</span></div>
      <hr className="rule" style={{ margin: "18px 0 26px" }} />

      <h1 style={{ fontSize: "clamp(30px,5vw,42px)", marginBottom: 10 }}>Sheets.</h1>
      <p className="serif muted" style={{ fontSize: 18, margin: "0 0 28px", maxWidth: "56ch" }}>
        Every client-campaign sheet in one place. Pick a sheet tab to preview it here, or open it in Google Sheets to edit.
      </p>

      {canManage && <AddSheetForm />}

      {campaigns.length === 0 ? (
        <p className="muted serif" style={{ fontSize: 17 }}>
          No sheets yet.{canManage ? " Use “Add a sheet” above to add your first one." : " Ask an admin to add some."}
        </p>
      ) : (
        <SheetsBrowser key={campaign ?? "all"} campaigns={campaigns} canManage={canManage} initialCampaign={campaign} />
      )}
    </div>
  );
}
