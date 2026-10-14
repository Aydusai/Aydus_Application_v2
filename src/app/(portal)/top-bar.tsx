"use client";

import Link from "next/link";
import { signOut } from "next-auth/react";
import type { SessionUser } from "@/lib/core";

function can(user: SessionUser | null, key: string): boolean {
  return !!user?.permissions?.includes(key);
}

export function SignOutButton() {
  return (
    <button
      className="btn btn-ghost"
      style={{ padding: "8px 16px", fontSize: 13 }}
      onClick={() => signOut({ callbackUrl: "/login" })}
    >
      Sign out
    </button>
  );
}

export function TopBar({ user }: { user: SessionUser }) {
  const showAdmin = can(user, "permissions.manage") || can(user, "users.manage") || can(user, "users.view");

  return (
    <header
      style={{
        borderBottom: "1px solid var(--line)",
        background: "var(--sheet)",
        position: "sticky",
        top: 0,
        zIndex: 20,
      }}
    >
      <div
        style={{
          maxWidth: "var(--maxw)",
          margin: "0 auto",
          padding: "0 24px",
          height: 60,
          display: "flex",
          alignItems: "center",
          gap: 28,
        }}
      >
        <Link href="/" style={{ fontWeight: 800, fontSize: 20, letterSpacing: "0.3px", textDecoration: "none" }}>
          aydus
        </Link>

        <nav style={{ display: "flex", gap: 22, fontSize: 14, fontWeight: 500 }}>
          <Link href="/" style={{ textDecoration: "none", color: "var(--soft)" }}>Dashboard</Link>
          {can(user, "timeoff.request") && (
            <Link href="/timeoff" style={{ textDecoration: "none", color: "var(--soft)" }}>Time Off</Link>
          )}
          {showAdmin && (
            <Link href="/admin/employees" style={{ textDecoration: "none", color: "var(--soft)" }}>Admin</Link>
          )}
        </nav>

        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 14 }}>
          <div style={{ textAlign: "right", lineHeight: 1.25 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{user.name || user.email}</div>
            <div className="faint" style={{ fontSize: 11, letterSpacing: "0.06em", textTransform: "uppercase" }}>
              {user.roleLabel}
            </div>
          </div>
          <SignOutButton />
        </div>
      </div>
    </header>
  );
}
