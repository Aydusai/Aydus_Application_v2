"use client";

import { useState, useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createGoalAction,
  updateGoalAction,
  deleteGoalAction,
  setGoalProgressAction,
} from "@/app/actions";

export type GoalFormat = "NUMBER" | "PERCENT" | "CHECK";

export type GoalItem = {
  id: string;
  title: string;
  description: string | null;
  owner: string | null;
  format: GoalFormat;
  unit: string | null;
  current: number;
  target: number;
  deadline: string | null; // ISO
};

export type GoalLogItem = {
  id: string;
  goalTitle: string;
  goalFormat: GoalFormat;
  goalUnit: string | null;
  actorName: string | null;
  fromValue: number;
  toValue: number;
  note: string | null;
  createdAt: string; // ISO
};

// ── formatting helpers (client-safe) ──
function compact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return trim(n / 1_000_000) + "M";
  if (abs >= 1_000) return trim(n / 1_000) + "K";
  return String(n);
}
function trim(x: number): string {
  return (Math.round(x * 10) / 10).toString().replace(/\.0$/, "");
}
function showValue(format: GoalFormat, v: number): string {
  if (format === "CHECK") return v >= 1 ? "Done" : "Open";
  if (format === "PERCENT") return `${v}%`;
  return compact(v);
}
function fraction(g: { format: GoalFormat; current: number; target: number }): number {
  let f: number;
  if (g.format === "CHECK") f = g.current >= 1 ? 1 : 0;
  else if (g.format === "PERCENT") f = g.current / 100;
  else f = g.target > 0 ? g.current / g.target : 0;
  return Math.max(0, Math.min(1, f));
}
function deadlineInfo(iso: string): { label: string; overdue: boolean; soon: boolean } {
  const now = new Date();
  const todayUTC = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const days = Math.round((new Date(iso).getTime() - todayUTC) / 86_400_000);
  if (days < 0) return { label: `${-days}d overdue`, overdue: true, soon: false };
  if (days === 0) return { label: "due today", overdue: false, soon: true };
  if (days === 1) return { label: "due tomorrow", overdue: false, soon: true };
  return { label: `${days}d left`, overdue: false, soon: days <= 3 };
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function shortDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
function logTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
const OK = "var(--ok, #2f9e6b)";

export function GoalsPanel({
  campaignId,
  goals,
  log,
}: {
  campaignId: string;
  goals: GoalItem[];
  log: GoalLogItem[];
}) {
  const [formFor, setFormFor] = useState<GoalItem | "new" | null>(null);

  const overall = goals.length
    ? Math.round((goals.reduce((s, g) => s + fraction(g), 0) / goals.length) * 100)
    : 0;

  // Soonest live deadline (for the banner) — earliest not-yet-complete goal with a date.
  const nextDue = goals
    .filter((g) => g.deadline && fraction(g) < 1)
    .sort((a, b) => new Date(a.deadline!).getTime() - new Date(b.deadline!).getTime())[0];

  return (
    <div>
      {/* Overall progress + add */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 16, flexWrap: "wrap", marginBottom: 22 }}>
        <div>
          <div className="faint" style={{ fontSize: 11, letterSpacing: ".16em", textTransform: "uppercase", fontWeight: 700 }}>Overall progress</div>
          <div className="serif" style={{ fontSize: 46, lineHeight: 1.05, marginTop: 4 }}>
            {overall}<span style={{ fontSize: 24, color: "var(--soft)" }}>%</span>
          </div>
        </div>
        <button className="btn" style={{ padding: "11px 20px", fontSize: 13 }} onClick={() => setFormFor("new")}>+ New goal</button>
      </div>

      {nextDue && (() => {
        const di = deadlineInfo(nextDue.deadline!);
        return (
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 16px", marginBottom: 22, borderRadius: 10, border: `1px solid ${di.overdue ? "var(--err-ln)" : "var(--line)"}`, background: di.overdue ? "rgba(180,40,30,.05)" : "var(--panel)" }}>
            <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: di.overdue ? "var(--err)" : "var(--soft)" }}>
              {nextDue.title}
            </span>
            <span className="faint" style={{ fontSize: 13 }}>· {di.label}{nextDue.owner ? ` · ${nextDue.owner}` : ""}</span>
          </div>
        );
      })()}

      {goals.length === 0 ? (
        <div className="card" style={{ padding: "34px 24px", textAlign: "center" }}>
          <p className="serif muted" style={{ fontSize: 18, margin: "0 0 4px" }}>No goals yet.</p>
          <p className="faint" style={{ fontSize: 14, margin: 0 }}>Add your first goal with <strong>+ New goal</strong> to start tracking progress.</p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column" }}>
          {goals.map((g, i) => (
            <GoalRow key={g.id} goal={g} index={i} onEdit={() => setFormFor(g)} />
          ))}
        </div>
      )}

      {log.length > 0 && <UpdateLog log={log} />}

      {formFor && (
        <GoalFormModal
          campaignId={campaignId}
          goal={formFor === "new" ? null : formFor}
          onClose={() => setFormFor(null)}
        />
      )}
    </div>
  );
}

