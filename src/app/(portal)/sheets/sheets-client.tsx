"use client";

import { useState, useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addSheetAction, updateSheetAction, deleteSheetAction, reorderSheetsAction } from "@/app/actions";
import { SpaceGoalsTable, activeGoalCount, type GoalItem } from "./goals-client";
import { ExternalPanel, type ExternalMeta } from "./external-client";
import { CreatorsPanel, type CreatorItem } from "./creators-client";

export type SheetItem = {
  id: string;
  title: string;
  description: string | null;
  /** As entered. embedUrl/editUrl are derived from it, so editing needs this. */
  url: string;
  embedUrl: string;
  editUrl: string;
};

type Section = "goals" | "sheets" | "external" | "creators";

// One campaign, with Goals · Sheets · External always, and a fourth Creators
// tab only for a CAMPAIGN-kind space — tracking content creators has nothing
// to do with an internal Division's own work.
export function CampaignView({
  campaignId,
  campaignName,
  kind,
  sheets,
  goals,
  people,
  externalNotes,
  externalMeta,
  creators,
}: {
  campaignId: string;
  campaignName: string;
  kind: string;
  sheets: SheetItem[];
  goals: GoalItem[];
  people: string[];
  externalNotes: string;
  externalMeta: ExternalMeta | null;
  creators: CreatorItem[];
}) {
  const [section, setSection] = useState<Section>("goals");
  const isCampaign = kind === "CAMPAIGN";

  const tabs: { id: Section; label: string; count?: number }[] = [
    { id: "goals", label: "Goals", count: activeGoalCount(goals) || undefined },
    { id: "sheets", label: "Sheets", count: sheets.length || undefined },
    { id: "external", label: "External" },
    ...(isCampaign ? [{ id: "creators" as Section, label: "Creators", count: creators.length || undefined }] : []),
  ];

  return (
    <div>
      {/* Space names are set in capitals wherever they appear — the sidebar, the
          goals table, here — so one space reads the same on every screen. */}
      <h1 style={{ fontSize: "clamp(26px,4.4vw,38px)", marginBottom: 16, letterSpacing: "0.01em", textTransform: "uppercase" }}>{campaignName}</h1>

      {/* Section switcher: Goals · Sheets · External */}
      <div style={{ display: "flex", gap: 26, borderBottom: "1px solid var(--line)", marginBottom: 26 }}>
        {tabs.map((t) => {
          const on = section === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setSection(t.id)}
              style={{
                fontFamily: "var(--font-sans)", fontSize: 15, fontWeight: on ? 700 : 500,
                cursor: "pointer", background: "none", border: "none", padding: "6px 0 12px",
                color: on ? "var(--ink)" : "var(--soft)",
                borderBottom: `2px solid ${on ? "var(--ink)" : "transparent"}`, marginBottom: -1,
              }}
            >
              {t.label}
              {t.count != null && (
                <span className="faint" style={{ fontSize: 12, marginLeft: 7, fontWeight: 500 }}>{t.count}</span>
              )}
            </button>
          );
        })}
      </div>

      {section === "goals" && (
        <SpaceGoalsTable campaignId={campaignId} campaignName={campaignName} goals={goals} people={people} />
      )}
      {section === "sheets" && <SheetsPanel campaignId={campaignId} sheets={sheets} />}
      {section === "external" && <ExternalPanel campaignId={campaignId} notes={externalNotes} meta={externalMeta} />}
      {isCampaign && section === "creators" && <CreatorsPanel campaignId={campaignId} creators={creators} />}
    </div>
  );
}

