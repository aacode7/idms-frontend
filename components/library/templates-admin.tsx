"use client";

import { FormEvent, useEffect, useState } from "react";
import { ApiError, errorText } from "../../lib/api/client";
import {
  createTemplate,
  deleteTemplate,
  listTemplates,
  templateSources,
  updateTemplate,
  type Template,
  type TemplateInput,
  type TemplateSource,
} from "../../lib/api/templates";
import { useAuth } from "../../lib/auth/session";
import { ConfirmDialog, PageFrame } from "../admin/page-frame";
import { DataTable, type Column } from "../data-table";
import { dayText } from "../documents/doc-ui";
import { inEffect } from "./template-detail";

const sourceHelp: Record<TemplateSource, string> = {
  GES: "Global Engineering Standard",
  IDM: "Integrated Document Management",
  YMA: "Yokogawa Middle East & Africa",
};

/** Source templates by origin (FRS 3.4). Each has dated Word versions. */
export function TemplatesAdmin() {
  const { mode, can } = useAuth();
  const [rows, setRows] = useState<Template[] | null>(null);
  const [source, setSource] = useState<TemplateSource | "">("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState<(TemplateInput & { id?: string }) | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [toDelete, setToDelete] = useState<Template | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    if (mode === "checking") return;
    listTemplates()
      .then(setRows)
      .catch((failure) =>
        setError(
          failure instanceof ApiError && failure.status === 403
            ? "Your role cannot see templates."
            : errorText(failure, "Templates could not be loaded."),
        ),
      );
  }, [mode]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    setSaving(true);
    setFormError("");
    const body = { source: draft.source, name: draft.name.trim(), is_active: draft.is_active };
    try {
      const saved = draft.id ? await updateTemplate(draft.id, body) : await createTemplate(body);
      setRows((list) =>
        (list ?? []).some((row) => row.id === saved.id)
          ? (list ?? []).map((row) => (row.id === saved.id ? saved : row))
          : [...(list ?? []), saved],
      );
      setDraft(null);
      if (!draft.id) window.location.assign(`/admin/templates/${saved.id}`);
      else setNotice(`${saved.name} was saved.`);
    } catch (failure) {
      setFormError(errorText(failure, "The template could not be saved."));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!toDelete) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteTemplate(toDelete.id);
      setRows((list) => (list ?? []).filter((row) => row.id !== toDelete.id));
      setNotice(`${toDelete.name} was deleted.`);
      setToDelete(null);
    } catch (failure) {
      setDeleteError(
        failure instanceof ApiError && failure.status === 409
          ? "Mappings still use sections of this template. Deactivate it instead."
          : errorText(failure, "The template could not be deleted."),
      );
    } finally {
      setDeleting(false);
    }
  }

  const visible = (rows ?? [])
    .filter((row) => !source || row.source === source)
    .sort((a, b) => a.source.localeCompare(b.source) || a.name.localeCompare(b.name));

  const columns: Column<Template>[] = [
    {
      key: "name",
      label: "Template",
      required: true,
      sortValue: (row) => row.name,
      searchText: (row) => `${row.name} ${row.source} ${row.latest_version?.version_label ?? ""}`,
      render: (row) => (
        <>
          <a className="projects-name" href={`/admin/templates/${row.id}`}>
            {row.name}
          </a>
          <small>
            {row.version_count} {row.version_count === 1 ? "version" : "versions"}
          </small>
        </>
      ),
    },
    {
      key: "source",
      label: "Source",
      sortValue: (row) => row.source,
      render: (row) => <span title={sourceHelp[row.source]}>{row.source}</span>,
    },
    {
      key: "latest",
      label: "Latest version",
      sortValue: (row) => row.latest_version?.version_label,
      render: (row) =>
        row.latest_version ? row.latest_version.version_label : <span className="admin-muted">No file yet</span>,
    },
    {
      key: "effective",
      label: "Effective date",
      firstOrder: "desc",
      sortValue: (row) => row.latest_version?.effective_date,
      render: (row) =>
        row.latest_version ? (
          <>
            {dayText(row.latest_version.effective_date)}
            {!inEffect(row.latest_version) && <small>Not in effect yet</small>}
          </>
        ) : (
          "—"
        ),
    },
    {
      key: "sections",
      label: "Sections",
      firstOrder: "desc",
      sortValue: (row) => row.latest_version?.section_count,
      render: (row) => row.latest_version?.section_count ?? "—",
    },
    {
      key: "note",
      label: "Change note",
      defaultHidden: true,
      render: (row) => row.latest_version?.change_note || "—",
    },
    {
      key: "uploaded",
      label: "Uploaded",
      defaultHidden: true,
      firstOrder: "desc",
      sortValue: (row) => row.latest_version?.uploaded_at,
      render: (row) =>
        row.latest_version ? (
          <>
            {dayText(row.latest_version.uploaded_at)}
            <small>{row.latest_version.uploaded_by}</small>
          </>
        ) : (
          "—"
        ),
    },
    {
      key: "status",
      label: "Status",
      sortValue: (row) => (row.is_active ? "Active" : "Deactivated"),
      render: (row) => (
        <span className={`admin-status admin-status-${row.is_active ? "active" : "inactive"}`}>
          {row.is_active ? "Active" : "Deactivated"}
        </span>
      ),
    },
    {
      key: "actions",
      label: "Actions",
      required: true,
      srOnlyLabel: true,
      className: "admin-actions-cell",
      render: (row) => (
        <div className="admin-row-actions">
          <a className="button secondary" href={`/admin/templates/${row.id}`}>
            Open
          </a>
          {can("templates", "edit") && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setFormError("");
                setDraft({ id: row.id, source: row.source, name: row.name, is_active: row.is_active });
              }}
            >
              Edit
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
      ),
    },
  ];

  return (
    <PageFrame
      wide
      back={{ href: "/dashboard", label: "Home" }}
      eyebrow="DOCUMENT SETUP"
      title="Source templates"
      lead="The Word templates documents are built from. Upload a new version when a template changes; mappings keep pointing at the sections they use."
      actions={
        can("templates", "create") && rows ? (
          <button
            type="button"
            className="admin-primary"
            onClick={() => {
              setFormError("");
              setDraft({ source: source || "GES", name: "", is_active: true });
            }}
          >
            ＋ Add template
          </button>
        ) : undefined
      }
    >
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
      {!rows && !error && <p className="admin-muted">Loading templates…</p>}
      {rows && (
        <section className="admin-card" aria-label="Templates">
          <DataTable
            id="templates"
            label="Source templates"
            columns={columns}
            rows={visible}
            rowKey={(row) => row.id}
            emptyText={
              source
                ? `No ${source} template yet.`
                : can("templates", "create")
                  ? "No templates yet. Add the first one, then upload its Word file."
                  : "No templates yet."
            }
            searchLabel="Search templates"
            searchPlaceholder="Search by name, source or version"
            toolbar={
              <div className="admin-filters" role="group" aria-label="Source">
                {(["", ...templateSources] as (TemplateSource | "")[]).map((value) => (
                  <button
                    key={value || "all"}
                    type="button"
                    aria-pressed={source === value}
                    title={value ? sourceHelp[value] : undefined}
                    onClick={() => setSource(value)}
                  >
                    {value || "All"}{" "}
                    <span>{rows.filter((row) => !value || row.source === value).length}</span>
                  </button>
                ))}
              </div>
            }
          />
        </section>
      )}

      {draft && (
        <div className="delete-backdrop" role="presentation">
          <form
            className="delete-dialog admin-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="template-form-title"
            onSubmit={save}
          >
            <h2 id="template-form-title">{draft.id ? "Edit template" : "Add a template"}</h2>
            <div className="admin-form">
              <label htmlFor="template-source">Source</label>
              <select
                id="template-source"
                value={draft.source}
                onChange={(event) => setDraft({ ...draft, source: event.target.value as TemplateSource })}
              >
                {templateSources.map((value) => (
                  <option key={value} value={value}>
                    {value} — {sourceHelp[value]}
                  </option>
                ))}
              </select>
              <label htmlFor="template-name">Name</label>
              <input
                id="template-name"
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                maxLength={200}
                required
                autoFocus
              />
              <label className="admin-check">
                <input
                  type="checkbox"
                  checked={draft.is_active}
                  onChange={(event) => setDraft({ ...draft, is_active: event.target.checked })}
                />
                Active
              </label>
              {!draft.id && (
                <p className="admin-field-hint">Upload its first Word version on the next page.</p>
              )}
            </div>
            {formError && (
              <p className="delete-error" role="alert">
                {formError}
              </p>
            )}
            <div>
              <button className="secondary" type="button" disabled={saving} onClick={() => setDraft(null)}>
                Cancel
              </button>
              <button className="admin-primary" disabled={saving}>
                {saving ? "Saving…" : draft.id ? "Save template" : "Add template"}
              </button>
            </div>
          </form>
        </div>
      )}

      {toDelete && (
        <ConfirmDialog
          title={`Delete ${toDelete.name}?`}
          confirmLabel="Delete template"
          busyLabel="Deleting…"
          danger
          busy={deleting}
          error={deleteError}
          onCancel={() => setToDelete(null)}
          onConfirm={() => void remove()}
        >
          <p>
            Every version and its sections are deleted. Documents already
            created keep their own copy of the content.
          </p>
        </ConfirmDialog>
      )}
    </PageFrame>
  );
}