function GoalRow({ goal, index, onEdit }: { goal: GoalItem; index: number; onEdit: () => void }) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [updating, setUpdating] = useState(false);
  const [menu, setMenu] = useState(false);
  const [val, setVal] = useState(String(goal.current));
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(false);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [menu]);

  const f = fraction(goal);
  const done = f >= 1;
  const di = goal.deadline ? deadlineInfo(goal.deadline) : null;

  function save(value: number, noteText: string) {
    startT(async () => {
      const res = await setGoalProgressAction(goal.id, value, noteText);
      if (!res.ok) { alert(res.message || "Couldn’t update."); return; }
      setUpdating(false);
      setNote("");
      router.refresh();
    });
  }

  function remove() {
    setMenu(false);
    if (!confirm(`Delete the goal "${goal.title}"? Its update history will be removed too.`)) return;
    startT(async () => {
      const res = await deleteGoalAction(goal.id);
      if (!res.ok) { alert(res.message || "Couldn’t delete."); return; }
      router.refresh();
    });
  }

  return (
    <div style={{ borderTop: index === 0 ? "1px solid var(--line)" : "none", borderBottom: "1px solid var(--line)", padding: "18px 2px" }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 16 }}>
        <div className="faint" style={{ fontSize: 13, fontWeight: 600, width: 22, paddingTop: 3, flexShrink: 0 }}>
          {String(index + 1).padStart(2, "0")}
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
            <span style={{ fontSize: 17, fontWeight: 600, color: "var(--ink)" }}>{goal.title}</span>
            {goal.owner && <span className="faint" style={{ fontSize: 12.5 }}>{goal.owner}</span>}
            {di && (
              <span style={{ fontSize: 12.5, fontWeight: 600, color: di.overdue ? "var(--err)" : di.soon ? "#a8710f" : "var(--soft)" }}>
                {di.label}
              </span>
            )}
          </div>
          {goal.description && <div className="muted serif" style={{ fontSize: 14.5, marginTop: 3 }}>{goal.description}</div>}

          {/* progress bar */}
          <div style={{ marginTop: 12, height: 7, borderRadius: 999, background: "var(--panel)", overflow: "hidden" }}>
            <div style={{ height: "100%", width: `${f * 100}%`, background: done ? OK : "var(--ink)", borderRadius: 999, transition: "width .25s ease" }} />
          </div>
        </div>

        {/* value + actions */}
        <div style={{ flexShrink: 0, textAlign: "right", minWidth: 96 }}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "flex-end", gap: 4 }}>
            <span className="serif" style={{ fontSize: 26, color: done ? OK : "var(--ink)", lineHeight: 1 }}>
              {showValue(goal.format, goal.current)}
            </span>
            {goal.format === "NUMBER" && (
              <span className="faint" style={{ fontSize: 14 }}>/ {showValue(goal.format, goal.target)}</span>
            )}
          </div>
          {goal.format === "NUMBER" && goal.unit && <div className="faint" style={{ fontSize: 11, marginTop: 2 }}>{goal.unit}</div>}

          <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", marginTop: 10, position: "relative" }}>
            {goal.format === "CHECK" ? (
              <button
                disabled={pending}
                onClick={() => save(done ? 0 : 1, "")}
                style={miniBtn(done)}
              >
                {done ? "Reopen" : "Mark done"}
              </button>
            ) : (
              <button disabled={pending} onClick={() => { setUpdating((v) => !v); setVal(String(goal.current)); }} style={miniBtn(false)}>
                Update
              </button>
            )}
            <button
              onClick={(e) => { e.stopPropagation(); setMenu((v) => !v); }}
              title="Goal options"
              style={{ background: "none", border: "none", cursor: "pointer", color: "var(--faint)", fontSize: 16, padding: "0 2px" }}
            >
              ⋯
            </button>
            {menu && (
              <div onClick={(e) => e.stopPropagation()} style={{ position: "absolute", top: "100%", right: 0, marginTop: 6, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10, boxShadow: "0 12px 30px rgba(23,21,15,.12)", zIndex: 20, minWidth: 140, overflow: "hidden" }}>
                <button onClick={() => { setMenu(false); onEdit(); }} style={menuItem("var(--ink)")}>Edit goal</button>
                <button onClick={remove} style={menuItem("var(--err)")}>Delete goal</button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* inline update form for NUMBER / PERCENT */}
      {updating && goal.format !== "CHECK" && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 14, marginLeft: 38 }}>
          <input
            type="number"
            autoFocus
            value={val}
            onChange={(e) => setVal(e.target.value)}
            style={{ width: 120, fontFamily: "var(--font-sans)", fontSize: 14, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--paper)", outline: "none" }}
            placeholder={goal.format === "PERCENT" ? "0–100" : "New total"}
          />
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note (optional)"
            style={{ flex: "1 1 180px", minWidth: 140, fontFamily: "var(--font-sans)", fontSize: 14, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--paper)", outline: "none" }}
          />
          <button className="btn" style={{ padding: "9px 16px", fontSize: 13 }} disabled={pending} onClick={() => save(Number(val), note)}>
            {pending ? "Saving…" : "Save"}
          </button>
          <button className="btn btn-ghost" style={{ padding: "9px 14px", fontSize: 13 }} onClick={() => setUpdating(false)}>Cancel</button>
        </div>
      )}
    </div>
  );
}

