"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "../lib/auth/session";
import { UserMenu } from "./auth/user-menu";
import { GlobalSearch } from "./search/global-search";

/** The one top bar used by every workspace page except the editor. */
export function AppBar({ children }: { children?: ReactNode }) {
  const path = usePathname() ?? "";
  const { can, mode } = useAuth();
  const signedIn = mode === "enabled";
  const links = [
    { href: "/dashboard", label: "Home", active: path === "/dashboard" },
    ...(signedIn
      ? [{ href: "/my-work", label: "My work", active: path.startsWith("/my-work") }]
      : []),
    // Quick merges: main role Admin, Project Manager or Editor (FRS 5). The server
    // refuses the others; without sign-in on the server everyone may merge.
    ...(can("merges.create")
      ? [
          {
            href: "/document-merges/new",
            label: "Merge documents",
            active: path.startsWith("/document-merges"),
          },
        ]
      : []),
    // The audit trail is for Admins and anyone who is Project Manager in a
    // project (FRS 5); the server checks per project.
    ...(signedIn && can("audit.view")
      ? [{ href: "/audit", label: "Audit", active: path.startsWith("/audit") }]
      : []),
    ...(signedIn && can("users.manage")
      ? [
          {
            href: "/admin/users",
            label: "Users",
            active: path.startsWith("/admin"),
          },
        ]
      : []),
  ];
  return (
    <header className="app-bar">
      <a className="app-bar-brand" href="/dashboard" aria-label="IDMS home">
        <span className="app-bar-mark" aria-hidden="true">
          I
        </span>
        <span className="app-bar-name">
          <strong>IDMS</strong>
          <small>Document Composition</small>
        </span>
      </a>
      <nav className="app-bar-nav" aria-label="Main">
        {links.map((link) => (
          <a
            key={link.href}
            href={link.href}
            aria-current={link.active ? "page" : undefined}
          >
            {link.label}
          </a>
        ))}
      </nav>
      <div className="app-bar-tools">
        <GlobalSearch />
        {children}
        <UserMenu avatarClassName="app-bar-avatar" />
      </div>
    </header>
  );
}
