"use client";

import { FormEvent, useEffect, useState } from "react";
import { ApiError, errorText } from "../../lib/api/client";
import {
  cloneMapping,
  deleteMapping,
  listMappings,
  type Mapping,
  type MappingFilters,
} from "../../lib/api/mappings";
import {
  listCustomerTypes,
  listScopes,
  type SimpleEntry,
} from "../../lib/api/master-data";
import { useAuth } from "../../lib/auth/session";
import { ConfirmDialog, PageFrame } from "../admin/page-frame";
import { dateText } from "../projects/projects-list";

/** Document mappings (FRS 3.4): which sections make up each document. */
export function MappingsAdmin() {
  const { mode, can } = useAuth();
  const [filters, setFilters] = useState<MappingFilters>({});
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<Mapping[] | null>(null);
  const [customerTypes, setCustomerTypes] = useState<SimpleEntry[]>([]);
  const [scopes, setScopes] = useState<SimpleEntry[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [cloning, setCloning] = useState<Mapping | null>(null);
  const [cloneName, setCloneName] = useState("");
  const [cloneType, setCloneType] = useState("");
  const [cloneError, setCloneError] = useState("");
  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState<Mapping | null>(null);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    if (mode === "checking") return;
    listCustomerTypes().then(setCustomerTypes).catch(() => undefined);
    listScopes().then(setScopes).catch(() => undefined);
  }, [mode]);

  useEffect(() => {
    const timer = window.setTimeout(
      () => setFilters((current) => (current.q === search ? current : { ...current, q: search })),
      300,
    );
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (mode === "checking") return;
    let cancelled = false;
    listMappings(filters)
      .then((list) => !cancelled && setRows(list))
      .catch((failure) => {
        if (cancelled) return;
        setRows([]);
        setError(
          failure instanceof ApiError && failure.status === 403
            ? "Your role cannot see mappings."
            : errorText(failure, "Mappings could not be loaded."),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [mode, filters]);

  async function submitClone(event: FormEvent) {
    event.preventDefault();
    if (!cloning) return;
    setBusy(true);
    setCloneError("");
    try {
      const saved = await cloneMapping(cloning.id, {
        document_name: cloneName.trim(),
        customer_type_id: cloneType || null,
      });
      window.location.assign(`/admin/mappings/${saved.id}`);
    } catch (failure) {
      setCloneError(errorText(failure, "The mapping could not be cloned."));
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!toDelete) return;
    setBusy(true);
    setDeleteError("");
    try {
      await deleteMapping(toDelete.id);
      setRows((list) => (list ?? []).filter((row) => row.id !== toDelete.id));
      setNotice(`${toDelete.document_name} was deleted.`);
      setToDelete(null);
    } catch (failure) {
      setDeleteError(
        failure instanceof ApiError && failure.status === 409
          ? "Documents were created from this mapping. Deactivate it instead."
          : errorText(failure, "The mapping could not be deleted."),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageFrame
      back={{ href: "/dashboard", label: "Home" }}
      eyebrow="DOCUMENT SETUP"
      title="Document mappings"
      lead="A mapping is the outline of one document for a customer type: sections taken from source templates, plus new ones. Projects create documents from mappings."
      actions={
        can("templates", "create") ? (
          <a className="admin-primary button" href="/admin/mappings/new">
            ＋ New mapping
          </a>
        ) : undefined
      }
    >
      <div className="loc-toolbar projects-toolbar">
        <label className="loc-search">
          <span className="sr-only">Search mappings</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by document name…"
          />
        </label>
        <select
          aria-label="Customer type"
          value={filters.customer_type_id ?? ""}
          onChange={(event) => setFilters({ ...filters, customer_type_id: event.target.value || undefined })}
        >
          <option value="">All customer types</option>
          {customerTypes.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Scope"
          value={filters.scope_id ?? ""}
          onChange={(event) => setFilters({ ...filters, scope_id: event.target.value || undefined })}
        >
          <option value="">All scopes</option>
          {scopes.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Status"
          value={filters.active === undefined ? "" : String(filters.active)}
          onChange={(event) =>
            setFilters({
              ...filters,
              active: event.target.value === "" ? undefined : event.target.value === "true",
            })
          }
        >
          <option value="">Active and deactivated</option>
          <option value="true">Active</option>
          <option value="false">Deactivated</option>
        </select>
      </div>
      {error && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="admin-notice admin-notice-ok" role="status">
          {notice}
        </p>
      )}
      {!rows && <p className="admin-muted">Loading mappings…</p>}
      {rows && (
        <section className="admin-card" aria-label="Mappings">
          {rows.length === 0 ? (
            <p className="admin-muted">
              {Object.values(filters).every((value) => value === undefined || value === "")
                ? "No mappings yet."
                : "No mapping matches."}
            </p>
          ) : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">Document</th>
                  <th scope="col">Customer type</th>
                  <th scope="col">Scopes</th>
                  <th scope="col">Sections</th>
                  <th scope="col">Documents</th>
                  <th scope="col">Status</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <a className="projects-name" href={`/admin/mappings/${row.id}`}>
                        {row.document_name}
                      </a>
                      <small>Updated {dateText(row.updated_at)}</small>
                    </td>
                    <td>{row.customer_type}</td>
                    <td>{row.scopes.map((scope) => scope.name).join(", ") || "—"}</td>
                    <td>{row.item_count}</td>
                    <td>{row.documents_using}</td>
                    <td>
                      <span className={`admin-status admin-status-${row.is_active ? "active" : "inactive"}`}>
                        {row.is_active ? "Active" : "Deactivated"}
                      </span>
                    </td>
                    <td className="admin-actions-cell">
                      <div className="admin-row-actions">
                        <a className="button secondary" href={`/admin/mappings/${row.id}`}>
                          Open
                        </a>
                        {can("templates", "create") && (
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => {
                              setCloneError("");
                              setCloneName(`${row.document_name} (copy)`);
                              setCloneType(row.customer_type_id);
                              setCloning(row);
                            }}
                          >
                            Clone
                          </button>
                        )}
                        {can("templates", "delete") && (
                          <button
                            type="button"
                            className="danger-link"
                            onClick={() => {
                              setDeleteError("");
                              setToDelete(row);
                            }}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {cloning && (
        <div className="delete-backdrop" role="presentation">
          <form
            className="delete-dialog admin-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="clone-mapping-title"
            onSubmit={submitClone}
          >
            <h2 id="clone-mapping-title">Clone {cloning.document_name}</h2>
            <div className="admin-form">
              <label htmlFor="clone-mapping-name">Document name</label>
              <input
                id="clone-mapping-name"
                value={cloneName}
                onChange={(event) => setCloneName(event.target.value)}
                maxLength={300}
                required
                autoFocus
              />
              <label htmlFor="clone-mapping-type">Customer type</label>
              <select
                id="clone-mapping-type"
                value={cloneType}
                onChange={(event) => setCloneType(event.target.value)}
              >
                {customerTypes
                  .filter((row) => row.is_active || row.id === cloneType)
                  .map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
              </select>
            </div>
            {cloneError && (
              <p className="delete-error" role="alert">
                {cloneError}
              </p>
            )}
            <div>
              <button className="secondary" type="button" disabled={busy} onClick={() => setCloning(null)}>
                Cancel
              </button>
              <button className="admin-primary" disabled={busy}>
                {busy ? "Cloning…" : "Clone mapping"}
              </button>
            </div>
          </form>
        </div>
      )}

      {toDelete && (
        <ConfirmDialog
          title={`Delete ${toDelete.document_name}?`}
          confirmLabel="Delete mapping"
          busyLabel="Deleting…"
          danger
          busy={busy}
          error={deleteError}
          onCancel={() => setToDelete(null)}
          onConfirm={() => void confirmDelete()}
        >
          <p>
            {toDelete.documents_using > 0
              ? `${toDelete.documents_using} documents were created from it. They keep their sections.`
              : "No document uses it yet."}
          </p>
        </ConfirmDialog>
      )}
    </PageFrame>
  );
}
