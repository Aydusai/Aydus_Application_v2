"use client";

import { useState, useEffect, useRef, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { signOut } from "next-auth/react";
import type { SessionUser } from "@/lib/core";
import { spaceHref } from "@/lib/space-url";
import { setSidebarOrderAction, setTeamBoardOrderAction, setMyDesignationAction } from "@/app/actions";
import { BoardMembersModal } from "./board-members";
import { Chevron } from "./chevron";
import { QuickAdd } from "./quick-add";

function can(user: SessionUser | null, key: string): boolean {
  return !!user?.permissions?.includes(key);
}

// Inline SVGs for clean, robust icon rendering
function IconTimeOff({ className = "" }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
      <path d="M8 14h.01" />
      <path d="M12 14h.01" />
      <path d="M16 14h.01" />
    </svg>
  );
}

function IconDoc({ className = "" }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="8" y1="13" x2="16" y2="13" />
      <line x1="8" y1="17" x2="13" y2="17" />
    </svg>
  );
}

function IconTicket({ className = "" }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M3 9V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 6v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-6z" />
      <path d="M13 5v3M13 11v2M13 16v3" strokeDasharray="0.1 3.5" />
    </svg>
  );
}

function IconDashboard({ className = "" }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect x="3" y="3" width="7" height="9" rx="1.5" />
      <rect x="14" y="3" width="7" height="5" rx="1.5" />
      <rect x="14" y="12" width="7" height="9" rx="1.5" />
      <rect x="3" y="16" width="7" height="5" rx="1.5" />
    </svg>
  );
}

function IconAdmin({ className = "" }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
}

/** Ascending steps - a ladder, for the escalation settings. */
function IconEscalation({ className = "" }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M3 20h4v-4H3v4zM10 20h4v-9h-4v9zM17 20h4V5h-4v15z" />
    </svg>
  );
}

/** A clock face, for the new Attendance tab. */
function IconClock({ className = "" }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.5 2" />
    </svg>
  );
}

/** A person with a checkmark, for the new Leaves & WFH tab. */
function IconLeave({ className = "" }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <circle cx="9" cy="7" r="3.2" />
      <path d="M3 19.5c.6-3.2 3-5 6-5s5.4 1.8 6 5" />
      <path d="M16 9l2 2 3.5-4" />
    </svg>
  );
}

/**
 * How well a name answers what was typed: the start of the name first, then the
 * start of any word in it ("har" finds Harshvardhan, not Akshara). Null means no match.
 */
function matchRank(label: string, query: string): number | null {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const name = label.toLowerCase().replace(/[’']s board$/, "");
  if (name.startsWith(q)) return 0;
  const words = name.split(/[^a-z0-9]+/).filter(Boolean);
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.every((t) => words.some((w) => w.startsWith(t)))) return 1;
  return null;
}
function rankBy<T>(items: T[], label: (t: T) => string, query: string): T[] {
  return items
    .map((it, i) => ({ it, i, r: matchRank(label(it), query) }))
    .filter((x) => x.r !== null)
    .sort((a, b) => a.r! - b.r! || a.i - b.i)
    .map((x) => x.it);
}

function IconTeam({ className = "" }: { className?: string }) {
  return (
    <svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <circle cx="9" cy="8" r="3.2" /><path d="M3 19.5c.6-3.2 3-5 6-5s5.4 1.8 6 5" /><path d="M15.5 4.9a3.2 3.2 0 0 1 0 6.2M17.5 14.6c2 .6 3.2 2.3 3.5 4.9" />
    </svg>
  );
}

function IconSearch({ className = "" }: { className?: string }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.3-4.3" />
    </svg>
  );
}

function IconPlus({ className = "" }: { className?: string }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" className={className} aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function IconGrip({ className = "" }: { className?: string }) {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" className={className}>
      <circle cx="8" cy="6" r="1.6" /><circle cx="16" cy="6" r="1.6" />
      <circle cx="8" cy="12" r="1.6" /><circle cx="16" cy="12" r="1.6" />
      <circle cx="8" cy="18" r="1.6" /><circle cx="16" cy="18" r="1.6" />
    </svg>
  );
}

function IconSheets({ className = "" }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <line x1="3" y1="9" x2="21" y2="9" />
      <line x1="3" y1="15" x2="21" y2="15" />
      <line x1="9" y1="3" x2="9" y2="21" />
    </svg>
  );
}

function IconBoard({ className = "" }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <line x1="9" y1="3" x2="9" y2="21" />
      <line x1="15" y1="3" x2="15" y2="21" />
    </svg>
  );
}

function IconPanel({ className = "" }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <line x1="9.5" y1="3" x2="9.5" y2="21" />
    </svg>
  );
}

function IconCampaigns({ className = "" }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M3 11v2a1 1 0 0 0 1 1h3l5 4V6L7 10H4a1 1 0 0 0-1 1z" />
      <path d="M16 9a4 4 0 0 1 0 6" />
      <path d="M19 6a8 8 0 0 1 0 12" />
    </svg>
  );
}

function IconSignOut({ className = "" }: { className?: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  );
}

function IconMenu({ className = "" }: { className?: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <line x1="3" y1="6" x2="21" y2="6" />
      <line x1="3" y1="12" x2="21" y2="12" />
      <line x1="3" y1="18" x2="21" y2="18" />
    </svg>
  );
}

