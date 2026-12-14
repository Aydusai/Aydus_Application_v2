"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { listBoardPeopleAction, setBoardMemberAction, deleteBoardAction, renameBoardAction } from "@/app/actions";

type Person = { id: string; name: string | null; email: string; isMember: boolean };

export function BoardMembersModal({
  board,
  canDelete,
  onClose,
}: {
  board: { id: string; name: string };
  canDelete: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [deleting, startDelete] = useTransition();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [pending, startT] = useTransition();
  const [name, setName] = useState(board.name);
  const [renaming, startRename] = useTransition();

  function rename() {
    const n = name.trim();
    if (!n || n === board.name) return;
    setErr("");
    startRename(async () => {
      const res = await renameBoardAction(board.id, n);
      if (!res.ok) setErr(res.message || "Couldn’t rename the board.");
      else router.refresh();
    });
  }

  useEffect(() => {
    let alive = true;
    listBoardPeopleAction(board.id).then((res) => {
      if (!alive) return;
      if (res.ok) setPeople(res.people);
      else setErr(res.message);
    });
    return () => {
      alive = false;
    };
  }, [board.id]);

  function toggle(p: Person) {
    const add = !p.isMember;
    setPeople((prev) => prev?.map((x) => (x.id === p.id ? { ...x, isMember: add } : x)) ?? prev);
    startT(async () => {
      const res = await setBoardMemberAction(board.id, p.id, add);
      if (!res.ok) {
        setErr(res.message || "Couldn’t update.");
        setPeople((prev) => prev?.map((x) => (x.id === p.id ? { ...x, isMember: !add } : x)) ?? prev);
      } else {
        router.refresh();
      }
    });
  }

  const filtered = (people ?? []).filter((p) =>
    `${p.name || ""} ${p.email}`.toLowerCase().includes(q.trim().toLowerCase())
  );

  return (
    <div onClick={onClose} style={overlay}>
      <div onClick={(e) => e.stopPropagation()} style={modal}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
          <h3 style={{ fontSize: 18, margin: 0 }}>People · {board.name}</h3>
          <button onClick={onClose} style={xBtn} aria-label="Close">✕</button>
        </div>
        {err && <div className="badge-err" style={bannerStyle}>{err}</div>}

        <label style={fieldLabel}>Board name</label>
        <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
          <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") rename(); }} style={inp} />
          <button
            className="btn"
            style={{ padding: "9px 16px", fontSize: 13, whiteSpace: "nowrap" }}
            disabled={renaming || !name.trim() || name.trim() === board.name}
            onClick={rename}
          >
            {renaming ? "…" : "Rename"}
          </button>
        </div>

        <div style={{ height: 1, background: "var(--line)", margin: "0 0 14px" }} />

        <p className="faint" style={{ fontSize: 12.5, margin: "0 0 14px" }}>
          Tick people who can see and use this board. Everyone on it can add, move, and remove tasks.
        </p>

        <input autoComplete="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people…" style={inp} />

        <div style={{ marginTop: 12, maxHeight: "50vh", overflowY: "auto", display: "flex", flexDirection: "column", gap: 2 }}>
          {people === null ? (
            <div className="faint" style={{ fontSize: 13, padding: "10px 2px" }}>Loading…</div>
          ) : filtered.length === 0 ? (
            <div className="faint" style={{ fontSize: 13, padding: "10px 2px" }}>No people found.</div>
          ) : (
            filtered.map((p) => (
              <label key={p.id} style={row}>
                <input type="checkbox" checked={p.isMember} onChange={() => toggle(p)} disabled={pending} style={{ width: 16, height: 16 }} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ fontSize: 14, fontWeight: 500 }}>{p.name || p.email}</span>
                  {p.name && <span className="faint" style={{ fontSize: 12, marginLeft: 8 }}>{p.email}</span>}
                </span>
              </label>
            ))
          )}
        </div>

        {canDelete && (<>
        <div style={{ height: 1, background: "var(--line)", margin: "16px 0 14px" }} />
        <button
          disabled={deleting}
          onClick={() => {
            if (!confirm(`Delete the "${board.name}" board and all its tasks? This can’t be undone.`)) return;
            startDelete(async () => {
              const res = await deleteBoardAction(board.id);
              if (res.ok) { onClose(); router.push("/kanban"); router.refresh(); }
              else setErr(res.message || "Couldn’t delete the board.");
            });
          }}
          style={{ background: "none", border: "1px solid var(--err-ln)", color: "var(--err)", borderRadius: 8, padding: "9px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "var(--font-sans)" }}
        >
          {deleting ? "Deleting…" : "Delete board"}
        </button>
        </>)}
      </div>
    </div>
  );
}

const overlay: React.CSSProperties = {
  position: "fixed", inset: 0, background: "rgba(145,128,240,0.4)", animation: "ui-scrim-in .2s ease", zIndex: 60,
  display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
};
const modal: React.CSSProperties = {
  animation: "ui-sheet-in .3s var(--ease-out)",
  background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 16,
  padding: "24px 24px", width: "100%", maxWidth: 440,
};
const xBtn: React.CSSProperties = { background: "none", border: "none", cursor: "pointer", fontSize: 15, color: "var(--soft)" };
const row: React.CSSProperties = { display: "flex", alignItems: "center", gap: 10, padding: "9px 8px", borderRadius: 8, cursor: "pointer" };
const inp: React.CSSProperties = {
  width: "100%", fontFamily: "var(--font-sans)", fontSize: 14, padding: "9px 11px",
  borderRadius: 8, border: "1px solid var(--line)", background: "var(--paper)", outline: "none",
};
const bannerStyle: React.CSSProperties = {
  display: "block", padding: "8px 11px", borderRadius: 8, fontSize: 12.5, marginBottom: 10,
  textTransform: "none", letterSpacing: 0, fontWeight: 400,
};
const fieldLabel: React.CSSProperties = {
  display: "block", fontSize: 11, letterSpacing: ".12em", textTransform: "uppercase",
  fontWeight: 600, color: "var(--soft)", margin: "2px 0 7px",
};