// ── Sheets section: sheet-name tabs (each with a "⋯" to delete) + a "+" to add ──
function SheetsPanel({ campaignId, sheets }: { campaignId: string; sheets: SheetItem[] }) {
  const router = useRouter();
  const [sheetId, setSheetId] = useState(sheets[0]?.id ?? "");
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [pending, startT] = useTransition();

  // Drag-to-reorder the tabs. Only the grip arms it, so clicking a tab always
  // switches sheets rather than occasionally starting a drag.
  const [dragId, setDragId] = useState<string | null>(null);
  const [armedId, setArmedId] = useState<string | null>(null);
  const sig = sheets.map((x) => x.id).join(",");
  const [order, setOrder] = useState<string[]>(sheets.map((x) => x.id));
  useEffect(() => { setOrder(sheets.map((x) => x.id)); }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const byId = new Map(sheets.map((x) => [x.id, x]));
  const ordered = order.map((id) => byId.get(id)).filter(Boolean) as SheetItem[];

  function dragOver(overId: string) {
    if (!dragId || dragId === overId) return;
    setOrder((prev) => {
      const from = prev.indexOf(dragId);
      const to = prev.indexOf(overId);
      if (from === -1 || to === -1 || from === to) return prev;
      const next = [...prev];
      next.splice(from, 1);
      next.splice(to, 0, dragId);
      return next;
    });
  }

  function dragEnd() {
    setArmedId(null);
    if (!dragId) return;
    setDragId(null);
    const finalOrder = order;
    startT(async () => {
      const res = await reorderSheetsAction(campaignId, finalOrder);
      if (!res.ok) alert(res.message || "Couldn’t reorder.");
      router.refresh();
    });
  }
  const active = sheets.find((s) => s.id === sheetId) ?? sheets[0];
  const editing = sheets.find((s) => s.id === editingId) ?? null;

  useEffect(() => {
    if (!menuId) return;
    const close = () => setMenuId(null);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [menuId]);

  function deleteSheet(id: string, title: string) {
    setMenuId(null);
    if (!confirm(`Delete "${title}" from this campaign? (The Google Sheet itself is not deleted.)`)) return;
    startT(async () => {
      await deleteSheetAction(id);
      if (sheetId === id) setSheetId("");
      router.refresh();
    });
  }

  return (
    <div>
      {/* Sheet-name tabs (each with ⋯) + trailing "+" */}
      <div style={{ display: "flex", gap: 2, flexWrap: "wrap", borderBottom: "1px solid var(--line)", marginBottom: 16 }}>
        {ordered.map((s) => {
          const on = !adding && !editing && s.id === active?.id;
          return (
            <div
              key={s.id}
              draggable={armedId === s.id}
              onDragStart={(e) => { setDragId(s.id); e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", s.id); } catch { /* noop */ } }}
              onDragOver={(e) => { if (dragId) { e.preventDefault(); dragOver(s.id); } }}
              onDrop={(e) => e.preventDefault()}
              onDragEnd={dragEnd}
              style={{ position: "relative", display: "flex", alignItems: "center", borderBottom: `2px solid ${on ? "var(--ink)" : "transparent"}`, marginBottom: -1, opacity: dragId === s.id ? 0.4 : 1 }}
            >
              <span
                onMouseDown={() => setArmedId(s.id)}
                onMouseUp={() => setArmedId(null)}
                title="Drag to reorder"
                style={{ cursor: "grab", color: "var(--faint)", fontSize: 12, padding: "0 2px 0 10px", lineHeight: 1, userSelect: "none" }}
              >
                ⠿
              </span>
              <button
                onClick={() => { setAdding(false); setEditingId(null); setSheetId(s.id); }}
                style={{
                  fontFamily: "var(--font-sans)", fontSize: 14, fontWeight: on ? 600 : 500,
                  whiteSpace: "nowrap", cursor: "pointer", background: "none", border: "none",
                  padding: "10px 4px 10px 8px", color: on ? "var(--ink)" : "var(--soft)",
                }}
              >
                {s.title}
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); setMenuId(menuId === s.id ? null : s.id); }}
                title="Sheet options"
                disabled={pending}
                style={{ background: "none", border: "none", cursor: "pointer", color: "var(--faint)", fontSize: 15, padding: "0 10px 0 2px" }}
              >
                ⋯
              </button>
              {menuId === s.id && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  style={{ position: "absolute", top: "100%", right: 0, marginTop: 4, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10, boxShadow: "0 12px 30px rgba(23,21,15,.12)", zIndex: 20, minWidth: 150, overflow: "hidden" }}
                >
                  <button
                    onClick={() => { setMenuId(null); setAdding(false); setEditingId(s.id); }}
                    style={{ display: "block", width: "100%", textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: "10px 14px", fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--ink)" }}
                  >
                    Edit sheet
                  </button>
                  <div style={{ height: 1, background: "var(--line)" }} />
                  <button
                    onClick={() => deleteSheet(s.id, s.title)}
                    style={{ display: "block", width: "100%", textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: "10px 14px", fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--err)" }}
                  >
                    Delete sheet
                  </button>
                </div>
              )}
            </div>
          );
        })}
        <button
          onClick={() => { setEditingId(null); setAdding(true); }}
          title="Add a sheet"
          style={{
            fontFamily: "var(--font-sans)", fontSize: 18, lineHeight: 1, cursor: "pointer",
            background: "none", border: "none", padding: "8px 14px",
            color: adding ? "var(--ink)" : "var(--soft)",
            borderBottom: `2px solid ${adding ? "var(--ink)" : "transparent"}`, marginBottom: -1,
          }}
        >
          +
        </button>
      </div>

      {adding ? (
        <SheetForm campaignId={campaignId} onDone={() => setAdding(false)} />
      ) : editing ? (
        <SheetForm campaignId={campaignId} sheet={editing} onDone={() => setEditingId(null)} />
      ) : active ? (
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
            <div>
              <div className="serif" style={{ fontSize: 20 }}>{active.title}</div>
              {active.description && <div className="faint" style={{ fontSize: 13, marginTop: 2 }}>{active.description}</div>}
            </div>
            <a className="btn" href={active.editUrl} target="_blank" rel="noopener noreferrer" style={{ padding: "10px 20px", fontSize: 13 }}>
              Open in Google Sheets ↗
            </a>
          </div>

          <iframe
            key={active.id}
            src={active.embedUrl}
            title={active.title}
            style={{ width: "100%", height: "72vh", border: "1px solid var(--line)", borderRadius: 12, background: "var(--sheet)" }}
          />
          <p className="faint" style={{ fontSize: 12, marginTop: 8 }}>
            If the preview is blank, this sheet is private — use <strong>Open in Google Sheets</strong> above (editing always works there).
          </p>
        </div>
      ) : (
        <p className="muted serif" style={{ fontSize: 17 }}>No sheets in this space yet. Click the <strong>+</strong> above to add one.</p>
      )}
    </div>
  );
}

/** Add a sheet, or edit one — same three fields either way. */
function SheetForm({
  campaignId,
  sheet,
  onDone,
}: {
  campaignId: string;
  sheet?: SheetItem;
  onDone: () => void;
}) {
  const router = useRouter();
  const [title, setTitle] = useState(sheet?.title ?? "");
  const [url, setUrl] = useState(sheet?.url ?? "");
  const [description, setDescription] = useState(sheet?.description ?? "");
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();

  function submit() {
    setErr("");
    startT(async () => {
      const res = sheet
        ? await updateSheetAction(sheet.id, { title, url, description })
        : await addSheetAction(campaignId, { title, url, description });
      if (!res.ok) { setErr(res.message || "Couldn’t save the sheet."); return; }
      onDone();
      router.refresh();
    });
  }

  return (
    <div className="card" style={{ padding: "22px 22px" }}>
      <h2 style={{ fontSize: 19, marginBottom: 16 }}>{sheet ? "Edit sheet" : "Add a sheet"}</h2>
      {err && <div className="badge-err" style={{ display: "block", padding: "9px 12px", borderRadius: 8, fontSize: 13, marginBottom: 16, textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>{err}</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 18 }}>
        <Field label="Sheet name">
          <input style={inp} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Content Calendar" />
        </Field>
        <Field label="Google Sheets link">
          <input style={inp} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" />
        </Field>
        <Field label="Description (optional)">
          <input style={inp} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short note" />
        </Field>
      </div>
      <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
        <button className="btn btn-ghost" style={{ padding: "11px 18px", fontSize: 13 }} onClick={onDone}>Cancel</button>
        <button className="btn" style={{ padding: "11px 22px", fontSize: 13 }} onClick={submit} disabled={pending}>
          {pending ? "Saving…" : sheet ? "Save changes" : "Add sheet"}
        </button>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label style={{ display: "block", fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", fontWeight: 600, color: "var(--soft)", margin: "0 0 9px" }}>{label}</label>
      {children}
    </div>
  );
}

const inp: React.CSSProperties = {
  width: "100%", fontFamily: "var(--font-sans)", fontSize: 14.5, color: "var(--ink)",
  background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 8, padding: "10px 12px", outline: "none",
};
