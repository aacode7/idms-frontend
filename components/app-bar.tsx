"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "../lib/auth/session";
import { UserMenu } from "./auth/user-menu";
import { SideNav, navIcons } from "./side-nav";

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
      active: path.startsWith("/overview") || path === "/documents",
      icon: navIcons.dashboard,
    },
    {
      href: "/document-merges/new",
      label: "Merge documents",
      active: path.startsWith("/document-merges"),
      icon: navIcons.merge,
    },
    ...(mode === "enabled" && can("users.manage")
      ? [
          {
            href: "/admin/users",
            label: "Users",
            active: path.startsWith("/admin"),
            icon: navIcons.users,
          },
        ]
      : []),
  ];
  // Master data (FRS 3.3) is managed by Admins; the server allows no one else.
  const masterLinks = can("users.manage")
    ? [
        {
          href: "/locations",
          label: "Location",
          active: path.startsWith("/locations"),
          icon: navIcons.location,
        },
      ]
    : [];
  const sideLinks =
    mode === "enabled" && user
      ? [
          ...links,
          ...masterLinks,
          {
            href: "/account",
            label: "My account",
            active: path.startsWith("/account"),
            icon: navIcons.account,
          },
        ]
      : [...links, ...masterLinks];
  return (
    <>
      <SideNav links={sideLinks} />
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
          {children}
          <UserMenu avatarClassName="app-bar-avatar" />
        </div>
      </header>
    </>
  );
}
