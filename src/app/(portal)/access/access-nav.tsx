"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "./bits";

/** Tool access sections, as underlined tabs in the white title bar. */
export function AccessNav() {
  const p = usePathname();
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => { setPicked(null); }, [p]);
  const items = [
    { href: "/access", label: "People", active: p === "/access" || p.startsWith("/access/people") },
    { href: "/access/apps", label: "Apps", active: p.startsWith("/access/apps") },
    { href: "/access/runs", label: "Runs", active: p.startsWith("/access/runs") },
  ];
  return (
    <nav className="ax-tabs" aria-label="Sections">
      {items.map((t) => {
        const on = picked ? picked === t.href : t.active;
        return (
          <Link key={t.href} href={t.href} className={`ax-tab${on ? " on" : ""}`} aria-current={t.active ? "page" : undefined} onClick={() => setPicked(t.href)}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** The white title bar: optional back link, title and sub-line, buttons on the right, then the tabs. */
export function AccessHead({ title, subtitle, back, actions, tabs = false }: {
  title: string; subtitle?: React.ReactNode; back?: { href: string; label: string }; actions?: React.ReactNode; tabs?: boolean;
}) {
  return (
    <header className={`pg-head ax-head${tabs ? " has-tabs" : ""}`}>
      {back && <Link href={back.href} className="ax-back">{Icon.back}{back.label}</Link>}
      <div className="ax-head-top">
        <div className="ax-head-text">
          <h1 className="pg-title">{title}</h1>
          {subtitle && <p className="ax-head-sub">{subtitle}</p>}
        </div>
        {actions && <div className="ax-head-btns">{actions}</div>}
      </div>
      {tabs && <AccessNav />}
    </header>
  );
}
