"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addTaskAction, deleteTaskAction, moveTaskAction } from "@/app/actions";

export type TaskStatus = "NOT_STARTED" | "IN_PROGRESS" | "COMPLETE";

export interface BoardTask {
  id: string;
  title: string;
  status: TaskStatus;
}

const COLUMNS: { id: TaskStatus; label: string; dot: string }[] = [
  { id: "NOT_STARTED", label: "Not started", dot: "var(--soft)" },
  { id: "IN_PROGRESS", label: "In Progress", dot: "var(--accent, #4b3fd6)" },
  { id: "COMPLETE", label: "Complete", dot: "var(--ok, #2f9e6b)" },
];

export function BoardView({
  boardId,
  boardName,
  isPersonal,
  isMyOwnBoard,
  canEdit,
  tasks,
}: {
  boardId: string;
  boardName: string;
  isPersonal: boolean;
  isMyOwnBoard: boolean;
  canEdit: boolean;
  tasks: BoardTask[];
}) {
  const router = useRouter();
  // The server (via router.refresh) is the source of truth for tasks; we keep
  // only the draft inputs and a pending flag locally. Optimistic client state
  // would drift from real DB ids after a refresh, so we deliberately re-fetch.
  const [pending, startT] = useTransition();
  const [drafts, setDrafts] = useState<Record<TaskStatus, string>>({
    NOT_STARTED: "",
    IN_PROGRESS: "",
    COMPLETE: "",
  });

  function addTask(status: TaskStatus, e: React.FormEvent) {
    e.preventDefault();
    const title = (drafts[status] || "").trim();
    if (!title) return;
    setDrafts((d) => ({ ...d, [status]: "" }));
    startT(async () => {
      const res = await addTaskAction(boardId, title, status);
      if (!res.ok) {
        setDrafts((d) => ({ ...d, [status]: title })); // restore on failure
        alert(res.message || "Couldn’t add that task.");
      } else {
        router.refresh();
      }
    });
  }

  function removeTask(id: string) {
    startT(async () => {
      const res = await deleteTaskAction(id);
      if (!res.ok) alert(res.message || "Couldn’t remove that task.");
      else router.refresh();
    });
  }

  function moveTask(id: string, status: TaskStatus) {
    startT(async () => {
      const res = await moveTaskAction(id, status);
      if (!res.ok) alert(res.message || "Couldn’t move that task.");
      else router.refresh();
    });
  }

  return (
    <div>
      <h1 style={{ fontSize: "clamp(28px,4.5vw,40px)", marginBottom: 6 }}>{boardName}</h1>
      <p className="serif muted" style={{ fontSize: 17, margin: "0 0 26px" }}>
        {isPersonal
          ? isMyOwnBoard
            ? "Your personal board. Track your tasks across the three stages."
            : "A teammate’s personal board."
          : "A shared board. Add people from the “⋯” next to its name in the sidebar."}
      </p>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
          gap: 18,
          alignItems: "start",
        }}
      >
        {COLUMNS.map((col) => {
          const colTasks = tasks.filter((t) => t.status === col.id);
          return (
            <div
              key={col.id}
              className="card"
              style={{ background: "var(--sheet)", padding: "16px 14px", minHeight: 320, display: "flex", flexDirection: "column" }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingBottom: 12, marginBottom: 14, borderBottom: "1px solid var(--line)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ width: 8, height: 8, borderRadius: "50%", background: col.dot }} />
                  <h3 style={{ fontSize: 15, fontWeight: 600 }}>{col.label}</h3>
                </div>
                <span className="badge" style={{ fontSize: 11, padding: "2px 8px", fontWeight: 700 }}>{colTasks.length}</span>
              </div>

              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 10 }}>
                {colTasks.length === 0 && (
                  <div style={{ padding: "22px 12px", textAlign: "center", color: "var(--faint)", fontSize: 13, border: "1px dashed var(--line)", borderRadius: "var(--radius)" }}>
                    Nothing here yet
                  </div>
                )}
                {colTasks.map((t) => {
                  const idx = COLUMNS.findIndex((c) => c.id === col.id);
                  const prevCol = COLUMNS[idx - 1];
                  const nextCol = COLUMNS[idx + 1];
                  return (
                    <div
                      key={t.id}
                      style={{ background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 12, padding: "12px 12px", display: "flex", flexDirection: "column", gap: 8 }}
                    >
                      <div style={{ fontSize: 14, color: "var(--ink)", lineHeight: 1.4, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{t.title}</div>
                      {canEdit && (
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                          <div style={{ display: "flex", gap: 4 }}>
                            {prevCol && (
                              <button disabled={pending} onClick={() => moveTask(t.id, prevCol.id)} title={`Move to ${prevCol.label}`} style={moveBtn}>←</button>
                            )}
                            {nextCol && (
                              <button disabled={pending} onClick={() => moveTask(t.id, nextCol.id)} title={`Move to ${nextCol.label}`} style={moveBtn}>→</button>
                            )}
                          </div>
                          <button
                            disabled={pending}
                            onClick={() => removeTask(t.id)}
                            title="Remove task"
                            style={{ background: "none", border: "none", cursor: "pointer", color: "var(--faint)", fontSize: 16, lineHeight: 1, padding: 2 }}
                            onMouseOver={(e) => (e.currentTarget.style.color = "var(--err)")}
                            onMouseOut={(e) => (e.currentTarget.style.color = "var(--faint)")}
                          >
                            ×
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {canEdit && (
                <form onSubmit={(e) => addTask(col.id, e)} style={{ marginTop: 12 }}>
                  <input
                    value={drafts[col.id]}
                    onChange={(e) => setDrafts((d) => ({ ...d, [col.id]: e.target.value }))}
                    disabled={pending}
                    placeholder="+ Add a task"
                    style={{ width: "100%", fontFamily: "var(--font-sans)", fontSize: 13, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--paper)", outline: "none" }}
                  />
                </form>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const moveBtn: React.CSSProperties = {
  border: "1px solid var(--line)",
  background: "var(--sheet)",
  borderRadius: 6,
  padding: "2px 8px",
  fontSize: 12,
  fontWeight: 600,
  cursor: "pointer",
  color: "var(--soft)",
};
