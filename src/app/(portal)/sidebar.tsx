"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import type { SessionUser } from "@/lib/core";

function can(user: SessionUser | null, key: string): boolean {
  return !!user?.permissions?.includes(key);
}

// Inline SVGs for clean, robust icon rendering
function IconDashboard({ className = "" }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
    </svg>
  );
}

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

function IconAdmin({ className = "" }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
}

function IconKanban({ className = "" }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect x="3" y="3" width="5" height="18" rx="1.5" />
      <rect x="11" y="3" width="5" height="12" rx="1.5" />
      <rect x="19" y="3" width="2" height="8" rx="1" />
    </svg>
  );
}

function IconProjects({ className = "" }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
    </svg>
  );
}

function IconAnalytics({ className = "" }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <line x1="18" y1="20" x2="18" y2="10" />
      <line x1="12" y1="20" x2="12" y2="4" />
      <line x1="6" y1="20" x2="6" y2="14" />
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

export function SidebarNav({ user }: { user: SessionUser }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setMobileOpen(false); // close mobile menu on route change
  }, [pathname]);

  const canTimeOff = can(user, "timeoff.request") || can(user, "timeoff.view_own") || can(user, "timeoff.view_all");
  const canAdmin = can(user, "permissions.manage") || can(user, "users.manage") || can(user, "roles.assign");
  const canKanban = can(user, "kanban.view");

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

  const navContent = (
    <div className="sidebar-inner" style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      {/* Brand Header */}
      <div style={{ padding: "24px 20px 18px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <Link href="/" style={{ textDecoration: "none", color: "var(--ink)", display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontWeight: 800, fontSize: 22, letterSpacing: "-0.02em" }}>aydus</span>
          <span className="badge" style={{ fontSize: 10, padding: "2px 7px" }}>Portal</span>
        </Link>
        {mobileOpen && (
          <button
            onClick={() => setMobileOpen(false)}
            style={{ background: "none", border: "none", cursor: "pointer", color: "var(--soft)" }}
            aria-label="Close Menu"
          >
            <IconClose />
          </button>
        )}
      </div>

      <hr className="rule" style={{ margin: "0 16px 16px" }} />

      {/* Main Scrollable Navigation Links */}
      <div style={{ flex: 1, overflowY: "auto", padding: "0 14px" }}>
        <div className="sidebar-section-title">Core Navigation</div>

        {/* Dashboard */}
        <Link
          href="/"
          className={`sidebar-link ${isLinkActive("/", true) ? "active" : ""}`}
        >
          <IconDashboard />
          <span>Dashboard</span>
        </Link>

        {/* Time Off */}
        {canTimeOff && (
          <Link
            href="/timeoff"
            className={`sidebar-link ${isLinkActive("/timeoff") ? "active" : ""}`}
          >
            <IconTimeOff />
            <span>Time Off</span>
          </Link>
        )}

        {/* Administration */}
        {canAdmin && (
          <Link
            href="/admin"
            className={`sidebar-link ${isLinkActive("/admin") ? "active" : ""}`}
          >
            <IconAdmin />
            <span>Administration</span>
          </Link>
        )}

        <div className="sidebar-section-title" style={{ marginTop: 22 }}>
          Modules & Apps
        </div>

        {/* Kanban Boards */}
        {canKanban && (
          <Link
            href="/kanban"
            className={`sidebar-link ${isLinkActive("/kanban") ? "active" : ""}`}
          >
            <IconKanban />
            <span style={{ flex: 1 }}>Kanban Boards</span>
          </Link>
        )}

        {/* Projects (Future) */}
        <div className="sidebar-link disabled" style={{ opacity: 0.6, cursor: "not-allowed" }}>
          <IconProjects />
          <span style={{ flex: 1 }}>Projects</span>
          <span className="badge" style={{ fontSize: 9, padding: "1px 6px" }}>Soon</span>
        </div>

        {/* Analytics (Future) */}
        <div className="sidebar-link disabled" style={{ opacity: 0.6, cursor: "not-allowed" }}>
          <IconAnalytics />
          <span style={{ flex: 1 }}>Analytics</span>
          <span className="badge" style={{ fontSize: 9, padding: "1px 6px" }}>Soon</span>
        </div>
      </div>

      <hr className="rule" style={{ margin: "14px 16px" }} />

      {/* User Footer Profile & Sign Out */}
      <div style={{ padding: "0 16px 20px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "10px 12px",
            background: "var(--panel)",
            borderRadius: "var(--radius)",
            border: "1px solid var(--line)",
          }}
        >
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: "50%",
              background: "var(--ink)",
              color: "var(--paper)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 13,
              fontWeight: 700,
              flexShrink: 0,
            }}
          >
            {initials}
          </div>
          <div style={{ flex: 1, minWidth: 0, lineHeight: 1.25 }}>
            <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {user.name || user.email}
            </div>
            <div className="faint" style={{ fontSize: 10.5, letterSpacing: "0.06em", textTransform: "uppercase", marginTop: 2 }}>
              {user.roleLabel}
            </div>
          </div>
          <button
            onClick={() => signOut({ callbackUrl: "/login" })}
            title="Sign out"
            style={{
              background: "transparent",
              border: "none",
              color: "var(--soft)",
              cursor: "pointer",
              padding: 6,
              borderRadius: 6,
              display: "flex",
              alignItems: "center",
            }}
            onMouseOver={(e) => (e.currentTarget.style.color = "var(--err)")}
            onMouseOut={(e) => (e.currentTarget.style.color = "var(--soft)")}
          >
            <IconSignOut />
          </button>
        </div>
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
            style={{ background: "none", border: "none", cursor: "pointer", color: "var(--ink)", padding: 4 }}
            aria-label="Open Sidebar Menu"
          >
            <IconMenu />
          </button>
          <Link href="/" style={{ fontWeight: 800, fontSize: 19, letterSpacing: "-0.02em", textDecoration: "none" }}>
            aydus
          </Link>
        </div>
        <div style={{ fontSize: 12, fontWeight: 600, color: "var(--soft)" }}>
          {user.roleLabel}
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
      <aside className={`sidebar-container ${mobileOpen ? "open" : ""}`}>
        {navContent}
      </aside>
    </>
  );
}