function UpdateLog({ log }: { log: GoalLogItem[] }) {
  return (
    <div style={{ marginTop: 40 }}>
      <div className="faint" style={{ fontSize: 11, letterSpacing: ".16em", textTransform: "uppercase", fontWeight: 700, marginBottom: 4 }}>Update log</div>
      <p className="faint" style={{ fontSize: 12.5, margin: "0 0 14px" }}>Every change, who made it, and when.</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        {log.map((u) => (
          <div key={u.id} style={{ display: "flex", gap: 12, padding: "9px 0", borderTop: "1px solid var(--line)", fontSize: 13.5, alignItems: "baseline" }}>
            <span className="faint" style={{ fontSize: 12, whiteSpace: "nowrap", minWidth: 120 }}>{logTime(u.createdAt)}</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <strong>{u.actorName || "Someone"}</strong> set <strong>{u.goalTitle}</strong>:{" "}
              {showValue(u.goalFormat, u.fromValue)} → {showValue(u.goalFormat, u.toValue)}
              {u.goalFormat === "NUMBER" && u.goalUnit ? ` ${u.goalUnit}` : ""}
              {u.note && <span className="muted serif" style={{ fontSize: 14 }}> — “{u.note}”</span>}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Add / edit goal modal ──
function GoalFormModal({ campaignId, goal, onClose }: { campaignId: string; goal: GoalItem | null; onClose: () => void }) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [err, setErr] = useState("");
  const [title, setTitle] = useState(goal?.title ?? "");
  const [owner, setOwner] = useState(goal?.owner ?? "");
  const [description, setDescription] = useState(goal?.description ?? "");
  const [format, setFormat] = useState<GoalFormat>(goal?.format ?? "NUMBER");
  const [unit, setUnit] = useState(goal?.unit ?? "");
  const [target, setTarget] = useState(goal ? String(goal.target) : "10");
  const [deadline, setDeadline] = useState(goal?.deadline ? goal.deadline.slice(0, 10) : "");

  function submit() {
    setErr("");
    const input = {
      title,
      owner,
      description,
      format,
      unit,
      target: format === "NUMBER" ? Number(target) || 1 : format === "PERCENT" ? 100 : 1,
      deadline,
    };
    startT(async () => {
      const res = goal ? await updateGoalAction(goal.id, input) : await createGoalAction(campaignId, input);
      if (!res.ok) { setErr(res.message || "Couldn’t save the goal."); return; }
      onClose();
      router.refresh();
    });
  }

  return (
    <div onClick={onClose} style={overlay}>
      <div onClick={(e) => e.stopPropagation()} style={modal}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h3 style={{ fontSize: 19, margin: 0 }}>{goal ? "Edit goal" : "New goal"}</h3>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 15, color: "var(--soft)" }} aria-label="Close">✕</button>
        </div>
        {err && <div className="badge-err" style={{ display: "block", padding: "9px 12px", borderRadius: 8, fontSize: 13, marginBottom: 14, textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>{err}</div>}

        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Labeled label="Goal">
            <input style={fInp} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Sales hire" autoFocus />
          </Labeled>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
            <Labeled label="Owner (optional)">
              <input style={fInp} value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="e.g. Matthew" />
            </Labeled>
            <Labeled label="Deadline (optional)">
              <input style={fInp} type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
            </Labeled>
          </div>

          <Labeled label="Description (optional)">
            <input style={fInp} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short context" />
          </Labeled>

          <div style={{ display: "grid", gridTemplateColumns: format === "NUMBER" ? "1fr 1fr 1fr" : "1fr", gap: 14 }}>
            <Labeled label="Type">
              <select style={fInp} value={format} onChange={(e) => setFormat(e.target.value as GoalFormat)}>
                <option value="NUMBER">Number / count</option>
                <option value="PERCENT">Percentage</option>
                <option value="CHECK">Done / not done</option>
              </select>
            </Labeled>
            {format === "NUMBER" && (
              <>
                <Labeled label="Target">
                  <input style={fInp} type="number" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="e.g. 10000000" />
                </Labeled>
                <Labeled label="Unit (optional)">
                  <input style={fInp} value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="views, hires…" />
                </Labeled>
              </>
            )}
          </div>
          {format === "PERCENT" && <p className="faint" style={{ fontSize: 12, margin: "-4px 0 0" }}>Tracks 0–100%.</p>}
          {format === "CHECK" && <p className="faint" style={{ fontSize: 12, margin: "-4px 0 0" }}>A simple done / not-done milestone.</p>}
        </div>

        <div style={{ display: "flex", gap: 10, marginTop: 22, justifyContent: "flex-end" }}>
          <button className="btn btn-ghost" style={{ padding: "10px 16px", fontSize: 13 }} onClick={onClose}>Cancel</button>
          <button className="btn" style={{ padding: "10px 20px", fontSize: 13 }} disabled={pending} onClick={submit}>
            {pending ? "Saving…" : goal ? "Save changes" : "Add goal"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label style={{ display: "block", fontSize: 11, letterSpacing: ".12em", textTransform: "uppercase", fontWeight: 600, color: "var(--soft)", margin: "0 0 7px" }}>{label}</label>
      {children}
    </div>
  );
}

function miniBtn(active: boolean): React.CSSProperties {
  return {
    border: `1px solid ${active ? OK : "var(--line)"}`,
    background: active ? "rgba(47,158,107,.08)" : "var(--sheet)",
    color: active ? OK : "var(--soft)",
    borderRadius: 8, padding: "6px 12px", fontSize: 12.5, fontWeight: 600, cursor: "pointer",
    fontFamily: "var(--font-sans)",
  };
}
function menuItem(color: string): React.CSSProperties {
  return { display: "block", width: "100%", textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: "10px 14px", fontFamily: "var(--font-sans)", fontSize: 13.5, color };
}

const overlay: React.CSSProperties = {
  position: "fixed", inset: 0, background: "rgba(23,21,15,.4)", zIndex: 60,
  display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
};
const modal: React.CSSProperties = {
  background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 16,
  padding: "24px 24px", width: "100%", maxWidth: 520, maxHeight: "88vh", overflowY: "auto",
};
const fInp: React.CSSProperties = {
  width: "100%", fontFamily: "var(--font-sans)", fontSize: 14.5, color: "var(--ink)",
  background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 8, padding: "10px 12px", outline: "none",
};
