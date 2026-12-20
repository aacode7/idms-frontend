"use client";

import { FormEvent, useEffect, useState } from "react";
import { ApiError, createEntry, listEntries, updateEntry } from "../../lib/auth/api";
import { useAuth } from "../../lib/auth/session";
import type { ListEntry, ListKind } from "../../types/auth";
import { DataTable, type Column } from "../data-table";
import { AdminTabs } from "./admin-tabs";
import { errorText, PageFrame } from "./page-frame";

const copy: Record<ListKind, { title: string; one: string; many: string; usedBy: string }> = {
  companies: { title: "Companies", one: "company", many: "companies", usedBy: "People" },
  locations: { title: "Locations", one: "location", many: "locations", usedBy: "People" },
  "customer-types": { title: "Customer types", one: "customer type", many: "customer types", usedBy: "Projects" },
  "revision-patterns": {
    title: "Revision patterns",
    one: "revision pattern",
    many: "revision patterns",
    usedBy: "Projects",
  },
  scopes: { title: "Scopes", one: "scope", many: "scopes", usedBy: "Projects" },
};

/** FRS 3.3 master data: companies and locations (Users page); customer types, revision
 * patterns and scopes (projects and their team defaults, FRS 3.5). */
export function ListsAdmin() {
  const { mode, can } = useAuth();
  const allowed = mode === "enabled" && can("users.manage");
  return (
    <PageFrame
      back={{ href: "/dashboard", label: "Dashboard" }}
      eyebrow="ADMIN"
      title="Lists"
      lead="The lists the Users page and projects pick from. Rename or deactivate an entry instead of deleting it: people and projects that have it keep it."
    >
      <AdminTabs />
      {mode !== "enabled" ? (
        <p className="admin-notice">These lists become available when sign-in is switched on for this server.</p>
      ) : !allowed ? (
        <p className="admin-notice admin-notice-error" role="alert">
          Only Admins can manage these lists.
        </p>
      ) : (
        <div className="lists-grid">
          <EntryList kind="companies" />
          <EntryList kind="locations" />
          <EntryList kind="customer-types" />
          <EntryList kind="revision-patterns" />
          <EntryList kind="scopes" />
        </div>
      )}
    </PageFrame>
  );
}

function EntryList({ kind }: { kind: ListKind }) {
  const { title, one, many, usedBy } = copy[kind];
  const [entries, setEntries] = useState<ListEntry[] | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    listEntries(kind)
      .then((values) => !cancelled && setEntries(values))
      .catch((failure) => {
        if (cancelled) return;
        setEntries([]);
        setError(
          failure instanceof ApiError && failure.status === 403
            ? "Only Admins can manage this list."
            : errorText(failure, `${title} could not be loaded.`),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [kind, title]);

  const keep = (saved: ListEntry) =>
    setEntries((current) => {
      const list = current ?? [];
      return list.some((entry) => entry.id === saved.id)
        ? list.map((entry) => (entry.id === saved.id ? { ...entry, ...saved, user_count: entry.user_count } : entry))
        : [...list, saved];
    });

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await createEntry(kind, name.trim());
      keep(saved);
      setName("");
      setNotice(`${saved.name} was added.`);
    } catch (failure) {
      setError(errorText(failure, `The ${one} could not be added.`));
    } finally {
      setBusy(false);
    }
  }

  async function change(entry: ListEntry, changes: Partial<{ name: string; is_active: boolean }>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await updateEntry(kind, entry.id, changes);
      keep(saved);
      setRenaming(null);
      setNotice(
        changes.name !== undefined
          ? `${entry.name} is now ${saved.name}.`
          : saved.is_active
            ? `${saved.name} can be chosen again.`
            : `${saved.name} was deactivated. ${usedBy === "People" ? "People who have" : "Projects that have"} it keep it.`,
      );
    } catch (failure) {
      setError(errorText(failure, `The ${one} could not be changed.`));
    } finally {
      setBusy(false);
    }
  }

  const columns: Column<ListEntry>[] = [
    {
      key: "name",
      label: "Name",
      required: true,
      sortValue: (entry) => entry.name,
      searchText: (entry) => entry.name,
      render: (entry) =>
        renaming?.id === entry.id ? (
          <form
            className="list-rename"
            onSubmit={(event) => {
              event.preventDefault();
              void change(entry, { name: renaming.name.trim() });
            }}
          >
            <input
              aria-label={`New name for ${entry.name}`}
              value={renaming.name}
              maxLength={200}
              required
              autoFocus
              onChange={(event) => setRenaming({ id: entry.id, name: event.target.value })}
            />
            <button className="admin-primary" disabled={busy}>
              Save
            </button>
            <button type="button" className="secondary" onClick={() => setRenaming(null)}>
              Cancel
            </button>
          </form>
        ) : (
          <strong>{entry.name}</strong>
        ),
    },
    {
      key: "people",
      label: usedBy,
      sortValue: (entry) => entry.user_count,
      firstOrder: "desc",
      render: (entry) => entry.user_count,
    },
    {
      key: "status",
      label: "Status",
      sortValue: (entry) => (entry.is_active ? 0 : 1),
      filter: {
        value: (entry) => (entry.is_active ? "active" : "inactive"),
        options: [
          { value: "active", label: "Active" },
          { value: "inactive", label: "Deactivated" },
        ],
      },
      render: (entry) => (
        <span className={`admin-status admin-status-${entry.is_active ? "active" : "inactive"}`}>
          {entry.is_active ? "Active" : "Deactivated"}
        </span>
      ),
    },
    {
      key: "actions",
      label: "Actions",
      required: true,
      srOnlyLabel: true,
      className: "list-actions",
      render: (entry) => (
        <>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            aria-label={`Rename ${entry.name}`}
            onClick={() => setRenaming({ id: entry.id, name: entry.name })}
          >
            Rename
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            aria-label={`${entry.is_active ? "Deactivate" : "Activate"} ${entry.name}`}
            onClick={() => void change(entry, { is_active: !entry.is_active })}
          >
            {entry.is_active ? "Deactivate" : "Activate"}
          </button>
        </>
      ),
    },
  ];

  return (
    <section className="admin-card" aria-labelledby={`${kind}-title`}>
      <h2 id={`${kind}-title`}>{title}</h2>
      <form className="list-add" onSubmit={add}>
        <label htmlFor={`${kind}-new`}>New {one}</label>
        <div>
          <input
            id={`${kind}-new`}
            value={name}
            maxLength={200}
            required
            onChange={(event) => setName(event.target.value)}
          />
          <button className="admin-primary" disabled={busy || !name.trim()}>
            Add
          </button>
        </div>
      </form>
      {notice && (
        <p className="admin-notice admin-notice-ok" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
      {entries === null ? (
        <p className="admin-muted">Loading…</p>
      ) : (
        <DataTable
          id={`list-${kind}`}
          label={title}
          columns={columns}
          rows={entries}
          rowKey={(entry) => entry.id}
          emptyText={`No ${many} yet. Add the first one above.`}
          noMatchText={`No ${many} match.`}
          searchLabel={`Search ${many}`}
          searchPlaceholder="Search by name"
          defaultSort={{ key: "name", order: "asc" }}
        />
      )}
    </section>
  );
}
