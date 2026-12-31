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
import { PersonPhoto } from "./avatar";
import { QuickAdd } from "./quick-add";
import { BoardShareButton } from "./board-share";
import { REIMBURSEMENTS_ENABLED } from "@/lib/reimbursement";

function can(user: SessionUser | null, key: string): boolean {
  return !!user?.permissions?.includes(key);
}

// Inline SVGs for clean, robust icon rendering
function IconWallet({ className = "" }: { className?: string }) {
  return (
    <svg className={className} width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v3m0 4v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5" />
      <path d="M21 12h-4a2 2 0 0 0 0 4h4z" />
    </svg>
  );
}

function IconTimeOff({ className = "" }: { className?: string }) {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M8 2v4M16 2v4M3 10h18" />
      <path d="M5 4h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2z" />
      <path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01" />
    </svg>
  );
}

function IconDoc({ className = "" }: { className?: string }) {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M15 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V7z" />
      <path d="M14 2v4a2 2 0 002 2h4M10 9H8M16 13H8M16 17H8" />
    </svg>
  );
}

function IconTicket({ className = "" }: { className?: string }) {
  return (
    <svg className={className} width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4z" />
    </svg>
  );
}

function IconDashboard({ className = "" }: { className?: string }) {
  return (
    <svg className={className} width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M3 11 12 4l9 7v9h-6v-6H9v6H3z" />
    </svg>
  );
}

function IconAdmin({ className = "" }: { className?: string }) {
  return (
    <svg className={className} width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6z" />
    </svg>
  );
}

/** Ascending steps - a ladder, for the escalation settings. */
function IconEscalation({ className = "" }: { className?: string }) {
  return (
    <svg className={className} width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M4 10v4l11 5V5zM15 9h2a3 3 0 0 1 0 6h-2M7 15l1 5" />
    </svg>
  );
}

/** A key, for Tool access. */
function IconKey({ className = "" }: { className?: string }) {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" style={{ flexShrink: 0 }}>
      <circle cx="7.5" cy="15.5" r="4.5" />
      <path d="M10.7 12.3L21 2" />
      <path d="M16 7l3 3" />
      <path d="M19 4l2 2" />
    </svg>
  );
}

/** A clock face, for the new Attendance tab. */
function IconClock({ className = "" }: { className?: string }) {
  return (
    <svg className={className} width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
    </svg>
  );
}

/** A person with a checkmark, for the new Leaves & WFH tab. */
function IconLeave({ className = "" }: { className?: string }) {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2" />
      <path d="M9 11a4 4 0 100-8 4 4 0 000 8z" />
      <path d="M16 11l2 2 4-4" />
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
    <svg className={className} width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.5 3.4-5 6.5-5s5.7 1.5 6.5 5M16 4.5a3.5 3.5 0 0 1 0 7M18 15c2 .6 3.2 2.2 3.5 5" />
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
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M4 20h16a2 2 0 002-2V8a2 2 0 00-2-2h-7.93a2 2 0 01-1.66-.9l-.82-1.2A2 2 0 007.93 3H4a2 2 0 00-2 2v13a2 2 0 002 2z" />
    </svg>
  );
}

function IconBoard({ className = "" }: { className?: string }) {
  return (
    <svg className={className} width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <rect x="3" y="3" width="18" height="18" rx="2" /><path d="M8 7v7M12 7v4M16 7v9" />
    </svg>
  );
}

function IconPanel({ className = "" }: { className?: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" style={{ flexShrink: 0 }}>
      <rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" />
    </svg>
  );
}

