"use client";

import { usePathname } from "next/navigation";

const tabs = [
  { href: "/admin/users", label: "Users" },
  { href: "/admin/roles", label: "Roles and permissions" },
  { href: "/admin/lists", label: "Lists" },
  { href: "/admin/cover-sheets", label: "Cover sheets" },
];

/** Links between the Admin setup pages (FRS 3.3). */
export function AdminTabs() {
  const path = usePathname();
  return (
    <nav className="admin-tabs" aria-label="Admin setup">
      {tabs.map((tab) => (
        <a key={tab.href} href={tab.href} aria-current={path === tab.href ? "page" : undefined}>
          {tab.label}
        </a>
      ))}
    </nav>
  );
}
