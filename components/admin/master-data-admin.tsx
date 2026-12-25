"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, errorText, type ImportResult } from "../../lib/api/client";
import {
  addPatternLabel,
  createMaster,
  deleteMaster,
  editPatternLabel,
  exportMasterUrl,
  importMaster,
  listMaster,
  masterKinds,
  updateMaster,
  type Company,
  type MasterKind,
  type RevisionPattern,
  type SimpleEntry,
} from "../../lib/api/master-data";
import { useAuth } from "../../lib/auth/session";
import { AppBar } from "../app-bar";
import { ConfirmDialog } from "./page-frame";

type Row = SimpleEntry | Company | RevisionPattern;

const PAGE_SIZES = [10, 25, 50];

type Draft = {
  row: Row | null;
  name: string;
  description: string;
  code: string;
  location_id: string;
  address: string;
  /** New patterns only; an existing pattern edits its labels one by one. */
  labels: { label: string; description: string }[];
  is_active: boolean;
};

const nameOf = (kind: MasterKind, row: Row) =>
  kind === "companies" ? (row as Company).affiliate : (row as SimpleEntry).name;

function draftFor(kind: MasterKind, row: Row | null): Draft {
  const company = row as Company | null;
  const pattern = row as RevisionPattern | null;
  return {
    row,
    name: row && kind !== "companies" ? (row as SimpleEntry).name : (company?.affiliate ?? ""),
    description: (row as SimpleEntry | null)?.description ?? "",
    code: kind === "companies" ? (company?.code ?? "") : "",
    location_id: kind === "companies" ? (company?.location_id ?? "") : "",
    address: kind === "companies" ? (company?.address ?? "") : "",
    labels: kind === "revision-patterns" && !pattern ? [{ label: "", description: "" }] : [],
    is_active: row?.is_active ?? true,
  };
}

/** The body PUT and POST expect for this list. */
function bodyFor(kind: MasterKind, draft: Draft, isActive = draft.is_active) {
  if (kind === "companies")
    return {
      code: draft.code.trim(),
      affiliate: draft.name.trim(),
      location_id: draft.location_id || null,
      address: draft.address.trim() || null,
      is_active: isActive,
    };
  if (kind === "revision-patterns")
    return {
      name: draft.name.trim(),
      is_active: isActive,
      ...(draft.row
        ? {}
        : {
            labels: draft.labels
              .map((item) => ({ label: item.label.trim(), description: item.description.trim() }))
              .filter((item) => item.label || item.description),
          }),
    };
  return {
    name: draft.name.trim(),
    ...(kind === "locations" ? {} : { description: draft.description.trim() || null }),
    is_active: isActive,
  };
}

