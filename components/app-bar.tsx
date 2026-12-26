"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "../lib/auth/session";
import { UserMenu } from "./auth/user-menu";
import { GlobalSearch, NotificationBell } from "./app-bar-tools";
import { SideNav, navIcons, type NavGroup } from "./side-nav";

/** The one top bar used by every workspace page except the editor. */
export function AppBar({ children }: { children?: ReactNode }) {
  const path = usePathname() ?? "";
  const { can, mode, user } = useAuth();
  const links = [
    {
      href: "/dashboard",
      label: "Home",
      active: path === "/dashboard",
      icon: navIcons.home,
    },
    {
      href: "/overview",
      label: "Dashboard",
      active: path.startsWith("/overview"),
      icon: navIcons.dashboard,
    },
  ];
  const link = (
    href: string,
    label: string,
    icon: ReactNode,
    active = path.startsWith(href),
  ) => ({ href, label, icon, active });
  // Master data and admin screens (FRS 3.3), shown to roles that may see them.
  const masterLinks = can("master_data", "view")
    ? [
        link("/master-data/locations", "Location", navIcons.location),
        link("/master-data/scopes", "Scope", navIcons.scope),
        link("/master-data/customer-types", "Customer Type", navIcons.tag),
        link("/master-data/companies", "Yokogawa Affiliate", navIcons.building),
        link("/master-data/revision-patterns", "Revision Pattern", navIcons.revision),
      ]
    : [];
  const setupLinks = [
    ...(can("templates", "view")
      ? [
          link("/admin/templates", "Source templates", navIcons.template),
          link("/admin/mappings", "Document mappings", navIcons.mapping),
          link("/admin/merges", "Document merge", navIcons.merge),
        ]
      : []),
    ...(can("cover_sheets", "view")
      ? [link("/admin/cover-sheets", "Cover sheets", navIcons.cover)]
      : []),
  ];
  const adminLinks = [
    ...(can("roles_users", "view")
      ? [
          link("/admin/users", "Users", navIcons.users),
          link("/admin/roles", "Roles", navIcons.shield),
        ]
      : []),
    ...(can("audit_settings", "view")
      ? [
          link("/admin/audit", "Audit log", navIcons.audit),
          link("/admin/settings", "Settings", navIcons.settings),
        ]
      : []),
  ];
  // Workflow lists (FRS 3.8): a queue only for people who can be given its work.
  // An Admin cannot hold a document; they see every one of them in Pending workflow.
  const roles = new Set([
    user?.workflow_role,
    ...(user?.project_roles ?? []).map((grant) => grant.workflow_role),
  ]);
  const admin = user?.workflow_role === "admin";
  const workLinks =
    mode === "enabled" && user
      ? [
          link("/my-work", "My work", navIcons.inbox),
          ...(roles.has("reviewer") || roles.has("project_manager")
            ? [link("/queues/review", "Review queue", navIcons.review)]
            : []),
          ...(roles.has("approver") || roles.has("project_manager")
            ? [link("/queues/approval", "Approval queue", navIcons.approve)]
            : []),
          ...(admin || roles.has("project_manager")
            ? [link("/workflow/pending", "Pending workflow", navIcons.clock)]
            : []),
        ]
      : [];
  const groups: NavGroup[] = [
    {
      label: "Workspace",
      links: [
        ...links,
        ...(can("reports", "view")
          ? [link("/reports", "Reports", navIcons.report)]
          : []),
        ...(mode === "enabled" && user
          ? [link("/account", "My account", navIcons.account)]
          : []),
      ],
    },
    { label: "Workflow", links: workLinks },
    { label: "Master data", links: masterLinks },
    { label: "Document setup", links: setupLinks },
    { label: "Admin", links: adminLinks },
  ];
  return (
    <>
      <SideNav groups={groups} />
      <header className="app-bar">
        <a className="app-bar-brand" href="/dashboard" aria-label="IDMS home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="app-bar-logo"
            src="/yokogawa-logo.svg"
            alt="Yokogawa"
            width={21}
            height={21}
          />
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
        <span className="app-bar-title">
          Intelligent Document Management System
        </span>
        <div className="app-bar-tools">
          <GlobalSearch />
          <NotificationBell />
          {children}
          <UserMenu avatarClassName="app-bar-avatar" />
        </div>
      </header>
    </>
  );
}
