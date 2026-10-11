"use client";

import { useEffect, useRef, useState } from "react";
import { BoardView, BoardSwitcher, type BoardTask } from "../kanban/kanban-client";
import { WeeklyGoalsPage, type PersonNote, type GoalStatus } from "../weekly-goals/weekly-goals-client";
import { BoardModeSwitch, type BoardMode } from "../board-mode-switch";

type TasksView = {
  boardId: string;
  boardName: string;
  isPersonal: boolean;
  isMyOwnBoard: boolean;
  canEdit: boolean;
  tasks: BoardTask[];
  statuses: GoalStatus[];
  canEditStatuses: boolean;
  priorities: GoalStatus[];
};

/**
 * A person's Board: one header (title + who, Tasks | Weekly goals)
 * over whichever half is chosen. Same address either way; the half you last
 * used is remembered. A half you can't open for this person isn't offered.
 */
export function PersonBoard({
  title, boardId, switcher, goals, tasks, initialMode = null, focusId = null,
}: {
  title: string;
  boardId: string;
  switcher: { id: string; label: string; href: string }[] | null;
  goals: { boardId: string; tasks: BoardTask[]; note?: PersonNote; statuses: GoalStatus[]; canEditStatuses: boolean; priorities: GoalStatus[]; canEditPriorities: boolean } | null;
  tasks: TasksView | null;
  /** ?view= from a link (e.g. Dashboard > Action items); beats the remembered half. */
  initialMode?: BoardMode | null;
  /** ?focus= : a row to open, scroll to and flash. */
  focusId?: string | null;
}) {
  const [mode, setMode] = useState<BoardMode>(
    // Opens on Tasks unless a link asks for Weekly goals.
    initialMode === "goals" && goals ? "goals" : tasks ? "tasks" : "goals"
  );

  useEffect(() => {
    // Arrived by a link with ?view=/?focus=: honour it once, then tidy the address.
    if (initialMode || focusId) window.history.replaceState(null, "", window.location.pathname);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function choose(m: BoardMode) {
    setMode(m);
  }

  const showTasks = mode === "tasks" && tasks;

  // The title row sticks under the top bar; the counts and toolbar stick under it.
  const headRef = useRef<HTMLDivElement>(null);
  const [headH, setHeadH] = useState(0);
  useEffect(() => {
    const el = headRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeadH(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="full-bleed" style={{ ["--board-head-h" as string]: `${headH}px` }}>
      <div ref={headRef} className="board-head" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap", paddingBottom: 22 }}>
        {switcher && switcher.length > 1 ? (
          <BoardSwitcher title={title} boards={switcher} currentId={boardId} />
        ) : (
          <h1 style={{ fontSize: "clamp(28px,4.5vw,40px)", margin: 0 }}>{title}</h1>
        )}
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {goals && tasks && <BoardModeSwitch mode={mode} onChange={choose} />}
        </div>
      </div>

      {showTasks
        ? <BoardView {...tasks} hideHeader focusId={focusId} />
        : goals && <WeeklyGoalsPage boardId={goals.boardId} tasks={goals.tasks} note={goals.note} statuses={goals.statuses} canEditStatuses={goals.canEditStatuses} priorities={goals.priorities} canEditPriorities={goals.canEditPriorities} focusId={focusId} />}
    </div>
  );
}
