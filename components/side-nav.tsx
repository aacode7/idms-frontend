"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

const STORAGE_KEY = "idms.sidebar.collapsed";

export type NavLink = {
  href: string;
  label: string;
  active: boolean;
  icon: ReactNode;
};

export type NavGroup = { label: string; links: NavLink[] };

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
  scope: svg(
    <>
      <path d="M4 6h16M4 12h16M4 18h10" />
    </>,
  ),
  tag: svg(
    <>
      <path d="M3 12V4h8l10 10-8 8L3 12Z" />
      <circle cx="7.5" cy="8.5" r="1.5" />
    </>,
  ),
  building: svg(
    <>
      <path d="M4 21V5l8-2v18M12 9h8v12M4 21h17" />
      <path d="M8 8h1M8 12h1M8 16h1M16 13h1M16 17h1" />
    </>,
  ),
  revision: svg(
    <>
      <path d="M4 12a8 8 0 1 0 3-6.2" />
      <path d="M4 4v4h4" />
      <path d="M12 8v4l3 2" />
    </>,
  ),
  shield: svg(
    <>
      <path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6l-8-3Z" />
      <path d="m9 12 2 2 4-4" />
    </>,
  ),
  settings: svg(
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v3M12 19v3M4.9 4.9 7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1" />
    </>,
  ),
  template: svg(
    <>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v4h4M9 12h6M9 16h6" />
    </>,
  ),
  mapping: svg(
    <>
      <rect x="3" y="4" width="6" height="5" rx="1" />
      <rect x="15" y="4" width="6" height="5" rx="1" />
      <rect x="15" y="15" width="6" height="5" rx="1" />
      <path d="M9 6.5h6M18 9v6" />
    </>,
  ),
  cover: svg(
    <>
      <rect x="5" y="3" width="14" height="18" rx="1.5" />
      <path d="M8 8h8M8 12h5" />
    </>,
  ),
  report: svg(
    <>
      <path d="M7 3h7l5 5v13H7Z" />
      <path d="M14 3v5h5" />
      <path d="M10 17v-3M13 17v-5M16 17v-2" />
    </>,
  ),
  audit: svg(
    <>
      <path d="M4 5h16M4 12h10M4 19h7" />
      <circle cx="17.5" cy="16.5" r="3" />
      <path d="m20 19 2 2" />
    </>,
  ),
  inbox: svg(
    <>
      <path d="M3 13h5l1.5 3h5L16 13h5" />
      <path d="M5.5 5h13L21 13v6H3v-6Z" />
    </>,
  ),
  review: svg(
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="m20 20-4.5-4.5" />
    </>,
  ),
  approve: svg(
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12 3 3 5-6" />
    </>,
  ),
  clock: svg(
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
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
export function SideNav({ groups }: { groups: NavGroup[] }) {
  const [collapsed, setCollapsed] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const links = groups.flatMap((group) => group.links);
  const shown = links.map((link) => (link.active ? "*" : "") + link.href).join();

  // The menu is longer than most screens: bring the page you are on into view.
  useEffect(() => {
    const box = scroller.current;
    const link = box?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!box || !link) return;
    const below = link.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom;
    if (below > 0) box.scrollTop += below + 12;
  }, [shown]);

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
      <div className="side-nav-scroll" ref={scroller}>
        {groups
          .filter((group) => group.links.length > 0)
          .map((group) => (
            <div className="side-nav-group" key={group.label}>
              <p className="side-nav-label">{group.label}</p>
              <nav className="side-nav-links" aria-label={group.label}>
                {group.links.map((link) => (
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
            </div>
          ))}
      </div>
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
