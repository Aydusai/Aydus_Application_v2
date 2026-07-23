"use client";

import { useState, useEffect } from "react";
import type { SessionUser } from "@/lib/core";

export type TaskPriority = "HIGH" | "MEDIUM" | "LOW";
export type TaskColumn = "TODO" | "IN_PROGRESS" | "IN_REVIEW" | "DONE";

export interface KanbanTask {
  id: string;
  title: string;
  description: string;
  tag: string;
  priority: TaskPriority;
  column: TaskColumn;
  assignee: string;
  dueDate?: string;
  createdAt: string;
}

const INITIAL_TASKS: KanbanTask[] = [
  {
    id: "task-1",
    title: "Q3 Leave Policy & Entitlement Review",
    description: "Audit working days calculation, rollover rules, and team entitlement balance for Q3.",
    tag: "HR",
    priority: "HIGH",
    column: "IN_PROGRESS",
    assignee: "HR Manager",
    dueDate: "2026-08-01",
    createdAt: "2026-07-20",
  },
  {
    id: "task-2",
    title: "Side Menu & Navigation Architecture",
    description: "Implement responsive sidebar navigation for Time Off, Administration, and Modules.",
    tag: "Product",
    priority: "HIGH",
    column: "DONE",
    assignee: "Sathya Bhargav",
    dueDate: "2026-07-23",
    createdAt: "2026-07-22",
  },
  {
    id: "task-3",
    title: "Automated Email Digest for Pending Approvals",
    description: "Send daily automated summaries to approvers with quick decision action links.",
    tag: "Feature",
    priority: "MEDIUM",
    column: "IN_REVIEW",
    assignee: "Dev Team",
    dueDate: "2026-08-05",
    createdAt: "2026-07-21",
  },
  {
    id: "task-4",
    title: "Quarterly Platform Security & Role Audit",
    description: "Verify role permission matrices, super admin protections, and security audit log entries.",
    tag: "Admin",
    priority: "HIGH",
    column: "TODO",
    assignee: "Super Admin",
    dueDate: "2026-08-15",
    createdAt: "2026-07-23",
  },
  {
    id: "task-5",
    title: "Google Calendar & Slack Absence Sync",
    description: "Automatically reflect approved leave requests as out-of-office events in Google Calendar.",
    tag: "Integration",
    priority: "MEDIUM",
    column: "TODO",
    assignee: "Dev Team",
    dueDate: "2026-08-20",
    createdAt: "2026-07-23",
  },
];

const COLUMNS: { id: TaskColumn; label: string; dotColor: string }[] = [
  { id: "TODO", label: "To Do", dotColor: "var(--soft)" },
  { id: "IN_PROGRESS", label: "In Progress", dotColor: "var(--accent)" },
  { id: "IN_REVIEW", label: "In Review", dotColor: "var(--warn)" },
  { id: "DONE", label: "Done", dotColor: "var(--ok)" },
];

const TAGS = ["All", "HR", "Product", "Admin", "Feature", "Integration"];

