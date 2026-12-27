"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { ApiError, errorText } from "../../lib/api/client";
import {
  deleteCoverSheet,
  listCoverSheets,
  previewCoverSheet,
  replaceCoverFile,
  updateCoverSheet,
  uploadCoverSheet,
  type CoverSheet,
  type CoverSheetKind,
} from "../../lib/api/cover-sheets";
import { listCustomerTypes, type SimpleEntry } from "../../lib/api/master-data";
import type { ViewerConfig } from "../../lib/api/office";
import { listProjects, type Project } from "../../lib/api/projects";
import { useAuth } from "../../lib/auth/session";
import { ConfirmDialog, PageFrame } from "../admin/page-frame";
import { DataTable, type Column } from "../data-table";
import { RowMenu } from "../row-menu";
import { OfficeViewer } from "../office/office-viewer";
import { dateText } from "../../lib/dates";

const kindLabels: Record<CoverSheetKind, string> = {
  generic: "Generic",
  project: "Project",
};

type Draft = {
  id?: string;
  name: string;
  kind: CoverSheetKind;
  customer_type_id: string;
  is_active: boolean;
};

/** Cover sheets (FRS 3.4). */
export function CoverSheetsAdmin() {
  const { mode, can } = useAuth();
  const [rows, setRows] = useState<CoverSheet[] | null>(null);
  const [kind, setKind] = useState<CoverSheetKind | "">("");
  const [customerTypes, setCustomerTypes] = useState<SimpleEntry[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [toDelete, setToDelete] = useState<CoverSheet | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [replacing, setReplacing] = useState<CoverSheet | null>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const [previewing, setPreviewing] = useState<CoverSheet | null>(null);
  const [previewProject, setPreviewProject] = useState("");
  const [preview, setPreview] = useState<{ title: string; load: () => Promise<ViewerConfig> } | null>(null);

  useEffect(() => {
    if (mode === "checking") return;
    listCoverSheets()
      .then(setRows)
      .catch((failure) =>
        setError(
          failure instanceof ApiError && failure.status === 403
            ? "Your role cannot see cover sheets."
            : errorText(failure, "Cover sheets could not be loaded."),
        ),
      );
    listCustomerTypes().then(setCustomerTypes).catch(() => undefined);
    listProjects().then(setProjects).catch(() => undefined);
  }, [mode]);

  const replace = (saved: CoverSheet) =>
    setRows((list) =>
      (list ?? []).some((row) => row.id === saved.id)
        ? (list ?? []).map((row) => (row.id === saved.id ? saved : row))
        : [...(list ?? []), saved],
    );

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    setBusy(true);
    setFormError("");
    try {
      const saved = draft.id
        ? await updateCoverSheet(draft.id, {
            name: draft.name.trim(),
            customer_type_id: draft.customer_type_id || null,
            is_active: draft.is_active,
          })
        : await uploadCoverSheet(file as File, {
            name: draft.name.trim(),
            kind: draft.kind,
            customer_type_id: draft.customer_type_id || null,
          });
      replace(saved);
      setDraft(null);
      setFile(null);
      setNotice(
        saved.unknown_fields.length
          ? `${saved.name} was saved, but IDMS cannot fill ${saved.unknown_fields.length} of its placeholders.`
          : `${saved.name} was saved.`,
      );
    } catch (failure) {
      setFormError(errorText(failure, "The cover sheet could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  async function replaceFile(chosen: File) {
    if (!replacing) return;
    setBusy(true);
    setError("");
    try {
      const saved = await replaceCoverFile(replacing.id, chosen);
      replace(saved);
      setNotice(`The file of ${saved.name} was replaced.`);
    } catch (failure) {
      setError(errorText(failure, "The file could not be replaced."));
    } finally {
      setBusy(false);
      setReplacing(null);
      if (replaceInput.current) replaceInput.current.value = "";
    }
  }

  async function confirmDelete() {
    if (!toDelete) return;
    setBusy(true);
    setDeleteError("");
    try {
      await deleteCoverSheet(toDelete.id);
      setRows((list) => (list ?? []).filter((row) => row.id !== toDelete.id));
      setNotice(`${toDelete.name} was deleted.`);
      setToDelete(null);
    } catch (failure) {
      setDeleteError(
        failure instanceof ApiError && failure.status === 409
          ? "A project uses this cover sheet. Choose another one for it first."
          : errorText(failure, "The cover sheet could not be deleted."),
      );
    } finally {
      setBusy(false);
    }
  }

  const visible = (rows ?? []).filter((row) => !kind || row.kind === kind);
  const columns: Column<CoverSheet>[] = [
    {
      key: "name",
      label: "Cover sheet",
      required: true,
      sortValue: (row) => row.name,
      searchText: (row) => row.name,
      render: (row) => (
        <>
          <strong>{row.name}</strong>
          {row.unknown_fields.length > 0 && (
            <small className="cover-unknown" role="note">
              IDMS cannot fill: {row.unknown_fields.join(", ")}
            </small>
          )}
        </>
      ),
    },
    { key: "kind", label: "Kind", sortValue: (row) => kindLabels[row.kind], render: (row) => kindLabels[row.kind] },
    { key: "customer_type", label: "Customer type", sortValue: (row) => row.customer_type, searchText: (row) => row.customer_type, render: (row) => row.customer_type ?? "Any" },
    {
      key: "placeholders",
      label: "Placeholders",
      sortValue: (row) => row.placeholder_fields.length,
      render: (row) => <span title={row.placeholder_fields.join(", ")}>{row.placeholder_fields.length}</span>,
    },
    {
      key: "used_by",
      label: "Used by",
      sortValue: (row) => row.used_by_projects.length,
      searchText: (row) => row.used_by_projects.join(" "),
      render: (row) => row.used_by_projects.join(", ") || "—",
    },
    { key: "uploaded_by", label: "Uploaded by", defaultHidden: true, sortValue: (row) => row.uploaded_by, render: (row) => row.uploaded_by ?? "—" },
    { key: "uploaded_at", label: "Uploaded on", firstOrder: "desc", sortValue: (row) => row.uploaded_at, render: (row) => dateText(row.uploaded_at) },
    {
      key: "status",
      label: "Status",
      sortValue: (row) => (row.is_active ? "Active" : "Deactivated"),
      filter: { value: (row) => String(row.is_active), options: [{ value: "true", label: "Active" }, { value: "false", label: "Deactivated" }] },
      render: (row) => (
        <span className={`admin-status admin-status-${row.is_active ? "active" : "inactive"}`}>{row.is_active ? "Active" : "Deactivated"}</span>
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
          <button
            type="button"
            className="secondary"
            aria-label={`Preview ${row.name}`}
            onClick={() => {
              setPreviewProject("");
              setPreviewing(row);
            }}
          >
            Preview
          </button>
          {(can("cover_sheets", "edit") || can("cover_sheets", "delete")) && (
            <RowMenu label={`More for ${row.name}`}>
              {can("cover_sheets", "edit") && (
                <button
                  type="button"
                  onClick={() => {
                    setFormError("");
                    setDraft({ id: row.id, name: row.name, kind: row.kind, customer_type_id: row.customer_type_id ?? "", is_active: row.is_active });
                  }}
                >
                  Edit
                </button>
              )}
              {can("cover_sheets", "edit") && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setReplacing(row);
                    replaceInput.current?.click();
                  }}
                >
                  Replace file
                </button>
              )}
              {can("cover_sheets", "delete") && (
                <button
                  type="button"
                  className="row-menu-danger"
                  onClick={() => {
                    setDeleteError("");
                    setToDelete(row);
                  }}
                >
                  Delete
                </button>
              )}
            </RowMenu>
          )}
        </div>
      ),
    },
  ];

  return (
    <PageFrame
      back={{ href: "/dashboard", label: "Home" }}
      eyebrow="DOCUMENT SETUP"
      title="Cover sheets"
      actions={
        can("cover_sheets", "create") && rows ? (
          <button
            type="button"
            className="admin-primary"
            onClick={() => {
              setFormError("");
              setFile(null);
              setDraft({ name: "", kind: kind || "generic", customer_type_id: "", is_active: true });
            }}
          >
            ＋ Upload cover sheet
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
      {!rows && !error && <p className="admin-muted">Loading cover sheets…</p>}
      {rows && (
        <section className="admin-card" aria-label="Cover sheets">
          <DataTable
            id="cover-sheets"
            label="Cover sheets list"
            columns={columns}
            rows={visible}
            rowKey={(row) => row.id}
            defaultSort={{ key: "name", order: "asc" }}
            searchLabel="Search cover sheets"
            searchPlaceholder="Search by name or project"
            emptyText={kind ? `No ${kindLabels[kind].toLowerCase()} cover sheets.` : "No cover sheets yet."}
            toolbar={
              <div className="admin-filters" role="group" aria-label="Kind">
                {(["", "generic", "project"] as (CoverSheetKind | "")[]).map((value) => (
                  <button key={value || "all"} type="button" aria-pressed={kind === value} onClick={() => setKind(value)}>
                    {value ? kindLabels[value] : "All"}{" "}
                    <span>{(rows ?? []).filter((row) => !value || row.kind === value).length}</span>
                  </button>
                ))}
              </div>
            }
          />
          <input
            ref={replaceInput}
            type="file"
            accept=".docx"
            hidden
            aria-label="Replacement Word file"
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              if (chosen) void replaceFile(chosen);
            }}
          />
        </section>
      )}

      {draft && (
        <div className="delete-backdrop" role="presentation">
          <form
            className="delete-dialog admin-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cover-form-title"
            onSubmit={save}
          >
            <h2 id="cover-form-title">{draft.id ? "Edit cover sheet" : "Upload a cover sheet"}</h2>
            <div className="admin-form">
              {!draft.id && (
                <>
                  <label htmlFor="cover-file">Word file (.docx)</label>
                  <input
                    id="cover-file"
                    type="file"
                    accept=".docx"
                    onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                    required
                  />
                  <label htmlFor="cover-kind">Kind</label>
                  <select
                    id="cover-kind"
                    value={draft.kind}
                    onChange={(event) => setDraft({ ...draft, kind: event.target.value as CoverSheetKind })}
                  >
                    <option value="generic">Generic — used by every project that picks the generic sheet</option>
                    <option value="project">Project — chosen by one project</option>
                  </select>
                </>
              )}
              <label htmlFor="cover-name">Name</label>
              <input
                id="cover-name"
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                maxLength={200}
                required
                autoFocus
              />
              <label htmlFor="cover-type">Customer type</label>
              <select
                id="cover-type"
                value={draft.customer_type_id}
                onChange={(event) => setDraft({ ...draft, customer_type_id: event.target.value })}
              >
                <option value="">Any customer type</option>
                {customerTypes
                  .filter((row) => row.is_active || row.id === draft.customer_type_id)
                  .map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
              </select>
              {draft.id && (
                <label className="admin-check">
                  <input
                    type="checkbox"
                    checked={draft.is_active}
                    onChange={(event) => setDraft({ ...draft, is_active: event.target.checked })}
                  />
                  Active
                </label>
              )}
            </div>
            {formError && (
              <p className="delete-error" role="alert">
                {formError}
              </p>
            )}
            <div>
              <button className="secondary" type="button" disabled={busy} onClick={() => setDraft(null)}>
                Cancel
              </button>
              <button className="admin-primary" disabled={busy || (!draft.id && !file)}>
                {busy ? "Saving…" : draft.id ? "Save" : "Upload"}
              </button>
            </div>
          </form>
        </div>
      )}

      {previewing && (
        <div className="delete-backdrop" role="presentation">
          <form
            className="delete-dialog admin-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cover-preview-title"
            onSubmit={(event) => {
              event.preventDefault();
              const sheet = previewing;
              const projectId = previewProject || undefined;
              const project = projects.find((row) => row.id === previewProject);
              setPreviewing(null);
              setPreview({
                title: project ? `${sheet.name} — ${project.name}` : sheet.name,
                load: () => previewCoverSheet(sheet.id, projectId),
              });
            }}
          >
            <h2 id="cover-preview-title">Preview {previewing.name}</h2>
            <div className="admin-form">
              <label htmlFor="preview-project">Fill in the values of</label>
              <select id="preview-project" value={previewProject} onChange={(event) => setPreviewProject(event.target.value)}>
                <option value="">No project (show the placeholders)</option>
                {projects.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <button className="secondary" type="button" onClick={() => setPreviewing(null)}>
                Cancel
              </button>
              <button className="admin-primary">Open preview</button>
            </div>
          </form>
        </div>
      )}

      {toDelete && (
        <ConfirmDialog
          title={`Delete ${toDelete.name}?`}
          confirmLabel="Delete cover sheet"
          busyLabel="Deleting…"
          danger
          busy={busy}
          error={deleteError}
          onCancel={() => setToDelete(null)}
          onConfirm={() => void confirmDelete()}
        >
          <p>
            {toDelete.used_by_projects.length
              ? `Used by ${toDelete.used_by_projects.join(", ")}. Choose another cover sheet for them first.`
              : "No project uses it."}
          </p>
        </ConfirmDialog>
      )}

      {preview && <OfficeViewer title={preview.title} load={preview.load} onClose={() => setPreview(null)} />}
    </PageFrame>
  );
}
