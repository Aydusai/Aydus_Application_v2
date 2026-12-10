"use client";

import { usePathname } from "next/navigation";
import { SlidingTabs } from "../sliding-tabs";

/** Tool access screens, as tabs in the page header. */
export function AccessNav() {
  const p = usePathname();
  const items = [
    { href: "/access", label: "People", active: p === "/access" || p.startsWith("/access/people") },
    { href: "/access/roles", label: "Job roles", active: p.startsWith("/access/roles") },
    { href: "/access/apps", label: "Apps", active: p.startsWith("/access/apps") },
    { href: "/access/runs", label: "Runs", active: p.startsWith("/access/runs") },
    { href: "/access/approvals", label: "Approvals", active: p.startsWith("/access/approvals") },
  ];
  return <SlidingTabs label="Tool access" items={items} />;
}