export function KanbanClient({ user }: { user: SessionUser }) {
  const [tasks, setTasks] = useState<KanbanTask[]>(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("aydus_kanban_tasks");
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch {
          // fallback
        }
      }
    }
    return INITIAL_TASKS;
  });

  const [selectedTag, setSelectedTag] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);

  // New task form state
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newTag, setNewTag] = useState("HR");
  const [newPriority, setNewPriority] = useState<TaskPriority>("MEDIUM");
  const [newColumn, setNewColumn] = useState<TaskColumn>("TODO");
  const [newAssignee, setNewAssignee] = useState(user.name || user.email || "Employee");

  useEffect(() => {
    if (typeof window !== "undefined") {
      localStorage.setItem("aydus_kanban_tasks", JSON.stringify(tasks));
    }
  }, [tasks]);

  const filteredTasks = tasks.filter((t) => {
    const matchesTag = selectedTag === "All" || t.tag === selectedTag;
    const matchesSearch =
      t.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.assignee.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesTag && matchesSearch;
  });

  const moveTask = (taskId: string, targetColumn: TaskColumn) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, column: targetColumn } : t))
    );
  };

  const deleteTask = (taskId: string) => {
    if (confirm("Delete this task card?")) {
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
    }
  };

  const createTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;

    const newTask: KanbanTask = {
      id: `task-${Date.now()}`,
      title: newTitle.trim(),
      description: newDesc.trim(),
      tag: newTag,
      priority: newPriority,
      column: newColumn,
      assignee: newAssignee.trim() || user.name || "Employee",
      createdAt: new Date().toISOString().split("T")[0],
    };

    setTasks((prev) => [newTask, ...prev]);
    setNewTitle("");
    setNewDesc("");
    setIsModalOpen(false);
  };

  return (
    <div>
      {/* Header section */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 16, marginBottom: 24 }}>
        <div>
          <div className="eyebrow">
            <span>Aydus</span>
            <span className="dot" />
            <span>Modules</span>
            <span className="dot" />
            <span>Kanban Boards</span>
          </div>
          <h1 style={{ fontSize: "clamp(30px, 4vw, 40px)", marginTop: 8 }}>
            Team Campaign & Task Board.
          </h1>
          <p className="serif muted" style={{ fontSize: 17, marginTop: 4 }}>
            Organize campaigns, policy rollouts, and platform tasks seamlessly.
          </p>
        </div>

        <button
          className="btn"
          onClick={() => setIsModalOpen(true)}
          style={{ gap: 6 }}
        >
          <span style={{ fontSize: 18, lineHeight: 1 }}>+</span> Add Task
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div
        className="card"
        style={{
          padding: "14px 20px",
          marginBottom: 28,
          display: "flex",
          alignItems: "center",
          gap: 16,
          flexWrap: "wrap",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span className="faint" style={{ fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", fontWeight: 600, marginRight: 4 }}>
            Tag Filter:
          </span>
          {TAGS.map((tag) => (
            <button
              key={tag}
              onClick={() => setSelectedTag(tag)}
              style={{
                border: "1px solid var(--line)",
                background: selectedTag === tag ? "var(--ink)" : "var(--paper)",
                color: selectedTag === tag ? "var(--paper)" : "var(--soft)",
                borderRadius: 999,
                padding: "5px 14px",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
                transition: "all 0.15s ease",
              }}
            >
              {tag}
            </button>
          ))}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flex: "1 1 200px", maxWidth: 300 }}>
          <input
            type="text"
            placeholder="Search tasks..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              width: "100%",
              padding: "7px 12px",
              borderRadius: 8,
              border: "1px solid var(--line)",
              background: "transparent",
              fontFamily: "var(--font-sans)",
              fontSize: 13,
              outline: "none",
            }}
          />
        </div>
      </div>

      {/* Kanban Board Columns Grid */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))",
          gap: 20,
          alignItems: "start",
        }}
      >
        {COLUMNS.map((col) => {
          const colTasks = filteredTasks.filter((t) => t.column === col.id);
          return (
            <div
              key={col.id}
              className="card"
              style={{
                background: "var(--sheet)",
                padding: "16px 14px",
                minHeight: 450,
                display: "flex",
                flexDirection: "column",
              }}
            >
              {/* Column Header */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingBottom: 12,
                  marginBottom: 14,
                  borderBottom: "1px solid var(--line)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: "50%",
                      background: col.dotColor,
                    }}
                  />
                  <h3 style={{ fontSize: 16, fontWeight: 600 }}>{col.label}</h3>
                </div>
                <span
                  className="badge"
                  style={{ fontSize: 11, padding: "2px 8px", fontWeight: 700 }}
                >
                  {colTasks.length}
                </span>
              </div>

              {/* Task Cards Container */}
              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 14 }}>
                {colTasks.length === 0 ? (
                  <div
                    style={{
                      padding: "36px 12px",
                      textAlign: "center",
                      color: "var(--faint)",
                      fontSize: 13,
                      border: "1px dashed var(--line)",
                      borderRadius: "var(--radius)",
                    }}
                  >
                    No tasks in {col.label.toLowerCase()}
                  </div>
                ) : (
                  colTasks.map((t) => (
                    <div
                      key={t.id}
                      style={{
                        background: "var(--paper)",
                        border: "1px solid var(--line)",
                        borderRadius: 12,
                        padding: "14px 14px",
                        boxShadow: "0 2px 6px rgba(0,0,0,0.02)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 10,
                        position: "relative",
                      }}
                    >
                      {/* Top Badges */}
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                        <span className="badge" style={{ fontSize: 10, padding: "2px 7px" }}>
                          {t.tag}
                        </span>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <span
                            className={
                              t.priority === "HIGH"
                                ? "badge badge-err"
                                : t.priority === "MEDIUM"
                                ? "badge badge-warn"
                                : "badge"
                            }
                            style={{ fontSize: 9.5, padding: "1px 6px" }}
                          >
                            {t.priority}
                          </span>
                          <button
                            onClick={() => deleteTask(t.id)}
                            title="Delete Task"
                            style={{
                              background: "none",
                              border: "none",
                              cursor: "pointer",
                              color: "var(--faint)",
                              fontSize: 14,
                              lineHeight: 1,
                              padding: 2,
                            }}
                            onMouseOver={(e) => (e.currentTarget.style.color = "var(--err)")}
                            onMouseOut={(e) => (e.currentTarget.style.color = "var(--faint)")}
                          >
                            ×
                          </button>
                        </div>
                      </div>

                      {/* Title & Desc */}
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 14.5, color: "var(--ink)", lineHeight: 1.35 }}>
                          {t.title}
                        </div>
                        {t.description && (
                          <div className="muted" style={{ fontSize: 12.5, marginTop: 4, lineHeight: 1.4 }}>
                            {t.description}
                          </div>
                        )}
                      </div>

                      {/* Footer Info & Move buttons */}
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 4, paddingTop: 8, borderTop: "1px solid rgba(0,0,0,0.05)" }}>
                        <div className="faint" style={{ fontSize: 11, fontWeight: 500 }}>
                          👤 {t.assignee}
                        </div>

                        <div style={{ display: "flex", gap: 4 }}>
                          {COLUMNS.map(
                            (targetCol) =>
                              targetCol.id !== t.column && (
                                <button
                                  key={targetCol.id}
                                  onClick={() => moveTask(t.id, targetCol.id)}
                                  title={`Move to ${targetCol.label}`}
                                  style={{
                                    border: "1px solid var(--line)",
                                    background: "var(--sheet)",
                                    borderRadius: 4,
                                    padding: "2px 6px",
                                    fontSize: 10,
                                    fontWeight: 600,
                                    cursor: "pointer",
                                    color: "var(--soft)",
                                  }}
                                  onMouseOver={(e) => {
                                    e.currentTarget.style.background = "var(--ink)";
                                    e.currentTarget.style.color = "var(--paper)";
                                  }}
                                  onMouseOut={(e) => {
                                    e.currentTarget.style.background = "var(--sheet)";
                                    e.currentTarget.style.color = "var(--soft)";
                                  }}
                                >
                                  → {targetCol.label[0]}
                                </button>
                              )
                          )}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* New Task Creation Modal */}
      {isModalOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.45)",
            backdropFilter: "blur(3px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 100,
            padding: 20,
          }}
        >
          <div
            className="card"
            style={{
              width: "100%",
              maxWidth: 480,
              padding: 28,
              background: "var(--sheet)",
              boxShadow: "0 10px 30px rgba(0,0,0,0.15)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
              <h2 style={{ fontSize: 22 }}>Add New Task</h2>
              <button
                onClick={() => setIsModalOpen(false)}
                style={{ background: "none", border: "none", fontSize: 20, cursor: "pointer", color: "var(--soft)" }}
              >
                ×
              </button>
            </div>

            <form onSubmit={createTask} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div>
                <label style={{ display: "block", fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", fontWeight: 600, color: "var(--soft)", marginBottom: 6 }}>
                  Task Title *
                </label>
                <input
                  required
                  type="text"
                  placeholder="e.g. Update HR Leave Handbook"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  style={inputStyle}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", fontWeight: 600, color: "var(--soft)", marginBottom: 6 }}>
                  Description
                </label>
                <textarea
                  rows={3}
                  placeholder="Details or deliverables for this task..."
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  style={{ ...inputStyle, fontFamily: "var(--font-sans)", fontSize: 14, resize: "vertical" }}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                <div>
                  <label style={{ display: "block", fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", fontWeight: 600, color: "var(--soft)", marginBottom: 6 }}>
                    Category Tag
                  </label>
                  <select
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    style={selectStyle}
                  >
                    {TAGS.filter((t) => t !== "All").map((tag) => (
                      <option key={tag} value={tag}>
                        {tag}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ display: "block", fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", fontWeight: 600, color: "var(--soft)", marginBottom: 6 }}>
                    Priority
                  </label>
                  <select
                    value={newPriority}
                    onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
                    style={selectStyle}
                  >
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                  </select>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                <div>
                  <label style={{ display: "block", fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", fontWeight: 600, color: "var(--soft)", marginBottom: 6 }}>
                    Column
                  </label>
                  <select
                    value={newColumn}
                    onChange={(e) => setNewColumn(e.target.value as TaskColumn)}
                    style={selectStyle}
                  >
                    {COLUMNS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ display: "block", fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", fontWeight: 600, color: "var(--soft)", marginBottom: 6 }}>
                    Assignee
                  </label>
                  <input
                    type="text"
                    value={newAssignee}
                    onChange={(e) => setNewAssignee(e.target.value)}
                    style={inputStyle}
                  />
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 12 }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setIsModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn">
                  Create Task
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: "100%",
  fontFamily: "var(--font-sans)",
  fontSize: 14,
  color: "var(--ink)",
  background: "var(--paper)",
  border: "1px solid var(--line)",
  borderRadius: 8,
  padding: "8px 12px",
  outline: "none",
};

const selectStyle: React.CSSProperties = {
  ...inputStyle,
  cursor: "pointer",
};