export function MasterDataAdmin({ kind }: { kind: MasterKind }) {
  const meta = masterKinds[kind];
  const { mode, can } = useAuth();
  const canCreate = can("master_data", "create");
  const canEdit = can("master_data", "edit");
  const canDelete = can("master_data", "delete");

  const [rows, setRows] = useState<Row[] | null>(null);
  const [locations, setLocations] = useState<SimpleEntry[]>([]);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<{ key: "name" | "status"; desc: boolean }>({
    key: "name",
    desc: false,
  });
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [toggling, setToggling] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [toDelete, setToDelete] = useState<Row | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [inUse, setInUse] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = () =>
    listMaster(kind)
      .then((data) => {
        setRows(data as Row[]);
        setLoadError("");
      })
      .catch((error) =>
        setLoadError(
          error instanceof ApiError && error.status === 404
            ? `This server does not offer the ${meta.title} list yet. It arrives with the IDMS 2.0 backend.`
            : errorText(error, `Could not load the ${meta.title} list.`),
        ),
      );

  useEffect(() => {
    if (mode === "checking") return;
    setRows(null);
    setSearch("");
    setPage(0);
    void load();
    if (kind === "companies")
      void listMaster("locations")
        .then(setLocations)
        .catch(() => setLocations([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, mode]);

  const locationName = (id: string | null) =>
    locations.find((location) => location.id === id)?.name ?? "—";

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = (rows ?? []).filter((row) => {
      const company = row as Company;
      return (
        !term ||
        nameOf(kind, row).toLowerCase().includes(term) ||
        (kind === "companies" && company.code.toLowerCase().includes(term))
      );
    });
    return list.sort((a, b) => {
      const order =
        sort.key === "name"
          ? nameOf(kind, a).localeCompare(nameOf(kind, b))
          : Number(b.is_active) - Number(a.is_active) ||
            nameOf(kind, a).localeCompare(nameOf(kind, b));
      return sort.desc ? -order : order;
    });
  }, [rows, search, sort, kind]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages - 1);
  const visible = filtered.slice(current * pageSize, (current + 1) * pageSize);

  const toggleSort = (key: "name" | "status") =>
    setSort((value) => ({ key, desc: value.key === key ? !value.desc : false }));
  const sortIcon = (key: "name" | "status") => (
    <span className="loc-sort-icon" aria-hidden="true">
      {sort.key === key ? (sort.desc ? "↓" : "↑") : "↑↓"}
    </span>
  );
  const ariaSort = (key: "name" | "status") =>
    sort.key === key ? (sort.desc ? "descending" : "ascending") : "none";

  const replace = (saved: Row) =>
    setRows((list) =>
      (list ?? []).some((row) => row.id === saved.id)
        ? (list ?? []).map((row) => (row.id === saved.id ? saved : row))
        : [...(list ?? []), saved],
    );

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    const name = draft.name.trim();
    if (!name) {
      setFormError(`Enter the ${meta.singular.toLowerCase()} name.`);
      return;
    }
    const duplicate = (rows ?? []).some(
      (row) =>
        row.id !== draft.row?.id &&
        nameOf(kind, row).toLowerCase() === name.toLowerCase(),
    );
    if (duplicate) {
      setFormError(`${name} is already in the list.`);
      return;
    }
    if (kind === "revision-patterns" && !draft.row) {
      const labels = draft.labels.filter((item) => item.label.trim() || item.description.trim());
      if (!labels.length) {
        setFormError("Add at least one revision label.");
        return;
      }
      if (labels.some((item) => !item.label.trim() || !item.description.trim())) {
        setFormError("Every revision label needs a label and a description.");
        return;
      }
      const seen = new Set(labels.map((item) => item.label.trim().toLowerCase()));
      if (seen.size !== labels.length) {
        setFormError("Revision labels must be unique.");
        return;
      }
    }
    setSaving(true);
    setFormError("");
    try {
      const body = bodyFor(kind, draft);
      const saved = (
        draft.row
          ? await updateMaster(kind, draft.row.id, body as never)
          : await createMaster(kind, body as never)
      ) as Row;
      replace(saved);
      setNotice(draft.row ? `${name} was saved.` : `${name} was added.`);
      setDraft(null);
    } catch (error) {
      setFormError(
        error instanceof ApiError && error.status === 409
          ? error.message || `${name} is already in the list.`
          : errorText(error, "Could not save. Try again."),
      );
    } finally {
      setSaving(false);
    }
  }

  async function setActive(row: Row, isActive: boolean) {
    setToggling(row.id);
    setNotice("");
    try {
      const saved = (await updateMaster(
        kind,
        row.id,
        bodyFor(kind, draftFor(kind, row), isActive) as never,
      )) as Row;
      replace(saved);
      setNotice(`${nameOf(kind, row)} is now ${isActive ? "active" : "inactive"}.`);
      return true;
    } catch (error) {
      setNotice(errorText(error, `Could not change ${nameOf(kind, row)}.`));
      return false;
    } finally {
      setToggling(null);
    }
  }

  async function remove() {
    if (!toDelete) return;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      if (inUse) {
        if (await setActive(toDelete, false)) setToDelete(null);
        return;
      }
      await deleteMaster(kind, toDelete.id);
      setRows((list) => (list ?? []).filter((row) => row.id !== toDelete.id));
      setNotice(`${nameOf(kind, toDelete)} was deleted.`);
      setToDelete(null);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        // Still in use: it cannot go, but it can stop being offered.
        setInUse(true);
        setDeleteError("");
      } else {
        setDeleteError(errorText(error, "Could not delete. Try again."));
      }
    } finally {
      setDeleteBusy(false);
    }
  }

  async function runImport(file: File | undefined) {
    if (!file) return;
    setImporting(true);
    setImportResult(null);
    setNotice("");
    try {
      setImportResult(await importMaster(kind, file));
      await load();
    } catch (error) {
      setNotice(errorText(error, "The file could not be imported."));
    } finally {
      setImporting(false);
    }
  }

  const columns = kind === "companies" ? 5 : kind === "locations" ? 2 : 3;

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
            {meta.title}
          </h1>
          <div className="loc-head-actions">
            {rows && (
              <a className="button secondary" href={exportMasterUrl(kind)}>
                Export to Excel
              </a>
            )}
            {canCreate && rows && (
              <>
                <button
                  type="button"
                  className="secondary"
                  disabled={importing}
                  onClick={() => fileInput.current?.click()}
                >
                  {importing ? "Importing…" : "Import from Excel"}
                </button>
                <input
                  ref={fileInput}
                  type="file"
                  accept=".xlsx"
                  hidden
                  onChange={(event) => {
                    void runImport(event.target.files?.[0]);
                    event.target.value = "";
                  }}
                />
                <button
                  type="button"
                  className="admin-primary loc-add"
                  onClick={() => {
                    setFormError("");
                    setDraft(draftFor(kind, null));
                  }}
                >
                  <span aria-hidden="true">+</span> Add {meta.title}
                </button>
              </>
            )}
          </div>
        </div>

        {importResult && (
          <div className="admin-notice admin-notice-ok" role="status">
            Imported: {importResult.created} added
            {importResult.updated !== undefined
              ? `, ${importResult.updated} updated`
              : ""}
            .
            {importResult.errors.length > 0 && (
              <ul className="loc-import-errors">
                {importResult.errors.map((item) => (
                  <li key={item.row}>
                    Row {item.row}: {item.error}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <section className="admin-card loc-card">
          <div className="loc-toolbar">
            <label className="loc-search">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
              <input
                type="search"
                placeholder={`Search for a ${meta.title}...`}
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(0);
                }}
                aria-label={`Search for a ${meta.title}`}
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
          ) : !rows ? (
            <div className="insights-skeleton" aria-label="Loading" />
          ) : (
            <>
              <table className="loc-table">
                <thead>
                  <tr>
                    {kind === "companies" && <th scope="col">Company Code</th>}
                    <th scope="col" aria-sort={ariaSort("name")}>
                      <button type="button" onClick={() => toggleSort("name")}>
                        {meta.title} {sortIcon("name")}
                      </button>
                    </th>
                    {kind === "companies" && <th scope="col">Location</th>}
                    {(kind === "scopes" || kind === "customer-types") && (
                      <th scope="col">Description</th>
                    )}
                    {kind === "revision-patterns" && (
                      <th scope="col">Revision labels</th>
                    )}
                    {kind === "companies" && <th scope="col">Address</th>}
                    <th scope="col" aria-sort={ariaSort("status")}>
                      <button type="button" onClick={() => toggleSort("status")}>
                        Status {sortIcon("status")}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.length === 0 ? (
                    <tr>
                      <td colSpan={columns} className="loc-empty">
                        {search
                          ? `No ${meta.title.toLowerCase()} matches “${search}”.`
                          : `Nothing here yet.${canCreate ? ` Add the first ${meta.title.toLowerCase()}.` : ""}`}
                      </td>
                    </tr>
                  ) : (
                    visible.map((row) => {
                      const company = row as Company;
                      const pattern = row as RevisionPattern;
                      const label = nameOf(kind, row);
                      return (
                        <tr key={row.id}>
                          {kind === "companies" && <td>{company.code}</td>}
                          <td>
                            <span className="loc-name">{label}</span>
                            {canEdit && (
                              <button
                                type="button"
                                className="loc-edit"
                                aria-label={`Edit ${label}`}
                                title="Edit"
                                onClick={() => {
                                  setFormError("");
                                  setDraft(draftFor(kind, row));
                                }}
                              >
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                  <path d="M4 20h4L19 9l-4-4L4 16v4Z" />
                                  <path d="m13.5 6.5 4 4" />
                                </svg>
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                className="loc-edit loc-delete"
                                aria-label={`Delete ${label}`}
                                title="Delete"
                                onClick={() => {
                                  setInUse(false);
                                  setDeleteError("");
                                  setToDelete(row);
                                }}
                              >
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                  <path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" />
                                </svg>
                              </button>
                            )}
                          </td>
                          {kind === "companies" && (
                            <td>{locationName(company.location_id)}</td>
                          )}
                          {(kind === "scopes" || kind === "customer-types") && (
                            <td className="loc-muted">
                              {(row as SimpleEntry).description || "—"}
                            </td>
                          )}
                          {kind === "revision-patterns" && (
                            <td>
                              <span className="loc-labels">
                                {pattern.labels.map((item) => (
                                  <span key={item.position} title={item.description}>
                                    {item.label}
                                  </span>
                                ))}
                              </span>
                            </td>
                          )}
                          {kind === "companies" && (
                            <td className="loc-muted">{company.address || "—"}</td>
                          )}
                          <td>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={row.is_active}
                              aria-label={`${label} is ${row.is_active ? "active" : "inactive"}`}
                              className={`loc-switch${row.is_active ? " is-on" : ""}`}
                              disabled={!canEdit || toggling === row.id}
                              onClick={() => void setActive(row, !row.is_active)}
                            >
                              <span className="loc-switch-track" aria-hidden="true">
                                <span className="loc-switch-thumb" />
                              </span>
                              <span className="loc-switch-label">
                                {row.is_active ? "Active" : "Inactive"}
                              </span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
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
                  {filtered.length === 0
                    ? "0 of 0"
                    : `${current * pageSize + 1}–${Math.min(filtered.length, (current + 1) * pageSize)} of ${filtered.length}`}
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

      {draft && (
        <div className="delete-backdrop" role="presentation">
          <form
            className="delete-dialog admin-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="master-form-title"
            onSubmit={save}
          >
            <h2 id="master-form-title">
              {draft.row ? `Edit ${nameOf(kind, draft.row)}` : `Add ${meta.title}`}
            </h2>
            <div className="admin-form">
              {kind === "companies" && (
                <>
                  <label htmlFor="master-code">Company Code</label>
                  <input
                    id="master-code"
                    value={draft.code}
                    onChange={(event) => setDraft({ ...draft, code: event.target.value })}
                    maxLength={50}
                    required
                    autoFocus
                  />
                </>
              )}
              <label htmlFor="master-name">{meta.title}</label>
              <input
                id="master-name"
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                maxLength={200}
                placeholder={meta.placeholder}
                required
                autoFocus={kind !== "companies"}
              />
              {kind !== "locations" && kind !== "companies" && kind !== "revision-patterns" && (
                <>
                  <label htmlFor="master-description">Description</label>
                  <textarea
                    id="master-description"
                    value={draft.description}
                    onChange={(event) =>
                      setDraft({ ...draft, description: event.target.value })
                    }
                    rows={3}
                  />
                </>
              )}
              {kind === "revision-patterns" && !draft.row && (
                <NewLabels
                  labels={draft.labels}
                  onChange={(labels) => setDraft({ ...draft, labels })}
                />
              )}
              {kind === "revision-patterns" && draft.row && (
                <PatternLabels
                  pattern={draft.row as RevisionPattern}
                  canEdit={canEdit}
                  onSaved={(saved) => {
                    replace(saved);
                    setDraft((current) => (current ? { ...current, row: saved } : current));
                  }}
                />
              )}
              {kind === "companies" && (
                <>
                  <label htmlFor="master-location">Location</label>
                  <select
                    id="master-location"
                    value={draft.location_id}
                    onChange={(event) =>
                      setDraft({ ...draft, location_id: event.target.value })
                    }
                  >
                    <option value="">None</option>
                    {locations
                      .filter(
                        (location) =>
                          location.is_active || location.id === draft.location_id,
                      )
                      .map((location) => (
                        <option key={location.id} value={location.id}>
                          {location.name}
                        </option>
                      ))}
                  </select>
                  <label htmlFor="master-address">Company Address</label>
                  <textarea
                    id="master-address"
                    value={draft.address}
                    onChange={(event) => setDraft({ ...draft, address: event.target.value })}
                    rows={3}
                  />
                </>
              )}
              <label className="admin-check">
                <input
                  type="checkbox"
                  checked={draft.is_active}
                  onChange={(event) =>
                    setDraft({ ...draft, is_active: event.target.checked })
                  }
                />
                Active
              </label>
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
                onClick={() => setDraft(null)}
              >
                Cancel
              </button>
              <button className="admin-primary" disabled={saving}>
                {saving ? "Saving…" : draft.row ? "Save" : `Add ${meta.title}`}
              </button>
            </div>
          </form>
        </div>
      )}

      {toDelete && (
        <ConfirmDialog
          title={
            inUse
              ? `${nameOf(kind, toDelete)} is still in use`
              : `Delete ${nameOf(kind, toDelete)}?`
          }
          confirmLabel={inUse ? "Deactivate instead" : "Delete"}
          busyLabel={inUse ? "Deactivating…" : "Deleting…"}
          danger={!inUse}
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setToDelete(null)}
          onConfirm={() => void remove()}
        >
          <p>
            {inUse
              ? "It cannot be deleted while people, projects or documents use it. Deactivate it so it is no longer offered for new entries; existing ones keep it."
              : "It is removed from the list for good."}
          </p>
        </ConfirmDialog>
      )}
    </main>
  );
}

/** The labels of a new pattern: label and description per row, in order. */
function NewLabels({
  labels,
  onChange,
}: {
  labels: { label: string; description: string }[];
  onChange: (labels: { label: string; description: string }[]) => void;
}) {
  const set = (index: number, patch: Partial<{ label: string; description: string }>) =>
    onChange(labels.map((item, at) => (at === index ? { ...item, ...patch } : item)));
  return (
    <fieldset className="rp-labels">
      <legend>Revision labels, in order</legend>
      <ol>
        {labels.map((item, index) => (
          <li key={index}>
            <span className="rp-position">{index + 1}</span>
            <input
              aria-label={`Label ${index + 1}`}
              placeholder="A"
              value={item.label}
              maxLength={50}
              onChange={(event) => set(index, { label: event.target.value })}
            />
            <input
              aria-label={`Description ${index + 1}`}
              placeholder="Issued for Review"
              value={item.description}
              maxLength={300}
              onChange={(event) => set(index, { description: event.target.value })}
            />
            {labels.length > 1 && (
              <button
                type="button"
                className="map-icon map-remove"
                aria-label={`Remove label ${index + 1}`}
                onClick={() => onChange(labels.filter((_, at) => at !== index))}
              >
                ✕
              </button>
            )}
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="secondary"
        onClick={() => onChange([...labels, { label: "", description: "" }])}
      >
        ＋ Add label
      </button>
      <p className="admin-field-hint">
        A new document gets the first label, and each new revision takes the next. Once saved,
        labels can be edited or added at the end, but not removed or reordered.
      </p>
    </fieldset>
  );
}

/** An existing pattern's labels: fixed order, edit one at a time, add at the end. */
function PatternLabels({
  pattern,
  canEdit,
  onSaved,
}: {
  pattern: RevisionPattern;
  canEdit: boolean;
  onSaved: (pattern: RevisionPattern) => void;
}) {
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [label, setLabel] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const start = (position: number | "new") => {
    const current = pattern.labels.find((item) => item.position === position);
    setEditing(position);
    setLabel(current?.label ?? "");
    setDescription(current?.description ?? "");
    setError("");
    setNotice("");
  };

  async function save() {
    if (!label.trim() || !description.trim()) {
      setError("Give the label and its description.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const body = { label: label.trim(), description: description.trim() };
      const saved =
        editing === "new"
          ? await addPatternLabel(pattern.id, body)
          : await editPatternLabel(pattern.id, editing as number, body);
      onSaved(saved);
      setNotice(editing === "new" ? `${body.label} was added at the end.` : `${body.label} was saved.`);
      setEditing(null);
    } catch (failure) {
      setError(errorText(failure, "The label could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  const editor = (
    <span className="rp-edit">
      <input aria-label="Label" value={label} maxLength={50} onChange={(event) => setLabel(event.target.value)} autoFocus />
      <input
        aria-label="Description"
        value={description}
        maxLength={300}
        onChange={(event) => setDescription(event.target.value)}
      />
      <button type="button" className="admin-primary" disabled={busy} onClick={() => void save()}>
        {busy ? "Saving…" : "Save label"}
      </button>
      <button type="button" className="secondary" disabled={busy} onClick={() => setEditing(null)}>
        Cancel
      </button>
    </span>
  );

  return (
    <fieldset className="rp-labels">
      <legend>Revision labels, in order</legend>
      <ol aria-label="Revision labels">
        {pattern.labels.map((item) => (
          <li key={item.position}>
            <span className="rp-position">{item.position}</span>
            {editing === item.position ? (
              editor
            ) : (
              <>
                <strong>{item.label}</strong>
                <span className="rp-description">{item.description}</span>
                {canEdit && (
                  <button
                    type="button"
                    className="secondary rp-edit-button"
                    aria-label={`Edit label ${item.label}`}
                    disabled={editing !== null}
                    onClick={() => start(item.position)}
                  >
                    Edit
                  </button>
                )}
              </>
            )}
          </li>
        ))}
        {editing === "new" && (
          <li>
            <span className="rp-position">{pattern.labels.length + 1}</span>
            {editor}
          </li>
        )}
      </ol>
      {canEdit && editing === null && (
        <button type="button" className="secondary" onClick={() => start("new")}>
          ＋ Add label
        </button>
      )}
      {error && (
        <p className="delete-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="admin-field-hint" role="status">
          {notice}
        </p>
      )}
      <p className="admin-field-hint">
        Label changes are saved at once and apply to every document revision that uses the label.
        Labels cannot be removed or reordered.
      </p>
    </fieldset>
  );
}
