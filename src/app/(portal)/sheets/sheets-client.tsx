"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addSheetAction, deleteSheetAction } from "@/app/actions";

export type SheetItem = {
  id: string;
  title: string;
  description: string | null;
  embedUrl: string;
  editUrl: string;
};
export type Campaign = { name: string; sheets: SheetItem[] };

// ── The tabbed browser: campaign chips → sheet-name tabs → embedded view ──
export function SheetsBrowser({
  campaigns,
  canManage,
  initialCampaign,
}: {
  campaigns: Campaign[];
  canManage: boolean;
  initialCampaign?: string;
}) {
  const startIdx = Math.max(0, campaigns.findIndex((c) => c.name === initialCampaign));
  const [campIdx, setCampIdx] = useState(startIdx);
  const camp = campaigns[campIdx] ?? campaigns[0];
  const [sheetId, setSheetId] = useState(campaigns[startIdx]?.sheets[0]?.id ?? "");

  function pickCampaign(i: number) {
    setCampIdx(i);
    setSheetId(campaigns[i]?.sheets[0]?.id ?? "");
  }

  const active = camp?.sheets.find((s) => s.id === sheetId) ?? camp?.sheets[0];

  return (
    <div>
      {/* Campaign chips (only if more than one) */}
      {campaigns.length > 1 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 18 }}>
          {campaigns.map((c, i) => (
            <button
              key={c.name}
              onClick={() => pickCampaign(i)}
              style={{
                fontFamily: "var(--font-sans)", fontSize: 12.5, fontWeight: 600, cursor: "pointer",
                padding: "6px 14px", borderRadius: 999,
                border: `1px solid ${i === campIdx ? "var(--ink)" : "var(--line)"}`,
                background: i === campIdx ? "var(--ink)" : "transparent",
                color: i === campIdx ? "var(--paper)" : "var(--soft)",
              }}
            >
              {c.name}
            </button>
          ))}
        </div>
      )}

      {/* Sheet-name tab bar */}
      <div style={{ display: "flex", gap: 4, overflowX: "auto", borderBottom: "1px solid var(--line)", marginBottom: 16 }}>
        {camp?.sheets.map((s) => {
          const on = s.id === active?.id;
          return (
            <button
              key={s.id}
              onClick={() => setSheetId(s.id)}
              style={{
                fontFamily: "var(--font-sans)", fontSize: 14, fontWeight: on ? 600 : 500,
                whiteSpace: "nowrap", cursor: "pointer", background: "none", border: "none",
                padding: "10px 14px", color: on ? "var(--ink)" : "var(--soft)",
                borderBottom: `2px solid ${on ? "var(--ink)" : "transparent"}`, marginBottom: -1,
              }}
            >
              {s.title}
            </button>
          );
        })}
      </div>

      {active ? (
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
            <div>
              <div className="serif" style={{ fontSize: 20 }}>{active.title}</div>
              {active.description && <div className="faint" style={{ fontSize: 13, marginTop: 2 }}>{active.description}</div>}
            </div>
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              {canManage && <DeleteSheetButton id={active.id} title={active.title} />}
              <a className="btn" href={active.editUrl} target="_blank" rel="noopener noreferrer" style={{ padding: "10px 20px", fontSize: 13 }}>
                Open in Google Sheets ↗
              </a>
            </div>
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
        <p className="muted serif" style={{ fontSize: 16 }}>No sheets in this campaign yet.</p>
      )}
    </div>
  );
}

function DeleteSheetButton({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  return (
    <button
      className="btn btn-ghost"
      style={{ padding: "10px 16px", fontSize: 13 }}
      disabled={pending}
      onClick={() => {
        if (!confirm(`Remove "${title}" from the portal? (The Google Sheet itself is not deleted.)`)) return;
        startT(async () => {
          await deleteSheetAction(id);
          router.refresh();
        });
      }}
    >
      {pending ? "Removing…" : "Remove"}
    </button>
  );
}

// ── Add-sheet form (collapsible), for sheets.manage users ──
export function AddSheetForm() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();

  function submit() {
    setErr("");
    startT(async () => {
      const res = await addSheetAction({ title, url, category, description });
      if (!res.ok) { setErr(res.message || "Couldn’t add the sheet."); return; }
      setTitle(""); setUrl(""); setDescription(""); // keep category for adding several to same campaign
      setOpen(false);
      router.refresh();
    });
  }

  if (!open) {
    return (
      <button className="btn btn-ghost" style={{ padding: "10px 18px", fontSize: 13, marginBottom: 26 }} onClick={() => setOpen(true)}>
        + Add a sheet
      </button>
    );
  }

  return (
    <div className="card" style={{ padding: "22px 22px", marginBottom: 26 }}>
      {err && <div className="badge-err" style={{ display: "block", padding: "9px 12px", borderRadius: 8, fontSize: 13, marginBottom: 16, textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>{err}</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 18 }}>
        <Field label="Sheet name">
          <input style={inp} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Content Calendar" />
        </Field>
        <Field label="Client / Campaign">
          <input style={inp} value={category} onChange={(e) => setCategory(e.target.value)} placeholder="e.g. Veed" />
        </Field>
        <Field label="Google Sheets link">
          <input style={inp} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" />
        </Field>
        <Field label="Description (optional)">
          <input style={inp} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short note" />
        </Field>
      </div>
      <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
        <button className="btn btn-ghost" style={{ padding: "11px 18px", fontSize: 13 }} onClick={() => { setOpen(false); setErr(""); }}>Cancel</button>
        <button className="btn" style={{ padding: "11px 22px", fontSize: 13 }} onClick={submit} disabled={pending}>
          {pending ? "Adding…" : "Add sheet"}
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
