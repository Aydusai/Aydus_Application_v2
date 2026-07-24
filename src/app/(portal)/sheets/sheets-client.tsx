"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addSheetAction, deleteSheetAction, deleteCampaignAction } from "@/app/actions";

export type SheetItem = {
  id: string;
  title: string;
  description: string | null;
  embedUrl: string;
  editUrl: string;
};

// One campaign: sheet-name tabs → embedded view; add/remove sheets; delete campaign.
export function CampaignView({
  campaignId,
  campaignName,
  sheets,
}: {
  campaignId: string;
  campaignName: string;
  sheets: SheetItem[];
}) {
  const [sheetId, setSheetId] = useState(sheets[0]?.id ?? "");
  const active = sheets.find((s) => s.id === sheetId) ?? sheets[0];

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div className="eyebrow"><span>Aydus</span><span className="dot" /><span>Campaign</span></div>
        <DeleteCampaignButton campaignId={campaignId} campaignName={campaignName} />
      </div>
      <hr className="rule" style={{ margin: "18px 0 24px" }} />

      <h1 style={{ fontSize: "clamp(28px,5vw,40px)", marginBottom: 20 }}>{campaignName}</h1>

      <AddSheetForm campaignId={campaignId} />

      {sheets.length === 0 ? (
        <p className="muted serif" style={{ fontSize: 17 }}>No sheets in this campaign yet. Add one above.</p>
      ) : (
        <>
          {/* Sheet-name tab bar */}
          <div style={{ display: "flex", gap: 4, overflowX: "auto", borderBottom: "1px solid var(--line)", marginBottom: 16, marginTop: 6 }}>
            {sheets.map((s) => {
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

          {active && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
                <div>
                  <div className="serif" style={{ fontSize: 20 }}>{active.title}</div>
                  {active.description && <div className="faint" style={{ fontSize: 13, marginTop: 2 }}>{active.description}</div>}
                </div>
                <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  <DeleteSheetButton id={active.id} title={active.title} />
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
          )}
        </>
      )}
    </div>
  );
}

function DeleteCampaignButton({ campaignId, campaignName }: { campaignId: string; campaignName: string }) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  return (
    <button
      className="btn btn-ghost"
      style={{ padding: "8px 14px", fontSize: 12.5 }}
      disabled={pending}
      onClick={() => {
        if (!confirm(`Delete the "${campaignName}" campaign and all its sheet links? (The Google Sheets themselves are not deleted.)`)) return;
        startT(async () => {
          const res = await deleteCampaignAction(campaignId);
          if (res.ok) { router.push("/sheets"); router.refresh(); }
          else alert(res.message);
        });
      }}
    >
      {pending ? "Deleting…" : "Delete campaign"}
    </button>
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
        if (!confirm(`Remove "${title}" from this campaign? (The Google Sheet itself is not deleted.)`)) return;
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

function AddSheetForm({ campaignId }: { campaignId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();

  function submit() {
    setErr("");
    startT(async () => {
      const res = await addSheetAction(campaignId, { title, url, description });
      if (!res.ok) { setErr(res.message || "Couldn’t add the sheet."); return; }
      setTitle(""); setUrl(""); setDescription("");
      setOpen(false);
      router.refresh();
    });
  }

  if (!open) {
    return (
      <button className="btn btn-ghost" style={{ padding: "10px 18px", fontSize: 13, marginBottom: 24 }} onClick={() => setOpen(true)}>
        + Add a sheet
      </button>
    );
  }

  return (
    <div className="card" style={{ padding: "22px 22px", marginBottom: 24 }}>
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
