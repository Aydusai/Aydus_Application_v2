"use client";

import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { listCampaignPeopleAction, setCampaignMemberAction } from "@/app/actions";

type Person = { id: string; name: string | null; email: string; isMember: boolean };

/**
 * Who can open a space: tick someone to give them access, untick to take it
 * away. Renaming and deleting live on the space's card on the Spaces page.
 */
export function CampaignMembersModal({
  campaign,
  onClose,
}: {
  campaign: { id: string; name: string };
  onClose: () => void;
}) {
  const router = useRouter();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  // Refreshing the page under the popup after each tick could unmount it; the page catches up once it closes.
  const changed = useRef(false);
  const close = () => { if (changed.current) router.refresh(); onClose(); };
  const closeRef = useRef(close);
  closeRef.current = close;
  const [pending, startT] = useTransition();

  useEffect(() => {
    let alive = true;
    listCampaignPeopleAction(campaign.id).then((res) => {
      if (!alive) return;
      // People with access first, then everyone else; the order is kept while
      // you tick and untick, so nobody jumps from under the pointer.
      if (res.ok) {
        const sorted = [...res.people].sort((a, b) => Number(b.isMember) - Number(a.isMember));
        setPeople(sorted);
      }
      else setErr(res.message);
    });
    return () => {
      alive = false;
    };
  }, [campaign.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeRef.current(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  function toggle(p: Person) {
    const add = !p.isMember;
    setPeople((prev) => prev?.map((x) => (x.id === p.id ? { ...x, isMember: add } : x)) ?? prev);
    startT(async () => {
      const res = await setCampaignMemberAction(campaign.id, p.id, add);
      if (!res.ok) {
        setErr(res.message || "Couldn’t update.");
        setPeople((prev) => prev?.map((x) => (x.id === p.id ? { ...x, isMember: !add } : x)) ?? prev);
      } else changed.current = true;
    });
  }

  const filtered = (people ?? []).filter((p) =>
    `${p.name || ""} ${p.email}`.toLowerCase().includes(q.trim().toLowerCase())
  );
  const count = (people ?? []).filter((p) => p.isMember).length;

  return (
    <div onClick={close} style={overlay}>
      <div role="dialog" aria-modal="true" aria-label={`People in ${campaign.name}`} onClick={(e) => e.stopPropagation()} style={modal}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 4 }}>
          <h3 style={{ fontSize: 22, margin: 0, fontFamily: "var(--font-studio-display)", fontWeight: 700 }}>People</h3>
          <button onClick={close} style={xBtn} aria-label="Close">
            <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <p style={{ fontSize: 14, color: "var(--studio-soft)", margin: "0 0 14px" }}>
          Who can open <strong style={{ color: "var(--studio-ink)" }}>{campaign.name}</strong>{people ? ` · ${count} with access` : ""}
        </p>
        {err && <div className="badge-err" style={bannerStyle}>{err}</div>}

        <input autoComplete="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search people" className="studio-input" style={{ borderRadius: 999 }} />

        <div className="studio-scroll" style={{ marginTop: 10, maxHeight: "50vh", overflowY: "auto", display: "flex", flexDirection: "column", gap: 2 }}>
          {people === null ? (
            <div style={{ fontSize: 14, padding: "10px 4px", color: "var(--studio-soft)" }}>Loading…</div>
          ) : filtered.length === 0 ? (
            <div style={{ fontSize: 14, padding: "10px 4px", color: "var(--studio-soft)" }}>No one matches.</div>
          ) : (
            filtered.map((p) => (
              <Fragment key={p.id}>
              <button type="button" role="checkbox" aria-checked={p.isMember} onClick={() => toggle(p)} disabled={pending} style={row}>
                <span aria-hidden="true" style={{ width: 20, height: 20, borderRadius: 7, flexShrink: 0, display: "grid", placeItems: "center", background: p.isMember ? "var(--studio-blue)" : "var(--studio-ground)", boxShadow: p.isMember ? "none" : "inset 0 0 0 1.5px #C9CDD8" }}>
                  {p.isMember && <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round"><path d="M2 6l3 3 5-5" /></svg>}
                </span>
                <span style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                  <span style={{ display: "block", fontSize: 14.5, fontWeight: 600 }}>{p.name || p.email}</span>
                  {p.name && <span style={{ display: "block", fontSize: 12.5, color: "var(--studio-soft)" }}>{p.email}</span>}
                </span>
              </button>
              </Fragment>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

const overlay: React.CSSProperties = {
  position: "fixed", inset: 0, background: "var(--kb-14161F-a04)", animation: "ui-scrim-in .2s ease", zIndex: 60,
  display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
};
const modal: React.CSSProperties = {
  animation: "ui-sheet-in .3s var(--ease-out)", fontFamily: "var(--font-studio)", color: "var(--studio-ink)",
  background: "var(--kb-FFFFFF)", borderRadius: 22, boxSizing: "border-box",
  padding: 24, width: "100%", maxWidth: 460,
};
const xBtn: React.CSSProperties = { width: 34, height: 34, border: 0, borderRadius: "50%", background: "var(--studio-ground)", cursor: "pointer", color: "var(--studio-soft)", display: "grid", placeItems: "center" };
const row: React.CSSProperties = { display: "flex", alignItems: "center", gap: 12, width: "100%", padding: "10px", border: 0, borderRadius: 14, background: "none", cursor: "pointer", fontFamily: "inherit", color: "inherit" };
const bannerStyle: React.CSSProperties = {
  display: "block", padding: "8px 11px", borderRadius: 12, fontSize: 13, marginBottom: 10,
  textTransform: "none", letterSpacing: 0, fontWeight: 400,
};
