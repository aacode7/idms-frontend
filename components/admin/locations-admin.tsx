"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  ApiError,
  createLocation,
  listLocations,
  updateLocation,
} from "../../lib/auth/api";
import { useAuth } from "../../lib/auth/session";
import type { ListEntry } from "../../types/workflow";
import { AppBar } from "../app-bar";
import { errorText } from "./page-frame";

const PAGE_SIZES = [10, 25, 50];
type SortKey = "name" | "status";

/** Location master (FRS 3.3), laid out as in IDMS 1.x: search, a sortable
 * Location / Status table with an active toggle, and Add Location. A location
 * is renamed or deactivated, never deleted: people who have it keep it. */
export function LocationsAdmin() {
  const { mode, can } = useAuth();
  const canManage = can("master_data", "edit");
  const [entries, setEntries] = useState<ListEntry[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({
    key: "name",
    desc: false,
  });
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<{
    entry: ListEntry | null;
    name: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = () =>
    listLocations()
      .then((data) => {
        setEntries(data);
        setLoadError(null);
      })
      .catch((error) =>
        setLoadError(
          error instanceof ApiError && error.status === 404
            ? "This server does not offer the Location list yet. It arrives with the admin setup update of the backend (FRS 3.3)."
            : errorText(
                error,
                "Could not load locations. Try again in a moment.",
              ),
        ),
      );

  useEffect(() => {
    void load();
  }, []);

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = (entries ?? []).filter((entry) =>
      entry.name.toLowerCase().includes(term),
    );
    return list.sort((a, b) => {
      const order =
        sort.key === "name"
          ? a.name.localeCompare(b.name)
          : Number(b.is_active) - Number(a.is_active) ||
            a.name.localeCompare(b.name);
      return sort.desc ? -order : order;
    });
  }, [entries, search, sort]);

  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pages - 1);
  const visible = rows.slice(current * pageSize, current * pageSize + pageSize);

  const toggleSort = (key: SortKey) =>
    setSort((value) => ({
      key,
      desc: value.key === key ? !value.desc : false,
    }));

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const name = editing.name.trim();
    if (!name) {
      setFormError("Enter a location name.");
      return;
    }
    const duplicate = (entries ?? []).some(
      (entry) =>
        entry.id !== editing.entry?.id &&
        entry.name.toLowerCase() === name.toLowerCase(),
    );
    if (duplicate) {
      setFormError(`${name} is already in the list.`);
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      if (editing.entry) {
        await updateLocation(editing.entry.id, { name });
        setNotice(`Renamed to ${name}.`);
      } else {
        await createLocation(name);
        setNotice(`${name} added.`);
      }
      setEditing(null);
      await load();
    } catch (error) {
      setFormError(errorText(error, "Could not save the location. Try again."));
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (entry: ListEntry) => {
    setToggling(entry.id);
    setNotice(null);
    try {
      const updated = await updateLocation(entry.id, {
        is_active: !entry.is_active,
      });
      setEntries((list) =>
        (list ?? []).map((item) =>
          item.id === entry.id ? { ...item, ...updated } : item,
        ),
      );
      setNotice(
        `${entry.name} is now ${updated.is_active ? "active" : "inactive"}.`,
      );
    } catch (error) {
      setNotice(errorText(error, `Could not change ${entry.name}.`));
    } finally {
      setToggling(null);
    }
  };

  const sortIcon = (key: SortKey) => (
    <span className="loc-sort-icon" aria-hidden="true">
      {sort.key === key ? (sort.desc ? "↓" : "↑") : "↑↓"}
    </span>
  );

  return (
    <main className="home admin-page loc-page">
      <AppBar />
      <div className="admin-body">
        <div className="loc-head">
          <h1>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="3" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="3" width="7" height="7" rx="1.5" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" />
              <rect x="14" y="14" width="7" height="7" rx="1.5" />
            </svg>
            Location
          </h1>
          {canManage && mode !== "checking" && (
            <button
              type="button"
              className="admin-primary loc-add"
              onClick={() => {
                setFormError(null);
                setEditing({ entry: null, name: "" });
              }}
              disabled={Boolean(loadError)}
            >
              <span aria-hidden="true">+</span> Add Location
            </button>
          )}
        </div>

        <section className="admin-card loc-card">
          <div className="loc-toolbar">
            <label className="loc-search">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
              <input
                type="search"
                placeholder="Search for a Location..."
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(0);
                }}
                aria-label="Search for a Location"
              />
            </label>
            {notice && (
              <p className="loc-notice" role="status">
                {notice}
              </p>
            )}
          </div>

          {loadError ? (
            <p className="admin-notice admin-notice-error" role="alert">
              {loadError}
            </p>
          ) : !entries ? (
            <div className="insights-skeleton" aria-label="Loading" />
          ) : (
            <>
              <table className="loc-table">
                <thead>
                  <tr>
                    <th
                      scope="col"
                      aria-sort={
                        sort.key === "name"
                          ? sort.desc
                            ? "descending"
                            : "ascending"
                          : "none"
                      }
                    >
                      <button type="button" onClick={() => toggleSort("name")}>
                        Location {sortIcon("name")}
                      </button>
                    </th>
                    <th
                      scope="col"
                      aria-sort={
                        sort.key === "status"
                          ? sort.desc
                            ? "descending"
                            : "ascending"
                          : "none"
                      }
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort("status")}
                      >
                        Status {sortIcon("status")}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.length === 0 ? (
                    <tr>
                      <td colSpan={2} className="loc-empty">
                        {search
                          ? `No location matches “${search}”.`
                          : "No locations yet. Add the first one."}
                      </td>
                    </tr>
                  ) : (
                    visible.map((entry) => (
                      <tr key={entry.id}>
                        <td>
                          <span className="loc-name">{entry.name}</span>
                          {canManage && (
                            <button
                              type="button"
                              className="loc-edit"
                              aria-label={`Rename ${entry.name}`}
                              title="Rename"
                              onClick={() => {
                                setFormError(null);
                                setEditing({ entry, name: entry.name });
                              }}
                            >
                              <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M4 20h4L19 9l-4-4L4 16v4Z" />
                                <path d="m13.5 6.5 4 4" />
                              </svg>
                            </button>
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={entry.is_active}
                            aria-label={`${entry.name} is ${entry.is_active ? "active" : "inactive"}`}
                            className={`loc-switch${entry.is_active ? " is-on" : ""}`}
                            disabled={!canManage || toggling === entry.id}
                            onClick={() => void toggle(entry)}
                          >
                            <span
                              className="loc-switch-track"
                              aria-hidden="true"
                            >
                              <span className="loc-switch-thumb" />
                            </span>
                            <span className="loc-switch-label">
                              {entry.is_active ? "Active" : "Inactive"}
                            </span>
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>

              <footer className="loc-pager">
                <label>
                  Records per page
                  <select
                    value={pageSize}
                    onChange={(event) => {
                      setPageSize(Number(event.target.value));
                      setPage(0);
                    }}
                  >
                    {PAGE_SIZES.map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
                </label>
                <span>
                  {rows.length === 0
                    ? "0 of 0"
                    : `${current * pageSize + 1}–${Math.min(rows.length, (current + 1) * pageSize)} of ${rows.length}`}
                </span>
                <div className="loc-pager-nav">
                  <button
                    type="button"
                    aria-label="Previous page"
                    disabled={current === 0}
                    onClick={() => setPage(current - 1)}
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    aria-label="Next page"
                    disabled={current >= pages - 1}
                    onClick={() => setPage(current + 1)}
                  >
                    ›
                  </button>
                </div>
              </footer>
            </>
          )}
        </section>
      </div>

      {editing && (
        <div className="delete-backdrop" role="presentation">
          <form
            className="delete-dialog admin-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="location-form-title"
            onSubmit={save}
          >
            <h2 id="location-form-title">
              {editing.entry ? `Rename ${editing.entry.name}` : "Add Location"}
            </h2>
            <div className="admin-form">
              <label htmlFor="location-name">Location</label>
              <input
                id="location-name"
                value={editing.name}
                onChange={(event) =>
                  setEditing({ ...editing, name: event.target.value })
                }
                maxLength={120}
                placeholder="e.g. Abu Dhabi"
                required
                autoFocus
              />
              {editing.entry && (editing.entry.user_count ?? 0) > 0 && (
                <p className="admin-field-hint">
                  {editing.entry.user_count}{" "}
                  {editing.entry.user_count === 1
                    ? "person has"
                    : "people have"}{" "}
                  this location; they keep it under the new name.
                </p>
              )}
            </div>
            {formError && (
              <p className="delete-error" role="alert">
                {formError}
              </p>
            )}
            <div>
              <button
                className="secondary"
                type="button"
                disabled={saving}
                onClick={() => setEditing(null)}
              >
                Cancel
              </button>
              <button className="admin-primary" disabled={saving}>
                {saving ? "Saving…" : editing.entry ? "Save" : "Add Location"}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
