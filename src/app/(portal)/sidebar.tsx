"use client";

import { useState, useEffect, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { signOut } from "next-auth/react";
import type { SessionUser } from "@/lib/core";
import { spaceHref } from "@/lib/space-url";
import { createCampaignAction, reorderCampaignsAction, setSidebarOrderAction, setMyDesignationAction } from "@/app/actions";
import { CampaignMembersModal } from "./campaign-members";
import { BoardMembersModal } from "./board-members";
import { Chevron } from "./chevron";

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

function IconDivisions({ className = "" }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M12 3l9 5-9 5-9-5 9-5z" />
      <path d="M3 13l9 5 9-5" />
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

/** The Team Aydus mark: a blue rounded square with the "a". */
function BrandMark({ size = 36 }: { size?: number }) {
  return (
    <span aria-hidden="true" style={{ width: size, height: size, borderRadius: Math.round(size * 0.3), background: "var(--studio-blue)", color: "#fff", display: "grid", placeItems: "center", fontFamily: "var(--font-studio-display)", fontWeight: 800, fontSize: Math.round(size * 0.56), flexShrink: 0, lineHeight: 1 }}>
      a
    </span>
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
  "dashboard", "kanban", "weekly-goals", "sheets", "campaigns", "divisions", "tickets", "timeoff",
  "knowledge", "escalation", "admin", "change-password", "login", "reset-password", "invite",
]);

const ticketBadge: React.CSSProperties = {
  marginLeft: "auto", flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center",
  minWidth: 24, height: 24, padding: "0 7px", borderRadius: 999,
  background: "var(--studio-red)", color: "#fff", fontSize: 12.5, fontWeight: 700, lineHeight: 1,
};

// A section heading that doubles as a collapse toggle (inherits the section-title look).
const sectionTitleBtn: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", gap: 6,
  background: "none", border: "none", padding: 0, cursor: "pointer",
  font: "inherit", color: "inherit", letterSpacing: "inherit", textTransform: "inherit",
};


/**
 * One collapsible, searchable, drag-reorderable, creatable list of spaces -
 * used twice, for "Campaigns" and "Divisions", so the two never drift apart
 * in behavior. Drag state (campDragId/campDragArmed) is owned by the parent
 * and shared across both instances; campDragOver already refuses to move an
 * item from one group into the other.
 */
function SpacesGroup({
  title, kind, items, allCount, open, onToggleOpen,
  searchOpen, onToggleSearch, search, setSearch,
  canCreate, creating, onToggleCreate, newName, setNewName, createErr, creatingPending, onSubmitCreate,
  showAllGoalsLink, activeCampaignId,
  campDragId, campDragArmed, setCampDragArmed, setCampDragId, campDragOver, campDragEnd,
  onManagePeople, router, pathname,
}: {
  title: string;
  kind: "CAMPAIGN" | "DIVISION";
  items: { id: string; name: string; slug?: string | null; kind: string }[];
  allCount: number;
  open: boolean;
  onToggleOpen: () => void;
  searchOpen: boolean;
  onToggleSearch: () => void;
  search: string;
  setSearch: (v: string) => void;
  canCreate: boolean;
  creating: boolean;
  onToggleCreate: () => void;
  newName: string;
  setNewName: (v: string) => void;
  createErr: string;
  creatingPending: boolean;
  onSubmitCreate: (e: React.FormEvent) => void;
  showAllGoalsLink: boolean;
  activeCampaignId: string | null;
  campDragId: string | null;
  campDragArmed: string | null;
  setCampDragArmed: (id: string | null) => void;
  setCampDragId: (id: string | null) => void;
  campDragOver: (overId: string) => void;
  campDragEnd: () => void;
  onManagePeople: (c: { id: string; name: string }) => void;
  router: ReturnType<typeof useRouter>;
  pathname: string;
}) {
  return (
    <>
      <div className="sidebar-section-title" style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <button onClick={onToggleOpen} style={sectionTitleBtn} aria-expanded={open} title={open ? "Collapse" : "Expand"}>
          <Chevron color="var(--studio-soft)" rotate={open ? 0 : -90} />
          <span>{title}</span>
        </button>
        <span style={{ display: "flex", alignItems: "center", gap: 2 }}>
          {allCount > 4 && (
            <button onClick={onToggleSearch} aria-label={`Search ${title.toLowerCase()}`} title={`Search ${title.toLowerCase()}`} className={`sidebar-icon-btn${searchOpen ? " is-on" : ""}`}>
              <IconSearch />
            </button>
          )}
          {canCreate && (
            <button onClick={onToggleCreate} aria-label={`New ${kind === "CAMPAIGN" ? "campaign" : "division"}`} title={`New ${kind === "CAMPAIGN" ? "campaign" : "division"}`} className="sidebar-icon-btn is-add">
              <IconPlus />
            </button>
          )}
        </span>
      </div>

      {open && (
        <>
          {searchOpen && (
            <div style={{ padding: "2px 14px 8px" }}>
              <input
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${title.toLowerCase()}…`}
                className="sidebar-input"
                style={{ height: 40, fontSize: 14 }}
              />
            </div>
          )}
          {creating && (
            <form onSubmit={onSubmitCreate} style={{ padding: "2px 14px 8px" }}>
              <input
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={kind === "CAMPAIGN" ? "Campaign name" : "Division name"}
                disabled={creatingPending}
                className="sidebar-input"
                style={{ height: 40, fontSize: 14 }}
              />
              {createErr && <div style={{ fontSize: 12.5, color: "var(--studio-red-ink)", marginTop: 6, paddingLeft: 6 }}>{createErr}</div>}
            </form>
          )}

          {showAllGoalsLink && (
            // Every space's goals on one screen - above the spaces themselves,
            // since it's a view across all of them (both groups, in fact).
            <Link
              href="/sheets/goals"
              className={`sidebar-link ${pathname === "/sheets/goals" ? "active" : ""}`}
              style={{ display: "flex", alignItems: "center", gap: 9, textDecoration: "none", color: "inherit" }}
            >
              <IconSheets />
              <span style={{ textTransform: "uppercase" }}>All Goals</span>
            </Link>
          )}

          {searchOpen && search.trim() && items.length === 0 && (
            <div style={{ fontSize: 13.5, padding: "6px 14px", color: "var(--studio-faint)" }}>No match for &ldquo;{search.trim()}&rdquo;.</div>
          )}
          {items.map((c) => (
            <div
              key={c.id}
              className={`sidebar-link ${activeCampaignId === c.id ? "active" : ""}`}
              /* No padding on the row: it belongs to the children, so every
                 part of the row is inside something clickable. Padding here
                 left a dead border where the cursor went back to an arrow. */
              style={{ padding: 0, opacity: campDragId === c.id ? 0.4 : 1 }}
              draggable={canCreate && campDragArmed === c.id}
              onDragStart={canCreate ? (e) => { setCampDragId(c.id); e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", c.id); } catch { /* noop */ } } : undefined}
              onDragOver={canCreate ? (e) => { e.preventDefault(); campDragOver(c.id); } : undefined}
              onDrop={canCreate ? (e) => e.preventDefault() : undefined}
              onDragEnd={canCreate ? () => { setCampDragArmed(null); campDragEnd(); } : undefined}
            >
              {/* The icon doubles as the drag grip so the name stays a plain
                  link that opens on the first click. A drag suppresses the
                  click, so pressing it without moving still opens the space -
                  the grip isn't a dead spot. */}
              <span
                onMouseDown={canCreate ? () => setCampDragArmed(c.id) : undefined}
                onMouseUp={canCreate ? () => setCampDragArmed(null) : undefined}
                onClick={() => router.push(spaceHref(c))}
                title={canCreate ? "Drag to reorder" : undefined}
                style={{ display: "inline-flex", alignItems: "center", alignSelf: "stretch", flexShrink: 0, padding: "0 2px 0 16px", cursor: canCreate ? "grab" : "pointer" }}
              >
                <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 3, background: SPACE_DOTS[hashOf(c.id) % SPACE_DOTS.length] }} />
              </span>
              <Link href={spaceHref(c)} draggable={false} style={{ flex: 1, display: "flex", alignItems: "center", alignSelf: "stretch", padding: "0 0 0 10px", textDecoration: "none", color: "inherit", minWidth: 0, fontWeight: 600, fontSize: 14.5, letterSpacing: ".02em" }}>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textTransform: "uppercase" }}>{c.name}</span>
              </Link>
              <button
                onClick={() => onManagePeople(c)}
                aria-label={`Manage people in ${c.name}`}
                title="Manage people"
                className="sidebar-icon-btn"
                style={{ marginRight: 4, color: "inherit", fontSize: 17 }}
              >
                ⋯
              </button>
            </div>
          ))}
        </>
      )}
    </>
  );
}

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
  designation = null,
  openTicketCount = 0,
}: {
  user: SessionUser;
  campaigns?: { id: string; name: string; kind: string; slug?: string | null }[];
  canCreateCampaign?: boolean;
  kanban: KanbanData;
  /** "tickets,timeoff,docs,escalation" from User.sidebarLinkOrder, or null for nobody's touched it. */
  sidebarLinkOrder?: string | null;
  /** The person's own job title; falls back to their role until set. */
  designation?: string | null;
  /** Open tickets assigned to this person, shown in red beside "Raise ticket". */
  openTicketCount?: number;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [mobileOpen, setMobileOpen] = useState(false);

  // Create-campaign inline form - which section's "+" was clicked decides
  // what gets created, "DIVISION" or "CAMPAIGN"; null means the form is closed.
  const [creatingKind, setCreatingKind] = useState<"DIVISION" | "CAMPAIGN" | null>(null);
  const [newName, setNewName] = useState("");
  const [createErr, setCreateErr] = useState("");
  const [creatingPending, startCreate] = useTransition();
  // Manage-people modal (campaigns)
  const [membersFor, setMembersFor] = useState<{ id: string; name: string } | null>(null);

  // Manage-board-people modal
  const [boardMembersFor, setBoardMembersFor] = useState<{ id: string; name: string } | null>(null);
  // Collapsible section toggles - default closed; state persisted in localStorage
  const [divisionsOpen, setDivisionsOpen] = useState(false);
  const [campaignsOpen, setCampaignsOpen] = useState(false);
  const [kanbanOpen, setKanbanOpen] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const [teamSearchOpen, setTeamSearchOpen] = useState(false);
  const [teamSearch, setTeamSearch] = useState("");

  // Load persisted toggle states on first render
  useEffect(() => {
    try {
      const raw = localStorage.getItem("aydus.sidebar.toggles");
      if (raw) {
        const saved = JSON.parse(raw) as Record<string, boolean>;
        if (typeof saved.divisions === "boolean") setDivisionsOpen(saved.divisions);
        if (typeof saved.campaigns === "boolean") setCampaignsOpen(saved.campaigns);
        if (typeof saved.kanban === "boolean") setKanbanOpen(saved.kanban);
        if (typeof saved.team === "boolean") setTeamOpen(saved.team);
      }
    } catch { /* private browsing or invalid JSON */ }
  }, []);

  function persistToggles(patch: Partial<Record<"divisions" | "campaigns" | "kanban" | "team", boolean>>) {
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

  function toggleDivisions() { const v = !divisionsOpen; setDivisionsOpen(v); persistToggles({ divisions: v }); }
  function toggleCampaigns() { const v = !campaignsOpen; setCampaignsOpen(v); persistToggles({ campaigns: v }); }
  function toggleKanban() { const v = !kanbanOpen; setKanbanOpen(v); persistToggles({ kanban: v }); }
  function toggleTeam() { const v = !teamOpen; setTeamOpen(v); persistToggles({ team: v }); }

  // Per-section search - any of these can run long, and scrolling to find
  // one name in a list of twenty isn't navigation.
  const [divisionsSearchOpen, setDivisionsSearchOpen] = useState(false);
  const [divisionsSearch, setDivisionsSearch] = useState("");
  const [campaignsSearchOpen, setCampaignsSearchOpen] = useState(false);
  const [campaignsSearch, setCampaignsSearch] = useState("");

  // The universal search box under the logo - jumps to anything already
  // loaded into the sidebar (standalone links, Spaces, Kanban boards).
  const [globalSearch, setGlobalSearch] = useState("");
  const [globalSearchFocused, setGlobalSearchFocused] = useState(false);

  // Drag-to-reorder spaces (only meaningful for people who can manage them).
  const [campDragId, setCampDragId] = useState<string | null>(null);
  // A row is only draggable while its grip is held. Making the whole row
  // draggable meant a click with a pixel of movement started a drag instead of
  // navigating, so opening a space took two or three tries.
  const [campDragArmed, setCampDragArmed] = useState<string | null>(null);
  const [, startCampReorder] = useTransition();
  const campSig = campaigns.map((c) => c.id).join(",");
  const [campOrder, setCampOrder] = useState<string[]>(campaigns.map((c) => c.id));
  useEffect(() => { setCampOrder(campaigns.map((c) => c.id)); }, [campSig]); // eslint-disable-line react-hooks/exhaustive-deps
  const campById = new Map(campaigns.map((c) => [c.id, c]));
  const orderedCampaigns = campOrder.map((id) => campById.get(id)).filter(Boolean) as { id: string; name: string; kind: string; slug?: string | null }[];
  // Two sidebar groups, split by kind - "Campaigns" (client/content work) and
  // "Divisions" (internal teams). Same underlying order array, just filtered
  // per group for display; campDragOver below keeps a drag from crossing
  // between them.
  const divisionSpaces = orderedCampaigns.filter((c) => c.kind !== "CAMPAIGN");
  const campaignSpaces = orderedCampaigns.filter((c) => c.kind === "CAMPAIGN");
  const visibleDivisions = divisionsSearch.trim()
    ? divisionSpaces.filter((c) => c.name.toLowerCase().includes(divisionsSearch.trim().toLowerCase()))
    : divisionSpaces;
  const visibleCampaignSpaces = campaignsSearch.trim()
    ? campaignSpaces.filter((c) => c.name.toLowerCase().includes(campaignsSearch.trim().toLowerCase()))
    : campaignSpaces;

  function campDragOver(overId: string) {
    if (!campDragId || campDragId === overId) return;
    // A Division can only trade places with another Division, a Campaign
    // only with another Campaign - dragging across the boundary between the
    // two sections doesn't move an item into the other group, it just does
    // nothing, rather than silently reordering past a group it can't join.
    if (campById.get(campDragId)?.kind !== campById.get(overId)?.kind) return;
    setCampOrder((prev) => {
      const from = prev.indexOf(campDragId);
      const to = prev.indexOf(overId);
      if (from === -1 || to === -1 || from === to) return prev;
      const next = [...prev];
      next.splice(from, 1);
      next.splice(to, 0, campDragId);
      return next;
    });
  }
  function campDragEnd() {
    if (!campDragId) return;
    setCampDragId(null);
    const finalOrder = campOrder;
    startCampReorder(async () => {
      const res = await reorderCampaignsAction(finalOrder);
      if (!res.ok) alert(res.message || "Couldn’t reorder.");
      router.refresh();
    });
  }

  // Drag-to-reorder the standalone links at the bottom (Time Off, Raise
  // ticket, Slack escalation, Knowledge Base). Administration is deliberately
  // left out of this set - it's always last and never draggable, so it stays
  // where an admin expects to find it regardless of what anyone's rearranged.
  // Server-saved and per-user (User.sidebarLinkOrder) rather than per-browser:
  // a reading-order preference set on one device should still be there on the
  // next one, the same way a Space's own reorder already is.
  type StandaloneKey = "timeoff" | "tickets" | "escalation" | "docs";
  const STANDALONE_DEFAULT: StandaloneKey[] = ["timeoff", "tickets", "escalation", "docs"];

  function parseStandaloneOrder(raw: string | null): StandaloneKey[] {
    const saved = (raw || "").split(",").map((s) => s.trim()).filter(Boolean);
    const isValid =
      saved.length === STANDALONE_DEFAULT.length &&
      STANDALONE_DEFAULT.every((k) => saved.includes(k));
    return isValid ? (saved as StandaloneKey[]) : STANDALONE_DEFAULT;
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

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreateErr("");
    const name = newName.trim();
    if (!name || !creatingKind) return;
    const kind = creatingKind;
    startCreate(async () => {
      const res = await createCampaignAction(name, kind);
      if (res.ok) {
        setNewName("");
        setCreatingKind(null);
        router.push(res.href);
        router.refresh();
      } else {
        setCreateErr(res.message);
      }
    });
  }

  const activeBoardId = pathname.startsWith("/kanban") ? searchParams.get("b") : null;
  const activeSlug = pathname.startsWith("/kanban/") ? pathname.split("/")[2] || null : null;
  const isBoardActive = (b: { id: string; slug: string | null }) =>
    activeBoardId === b.id || (!!activeSlug && activeSlug === b.slug);
  const boardHref = (b: { id: string; slug: string | null }) =>
    b.slug ? `/kanban/${b.slug}` : `/kanban?b=${b.id}`;
  const spaceSlugMatch = pathname.match(/^\/(campaigns|divisions)\/([^/]+)/);
  const activeCampaignId = spaceSlugMatch
    ? campaigns.find((c) => c.slug === decodeURIComponent(spaceSlugMatch[2]))?.id ?? null
    : pathname.startsWith("/sheets") ? searchParams.get("c") : null;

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
  // Mirrors canUseKnowledgeBase in lib/core (server-only, so not importable here).
  const canDocs =
    user.role === "SUPER_ADMIN" ||
    (user.userType !== "EXTERNAL" && (can(user, "docs.view") || can(user, "docs.manage")));
  const canAdmin = can(user, "permissions.manage") || can(user, "users.manage") || can(user, "users.view");
  // Its own sidebar link, not a tab under Administration - the people who
  // manage it aren't necessarily the people who manage employees or
  // permissions, and nesting it made it a click harder to find for them.
  const canEscalation = can(user, "escalation.manage");
  // A person's Board lives at /<firstname>: a one-segment path that isn't one of the app's own pages.
  const myBoardHref = kanban.myBoard?.slug ? `/${kanban.myBoard.slug}` : "/kanban";
  const onPersonBoard = /^\/[^/]+$/.test(pathname) && !TOP_LEVEL_PAGES.has(pathname.slice(1));
  const teamBoardHref = (b: { id: string; slug: string | null }) => (b.slug ? `/${b.slug}` : boardHref(b));
  const onTeamBoard = kanban.teamBoards.some((b) => pathname === teamBoardHref(b));
  const visibleTeamBoards = teamSearch.trim()
    ? kanban.teamBoards.filter((b) => b.name.toLowerCase().includes(teamSearch.trim().toLowerCase()))
    : kanban.teamBoards;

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

  const STANDALONE_ITEMS: Record<StandaloneKey, { href: string; label: string; icon: React.ReactNode; show: boolean }> = {
    timeoff: { href: "/timeoff", label: "Time Off", icon: <IconTimeOff />, show: canTimeOff },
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


    ...campaigns.map((c) => ({ key: `space-${c.id}`, label: c.name, sub: c.kind === "CAMPAIGN" ? "Campaign" : "Division", href: spaceHref(c), icon: <IconSheets /> })),
    ...(kanban.myBoard ? [{ key: "my-board", label: "Board", sub: "Weekly goals & tasks", href: myBoardHref, icon: <IconBoard /> }] : []),
    ...kanban.sharedBoards.map((b) => ({ key: `shared-${b.id}`, label: b.name, sub: "Kanban", href: boardHref(b), icon: <IconBoard /> })),
    ...kanban.teamBoards.map((b) => ({ key: `team-${b.id}`, label: b.name, sub: "Team board", href: b.slug ? `/${b.slug}` : boardHref(b), icon: <IconBoard /> })),
    ...visibleStandalone.map((i) => ({ key: i.key, label: i.label, href: i.href, icon: i.icon })),
    ...(canAdmin ? [{ key: "admin", label: "Administration", href: "/admin", icon: <IconAdmin /> }] : []),
  ];
  const globalMatches = globalSearch.trim()
    ? searchIndex.filter((h) => h.label.toLowerCase().includes(globalSearch.trim().toLowerCase())).slice(0, 12)
    : [];
  const globalSearchOpen = globalSearchFocused && globalSearch.trim().length > 0;

  const navContent = (
    <div className="sidebar-inner" style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      {/* Brand Header - centered logo */}
      <div style={{ padding: "20px 14px 12px 20px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <Link href="/" style={{ textDecoration: "none", color: "var(--studio-ink)", display: "inline-flex", alignItems: "center", gap: 10, minWidth: 0 }} aria-label="Team Aydus home">
          <BrandMark />
          <span style={{ fontFamily: "var(--font-studio-display)", fontWeight: 700, fontSize: 20, whiteSpace: "nowrap" }}>Team Aydus</span>
        </Link>
        <button
          className="sidebar-collapse-btn"
          onClick={() => setCollapsedPersist(true)}
          title="Collapse menu"
          aria-label="Collapse menu"
          style={{ width: 40, height: 40, flexShrink: 0, border: 0, borderRadius: 12, background: "var(--studio-ground)", cursor: "pointer", color: "var(--studio-soft)", display: "grid", placeItems: "center" }}
        >
          <IconPanel />
        </button>
        {mobileOpen && (
          <button
            onClick={() => setMobileOpen(false)}
            style={{ width: 40, height: 40, flexShrink: 0, border: 0, borderRadius: 12, background: "var(--studio-ground)", cursor: "pointer", color: "var(--studio-soft)", display: "grid", placeItems: "center" }}
            aria-label="Close menu"
          >
            <IconClose />
          </button>
        )}
      </div>

      {/* Universal search - jumps to any space, board or menu item already
          loaded into this sidebar. Not a server search: it's instant because
          it only looks at what's already here. */}
      <div style={{ padding: "0 14px 12px", position: "relative" }}>
        <div style={{ position: "relative" }}>
          <span style={{ position: "absolute", left: 15, top: "50%", transform: "translateY(-50%)", color: "var(--studio-faint)", pointerEvents: "none", display: "inline-flex" }}>
            <IconSearch />
          </span>
          <input
            value={globalSearch}
            onChange={(e) => setGlobalSearch(e.target.value)}
            onFocus={() => setGlobalSearchFocused(true)}
            onBlur={() => setTimeout(() => setGlobalSearchFocused(false), 150)}
            placeholder="Search spaces, boards…"
            aria-label="Search the menu"
            className="sidebar-input"
            style={{ paddingLeft: 38 }}
          />
        </div>
        {globalSearchOpen && (
          <div
            style={{
              position: "absolute", left: 14, right: 14, top: "calc(100% - 4px)", zIndex: 30,
              background: "var(--studio-card)", border: "1px solid var(--studio-line)", borderRadius: 18,
              boxShadow: "0 18px 44px rgba(23,21,15,.14)", animation: "ui-pop-in .18s var(--ease-out)", transformOrigin: "top center", padding: 6, maxHeight: 320, overflowY: "auto",
            }}
          >
            {globalMatches.length === 0 ? (
              <div style={{ fontSize: 14, padding: "10px 12px", color: "var(--studio-faint)" }}>Nothing matches &ldquo;{globalSearch.trim()}&rdquo;.</div>
            ) : (
              globalMatches.map((hit) => (
                <Link
                  key={hit.key}
                  href={hit.href}
                  onClick={() => { setGlobalSearch(""); setGlobalSearchFocused(false); }}
                  style={{
                    display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", borderRadius: 12,
                    textDecoration: "none", color: "inherit", fontSize: 14.5,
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

      {/* Main Scrollable Navigation Links */}
      <div style={{ flex: 1, overflowY: "auto", padding: "0 14px 8px" }}>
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
            <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
              <button
                onClick={toggleTeam}
                aria-expanded={teamOpen}
                className="sidebar-link"
                style={{ flex: 1, border: "none", cursor: "pointer", textAlign: "left", fontFamily: "inherit", marginBottom: 0 }}
              >
                <Chevron color="var(--studio-soft)" rotate={teamOpen ? 0 : -90} />
                <span>Team boards</span>
                <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", height: 24, padding: "0 9px", borderRadius: 999, background: "var(--studio-blue-tint)", color: "var(--studio-blue-ink)", fontSize: 12.5, fontWeight: 700 }}>
                  {kanban.teamBoards.length}
                </span>
              </button>
              {kanban.teamBoards.length > 4 && (
                <button
                  onClick={() => { const next = !teamSearchOpen; setTeamSearchOpen(next); if (!next) setTeamSearch(""); setTeamOpen(true); persistToggles({ team: true }); }}
                  aria-label="Search team boards"
                  title="Search team boards"
                  className={`sidebar-icon-btn${teamSearchOpen ? " is-on" : ""}`}
                >
                  <IconSearch />
                </button>
              )}
            </div>
            {teamOpen && teamSearchOpen && (
              <div style={{ padding: "4px 0 8px 22px" }}>
                <input
                  autoFocus
                  value={teamSearch}
                  onChange={(e) => setTeamSearch(e.target.value)}
                  placeholder="Search team boards…"
                  aria-label="Search team boards"
                  className="sidebar-input"
                  style={{ height: 40, fontSize: 14 }}
                />
              </div>
            )}
            {teamOpen && teamSearch.trim() && visibleTeamBoards.length === 0 && (
              <div style={{ fontSize: 13.5, padding: "6px 14px 6px 34px", color: "var(--studio-faint)" }}>No board matches &ldquo;{teamSearch.trim()}&rdquo;.</div>
            )}
            {teamOpen &&
              visibleTeamBoards.map((bd) => {
                const tint = AVATAR_TINTS[hashOf(bd.name) % AVATAR_TINTS.length];
                return (
                  <Link
                    key={bd.id}
                    href={teamBoardHref(bd)}
                    className={`sidebar-link ${pathname === teamBoardHref(bd) ? "active" : ""}`}
                    style={{ marginLeft: 22, minHeight: 40, fontSize: 14.5, gap: 10, padding: "0 12px" }}
                  >
                    <span aria-hidden="true" style={{ width: 26, height: 26, flexShrink: 0, borderRadius: "50%", background: tint.bg, color: tint.fg, display: "grid", placeItems: "center", fontSize: 11, fontWeight: 700 }}>
                      {initialsOf(bd.name)}
                    </span>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{bd.name}</span>
                  </Link>
                );
              })}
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
                style={{ marginRight: 4, color: "inherit", fontSize: 17 }}
              >
                ⋯
              </button>
            )}
          </div>
        ))}

        </>)}
        </>)}

        {/* Campaigns - client/content spaces (Higgsfield, VEED, ...). Same
            mechanics as Divisions below: collapsible, "+" creates, drag to
            reorder, "⋯" manages people. */}
        {(campaignSpaces.length > 0 || canCreateCampaign) && (
          <SpacesGroup
            title="Campaigns"
            kind="CAMPAIGN"
            items={visibleCampaignSpaces}
            allCount={campaignSpaces.length}
            open={campaignsOpen}
            onToggleOpen={toggleCampaigns}
            searchOpen={campaignsSearchOpen}
            onToggleSearch={() => { const next = !campaignsSearchOpen; setCampaignsSearchOpen(next); if (!next) setCampaignsSearch(""); setCampaignsOpen(true); persistToggles({ campaigns: true }); }}
            search={campaignsSearch}
            setSearch={setCampaignsSearch}
            canCreate={canCreateCampaign}
            creating={creatingKind === "CAMPAIGN"}
            onToggleCreate={() => { if (creatingKind === "CAMPAIGN") setCreatingKind(null); else { setCreatingKind("CAMPAIGN"); setCreateErr(""); setCampaignsOpen(true); persistToggles({ campaigns: true }); } }}
            newName={newName}
            setNewName={setNewName}
            createErr={createErr}
            creatingPending={creatingPending}
            onSubmitCreate={handleCreate}
            showAllGoalsLink={false}
            activeCampaignId={activeCampaignId}
            campDragId={campDragId}
            campDragArmed={campDragArmed}
            setCampDragArmed={setCampDragArmed}
            setCampDragId={setCampDragId}
            campDragOver={campDragOver}
            campDragEnd={campDragEnd}
            onManagePeople={(c) => setMembersFor(c)}
            router={router}
            pathname={pathname}
          />
        )}

        {/* Divisions - internal teams (Finance, Operations, Sales, ...). The
            direct continuation of what this section used to just call
            "Spaces" before Campaigns split off above it. */}
        {(divisionSpaces.length > 0 || canCreateCampaign) && (
          <SpacesGroup
            title="Divisions"
            kind="DIVISION"
            items={visibleDivisions}
            allCount={divisionSpaces.length}
            open={divisionsOpen}
            onToggleOpen={toggleDivisions}
            searchOpen={divisionsSearchOpen}
            onToggleSearch={() => { const next = !divisionsSearchOpen; setDivisionsSearchOpen(next); if (!next) setDivisionsSearch(""); setDivisionsOpen(true); persistToggles({ divisions: true }); }}
            search={divisionsSearch}
            setSearch={setDivisionsSearch}
            canCreate={canCreateCampaign}
            creating={creatingKind === "DIVISION"}
            onToggleCreate={() => { if (creatingKind === "DIVISION") setCreatingKind(null); else { setCreatingKind("DIVISION"); setCreateErr(""); setDivisionsOpen(true); persistToggles({ divisions: true }); } }}
            newName={newName}
            setNewName={setNewName}
            createErr={createErr}
            creatingPending={creatingPending}
            onSubmitCreate={handleCreate}
            showAllGoalsLink={false}
            activeCampaignId={activeCampaignId}
            campDragId={campDragId}
            campDragArmed={campDragArmed}
            setCampDragArmed={setCampDragArmed}
            setCampDragId={setCampDragId}
            campDragOver={campDragOver}
            campDragEnd={campDragEnd}
            onManagePeople={(c) => setMembersFor(c)}
            router={router}
            pathname={pathname}
          />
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
            <Link href={item.href} draggable={false} style={{ flex: 1, display: "flex", alignItems: "center", alignSelf: "stretch", padding: "0 10px 0 12px", textDecoration: "none", color: "inherit", minWidth: 0 }}>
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
            href="/admin"
            className={`sidebar-link ${isLinkActive("/admin") ? "active" : ""}`}
          >
            <IconAdmin />
            <span>Administration</span>
          </Link>
        )}
      </div>

      {/* User Footer Profile & Sign Out */}
      <div style={{ padding: "6px 14px 14px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: 12, background: "var(--studio-peach)", borderRadius: 20 }}>
          <div
            aria-hidden="true"
            style={{ width: 44, height: 44, borderRadius: "50%", background: "var(--studio-orange)", color: "#2A1405", display: "grid", placeItems: "center", fontSize: 15, fontWeight: 700, flexShrink: 0 }}
          >
            {initials}
          </div>
          <div style={{ flex: 1, minWidth: 0, lineHeight: 1.3 }}>
            <div style={{ fontSize: 15, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {user.name || user.email}
            </div>
            <DesignationEditor initial={designation} fallback={user.roleLabel} />
          </div>
          <button
            onClick={() => signOut({ callbackUrl: "/login" })}
            title="Sign out"
            aria-label="Sign out"
            style={{ width: 40, height: 40, flexShrink: 0, border: 0, borderRadius: "50%", background: "#fff", color: "var(--studio-peach-ink)", cursor: "pointer", display: "grid", placeItems: "center" }}
          >
            <IconSignOut />
          </button>
        </div>
      </div>
    </div>
  );

  const kanbanTarget = kanban.myBoard ?? kanban.sharedBoards[0] ?? kanban.teamBoards[0] ?? null;
  const railBtn: React.CSSProperties = { border: "none", cursor: "pointer", width: "100%", font: "inherit" };
  const expandInto = (section: "campaigns" | "divisions") => {
    if (section === "campaigns") { setCampaignsOpen(true); persistToggles({ campaigns: true }); }
    else { setDivisionsOpen(true); persistToggles({ divisions: true }); }
    setCollapsedPersist(false);
  };

  const railContent = (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", alignItems: "stretch" }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, padding: "18px 0 14px" }}>
        <Link href="/" aria-label="Team Aydus home" style={{ textDecoration: "none" }}><BrandMark /></Link>
        <button
          onClick={() => setCollapsedPersist(false)}
          title="Expand menu"
          aria-label="Expand menu"
          style={{ width: 40, height: 40, border: 0, borderRadius: 12, background: "var(--studio-ground)", cursor: "pointer", color: "var(--studio-soft)", display: "grid", placeItems: "center" }}
        >
          <IconPanel />
        </button>
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: "0 14px" }}>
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
        {(campaignSpaces.length > 0 || canCreateCampaign) && (
          <button
            onClick={() => expandInto("campaigns")}
            title="Campaigns"
            className={`sidebar-link icon-only ${activeCampaignId && campById.get(activeCampaignId)?.kind === "CAMPAIGN" ? "active" : ""}`}
            style={railBtn}
          >
            <IconCampaigns />
          </button>
        )}
        {(divisionSpaces.length > 0 || canCreateCampaign) && (
          <button
            onClick={() => expandInto("divisions")}
            title="Divisions"
            className={`sidebar-link icon-only ${activeCampaignId && campById.get(activeCampaignId)?.kind !== "CAMPAIGN" ? "active" : ""}`}
            style={railBtn}
          >
            <IconDivisions />
          </button>
        )}

        {(visibleStandalone.length > 0 || canAdmin) && <div aria-hidden="true" style={{ height: 1, background: "var(--studio-line)", margin: "12px 4px" }} />}
        {visibleStandalone.map((item) => (
          <Link key={item.key} href={item.href} title={item.label} className={`sidebar-link icon-only ${isLinkActive(item.href) ? "active" : ""}`} style={{ position: "relative" }}>
            {item.icon}
            {item.key === "tickets" && openTicketCount > 0 && (
              <span style={{ ...ticketBadge, position: "absolute", top: 3, right: 8, marginLeft: 0, minWidth: 15, height: 15, fontSize: 9.5, padding: "0 4px" }}>
                {openTicketCount}
              </span>
            )}
          </Link>
        ))}
        {canAdmin && (
          <Link href="/admin" title="Administration" className={`sidebar-link icon-only ${isLinkActive("/admin") ? "active" : ""}`}>
            <IconAdmin />
          </Link>
        )}
      </div>

      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, padding: "12px 0 16px" }}>
        <div
          title={user.name || user.email || undefined}
          style={{ width: 44, height: 44, borderRadius: "50%", background: "var(--studio-orange)", color: "#2A1405", display: "grid", placeItems: "center", fontSize: 15, fontWeight: 700 }}
        >
          {initials}
        </div>
        <button
          onClick={() => signOut({ callbackUrl: "/login" })}
          title="Sign out"
          aria-label="Sign out"
          style={{ width: 40, height: 40, border: 0, borderRadius: "50%", background: "var(--studio-ground)", color: "var(--studio-soft)", cursor: "pointer", display: "grid", placeItems: "center" }}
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
            style={{ width: 44, height: 44, border: 0, borderRadius: 12, background: "var(--studio-ground)", cursor: "pointer", color: "var(--studio-ink)", display: "grid", placeItems: "center" }}
            aria-label="Open menu"
          >
            <IconMenu />
          </button>
          <Link href="/" style={{ display: "inline-flex", alignItems: "center", gap: 9, textDecoration: "none", color: "var(--studio-ink)" }} aria-label="Team Aydus home">
            <BrandMark size={32} />
            <span style={{ fontFamily: "var(--font-studio-display)", fontWeight: 700, fontSize: 18 }}>Team Aydus</span>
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

      {membersFor && (
        <CampaignMembersModal campaign={membersFor} canDelete={canCreateCampaign} onClose={() => setMembersFor(null)} />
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
  const line: React.CSSProperties = { fontSize: 13, marginTop: 1, color: "var(--studio-peach-ink)" };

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
