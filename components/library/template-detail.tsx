"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { ApiError, errorText } from "../../lib/api/client";
import {
  deleteVersion,
  getVersion,
  listTemplates,
  listVersions,
  previewSection,
  previewVersion,
  setMandatory,
  updateVersion,
  uploadVersion,
  type Template,
  type TemplateSection,
  type TemplateVersion,
  type VersionInput,
} from "../../lib/api/templates";
import type { ViewerConfig } from "../../lib/api/office";
import { useAuth } from "../../lib/auth/session";
import { ConfirmDialog, PageFrame } from "../admin/page-frame";
import { OfficeViewer } from "../office/office-viewer";
import { dateText } from "../projects/projects-list";

const today = () => new Date().toISOString().slice(0, 10);
const sizeText = (bytes: number) =>
  bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;

export function SectionTree({
  sections,
  canEdit,
  busyId,
  onMandatory,
  onPreview,
}: {
  sections: TemplateSection[];
  canEdit: boolean;
  busyId?: string | null;
  onMandatory?: (section: TemplateSection, value: boolean) => void;
  onPreview: (section: TemplateSection) => void;
}) {
  return (
    <ol className="tpl-tree" aria-label="Sections">
      {sections.map((section) => (
        <li
          key={section.id}
          className={section.is_front_matter ? "tpl-front" : undefined}
          style={{ paddingLeft: `${Math.max(0, section.level - 1) * 22 + 10}px` }}
        >
          <span className="tpl-title">
            {section.number && <b>{section.number}</b>}
            {section.title}
            {section.is_front_matter && <em>Front matter</em>}
            {section.used_in_mappings && <em className="tpl-used">In mappings</em>}
          </span>
          <span className="tpl-actions">
            {onMandatory && (
              <label className="admin-check" title="A mapping that leaves this out gets a warning">
                <input
                  type="checkbox"
                  checked={section.is_mandatory}
                  disabled={!canEdit}
                  onChange={(event) => onMandatory(section, event.target.checked)}
                  aria-label={`${section.title} is mandatory`}
                />
                Mandatory
              </label>
            )}
            <button type="button" className="secondary" onClick={() => onPreview(section)}>
              Preview
            </button>
          </span>
        </li>
      ))}
    </ol>
  );
}

