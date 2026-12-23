"use client";

import { useEffect, useState, type ReactNode } from "react";

const STORAGE_KEY = "idms.sidebar.collapsed";

export type NavLink = {
  href: string;
  label: string;
  active: boolean;
  icon: ReactNode;
};

const svg = (d: ReactNode) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {d}
  </svg>
);

export const navIcons = {
  home: svg(
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>,
  ),
  merge: svg(
    <>
      <path d="M6 3v6a6 6 0 0 0 6 6h6" />
      <path d="M6 21v-6" />
      <path d="m15 12 3 3-3 3" />
    </>,
  ),
  dashboard: svg(
    <>
      <path d="M4 20V10" />
      <path d="M10 20V4" />
      <path d="M16 20v-7" />
      <path d="M21 20H3" />
    </>,
  ),
  location: svg(
    <>
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" />
      <circle cx="12" cy="10" r="2.5" />
    </>,
  ),
  users: svg(
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="M16 4.5a3.5 3.5 0 0 1 0 7" />
      <path d="M18 14.5a6.5 6.5 0 0 1 3.5 5.5" />
    </>,
  ),
  collapse: svg(<path d="m14.5 6-6 6 6 6" />),
  expand: svg(<path d="m9.5 6 6 6-6 6" />),
  account: svg(
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="10" r="3" />
      <path d="M6.5 18.5a6.5 6.5 0 0 1 11 0" />
    </>,
  ),
};

/** Left-hand navigation shown beside every page that carries the top bar.
 * It can be collapsed to an icon rail; the choice is kept in this browser. */
export function SideNav({ links }: { links: NavLink[] }) {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(STORAGE_KEY) === "1");
    } catch {
      // Storage can be blocked; the sidebar then simply starts expanded.
    }
  }, []);

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
    } catch {
      // Not remembered, but the toggle still works for this page.
    }
  };

  const toggleLabel = collapsed ? "Expand sidebar" : "Collapse sidebar";

  return (
    <aside
      className={collapsed ? "side-nav is-collapsed" : "side-nav"}
      aria-label="Sections"
    >
      <button
        type="button"
        className="side-nav-toggle"
        onClick={toggle}
        aria-expanded={!collapsed}
        aria-label={toggleLabel}
        title={toggleLabel}
      >
        {collapsed ? navIcons.expand : navIcons.collapse}
      </button>
      <a className="side-nav-brand" href="/dashboard" aria-label="IDMS home">
        <span className="side-nav-logo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="brand-logo"
            src="/yokogawa-logo.svg"
            alt="Yokogawa"
            width={21}
            height={21}
          />
        </span>
        <span className="side-nav-text">
          <strong>IDMS</strong>
          <small>Document Composition</small>
        </span>
      </a>
      <div className="side-nav-rule" aria-hidden="true" />
      <p className="side-nav-label">Workspace</p>
      <nav className="side-nav-links">
        {links.map((link) => (
          <a
            key={link.href}
            href={link.href}
            aria-current={link.active ? "page" : undefined}
            title={collapsed ? link.label : undefined}
          >
            <span className="side-nav-icon">{link.icon}</span>
            <span className="side-nav-text">{link.label}</span>
          </a>
        ))}
      </nav>
      <div className="side-nav-foot">
        <span className="side-nav-foot-dot" aria-hidden="true" />
        <span className="side-nav-text">
          <strong>IDMS 2.0</strong>
          <small>Intelligent Document Management</small>
        </span>
      </div>
    </aside>
  );
}