function IconClose({ className = "" }: { className?: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

/** The Aydus wordmark (public/aydus-logo.png, black on white), sized by height or width. */
function AydusLogo({ height, width }: { height?: number; width?: number }) {
  return (
    <img
      src="/aydus-logo.png"
      alt="Aydus"
      width={878}
      height={287}
      style={{ display: "block", height: height ?? "auto", width: width ?? "auto", maxWidth: "100%" }}
    />
  );
}

/** A steady colour per space or person, so each one reads the same everywhere. */
const SPACE_DOTS = ["#2847E0", "#FF7A2F", "#1E9E63", "#7A2F8A", "#D9362B", "#1F8A99", "#8C92A6"];
const AVATAR_TINTS = [
  { bg: "#E4E9FF", fg: "#1A33B0" }, { bg: "#FFE8DB", fg: "#8A3A0E" }, { bg: "#DDF3E8", fg: "#16613F" },
  { bg: "#F3E3F7", fg: "#7A2F8A" }, { bg: "#FDE3E1", fg: "#9A2B22" }, { bg: "#DCF0F0", fg: "#1F6B6B" },
];
function hashOf(s: string): number {
  let h = 0;
  for (const ch of s.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}
function initialsOf(name: string): string {
  const parts = name.replace(/’s Board$/, "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return ((parts[0][0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] ?? "" : parts[0][1] ?? "")).toUpperCase();
}

/** First path segments that are pages, not people's Boards. */
const TOP_LEVEL_PAGES = new Set([
  "dashboard", "kanban", "weekly-goals", "sheets", "spaces", "projects", "campaigns", "divisions", "tickets", "timeoff",
  "knowledge", "escalation", "admin", "change-password", "login", "reset-password", "invite",
  // New Attendance & Leave/WFH module.
  "attendance", "leaves",
]);

const ticketBadge: React.CSSProperties = {
  marginLeft: "auto", flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center",
  minWidth: 22, height: 22, padding: "0 7px", borderRadius: 999,
  background: "var(--studio-red)", color: "#fff", fontSize: 12, fontWeight: 700, lineHeight: 1,
};

// A section heading that doubles as a collapse toggle (inherits the section-title look).
const sectionTitleBtn: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", gap: 6,
  background: "none", border: "none", padding: 0, cursor: "pointer",
  font: "inherit", color: "inherit", letterSpacing: "inherit", textTransform: "inherit",
};


type BoardLink = { id: string; slug: string | null; name: string };
type SharedBoardLink = { id: string; slug: string | null; name: string; canManage: boolean };
type KanbanData = {
  myBoard: BoardLink | null; // null for external logins (no personal board)
  sharedBoards: SharedBoardLink[];
  teamBoards: BoardLink[];   // everyone else's Board - with "View team boards" or "Team Weekly Goals access"
};

export function SidebarNav({
  user,
  campaigns = [],
  canCreateCampaign = false,
  kanban,
  sidebarLinkOrder = null,
  teamBoardOrder = null,
  designation = null,
  accessLabel = "Employee",
  openTicketCount = 0,
  assignees = [],
}: {
  user: SessionUser;
  campaigns?: { id: string; name: string; kind: string; slug?: string | null }[];
  canCreateCampaign?: boolean;
  kanban: KanbanData;
  /** "tickets,timeoff,docs,escalation" from User.sidebarLinkOrder, or null for nobody's touched it. */
  sidebarLinkOrder?: string | null;
  /** Board ids from User.teamBoardOrder, or null for alphabetical. */
  teamBoardOrder?: string | null;
  /** The person's own job title; falls back to their role until set. */
  designation?: string | null;
  /** Admin, Employee or External: shown under the name. */
  accessLabel?: string;
  /** Open tickets assigned to this person, shown in red beside "Raise ticket". */
  openTicketCount?: number;
  /** Who "Add task" can give work to. */
  assignees?: { id: string; name: string }[];
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [quickAdd, setQuickAdd] = useState(false);
  const [quickOwner, setQuickOwner] = useState<string | null>(null);
  const [quickSpace, setQuickSpace] = useState<string | null>(null);
  // A Board's own Add opens this same box, with that Board's person picked.
  useEffect(() => {
    const open = (e: Event) => {
      const d = (e as CustomEvent<{ ownerId?: string; spaceId?: string }>).detail;
      setQuickOwner(d?.ownerId || null); setQuickSpace(d?.spaceId || null); setQuickAdd(true);
    };
    window.addEventListener("aydus:quick-add", open);
    return () => window.removeEventListener("aydus:quick-add", open);
  }, []);
  const canQuickAdd = user.userType !== "EXTERNAL";
  const me = { id: user.id, name: user.name?.trim() || user.email || "Me" };

  // Manage-board-people modal
  const [boardMembersFor, setBoardMembersFor] = useState<{ id: string; name: string } | null>(null);
  // Collapsible section toggles - default closed; state persisted in localStorage
  const [kanbanOpen, setKanbanOpen] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const [teamSearch, setTeamSearch] = useState("");
  // The keyboard's place in the team list while searching (-1: not searching).
  const [teamHit, setTeamHit] = useState(-1);

  // Drag-to-reorder Team boards: saved order first, then anyone new,
  // alphabetically (kanban.teamBoards already arrives sorted by name).
  const teamSig = kanban.teamBoards.map((b) => b.id).join(",");
  const orderTeam = (raw: string | null) => {
    const saved = (raw || "").split(",").filter(Boolean);
    const ids = kanban.teamBoards.map((b) => b.id);
    return [...saved.filter((id) => ids.includes(id)), ...ids.filter((id) => !saved.includes(id))];
  };
  const [teamOrder, setTeamOrder] = useState<string[]>(() => orderTeam(teamBoardOrder));
  useEffect(() => { setTeamOrder(orderTeam(teamBoardOrder)); }, [teamSig, teamBoardOrder]); // eslint-disable-line react-hooks/exhaustive-deps
  const [teamDragId, setTeamDragId] = useState<string | null>(null);
  const [teamDragArmed, setTeamDragArmed] = useState<string | null>(null);
  const [, startTeamSave] = useTransition();
  function teamDragOver(overId: string) {
    if (!teamDragId || teamDragId === overId) return;
    setTeamOrder((prev) => {
      const from = prev.indexOf(teamDragId);
      const to = prev.indexOf(overId);
      if (from === -1 || to === -1) return prev;
      const next = [...prev];
      next.splice(from, 1);
      next.splice(to, 0, teamDragId);
      return next;
    });
  }
  function teamDragEnd() {
    if (!teamDragId) return;
    setTeamDragId(null);
    const finalOrder = teamOrder;
    startTeamSave(async () => {
      const res = await setTeamBoardOrderAction(finalOrder);
      if (!res.ok) alert(res.message || "Couldn’t save that order.");
    });
  }

  // Load persisted toggle states on first render
  useEffect(() => {
    try {
      const raw = localStorage.getItem("aydus.sidebar.toggles");
      if (raw) {
        const saved = JSON.parse(raw) as Record<string, boolean>;
        if (typeof saved.kanban === "boolean") setKanbanOpen(saved.kanban);
        if (typeof saved.team === "boolean") setTeamOpen(saved.team);
      }
    } catch { /* private browsing or invalid JSON */ }
  }, []);

  function persistToggles(patch: Partial<Record<"kanban" | "team", boolean>>) {
    try {
      const raw = localStorage.getItem("aydus.sidebar.toggles");
      const current = raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
      localStorage.setItem("aydus.sidebar.toggles", JSON.stringify({ ...current, ...patch }));
    } catch { /* private browsing */ }
  }

  // Desktop-only icon rail. Ignored on narrow screens, where the menu is a drawer.
  const [collapsed, setCollapsed] = useState(false);
  const [isNarrow, setIsNarrow] = useState(false);
  useEffect(() => {
    try { setCollapsed(localStorage.getItem("aydus.sidebar.collapsed") === "1"); } catch { /* private browsing */ }
    const mq = window.matchMedia("(max-width: 868px)");
    const sync = () => setIsNarrow(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  function setCollapsedPersist(v: boolean) {
    setCollapsed(v);
    try { localStorage.setItem("aydus.sidebar.collapsed", v ? "1" : "0"); } catch { /* private browsing */ }
  }
  const compact = collapsed && !isNarrow;

  function toggleKanban() { const v = !kanbanOpen; setKanbanOpen(v); persistToggles({ kanban: v }); }
  function toggleTeam() { const v = !teamOpen; setTeamOpen(v); persistToggles({ team: v }); }

  // The universal search box under the logo - jumps to anything already
  // loaded into the sidebar (standalone links, Spaces, Kanban boards).
  const [globalSearch, setGlobalSearch] = useState("");
  const [globalSearchFocused, setGlobalSearchFocused] = useState(false);
  // Keyboard: arrows move through the results, Enter opens the highlighted one.
  const [hitIndex, setHitIndex] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const isNarrowRef = useRef(false);
  isNarrowRef.current = isNarrow;
  // Ctrl+F / ⌘F: the menu's search, from anywhere in the portal (instead of
  // the browser's find). Opens the menu first if it's collapsed or hidden.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        if (isNarrowRef.current) setMobileOpen(true); else setCollapsedPersist(false);
        setFocusSearchSoon(true);
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // From the collapsed menu's search icon: open the menu and put the cursor in search.
  const [focusSearchSoon, setFocusSearchSoon] = useState(false);
  useEffect(() => {
    if (!focusSearchSoon) return;
    searchRef.current?.focus();
    setFocusSearchSoon(false);
  }, [focusSearchSoon, compact]); // eslint-disable-line react-hooks/exhaustive-deps

  // Drag-to-reorder the standalone links at the bottom (Time Off, Raise
  // ticket, Slack escalation, Knowledge Base). Administration is deliberately
  // left out of this set - it's always last and never draggable, so it stays
  // where an admin expects to find it regardless of what anyone's rearranged.
  // Server-saved and per-user (User.sidebarLinkOrder) rather than per-browser:
  // a reading-order preference set on one device should still be there on the
  // next one, the same way a Space's own reorder already is.
  type StandaloneKey = "timeoff" | "attendance" | "leaveWfh" | "tickets" | "escalation" | "docs";
  const STANDALONE_DEFAULT: StandaloneKey[] = ["timeoff", "attendance", "leaveWfh", "tickets", "escalation", "docs"];

  // Tolerant of a saved order from before a new standalone item existed (or
  // naming one that's since gone): known keys keep the order someone dragged
  // them into, and anything new just lands at the end rather than resetting
  // the whole order back to default. A person's saved preference (from
  // before "attendance"/"leaveWfh" existed) is read, not discarded.
  function parseStandaloneOrder(raw: string | null): StandaloneKey[] {
    const saved = (raw || "").split(",").map((s) => s.trim()).filter(Boolean) as StandaloneKey[];
    const known = saved.filter((k) => STANDALONE_DEFAULT.includes(k));
    return [...known, ...STANDALONE_DEFAULT.filter((k) => !known.includes(k))];
  }

  const [standaloneOrder, setStandaloneOrder] = useState<StandaloneKey[]>(() => parseStandaloneOrder(sidebarLinkOrder));
  // The server is the source of truth - if it hands back a different saved
  // order (a fresh sign-in, or the same account open on another tab), follow
  // it rather than keep whatever this component happened to render first.
  useEffect(() => { setStandaloneOrder(parseStandaloneOrder(sidebarLinkOrder)); }, [sidebarLinkOrder]); // eslint-disable-line react-hooks/exhaustive-deps
  const [standaloneDragId, setStandaloneDragId] = useState<StandaloneKey | null>(null);
  const [standaloneDragArmed, setStandaloneDragArmed] = useState<StandaloneKey | null>(null);
  const [, startStandaloneSave] = useTransition();

  function standaloneDragOver(overKey: StandaloneKey) {
    if (!standaloneDragId || standaloneDragId === overKey) return;
    setStandaloneOrder((prev) => {
      const from = prev.indexOf(standaloneDragId);
      const to = prev.indexOf(overKey);
      if (from === -1 || to === -1 || from === to) return prev;
      const next = [...prev];
      next.splice(from, 1);
      next.splice(to, 0, standaloneDragId);
      return next;
    });
  }
  function standaloneDragEnd() {
    if (!standaloneDragId) return;
    setStandaloneDragId(null);
    const finalOrder = standaloneOrder;
    startStandaloneSave(async () => {
      const res = await setSidebarOrderAction(finalOrder);
      if (!res.ok) alert(res.message || "Couldn’t save that order.");
    });
  }

  const activeBoardId = pathname.startsWith("/kanban") ? searchParams.get("b") : null;
  const activeSlug = pathname.startsWith("/kanban/") ? pathname.split("/")[2] || null : null;
  const isBoardActive = (b: { id: string; slug: string | null }) =>
    activeBoardId === b.id || (!!activeSlug && activeSlug === b.slug);
  const boardHref = (b: { id: string; slug: string | null }) =>
    b.slug ? `/kanban/${b.slug}` : `/kanban?b=${b.id}`;
  // Every space page, old addresses included, lights up Spaces.
  const onProjects =
    /^\/(spaces|projects|campaigns|divisions|sheets)(\/|$)/.test(pathname) ||
    campaigns.some((c) => !!c.slug && pathname === `/${c.slug}`);

  // Close the mobile drawer on any navigation - including between spaces and
  // between boards, which only change the query string. Watching pathname alone
  // left the drawer covering the page, so the next tap only closed it.
  const search = searchParams.toString();
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname, search]);

  // One destination for everything time-off: /timeoff shows pending approvals on
  // top for reviewers, then the request form and personal history, with decided
  // records a button away. Any of these four permissions earns the link.
  const canTimeOff =
    can(user, "timeoff.request") || can(user, "timeoff.approve") || can(user, "timeoff.view_records");
  const canTickets = user.userType !== "EXTERNAL";
  // The Knowledge Base is out of the menu for now. Its documents and grants
  // are kept; /knowledge still opens for anyone who had access.
  const canDocs = false;
  // Administration: Admin access, or an Administration permission on its own.
  const canAdmin = user.role === "SUPER_ADMIN" || can(user, "users.manage") || can(user, "permissions.manage");
  // Its own sidebar link, not a tab under Administration - the people who
  // manage it aren't necessarily the people who manage employees or
  // permissions, and nesting it made it a click harder to find for them.
  const canEscalation = can(user, "escalation.manage");
  // A person's Board lives at /<firstname>: a one-segment path that isn't one of the app's own pages.
  const myBoardHref = kanban.myBoard?.slug ? `/${kanban.myBoard.slug}` : "/kanban";
  const onPersonBoard = /^\/[^/]+$/.test(pathname) && !TOP_LEVEL_PAGES.has(pathname.slice(1)) && !onProjects;
  const teamBoardHref = (b: { id: string; slug: string | null }) => (b.slug ? `/${b.slug}` : boardHref(b));
  const onTeamBoard = kanban.teamBoards.some((b) => pathname === teamBoardHref(b));
  const orderedTeamBoards = teamOrder.map((id) => kanban.teamBoards.find((b) => b.id === id)).filter((b): b is BoardLink => !!b);
  const visibleTeamBoards = teamSearch.trim()
    ? rankBy(orderedTeamBoards, (b) => b.name, teamSearch)
    : orderedTeamBoards;
  // Dragging only while the list is whole: reordering a filtered list would
  // shuffle boards you can't see.
  const canDragTeam = !teamSearch.trim() && orderedTeamBoards.length > 1;

  const initials = (user.name || user.email || "U")
    .split(" ")
    .map((n) => n[0])
    .join("")
    .substring(0, 2)
    .toUpperCase();

  const isLinkActive = (path: string, exact = false) => {
    if (exact) return pathname === path;
    if (path === "/") return pathname === "/";
    return pathname.startsWith(path);
  };

  // New Attendance & Leave/WFH tabs: visible to every real employee, same
  // rule as "Raise ticket" - never for external logins. Entirely separate
  // from the existing Time Off module above.
  const canAttendanceLeave = user.userType !== "EXTERNAL";
  const STANDALONE_ITEMS: Record<StandaloneKey, { href: string; label: string; icon: React.ReactNode; show: boolean }> = {
    timeoff: { href: "/timeoff", label: "Time Off", icon: <IconTimeOff />, show: canTimeOff },
    attendance: { href: "/attendance", label: "Attendance", icon: <IconClock />, show: canAttendanceLeave },
    leaveWfh: { href: "/leaves", label: "Leaves & WFH", icon: <IconLeave />, show: canAttendanceLeave },
    tickets: { href: "/tickets", label: "Raise ticket", icon: <IconTicket />, show: canTickets },
    escalation: { href: "/escalation", label: "Slack escalation", icon: <IconEscalation />, show: canEscalation },
    docs: { href: "/knowledge", label: "Knowledge Base", icon: <IconDoc />, show: canDocs },
  };
  const visibleStandalone = standaloneOrder
    .map((key) => ({ key, ...STANDALONE_ITEMS[key] }))
    .filter((item) => item.show);

  // Everything the universal search box can jump to - standalone links,
  // Spaces, and every Kanban board this person can already see. It searches
  // what's already loaded into the sidebar, nothing further, so it's instant
  // and finds nothing you couldn't have found by scrolling.
  type SearchHit = { key: string; label: string; sub?: string; href: string; icon: React.ReactNode };
  const searchIndex: SearchHit[] = [
    ...(user.userType !== "EXTERNAL" ? [{ key: "dashboard", label: "Dashboard", href: "/dashboard", icon: <IconDashboard /> }] : []),


    ...campaigns.map((c) => ({ key: `space-${c.id}`, label: c.name, sub: "Space", href: spaceHref(c), icon: <IconSheets /> })),
    ...(campaigns.length > 0 || canCreateCampaign ? [{ key: "spaces", label: "Spaces", href: "/spaces", icon: <IconCampaigns /> }] : []),
    ...(kanban.myBoard ? [{ key: "my-board", label: "Board", sub: "Weekly goals & tasks", href: myBoardHref, icon: <IconBoard /> }] : []),
    ...kanban.sharedBoards.map((b) => ({ key: `shared-${b.id}`, label: b.name, sub: "Kanban", href: boardHref(b), icon: <IconBoard /> })),
    ...kanban.teamBoards.map((b) => ({ key: `team-${b.id}`, label: b.name, sub: "Team board", href: b.slug ? `/${b.slug}` : boardHref(b), icon: <IconBoard /> })),
    ...visibleStandalone.map((i) => ({ key: i.key, label: i.label, href: i.href, icon: i.icon })),
    ...(canAdmin ? [{ key: "admin", label: "Administration", href: "/admin/employees", icon: <IconAdmin /> }] : []),
  ];
  const globalMatches = globalSearch.trim()
    ? rankBy(searchIndex, (h) => h.label, globalSearch).slice(0, 12)
    : [];
  const globalSearchOpen = globalSearchFocused && globalSearch.trim().length > 0;

  const navContent = (
    <div className="sidebar-inner" style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      {/* Brand Header - centered logo */}
      <div style={{ position: "relative", padding: "20px 12px 14px", display: "flex", alignItems: "center", justifyContent: "center", minHeight: 34 }}>
        <Link href="/" style={{ display: "inline-flex", alignItems: "center", minWidth: 0 }} aria-label="Aydus home">
          <AydusLogo height={30} />
        </Link>
        {mobileOpen && (
          <button
            onClick={() => setMobileOpen(false)}
            style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", width: 34, height: 34, flexShrink: 0, border: 0, borderRadius: 10, background: "var(--studio-ground)", cursor: "pointer", color: "var(--studio-soft)", display: "grid", placeItems: "center" }}
            aria-label="Close menu"
          >
            <IconClose />
          </button>
        )}
      </div>

      {/* Universal search - jumps to any space, board or menu item already
          loaded into this sidebar. Not a server search: it's instant because
          it only looks at what's already here. */}
      <div style={{ padding: "0 12px 10px", position: "relative" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <div style={{ position: "relative", flex: 1, minWidth: 0 }}>
          <span style={{ position: "absolute", left: 13, top: "50%", transform: "translateY(-50%)", color: "var(--studio-faint)", pointerEvents: "none", display: "inline-flex" }}>
            <IconSearch />
          </span>
          <input autoComplete="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true"
            ref={searchRef}
            value={globalSearch}
            onChange={(e) => { setGlobalSearch(e.target.value); setHitIndex(0); }}
            onFocus={() => setGlobalSearchFocused(true)}
            onBlur={() => setTimeout(() => setGlobalSearchFocused(false), 150)}
            onKeyDown={(e) => {
              if (!globalMatches.length) return;
              if (e.key === "ArrowDown") { e.preventDefault(); setHitIndex((i) => (i + 1) % globalMatches.length); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setHitIndex((i) => (i - 1 + globalMatches.length) % globalMatches.length); }
              else if (e.key === "Enter") {
                e.preventDefault();
                const hit = globalMatches[Math.min(hitIndex, globalMatches.length - 1)];
                setGlobalSearch(""); setGlobalSearchFocused(false); (e.target as HTMLInputElement).blur();
                router.push(hit.href);
              } else if (e.key === "Escape") { setGlobalSearch(""); }
            }}
            role="combobox"
            aria-expanded={globalSearchOpen}
            aria-controls="menu-search-results"
            placeholder="Search"
            aria-label="Search the menu"
            className="sidebar-input"
            style={{ paddingLeft: 34 }}
          />
        </div>
          <button
            className="sidebar-collapse-btn"
            onClick={() => setCollapsedPersist(true)}
            title="Collapse menu"
            aria-label="Collapse menu"
            style={{ width: 36, height: 36, flexShrink: 0, border: 0, borderRadius: 10, background: "var(--studio-ground)", cursor: "pointer", color: "var(--studio-soft)", display: "grid", placeItems: "center" }}
          >
            <IconPanel />
          </button>
        </div>
        {globalSearchOpen && (
          <div
            id="menu-search-results"
            role="listbox"
            style={{
              position: "absolute", left: 12, right: 12, top: "calc(100% - 4px)", zIndex: 30,
              background: "var(--studio-card)", border: "1px solid var(--studio-line)", borderRadius: 18,
              boxShadow: "0 18px 44px rgba(23,21,15,.14)", animation: "ui-pop-in .18s var(--ease-out)", transformOrigin: "top center", padding: 6, maxHeight: 320, overflowY: "auto",
            }}
          >
            {globalMatches.length === 0 ? (
              <div style={{ fontSize: 14, padding: "10px 12px", color: "var(--studio-faint)" }}>Nothing matches &ldquo;{globalSearch.trim()}&rdquo;.</div>
            ) : (
              globalMatches.map((hit, i) => (
                <Link
                  key={hit.key}
                  href={hit.href}
                  onClick={() => { setGlobalSearch(""); setGlobalSearchFocused(false); }}
                  onMouseEnter={() => setHitIndex(i)}
                  aria-selected={i === hitIndex}
                  ref={i === hitIndex ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
                  style={{
                    display: "flex", alignItems: "center", gap: 10, padding: "7px 10px", borderRadius: 10,
                    textDecoration: "none", color: "inherit", fontSize: 13.5,
                    background: i === hitIndex ? "var(--studio-ground)" : undefined,
                  }}
                  className="sidebar-search-hit"
                >
                  <span style={{ display: "inline-flex", flexShrink: 0, color: "var(--studio-soft)" }}>{hit.icon}</span>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>{hit.label}</span>
                  {hit.sub && <span style={{ fontSize: 12, flexShrink: 0, color: "var(--studio-faint)" }}>{hit.sub}</span>}
                </Link>
              ))
            )}
          </div>
        )}
      </div>

      {canQuickAdd && (
        <div style={{ padding: "0 12px 6px" }}>
          <button type="button" className="sidebar-add" onClick={() => { setQuickOwner(null); setQuickSpace(null); setQuickAdd(true); setMobileOpen(false); }}>
            <span aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg></span>
            Add task
          </button>
        </div>
      )}

      {/* Main Scrollable Navigation Links */}
      <div style={{ flex: 1, overflowY: "auto", padding: "0 12px 8px" }}>
        {/* Dashboard - every employee gets one, same as their personal board.
            External logins are client/contractor accounts and don't. */}
        {user.userType !== "EXTERNAL" && (
          <Link
            href="/dashboard"
            className={`sidebar-link ${isLinkActive("/dashboard") ? "active" : ""}`}
          >
            <IconDashboard />
            <span>Dashboard</span>
          </Link>
        )}
        {/* Board: your weekly goals and tasks on one page (switch at its top right). */}
        {kanban.myBoard && (
          <Link href={myBoardHref} className={`sidebar-link ${onPersonBoard && !onTeamBoard ? "active" : ""}`}>
            <IconBoard />
            <span>Board</span>
          </Link>
        )}

        {/* Everyone else's Board, for "View team boards" / "Team Weekly Goals access". */}
        {kanban.teamBoards.length > 0 && (
          <>
            <button
              onClick={toggleTeam}
              aria-expanded={teamOpen}
              className={`sidebar-link${onTeamBoard && !teamOpen ? " active" : ""}`}
              style={{ width: "100%", border: "none", cursor: "pointer", textAlign: "left", fontFamily: "inherit", marginBottom: 0 }}
            >
              <IconTeam />
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                Team boards
                {/* Half a pixel below the line's middle: sits right beside the letters. */}
                <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"
                  style={{ display: "block", flexShrink: 0, opacity: .55, transform: `translateY(0.5px)${teamOpen ? " rotate(90deg)" : ""}`, transition: "transform .2s ease" }}><path d="M9 6l6 6-6 6" /></svg>
              </span>
              <span className="sidebar-count" style={{ marginLeft: "auto" }}>{kanban.teamBoards.length}</span>
            </button>
            {teamOpen && (
            <div className="sidebar-team-list">
            {kanban.teamBoards.length > 4 && (
              <label className="sidebar-team-search">
                <IconSearch />
                <input autoComplete="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true"
                  value={teamSearch}
                  onChange={(e) => { setTeamSearch(e.target.value); setTeamHit(0); }}
                  onKeyDown={(e) => {
                    const n = visibleTeamBoards.length;
                    if (e.key === "ArrowDown" && n) { e.preventDefault(); setTeamHit((i) => (i + 1) % n); }
                    else if (e.key === "ArrowUp" && n) { e.preventDefault(); setTeamHit((i) => (i - 1 + n) % n); }
                    else if (e.key === "Enter" && n) {
                      e.preventDefault();
                      router.push(teamBoardHref(visibleTeamBoards[Math.min(teamHit, n - 1)]));
                      setTeamSearch(""); setTeamHit(-1); (e.target as HTMLInputElement).blur();
                    }
                    else if (e.key === "Escape") { setTeamSearch(""); setTeamHit(-1); }
                  }}
                  onFocus={() => setTeamHit((i) => (i < 0 ? 0 : i))}
                  onBlur={() => setTimeout(() => setTeamHit(-1), 150)}
                  role="combobox" aria-expanded aria-autocomplete="list"
                  placeholder="Find a teammate"
                  aria-label="Search team boards"
                />
              </label>
            )}
            {teamSearch.trim() && visibleTeamBoards.length === 0 && (
              <div style={{ fontSize: 13.5, padding: "6px 12px", color: "var(--studio-faint)" }}>No board matches &ldquo;{teamSearch.trim()}&rdquo;.</div>
            )}
            {visibleTeamBoards.map((bd, bi) => {
                const tint = AVATAR_TINTS[hashOf(bd.name) % AVATAR_TINTS.length];
                // Same pattern as the standalone links: the initials are the
                // drag grip and still open the board on a plain click.
                return (
                  <div
                    key={bd.id}
                    className={`sidebar-link ${pathname === teamBoardHref(bd) ? "active" : ""}${teamSearch.trim() && bi === teamHit ? " is-hit" : ""}`}
                    ref={teamSearch.trim() && bi === teamHit ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
                    style={{ minHeight: 36, fontSize: 14, gap: 0, padding: 0, opacity: teamDragId === bd.id ? 0.4 : 1 }}
                    draggable={canDragTeam && teamDragArmed === bd.id}
                    onDragStart={(e) => { setTeamDragId(bd.id); e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", bd.id); } catch { /* noop */ } }}
                    onDragOver={(e) => { e.preventDefault(); teamDragOver(bd.id); }}
                    onDrop={(e) => e.preventDefault()}
                    onDragEnd={() => { setTeamDragArmed(null); teamDragEnd(); }}
                  >
                    <span
                      onMouseDown={canDragTeam ? () => setTeamDragArmed(bd.id) : undefined}
                      onMouseUp={() => setTeamDragArmed(null)}
                      onClick={() => router.push(teamBoardHref(bd))}
                      title={canDragTeam ? "Drag to reorder" : undefined}
                      style={{ display: "inline-flex", alignItems: "center", alignSelf: "stretch", flexShrink: 0, padding: "0 0 0 11px", cursor: canDragTeam ? "grab" : "pointer" }}
                    >
                      <span aria-hidden="true" style={{ width: 24, height: 24, borderRadius: "50%", background: tint.bg, color: tint.fg, display: "grid", placeItems: "center", fontSize: 10, fontWeight: 700 }}>
                        {initialsOf(bd.name)}
                      </span>
                    </span>
                    <Link href={teamBoardHref(bd)} draggable={false} style={{ flex: 1, display: "flex", alignItems: "center", alignSelf: "stretch", padding: "0 11px 0 10px", textDecoration: "none", color: "inherit", minWidth: 0 }}>
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{bd.name}</span>
                    </Link>
                  </div>
                );
              })}
            </div>
            )}
          </>
        )}

        {/* Shared boards stay listed, for their members. */}
        {kanban.sharedBoards.length > 0 && (<>
        <div className="sidebar-section-title" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: 36 }}>
          <button onClick={toggleKanban} style={sectionTitleBtn} aria-expanded={kanbanOpen} title={kanbanOpen ? "Collapse" : "Expand"}>
            <Chevron color="var(--studio-soft)" rotate={kanbanOpen ? 0 : -90} />
            <span>Shared boards</span>
          </button>
        </div>

        {kanbanOpen && (<>
        {/* Shared boards the user can see */}
        {kanban.sharedBoards.map((bd) => (
          <div key={bd.id} className={`sidebar-link ${isBoardActive(bd) ? "active" : ""}`} style={{ padding: 0 }}>
            <Link href={boardHref(bd)} style={{ flex: 1, display: "flex", alignItems: "center", alignSelf: "stretch", gap: 12, padding: bd.canManage ? "0 0 0 14px" : "0 14px", textDecoration: "none", color: "inherit", minWidth: 0 }}>
              <IconBoard />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{bd.name}</span>
            </Link>
            {bd.canManage && (
              <button
                onClick={() => setBoardMembersFor({ id: bd.id, name: bd.name })}
                aria-label={`Manage people on ${bd.name}`}
                title="Manage people"
                className="sidebar-icon-btn"
                style={{ marginRight: 3, color: "inherit", fontSize: 15 }}
              >
                ⋯
              </button>
            )}
          </div>
        ))}

        </>)}
        </>)}

        {/* Spaces: every space you're in, as cards on one page. Creating one
            and managing its people live there. */}
        {(campaigns.length > 0 || canCreateCampaign) && (
          <Link href="/spaces" className={`sidebar-link ${onProjects ? "active" : ""}`}>
            <IconCampaigns />
            <span>Spaces</span>
            {campaigns.length > 0 && (
              <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", height: 22, padding: "0 8px", borderRadius: 999, background: onProjects ? "rgba(255,255,255,.18)" : "var(--studio-blue-tint)", color: onProjects ? "#fff" : "var(--studio-blue-ink)", fontSize: 12, fontWeight: 700 }}>
                {campaigns.length}
              </span>
            )}
          </Link>
        )}

        {/* Time Off, Raise ticket, Slack escalation & Knowledge Base -
            standalone links at the bottom, each its own item, drag to
            reorder. Administration always comes last and doesn't move - see
            the note above visibleStandalone. */}
        {(visibleStandalone.length > 0 || canAdmin) && <div aria-hidden="true" style={{ height: 1, background: "var(--studio-line)", margin: "14px 8px 12px" }} />}
        {visibleStandalone.map((item, i) => (
          <div
            key={item.key}
            className={`sidebar-link ${isLinkActive(item.href) ? "active" : ""}`}
            style={{ padding: 0, opacity: standaloneDragId === item.key ? 0.4 : 1 }}
            draggable={standaloneDragArmed === item.key}
            onDragStart={(e) => { setStandaloneDragId(item.key); e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", item.key); } catch { /* noop */ } }}
            onDragOver={(e) => { e.preventDefault(); standaloneDragOver(item.key); }}
            onDrop={(e) => e.preventDefault()}
            onDragEnd={() => { setStandaloneDragArmed(null); standaloneDragEnd(); }}
          >
            {/* Same pattern as the Spaces rows: the icon is the drag grip and
                still opens the page on a plain click. */}
            <span
              onMouseDown={() => setStandaloneDragArmed(item.key)}
              onMouseUp={() => setStandaloneDragArmed(null)}
              onClick={() => router.push(item.href)}
              title="Drag to reorder"
              style={{ display: "inline-flex", alignItems: "center", alignSelf: "stretch", flexShrink: 0, padding: "0 0 0 14px", cursor: "grab" }}
            >
              {item.icon}
            </span>
            <Link href={item.href} draggable={false} style={{ flex: 1, display: "flex", alignItems: "center", alignSelf: "stretch", padding: "0 10px 0 0", textDecoration: "none", color: "inherit", minWidth: 0 }}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.label}</span>
              {item.key === "tickets" && openTicketCount > 0 && (
                <span title={`${openTicketCount} open ticket${openTicketCount === 1 ? "" : "s"}`} style={ticketBadge}>
                  {openTicketCount}
                </span>
              )}
            </Link>
          </div>
        ))}
        {canAdmin && (
          <Link
            href="/admin/employees"
            className={`sidebar-link ${isLinkActive("/admin") ? "active" : ""}`}
          >
            <IconAdmin />
            <span>Administration</span>
          </Link>
        )}
      </div>

      {/* User Footer Profile & Sign Out */}
      <div style={{ padding: "6px 12px 12px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 11, padding: 10, background: "var(--studio-peach)", borderRadius: 10 }}>
          <div
            aria-hidden="true"
            style={{ width: 38, height: 38, borderRadius: "50%", background: "var(--studio-orange)", color: "#2A1405", display: "grid", placeItems: "center", fontSize: 13.5, fontWeight: 700, flexShrink: 0 }}
          >
            {initials}
          </div>
          <div style={{ flex: 1, minWidth: 0, lineHeight: 1.3 }}>
            <div style={{ fontSize: 14.5, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {user.name || user.email}
            </div>
            <div style={{ fontSize: 12.5, color: "var(--studio-peach-ink, #8A3A0E)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{accessLabel}</div>
          </div>
          <button
            onClick={() => signOut({ callbackUrl: "/login" })}
            title="Sign out"
            aria-label="Sign out"
            style={{ width: 34, height: 34, flexShrink: 0, border: 0, borderRadius: 8, background: "#fff", color: "var(--studio-peach-ink)", cursor: "pointer", display: "grid", placeItems: "center" }}
          >
            <IconSignOut />
          </button>
        </div>
      </div>
    </div>
  );

  const kanbanTarget = kanban.myBoard ?? kanban.sharedBoards[0] ?? kanban.teamBoards[0] ?? null;
  const railContent = (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", alignItems: "stretch" }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, padding: "14px 0 12px" }}>
        <Link href="/" aria-label="Aydus home" style={{ display: "inline-flex" }}><AydusLogo width={46} /></Link>
        <button
          onClick={() => setCollapsedPersist(false)}
          title="Expand menu"
          aria-label="Expand menu"
          style={{ width: 36, height: 36, border: 0, borderRadius: "50%", background: "var(--studio-ground)", cursor: "pointer", color: "var(--studio-soft)", display: "grid", placeItems: "center" }}
        >
          <IconPanel />
        </button>
        <button
          onClick={() => { setCollapsedPersist(false); setFocusSearchSoon(true); }}
          title="Search"
          aria-label="Search"
          style={{ width: 36, height: 36, border: 0, borderRadius: "50%", background: "var(--studio-ground)", cursor: "pointer", color: "var(--studio-soft)", display: "grid", placeItems: "center" }}
        >
          <IconSearch />
        </button>
        {canQuickAdd && (
          <button
            onClick={() => { setQuickOwner(null); setQuickSpace(null); setQuickAdd(true); }}
            title="Add task"
            aria-label="Add task"
            style={{ width: 36, height: 36, border: 0, borderRadius: "50%", background: "var(--studio-blue)", cursor: "pointer", color: "#fff", display: "grid", placeItems: "center" }}
          >
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
          </button>
        )}
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: "0 12px" }}>
        {user.userType !== "EXTERNAL" && (
          <Link href="/dashboard" title="Dashboard" className={`sidebar-link icon-only ${isLinkActive("/dashboard") ? "active" : ""}`}>
            <IconDashboard />
          </Link>
        )}
        {kanbanTarget && (
          <Link href={kanban.myBoard ? myBoardHref : boardHref(kanbanTarget)} title="Board" className={`sidebar-link icon-only ${onPersonBoard || pathname.startsWith("/kanban") ? "active" : ""}`}>
            <IconBoard />
          </Link>
        )}
        {(campaigns.length > 0 || canCreateCampaign) && (
          <Link href="/spaces" title="Spaces" className={`sidebar-link icon-only ${onProjects ? "active" : ""}`}>
            <IconCampaigns />
          </Link>
        )}

        {(visibleStandalone.length > 0 || canAdmin) && <div aria-hidden="true" style={{ height: 1, background: "var(--studio-line)", margin: "12px 4px" }} />}
        {visibleStandalone.map((item) => (
          <Link key={item.key} href={item.href} title={item.label} className={`sidebar-link icon-only ${isLinkActive(item.href) ? "active" : ""}`} style={{ position: "relative" }}>
            {item.icon}
            {item.key === "tickets" && openTicketCount > 0 && (
              <span style={{ ...ticketBadge, position: "absolute", top: 1, right: 2, marginLeft: 0, minWidth: 15, height: 15, fontSize: 9.5, padding: "0 4px" }}>
                {openTicketCount}
              </span>
            )}
          </Link>
        ))}
        {canAdmin && (
          <Link href="/admin/employees" title="Administration" className={`sidebar-link icon-only ${isLinkActive("/admin") ? "active" : ""}`}>
            <IconAdmin />
          </Link>
        )}
      </div>

      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, padding: "12px 0 16px" }}>
        <div
          title={user.name || user.email || undefined}
          style={{ width: 38, height: 38, borderRadius: "50%", background: "var(--studio-orange)", color: "#2A1405", display: "grid", placeItems: "center", fontSize: 13.5, fontWeight: 700 }}
        >
          {initials}
        </div>
        <button
          onClick={() => signOut({ callbackUrl: "/login" })}
          title="Sign out"
          aria-label="Sign out"
          style={{ width: 32, height: 32, border: 0, borderRadius: "50%", background: "var(--studio-ground)", color: "var(--studio-soft)", cursor: "pointer", display: "grid", placeItems: "center" }}
        >
          <IconSignOut />
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile Sticky Header Bar */}
      <header className="mobile-header-bar">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button
            onClick={() => setMobileOpen(true)}
            style={{ width: 38, height: 38, border: 0, borderRadius: 10, background: "var(--studio-ground)", cursor: "pointer", color: "var(--studio-ink)", display: "grid", placeItems: "center" }}
            aria-label="Open menu"
          >
            <IconMenu />
          </button>
          <Link href="/" style={{ display: "inline-flex", alignItems: "center" }} aria-label="Aydus home">
            <AydusLogo height={24} />
          </Link>
        </div>
      </header>

      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Desktop Persistent Sidebar & Mobile Drawer */}
      <aside className={`sidebar-container ${mobileOpen ? "open" : ""} ${collapsed ? "collapsed" : ""}`}>
        {compact ? railContent : navContent}
      </aside>

      {quickAdd && (
        <QuickAdd me={me} initialOwnerId={quickOwner} initialSpaceId={quickSpace} people={assignees} spaces={campaigns.map((c) => ({ id: c.id, name: c.name }))} onClose={() => setQuickAdd(false)} />
      )}
      {boardMembersFor && (
        <BoardMembersModal board={boardMembersFor} canDelete={user.role === "SUPER_ADMIN"} onClose={() => setBoardMembersFor(null)} />
      )}
    </>
  );
}

/** The line under your name: your designation, click to edit. Enter or click away saves, Esc cancels. */
function DesignationEditor({ initial, fallback }: { initial: string | null; fallback: string }) {
  const [value, setValue] = useState(initial ?? "");
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const [, startSave] = useTransition();
  const line: React.CSSProperties = { fontSize: 12.5, marginTop: 1, color: "var(--studio-peach-ink)" };

  function save() {
    setEditing(false);
    const next = draft.trim().replace(/\s+/g, " ");
    if (next === value) return;
    const before = value;
    setValue(next);
    startSave(async () => {
      const res = await setMyDesignationAction(next);
      if (!res.ok) { setValue(before); alert(res.message || "Couldn't save your designation."); }
    });
  }

  if (editing) {
    return (
      <input
        autoFocus
        value={draft}
        maxLength={60}
        placeholder="Your designation"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); save(); }
          if (e.key === "Escape") setEditing(false);
        }}
        style={{ ...line, width: "100%", boxSizing: "border-box", fontFamily: "var(--font-studio)", padding: "2px 8px", border: "1px solid #F2C4A8", borderRadius: 8, background: "#fff", color: "var(--studio-ink)", outline: "none" }}
      />
    );
  }
  return (
    <button
      type="button"
      onClick={() => { setDraft(value); setEditing(true); }}
      title="Edit your designation"
      style={{ ...line, display: "block", maxWidth: "100%", background: "none", border: "none", padding: 0, cursor: "text", fontFamily: "var(--font-studio)", textAlign: "left", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
    >
      {value || fallback}
    </button>
  );
}