function IconCampaigns({ className = "" }: { className?: string }) {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M4 20h16a2 2 0 002-2V8a2 2 0 00-2-2h-7.93a2 2 0 01-1.66-.9l-.82-1.2A2 2 0 007.93 3H4a2 2 0 00-2 2v13a2 2 0 002 2z" />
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

/** The Aydus wordmark (public/aydus-wordmark.png, black on white), sized by height or width. */
function AydusLogo({ height, width }: { height?: number; width?: number }) {
  return (
    <img
      src="/aydus-wordmark.png"
      alt="Aydus"
      width={858}
      height={277}
      style={{ display: "block", height: height ?? "auto", width: width ?? "auto", maxWidth: "100%" }}
    />
  );
}

/** A steady colour per space or person, so each one reads the same everywhere. */
const SPACE_DOTS = ["#18181B", "#FF7A2F", "#1E9E63", "#7A2F8A", "#D9362B", "#1F8A99", "#8C92A6"];
const AVATAR_TINTS = [
  { bg: "#F4F4F5", fg: "#27272A" }, { bg: "#FFE8DB", fg: "#8A3A0E" }, { bg: "#DDF3E8", fg: "#16613F" },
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

/** Menu text is sentence case: "Akshara’s Board" shows as "Akshara’s board". */
const menuName = (n: string) => n.replace(/(['’]s) Board$/, "$1 board");
/** First path segments that are pages, not people's Boards. */
const TOP_LEVEL_PAGES = new Set([
  "dashboard", "kanban", "weekly-goals", "sheets", "spaces", "projects", "campaigns", "divisions", "tickets", "timeoff",
  "knowledge", "escalation", "admin", "change-password", "login", "reset-password", "invite", "access", "join", "reimbursements",
  // New Attendance & Leave/WFH module.
  "attendance", "leaves", "team-boards", "team",
]);


// A section heading that doubles as a collapse toggle (inherits the section-title look).
const sectionTitleBtn: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", gap: 6,
  background: "none", border: "none", padding: 0, cursor: "pointer",
  font: "inherit", color: "inherit", letterSpacing: "inherit", textTransform: "inherit",
};


type BoardLink = { id: string; slug: string | null; name: string; ownerId?: string };
type SharedBoardLink = { id: string; slug: string | null; name: string; canManage: boolean };
type KanbanData = {
  myBoard: BoardLink | null; // null for external logins (no personal board)
  sharedBoards: SharedBoardLink[];
  teamBoards: BoardLink[];   // other people's Boards: the people you manage, boards shared with you, or everyone with "All team boards"
};

// Spaces is hidden from the menu for now. The pages, data and links still work;
// set this back to true to show it again.
const SHOW_SPACES = false;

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
  toolAccess = null,
  bell = null,
  profile = null,
  profileCompact = null,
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
  /** Open tickets this person can see (raised by them or assigned to them), shown in red beside "Tickets". */
  openTicketCount?: number;
  /** Who "Add task" can give work to. */
  assignees?: { id: string; name: string }[];
  /** Tool access (now under Administration): null when it gives this person nothing. href is
   *  Administration for access admins, its Approvals screen for managers with a request waiting. */
  toolAccess?: { href: string; pending: number; manage?: boolean } | null;
  /** The bell, at the top of the menu on desktop (phones keep it in the top bar). */
  bell?: React.ReactNode;
  /** You, at the foot of the menu on desktop; the collapsed rail shows the picture alone. */
  profile?: React.ReactNode;
  profileCompact?: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [quickAdd, setQuickAdd] = useState(false);
  const [quickOwner, setQuickOwner] = useState<string | null>(null);
  const [quickSpace, setQuickSpace] = useState<string | null>(null);
  // On someone's Board, the menu's Add picks that person (when you can give them work).
  const boardOwnerHere = () => {
    const id = typeof document !== "undefined" ? document.documentElement.dataset.boardOwner : undefined;
    return id && assignees.some((p) => p.id === id) ? id : null;
  };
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
  const [spacesOpen, setSpacesOpen] = useState(false);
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
        if (typeof saved.spaces === "boolean") setSpacesOpen(saved.spaces);
      }
    } catch { /* private browsing or invalid JSON */ }
  }, []);

  function persistToggles(patch: Partial<Record<"kanban" | "team" | "spaces", boolean>>) {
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
  function toggleSpaces() { const v = !spacesOpen; setSpacesOpen(v); persistToggles({ spaces: v }); }

  // The universal search box under the logo - jumps to anything already
  // loaded into the sidebar (standalone links, Spaces, Kanban boards).
  const [globalSearch, setGlobalSearch] = useState("");
  const [globalSearchFocused, setGlobalSearchFocused] = useState(false);
  // The Search button in the top row shows the search box under it.
  const [searchOpen, setSearchOpen] = useState(false);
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
        setSearchOpen(true);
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
  }, [focusSearchSoon, compact, searchOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Drag-to-reorder the standalone links at the bottom (Time Off, Raise
  // ticket, Slack escalation, Knowledge Base). Administration is deliberately
  // left out of this set - it's always last and never draggable, so it stays
  // where an admin expects to find it regardless of what anyone's rearranged.
  // Server-saved and per-user (User.sidebarLinkOrder) rather than per-browser:
  // a reading-order preference set on one device should still be there on the
  // next one, the same way a Space's own reorder already is.
  type StandaloneKey = "timeoff" | "attendance" | "leaveWfh" | "reimbursements" | "tickets" | "escalation" | "docs" | "access";
  const STANDALONE_DEFAULT: StandaloneKey[] = ["timeoff", "attendance", "leaveWfh", "reimbursements", "tickets", "escalation", "docs", "access"];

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

  // The old Time Off module is hidden from the menu (and so from search):
  // Leaves & WFH replaced it. Its pages redirect there and its data is left
  // exactly as it was. The "timeoff" key stays in the list below only so
  // sidebar orders people already saved keep parsing.
  const canTickets = user.userType !== "EXTERNAL";
  // The Knowledge Base is out of the menu for now. Its documents and grants
  // are kept; /knowledge still opens for anyone who had access.
  const canDocs = false;
  // Administration: the "Administration" switch (admin.access) or the Super
  // Admin. Everyone else gets "My Team" in the same spot: a read-only list of
  // who's on the team. (Managers with a tool-access approval waiting open it
  // from its notification or email; it isn't a reason to show Administration.)
  const canAdmin = user.role === "SUPER_ADMIN" || can(user, "admin.access");
  const canMyTeam = !canAdmin && user.userType !== "EXTERNAL";
  const adminHref = "/admin/employees";
  const approvalsWaiting = toolAccess?.pending ?? 0;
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
    timeoff: { href: "/timeoff", label: "Time off", icon: <IconTimeOff />, show: false },
    attendance: { href: "/attendance", label: "Attendance", icon: <IconClock />, show: canAttendanceLeave },
    // Leaves & WFH is part of the Attendance page now; the key stays so saved menu orders still read.
    leaveWfh: { href: "/attendance?tab=apply", label: "Leaves & WFH", icon: <IconLeave />, show: false },
    // Every real employee files their own claims; admins also approve and pay them there.
    reimbursements: { href: "/reimbursements", label: "Reimbursements", icon: <IconWallet />, show: REIMBURSEMENTS_ENABLED && user.userType !== "EXTERNAL" },
    tickets: { href: "/tickets", label: "Tickets", icon: <IconTicket />, show: canTickets },
    escalation: { href: "/escalation", label: "Slack escalation", icon: <IconEscalation />, show: canEscalation },
    docs: { href: "/knowledge", label: "Knowledge base", icon: <IconDoc />, show: canDocs },
    // Tool access moved into Administration (Apps, Job roles, Approvals, each person's page).
    // The key stays so saved menu orders still read.
    access: { href: "/admin/employees", label: "Tool access", icon: <IconKey />, show: false },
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


    ...(SHOW_SPACES ? campaigns : []).map((c) => ({ key: `space-${c.id}`, label: c.name, sub: "Space", href: spaceHref(c), icon: <IconSheets /> })),
    ...(SHOW_SPACES && (campaigns.length > 0 || canCreateCampaign) ? [{ key: "spaces", label: "Spaces", href: "/spaces", icon: <IconCampaigns /> }] : []),
    ...(kanban.myBoard ? [{ key: "my-board", label: "Board", sub: "Your tasks", href: myBoardHref, icon: <IconBoard /> }] : []),
    ...kanban.sharedBoards.map((b) => ({ key: `shared-${b.id}`, label: b.name, sub: "Kanban", href: boardHref(b), icon: <IconBoard /> })),
    ...(kanban.teamBoards.length > 0 ? [{ key: "team-boards", label: "Team boards", sub: "Everyone's tasks", href: "/team-boards", icon: <IconTeam /> }] : []),
    ...kanban.teamBoards.map((b) => ({ key: `team-${b.id}`, label: b.name, sub: "Team board", href: b.slug ? `/${b.slug}` : boardHref(b), icon: <IconBoard /> })),
    ...visibleStandalone.map((i) => ({ key: i.key, label: i.label, href: i.href, icon: i.icon })),
    ...(canAdmin ? [{ key: "admin", label: "Administration", href: adminHref, icon: <IconAdmin /> }] : []),
    ...(canMyTeam ? [{ key: "my-team", label: "My Team", href: "/team", icon: <IconTeam /> }] : []),
  ];
  const globalMatches = globalSearch.trim()
    ? rankBy(searchIndex, (h) => h.label, globalSearch).slice(0, 12)
    : [];
  const globalSearchOpen = globalSearchFocused && globalSearch.trim().length > 0;

  const navContent = (
    <div className="sidebar-inner rdm-inner">
      {/* Brand: the "a" tile and wordmark, the collapse button on the right. */}
      <div className="rdm-head">
        <Link href="/" className="rdm-brand" aria-label="Aydus home">
          <span className="rdm-word">aydus</span>
        </Link>
        {mobileOpen ? (
          <button onClick={() => setMobileOpen(false)} className="rdm-headbtn" aria-label="Close menu"><IconClose /></button>
        ) : (
          <button type="button" className="sidebar-collapse-btn rdm-headbtn" onClick={() => setCollapsedPersist(true)} title="Collapse menu" aria-label="Collapse menu"><IconPanel /></button>
        )}
      </div>

      {/* Add task, Search and the bell, side by side. */}
      <div className="rdm-actions">
        {canQuickAdd && (
          <button type="button" className="rdm-add" onClick={() => { setQuickOwner(boardOwnerHere()); setQuickSpace(null); setQuickAdd(true); setMobileOpen(false); }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none" }}><path d="M12 5v14M5 12h14" /></svg>
            Add task
          </button>
        )}
        <button type="button" className={`rdm-sq${searchOpen ? " is-on" : ""}`} aria-label="Search" title="Search (Ctrl+F)" aria-expanded={searchOpen}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (searchOpen) { setSearchOpen(false); setGlobalSearch(""); }
            else { setSearchOpen(true); setFocusSearchSoon(true); }
          }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        </button>
        {bell && <span className="sb-desktop rdm-bell">{bell}</span>}
      </div>

      {/* Universal search - jumps to any space, board or menu item already
          loaded into this sidebar. Not a server search: it's instant because
          it only looks at what's already here. */}
      {searchOpen && (
      <div className="sidebar-searchrow rdm-search">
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
            onBlur={() => setTimeout(() => {
              setGlobalSearchFocused(false);
              if (!searchRef.current?.value.trim()) setSearchOpen(false);
            }, 150)}
            onKeyDown={(e) => {
              if (e.key === "Escape") { setGlobalSearch(""); setSearchOpen(false); return; }
              if (!globalMatches.length) return;
              if (e.key === "ArrowDown") { e.preventDefault(); setHitIndex((i) => (i + 1) % globalMatches.length); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setHitIndex((i) => (i - 1 + globalMatches.length) % globalMatches.length); }
              else if (e.key === "Enter") {
                e.preventDefault();
                const hit = globalMatches[Math.min(hitIndex, globalMatches.length - 1)];
                setGlobalSearch(""); setGlobalSearchFocused(false); (e.target as HTMLInputElement).blur();
                router.push(hit.href);
              } else if (e.key === "Escape") { setGlobalSearch(""); setSearchOpen(false); }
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
        </div>
        {globalSearchOpen && (
          <div
            id="menu-search-results"
            role="listbox"
            style={{
              position: "absolute", left: 0, right: 0, top: "calc(100% + 4px)", zIndex: 30,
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
      )}

      {/* Main Scrollable Navigation Links */}
      <div className="rdm-scroll">
        {/* Dashboard - every employee gets one, same as their personal board.
            External logins are client/contractor accounts and don't. */}
        {user.userType !== "EXTERNAL" && (
          <Link
            href="/dashboard"
            className={`sidebar-link ${isLinkActive("/dashboard") ? "active" : ""}`}
          >
            <IconDashboard />
            <span>Home</span>
          </Link>
        )}
        {/* Board: your weekly goals and tasks on one page (switch at its top right). */}
        {/* The people button beside it: who can see your board, and give access. */}
        {kanban.myBoard && (
          <div className={`sidebar-link fx-team-row${onPersonBoard && !onTeamBoard ? " active" : ""}`}>
            <Link href={myBoardHref} className="fx-team-link" aria-current={onPersonBoard && !onTeamBoard ? "page" : undefined}>
              <IconBoard />
              <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{(user.name?.trim().split(/\s+/)[0] || "My")}&rsquo;s board</span>
            </Link>
            <BoardShareButton />
          </div>
        )}

        {/* Other people's Boards: the people you manage, boards shared with you, or everyone with "All team boards". */}
        {kanban.teamBoards.length > 0 && (
          <>
            {/* The words open everyone's tasks on one page; only the arrow opens the list. */}
            <div className={`sidebar-link fx-team-row${pathname === "/team-boards" || (onTeamBoard && !teamOpen) ? " active" : ""}`}>
              <Link href="/team-boards" className="fx-team-link" aria-current={pathname === "/team-boards" ? "page" : undefined}>
                <IconTeam />
                <span style={{ flex: 1 }}>Team boards</span>
              </Link>
              <button type="button" className="fx-team-chev" onClick={toggleTeam} aria-expanded={teamOpen}
                aria-label={teamOpen ? "Hide the list of team boards" : "Show the list of team boards"}>
                <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
                  style={{ display: "block", flexShrink: 0, transform: teamOpen ? "rotate(90deg)" : "none", transition: "transform .2s ease" }}><path d="m9 6 6 6-6 6" /></svg>
              </button>
            </div>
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
                      <span aria-hidden="true" data-tint={tint.bg} style={{ width: 22, height: 22, borderRadius: 6, background: "#fff", boxShadow: "inset 0 0 0 1px #E4E7EC", color: "#475569", display: "grid", placeItems: "center", fontSize: 10, fontWeight: 600, position: "relative", overflow: "hidden" }}>
                        {initialsOf(bd.name)}
                        <PersonPhoto userId={bd.ownerId} />
                      </span>
                    </span>
                    <Link href={teamBoardHref(bd)} draggable={false} style={{ flex: 1, display: "flex", alignItems: "center", alignSelf: "stretch", padding: "0 11px 0 10px", textDecoration: "none", color: "inherit", minWidth: 0 }}>
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{menuName(bd.name)}</span>
                    </Link>
                    {/* Who can see this teammate's board (only its owner or an admin can change it). */}
                    <BoardShareButton boardId={bd.id} ownerName={menuName(bd.name).replace(/\u2019s board$|'s board$/, "")} />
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
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{menuName(bd.name)}</span>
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
        {SHOW_SPACES && (campaigns.length > 0 || canCreateCampaign) && (
          <>
            <div className={`sidebar-link${onProjects && !spacesOpen ? " active" : ""}`} style={{ padding: 0 }}>
              <Link href="/spaces" style={{ flex: 1, display: "flex", alignItems: "center", alignSelf: "stretch", gap: 10, padding: "0 0 0 11px", textDecoration: "none", color: "inherit", minWidth: 0 }}>
                <IconCampaigns />
                <span>Spaces</span>
              </Link>
              {campaigns.length > 0 && (
                <button type="button" onClick={toggleSpaces} aria-expanded={spacesOpen} aria-label={spacesOpen ? "Hide spaces" : "Show spaces"}
                  style={{ alignSelf: "stretch", width: 34, border: 0, background: "none", color: "inherit", cursor: "pointer", display: "grid", placeItems: "center", padding: 0 }}>
                  <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"
                    style={{ display: "block", opacity: .5, transform: spacesOpen ? "rotate(90deg)" : "none", transition: "transform .2s ease" }}><path d="M9 6l6 6-6 6" /></svg>
                </button>
              )}
            </div>
            {spacesOpen && (
              <div className="sidebar-team-list">
                {campaigns.map((c) => (
                  <Link key={c.id} href={spaceHref(c)} className={`sidebar-link ${!!c.slug && pathname === `/${c.slug}` ? "active" : ""}`} style={{ minHeight: 34, fontSize: 14.5 }}>
                    <span aria-hidden="true" style={{ width: 22, height: 22, borderRadius: 6, background: "#F1F5F9", color: "#475569", display: "grid", placeItems: "center", fontSize: 10, fontWeight: 600, flexShrink: 0 }}>{initialsOf(c.name).slice(0, 1)}</span>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name}</span>
                  </Link>
                ))}
              </div>
            )}
          </>
        )}

        {/* Time Off, Raise ticket, Slack escalation & Knowledge Base -
            standalone links at the bottom, each its own item, drag to
            reorder. Administration always comes last and doesn't move - see
            the note above visibleStandalone. */}
        {visibleStandalone.length > 0 && <div aria-hidden="true" className="rdm-gap" />}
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
              style={{ display: "inline-flex", alignItems: "center", alignSelf: "stretch", flexShrink: 0, padding: "0 0 0 10px", cursor: "grab" }}
            >
              {item.icon}
            </span>
            <Link href={item.href} draggable={false} style={{ flex: 1, display: "flex", alignItems: "center", alignSelf: "stretch", padding: "0 10px 0 0", textDecoration: "none", color: "inherit", minWidth: 0 }}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.label}</span>
              {item.key === "tickets" && openTicketCount > 0 && (
                <span title={`${openTicketCount} open ticket${openTicketCount === 1 ? "" : "s"}`} className="rdm-cnt">
                  {openTicketCount}
                </span>
              )}
              {item.key === "access" && (toolAccess?.pending ?? 0) > 0 && (
                <span title={`${toolAccess!.pending} waiting for your approval`} className="rdm-cnt">
                  {toolAccess!.pending}
                </span>
              )}
            </Link>
          </div>
        ))}
      </div>
      {canMyTeam && (
        <div className="rdm-bottom">
          <Link href="/team" className={`sidebar-link ${isLinkActive("/team", true) ? "active" : ""}`}>
            <IconTeam />
            <span>My Team</span>
          </Link>
        </div>
      )}
      {canAdmin && (
        <div className="rdm-bottom">
          <Link href={adminHref} className={`sidebar-link ${isLinkActive("/admin") ? "active" : ""}`}>
            <IconAdmin />
            <span>Administration</span>
            {approvalsWaiting > 0 && (
              <span title={`${approvalsWaiting} waiting for your approval`} className="rdm-cnt">
                {approvalsWaiting}
              </span>
            )}
          </Link>
        </div>
      )}
      {profile && <div className="sb-foot">{profile}</div>}

    </div>
  );

  const kanbanTarget = kanban.myBoard ?? kanban.sharedBoards[0] ?? kanban.teamBoards[0] ?? null;
  const railContent = (
    <div className="sidebar-rail rdm-rail">
      {/* Same order as the open menu: expand, Add task, Search, the bell, then the pages. */}
      <div className="rdm-rail-head">
        <button type="button" className="rdm-headbtn" onClick={() => setCollapsedPersist(false)} title="Expand menu" aria-label="Expand menu"><IconPanel /></button>
      </div>
      <div className="rdm-rail-actions">
        {canQuickAdd && (
          <button type="button" className="rdm-sq is-add" onClick={() => { setQuickOwner(boardOwnerHere()); setQuickSpace(null); setQuickAdd(true); }} title="Add task" aria-label="Add task">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          </button>
        )}
        <button type="button" className="rdm-sq" onClick={() => { setCollapsedPersist(false); setSearchOpen(true); setFocusSearchSoon(true); }} title="Search" aria-label="Search">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        </button>
        {bell && <span className="sb-desktop rdm-bell">{bell}</span>}
      </div>
      <div className="rdm-scroll">
        {user.userType !== "EXTERNAL" && (
          <Link href="/dashboard" title="Home" aria-label="Home" className={`sidebar-link icon-only ${isLinkActive("/dashboard") ? "active" : ""}`}>
            <IconDashboard />
          </Link>
        )}
        {kanbanTarget && (
          <Link href={kanban.myBoard ? myBoardHref : boardHref(kanbanTarget)} title="Your board" aria-label="Your board" className={`sidebar-link icon-only ${(onPersonBoard && !onTeamBoard) || pathname.startsWith("/kanban") ? "active" : ""}`}>
            <IconBoard />
          </Link>
        )}
        {kanban.teamBoards.length > 0 && (
          <Link href="/team-boards" className={`sidebar-link icon-only${onTeamBoard || pathname === "/team-boards" ? " active" : ""}`} title="Team boards" aria-label="Team boards">
            <IconTeam />
          </Link>
        )}
        {SHOW_SPACES && (campaigns.length > 0 || canCreateCampaign) && (
          <Link href="/spaces" title="Spaces" aria-label="Spaces" className={`sidebar-link icon-only ${onProjects ? "active" : ""}`}>
            <IconCampaigns />
          </Link>
        )}
        {visibleStandalone.length > 0 && <div aria-hidden="true" className="rdm-gap" />}
        {visibleStandalone.map((item) => (
          <Link key={item.key} href={item.href} title={item.label} aria-label={item.label} className={`sidebar-link icon-only ${isLinkActive(item.href) ? "active" : ""}`} style={{ position: "relative" }}>
            {item.icon}
            {item.key === "tickets" && openTicketCount > 0 && (
              <span className="rdm-cnt is-rail">
                {openTicketCount}
              </span>
            )}
            {item.key === "access" && (toolAccess?.pending ?? 0) > 0 && (
              <span className="rdm-cnt is-rail">
                {toolAccess!.pending}
              </span>
            )}
          </Link>
        ))}
      </div>
      {canMyTeam && (
        <div className="rdm-bottom">
          <Link href="/team" title="My Team" aria-label="My Team" className={`sidebar-link icon-only ${isLinkActive("/team", true) ? "active" : ""}`} style={{ position: "relative" }}>
            <IconTeam />
          </Link>
        </div>
      )}
      {canAdmin && (
        <div className="rdm-bottom">
          <Link href={adminHref} title="Administration" aria-label="Administration" className={`sidebar-link icon-only ${isLinkActive("/admin") ? "active" : ""}`} style={{ position: "relative" }}>
            <IconAdmin />
            {approvalsWaiting > 0 && (
              <span className="rdm-cnt is-rail">
                {approvalsWaiting}
              </span>
            )}
          </Link>
        </div>
      )}
      {profileCompact && <div className="sb-foot is-rail sb-desktop">{profileCompact}</div>}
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
      <aside className={`sidebar-container rdm ${mobileOpen ? "open" : ""} ${collapsed ? "collapsed" : ""}`}>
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
      if (!res.ok) { setValue(before); alert(res.message || "Couldn't save your role."); }
    });
  }

  if (editing) {
    return (
      <input
        autoFocus
        value={draft}
        maxLength={60}
        placeholder="Your role"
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
      title="Edit your role"
      style={{ ...line, display: "block", maxWidth: "100%", background: "none", border: "none", padding: 0, cursor: "text", fontFamily: "var(--font-studio)", textAlign: "left", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
    >
      {value || fallback}
    </button>
  );
}
