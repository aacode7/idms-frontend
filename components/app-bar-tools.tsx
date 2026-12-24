"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "../lib/api/client";
import {
  globalSearch,
  listNotifications,
  markAllRead,
  markRead,
  notificationPollMs,
  unreadCount,
  type Notification,
  type SearchResults,
} from "../lib/api/insights";
import { useAuth } from "../lib/auth/session";
import { timeText } from "./documents/doc-ui";

/** Closes a popover on Escape or a click outside it. */
function useDismiss(open: boolean, close: () => void) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const click = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) close();
    };
    const key = (event: KeyboardEvent) => event.key === "Escape" && close();
    window.addEventListener("mousedown", click);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("mousedown", click);
      window.removeEventListener("keydown", key);
    };
  }, [open, close]);
  return box;
}

/** The bell: unread count, polled, and the latest notifications (FRS 3.10). */
export function NotificationBell() {
  const { mode } = useAuth();
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Notification[] | null>(null);
  const [error, setError] = useState("");
  const close = useCallback(() => setOpen(false), []);
  const box = useDismiss(open, close);

  const refresh = useCallback(() => {
    unreadCount()
      .then((value) => setCount(Number(value?.unread) || 0))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (mode !== "enabled") return;
    refresh();
    const timer = window.setInterval(() => document.visibilityState === "visible" && refresh(), notificationPollMs);
    return () => window.clearInterval(timer);
  }, [mode, refresh]);

  useEffect(() => {
    if (!open) return;
    setError("");
    listNotifications()
      .then(setRows)
      .catch((failure) => setError(errorText(failure, "Notifications could not be loaded.")));
  }, [open]);

  if (mode !== "enabled") return null;

  const openOne = async (row: Notification) => {
    if (!row.read_at) await markRead(row.id).catch(() => undefined);
    if (row.document_id) window.location.assign(`/documents/${row.document_id}`);
    else if (row.project_id) window.location.assign(`/projects/${row.project_id}`);
    else {
      setRows((current) => current?.map((item) => (item.id === row.id ? { ...item, read_at: new Date().toISOString() } : item)) ?? null);
      refresh();
    }
  };

  return (
    <div className="bar-pop" ref={box}>
      <button
        type="button"
        className="bar-icon"
        aria-label={count ? `Notifications, ${count} unread` : "Notifications"}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9Z" />
          <path d="M10 20a2 2 0 0 0 4 0" />
        </svg>
        {count > 0 && <span className="bar-badge">{count > 99 ? "99+" : count}</span>}
      </button>
      {open && (
        <section className="bar-panel bell-panel" aria-label="Notifications">
          <header>
            <strong>Notifications</strong>
            {count > 0 && (
              <button
                type="button"
                className="cm-link"
                onClick={() =>
                  markAllRead()
                    .then(() => {
                      setCount(0);
                      setRows((current) => current?.map((item) => ({ ...item, read_at: item.read_at ?? new Date().toISOString() })) ?? null);
                    })
                    .catch((failure) => setError(errorText(failure, "Could not mark them read.")))
                }
              >
                Mark all read
              </button>
            )}
          </header>
          {error && (
            <p className="delete-error" role="alert">
              {error}
            </p>
          )}
          {!rows && !error && <p className="admin-muted bar-empty">Loading…</p>}
          {rows && rows.length === 0 && <p className="admin-muted bar-empty">You have no notifications.</p>}
          {rows && rows.length > 0 && (
            <ul>
              {rows.map((row) => (
                <li key={row.id}>
                  <button type="button" className={row.read_at ? "bell-item" : "bell-item bell-unread"} onClick={() => void openOne(row)}>
                    <span>{row.message}</span>
                    <small>
                      {[row.project, timeText(row.created_at)].filter(Boolean).join(" · ")}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

/** Projects and documents by name or number (FRS 3.11). */
export function GlobalSearch() {
  const { mode } = useAuth();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResults | null>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const box = useDismiss(open, close);

  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) {
      setResults(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      globalSearch(text)
        .then((value) => {
          if (!cancelled) {
            setResults(value);
            setOpen(true);
          }
        })
        .catch(() => !cancelled && setResults({ projects: [], documents: [] }));
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  if (mode !== "enabled") return null;
  const empty = results && !results.projects.length && !results.documents.length;

  return (
    <div className="bar-pop bar-search" ref={box}>
      <input
        type="search"
        role="combobox"
        aria-label="Search projects and documents"
        aria-expanded={open && Boolean(results)}
        placeholder="Search projects and documents"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onFocus={() => results && setOpen(true)}
      />
      {open && results && (
        <section className="bar-panel search-panel" aria-label="Search results">
          {empty && <p className="admin-muted bar-empty">Nothing matches “{query.trim()}”.</p>}
          {results.projects.length > 0 && (
            <>
              <h3>Projects</h3>
              <ul>
                {results.projects.map((row) => (
                  <li key={row.id}>
                    <a href={`/projects/${row.id}`}>
                      <span>{row.name}</span>
                      <small>
                        {[row.project_number, row.archived ? "Archived" : null].filter(Boolean).join(" · ")}
                      </small>
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
          {results.documents.length > 0 && (
            <>
              <h3>Documents</h3>
              <ul>
                {results.documents.map((row) => (
                  <li key={row.id}>
                    <a href={`/documents/${row.id}`}>
                      <span>{row.name}</span>
                      <small>
                        {[row.project, row.yokogawa_number, row.revision ? `Rev ${row.revision}` : null].filter(Boolean).join(" · ")}
                      </small>
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </div>
  );
}