export function TemplateDetail({ templateId }: { templateId: string }) {
  const { mode, can } = useAuth();
  const canEdit = can("templates", "edit");
  const [template, setTemplate] = useState<Template | null>(null);
  const [versions, setVersions] = useState<TemplateVersion[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [sections, setSections] = useState<TemplateSection[] | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ title: string; load: () => Promise<ViewerConfig> } | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [draft, setDraft] = useState<VersionInput>({ version_label: "", effective_date: today(), change_note: null });
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [editing, setEditing] = useState<TemplateVersion | null>(null);
  const [toDelete, setToDelete] = useState<TemplateVersion | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (mode === "checking") return;
    Promise.all([listTemplates(), listVersions(templateId)])
      .then(([templates, list]) => {
        const found = templates.find((row) => row.id === templateId);
        if (!found) throw new ApiError("This template was not found.", 404);
        setTemplate(found);
        setVersions(list);
        setSelected(list[0]?.id ?? null);
      })
      .catch((failure) => setError(errorText(failure, "The template could not be loaded.")));
  }, [mode, templateId]);

  useEffect(() => {
    if (!selected) {
      setSections(null);
      return;
    }
    let cancelled = false;
    setSections(null);
    getVersion(selected)
      .then((detail) => !cancelled && setSections(detail.sections))
      .catch((failure) => !cancelled && setError(errorText(failure, "The sections could not be loaded.")));
    return () => {
      cancelled = true;
    };
  }, [selected]);

  async function submitUpload(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    setUploading(true);
    setError("");
    setNotice("");
    try {
      const saved = await uploadVersion(templateId, file, {
        ...draft,
        version_label: draft.version_label.trim(),
        change_note: draft.change_note?.trim() || null,
      });
      const { warnings: found, sections: tree, ...version } = saved;
      setVersions((list) => [version, ...(list ?? [])]);
      setSelected(version.id);
      setSections(tree);
      setWarnings(found);
      setNotice(`Version ${version.version_label} was split into ${tree.length} sections.`);
      setUploadOpen(false);
      setFile(null);
      setDraft({ version_label: "", effective_date: today(), change_note: null });
    } catch (failure) {
      setError(errorText(failure, "The version could not be uploaded."));
    } finally {
      setUploading(false);
    }
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    setUploading(true);
    try {
      const saved = await updateVersion(editing.id, {
        version_label: editing.version_label.trim(),
        effective_date: editing.effective_date,
        change_note: editing.change_note?.trim() || null,
      });
      setVersions((list) => (list ?? []).map((row) => (row.id === saved.id ? saved : row)));
      setEditing(null);
      setNotice(`Version ${saved.version_label} was saved.`);
    } catch (failure) {
      setError(errorText(failure, "The version could not be saved."));
    } finally {
      setUploading(false);
    }
  }

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteVersion(toDelete.id);
      const rest = (versions ?? []).filter((row) => row.id !== toDelete.id);
      setVersions(rest);
      if (selected === toDelete.id) setSelected(rest[0]?.id ?? null);
      setToDelete(null);
      setNotice(`Version ${toDelete.version_label} was deleted.`);
    } catch (failure) {
      setDeleteError(
        failure instanceof ApiError && failure.status === 409
          ? "Mappings use sections of this version, so it cannot be deleted."
          : errorText(failure, "The version could not be deleted."),
      );
    } finally {
      setDeleting(false);
    }
  }

  async function toggleMandatory(section: TemplateSection, value: boolean) {
    setBusyId(section.id);
    const before = sections;
    setSections((list) =>
      (list ?? []).map((row) => (row.id === section.id ? { ...row, is_mandatory: value } : row)),
    );
    try {
      setSections(await setMandatory(section.id, value));
    } catch (failure) {
      setSections(before);
      setError(errorText(failure, "That could not be changed."));
    } finally {
      setBusyId(null);
    }
  }

  const current = versions?.find((row) => row.id === selected) ?? null;

  return (
    <PageFrame
      back={{ href: "/admin/templates", label: "Source templates" }}
      eyebrow={template ? `${template.source} TEMPLATE` : "TEMPLATE"}
      title={template?.name ?? "Template"}
      lead="Each upload is split at its headings. Mark the sections every mapping must include as mandatory."
      actions={
        template && can("templates", "create") ? (
          <button type="button" className="admin-primary" onClick={() => setUploadOpen(true)}>
            ＋ Upload version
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
      {warnings.length > 0 && (
        <div className="admin-notice tpl-warnings" role="status">
          <strong>The document engine noted:</strong>
          <ul>
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      )}
      {!versions && !error && <p className="admin-muted">Loading…</p>}

      {versions && (
        <div className="project-grid tpl-grid">
          <section className="admin-card" aria-labelledby="versions-title">
            <h2 id="versions-title">Versions</h2>
            {versions.length === 0 ? (
              <p className="admin-muted">No version yet. Upload the Word file to start.</p>
            ) : (
              <ul className="tpl-versions">
                {versions.map((version) => (
                  <li key={version.id} aria-current={version.id === selected ? "true" : undefined}>
                    <button type="button" className="tpl-version-pick" onClick={() => setSelected(version.id)}>
                      <strong>{version.version_label}</strong>
                      <small>
                        Effective {dateText(version.effective_date)} · {version.section_count} sections ·{" "}
                        {sizeText(version.size_bytes)}
                      </small>
                      {version.change_note && <span>{version.change_note}</span>}
                      <small>
                        {version.uploaded_by ?? "Someone"}, {dateText(version.uploaded_at)}
                      </small>
                    </button>
                    <div className="admin-row-actions">
                      <button
                        type="button"
                        className="secondary"
                        onClick={() =>
                          setPreview({
                            title: `${template?.name} ${version.version_label}`,
                            load: () => previewVersion(version.id),
                          })
                        }
                      >
                        Preview
                      </button>
                      {canEdit && (
                        <button type="button" className="secondary" onClick={() => setEditing({ ...version })}>
                          Edit
                        </button>
                      )}
                      {can("templates", "delete") && (
                        <button
                          type="button"
                          className="danger-link"
                          onClick={() => {
                            setDeleteError("");
                            setToDelete(version);
                          }}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="admin-card" aria-labelledby="sections-title">
            <h2 id="sections-title">
              Sections{current ? ` of ${current.version_label}` : ""}
            </h2>
            {!current && <p className="admin-muted">Upload a version to see its sections.</p>}
            {current && !sections && <p className="admin-muted">Loading sections…</p>}
            {sections && (
              <SectionTree
                sections={sections}
                canEdit={canEdit}
                busyId={busyId}
                onMandatory={(section, value) => void toggleMandatory(section, value)}
                onPreview={(section) =>
                  setPreview({ title: section.title, load: () => previewSection(section.id) })
                }
              />
            )}
          </section>
        </div>
      )}

      {uploadOpen && (
        <div className="delete-backdrop" role="presentation">
          <form
            className="delete-dialog admin-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="upload-title"
            onSubmit={submitUpload}
          >
            <h2 id="upload-title">Upload a new version</h2>
            <div className="admin-form">
              <label htmlFor="version-file">Word file (.docx)</label>
              <input
                id="version-file"
                ref={fileInput}
                type="file"
                accept=".docx"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                required
              />
              <label htmlFor="version-label">Version label</label>
              <input
                id="version-label"
                value={draft.version_label}
                onChange={(event) => setDraft({ ...draft, version_label: event.target.value })}
                placeholder="e.g. Rev 4"
                maxLength={50}
                required
              />
              <label htmlFor="version-date">Effective date</label>
              <input
                id="version-date"
                type="date"
                value={draft.effective_date}
                onChange={(event) => setDraft({ ...draft, effective_date: event.target.value })}
                required
              />
              <label htmlFor="version-note">What changed</label>
              <textarea
                id="version-note"
                value={draft.change_note ?? ""}
                onChange={(event) => setDraft({ ...draft, change_note: event.target.value })}
                rows={3}
                maxLength={4000}
              />
            </div>
            <div>
              <button className="secondary" type="button" disabled={uploading} onClick={() => setUploadOpen(false)}>
                Cancel
              </button>
              <button className="admin-primary" disabled={uploading || !file}>
                {uploading ? "Uploading and splitting…" : "Upload version"}
              </button>
            </div>
          </form>
        </div>
      )}

      {editing && (
        <div className="delete-backdrop" role="presentation">
          <form
            className="delete-dialog admin-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-version-title"
            onSubmit={saveEdit}
          >
            <h2 id="edit-version-title">Edit version {editing.version_label}</h2>
            <div className="admin-form">
              <label htmlFor="edit-label">Version label</label>
              <input
                id="edit-label"
                value={editing.version_label}
                onChange={(event) => setEditing({ ...editing, version_label: event.target.value })}
                maxLength={50}
                required
              />
              <label htmlFor="edit-date">Effective date</label>
              <input
                id="edit-date"
                type="date"
                value={editing.effective_date.slice(0, 10)}
                onChange={(event) => setEditing({ ...editing, effective_date: event.target.value })}
                required
              />
              <label htmlFor="edit-note">What changed</label>
              <textarea
                id="edit-note"
                value={editing.change_note ?? ""}
                onChange={(event) => setEditing({ ...editing, change_note: event.target.value })}
                rows={3}
                maxLength={4000}
              />
            </div>
            <div>
              <button className="secondary" type="button" disabled={uploading} onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button className="admin-primary" disabled={uploading}>
                {uploading ? "Saving…" : "Save version"}
              </button>
            </div>
          </form>
        </div>
      )}

      {toDelete && (
        <ConfirmDialog
          title={`Delete version ${toDelete.version_label}?`}
          confirmLabel="Delete version"
          busyLabel="Deleting…"
          danger
          busy={deleting}
          error={deleteError}
          onCancel={() => setToDelete(null)}
          onConfirm={() => void confirmDelete()}
        >
          <p>The file and its {toDelete.section_count} sections are deleted.</p>
        </ConfirmDialog>
      )}

      {preview && (
        <OfficeViewer title={preview.title} load={preview.load} onClose={() => setPreview(null)} />
      )}
    </PageFrame>
  );
}
