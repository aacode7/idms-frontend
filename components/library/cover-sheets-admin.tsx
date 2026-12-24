"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { ApiError, errorText } from "../../lib/api/client";
import {
  deleteCoverSheet,
  listCoverSheets,
  listPlaceholders,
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
import { OfficeViewer } from "../office/office-viewer";
import { dateText } from "../projects/projects-list";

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

/** Cover sheets (FRS 3.4) with the placeholders IDMS fills in. */
export function CoverSheetsAdmin() {
  const { mode, can } = useAuth();
  const [rows, setRows] = useState<CoverSheet[] | null>(null);
  const [kind, setKind] = useState<CoverSheetKind | "">("");
  const [placeholders, setPlaceholders] = useState<string[]>([]);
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
    listPlaceholders().then(setPlaceholders).catch(() => undefined);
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

  return (
    <PageFrame
      back={{ href: "/dashboard", label: "Home" }}
      eyebrow="DOCUMENT SETUP"
      title="Cover sheets"
      lead="The first page of every exported document. Placeholders such as {{Project Name}} are filled in from the project and document."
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
      <div className="admin-filters" role="group" aria-label="Kind">
        {(["", "generic", "project"] as (CoverSheetKind | "")[]).map((value) => (
          <button key={value || "all"} type="button" aria-pressed={kind === value} onClick={() => setKind(value)}>
            {value ? kindLabels[value] : "All"}{" "}
            <span>{(rows ?? []).filter((row) => !value || row.kind === value).length}</span>
          </button>
        ))}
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
      {!rows && !error && <p className="admin-muted">Loading cover sheets…</p>}
      {rows && (
        <section className="admin-card" aria-label="Cover sheets">
          {visible.length === 0 ? (
            <p className="admin-muted">No cover sheets yet.</p>
          ) : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">Cover sheet</th>
                  <th scope="col">Kind</th>
                  <th scope="col">Placeholders</th>
                  <th scope="col">Used by</th>
                  <th scope="col">Status</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <strong>{row.name}</strong>
                      <small>
                        {row.customer_type ? `${row.customer_type} · ` : ""}
                        {row.uploaded_by ?? "Someone"}, {dateText(row.uploaded_at)}
                      </small>
                    </td>
                    <td>{kindLabels[row.kind]}</td>
                    <td>
                      {row.placeholder_fields.length} found
                      {row.unknown_fields.length > 0 && (
                        <small className="cover-unknown" role="note">
                          IDMS cannot fill: {row.unknown_fields.join(", ")}
                        </small>
                      )}
                    </td>
                    <td>{row.used_by_projects.length ? row.used_by_projects.join(", ") : "—"}</td>
                    <td>
                      <span className={`admin-status admin-status-${row.is_active ? "active" : "inactive"}`}>
                        {row.is_active ? "Active" : "Deactivated"}
                      </span>
                    </td>
                    <td className="admin-actions-cell">
                      <div className="admin-row-actions">
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => {
                            setPreviewProject("");
                            setPreviewing(row);
                          }}
                        >
                          Preview
                        </button>
                        {can("cover_sheets", "edit") && (
                          <>
                            <button
                              type="button"
                              className="secondary"
                              onClick={() => {
                                setFormError("");
                                setDraft({
                                  id: row.id,
                                  name: row.name,
                                  kind: row.kind,
                                  customer_type_id: row.customer_type_id ?? "",
                                  is_active: row.is_active,
                                });
                              }}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="secondary"
                              disabled={busy}
                              onClick={() => {
                                setReplacing(row);
                                replaceInput.current?.click();
                              }}
                            >
                              Replace file
                            </button>
                          </>
                        )}
                        {can("cover_sheets", "delete") && (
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

      {placeholders.length > 0 && (
        <section className="admin-card" aria-labelledby="placeholders-title">
          <h2 id="placeholders-title">Placeholders IDMS fills</h2>
          <p className="admin-muted">Type them in the Word file exactly like this.</p>
          <ul className="cover-placeholders">
            {placeholders.map((name) => (
              <li key={name}>
                <code>{`{{${name}}}`}</code>
              </li>
            ))}
          </ul>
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
