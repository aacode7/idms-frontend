"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { ApiError, errorText } from "../../lib/api/client";
import {
  deleteVersion,
  getVersion,
  listTemplates,
  listVersions,
  plainTitle,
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
import { dayText, timeText } from "../documents/doc-ui";

/** Today where the reader is, not in UTC. */
const today = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};
/** Whether the version's effective date has come. */
export const inEffect = (version: TemplateVersion) => version.effective_date.slice(0, 10) <= today();
/** Newest effective date first, as the server lists them. */
const byDate = (a: TemplateVersion, b: TemplateVersion) =>
  b.effective_date.localeCompare(a.effective_date) || b.uploaded_at.localeCompare(a.uploaded_at);
const sizeText = (bytes: number) =>
  bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;

/** The section tree: search, only mandatory ones, and chapters that fold. */
function SectionTree({
  sections,
  canEdit,
  busyId,
  onMandatory,
  onPreview,
}: {
  sections: TemplateSection[];
  canEdit: boolean;
  busyId: string | null;
  onMandatory: (section: TemplateSection, value: boolean) => void;
  onPreview: (section: TemplateSection) => void;
}) {
  const [search, setSearch] = useState("");
  const [onlyMandatory, setOnlyMandatory] = useState(false);
  const [folded, setFolded] = useState<Set<string>>(new Set());

  const parents = useMemo(() => new Set(sections.map((section) => section.parent_id).filter(Boolean)), [sections]);
  const text = search.trim().toLowerCase();
  const filtering = Boolean(text) || onlyMandatory;
  const shown = useMemo(() => {
    if (filtering)
      return sections.filter(
        (section) =>
          (!onlyMandatory || section.is_mandatory) &&
          `${section.number ?? ""} ${plainTitle(section.title, section.number)}`.toLowerCase().includes(text),
      );
    const hidden = new Set<string>();
    return sections.filter((section) => {
      const inside = section.parent_id && (folded.has(section.parent_id) || hidden.has(section.parent_id));
      if (inside) hidden.add(section.id);
      return !inside;
    });
  }, [sections, filtering, onlyMandatory, text, folded]);

  const toggle = (id: string) =>
    setFolded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <>
      <div className="tpl-tools">
        <input
          type="search"
          aria-label="Search sections"
          placeholder="Search sections"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <label className="admin-check">
          <input type="checkbox" checked={onlyMandatory} onChange={(event) => setOnlyMandatory(event.target.checked)} />
          Only mandatory ({sections.filter((section) => section.is_mandatory).length})
        </label>
        {parents.size > 0 && !filtering && (
          <button
            type="button"
            className="tpl-fold-all"
            onClick={() => setFolded(folded.size ? new Set() : new Set([...parents] as string[]))}
          >
            {folded.size ? "Open all" : "Close all"}
          </button>
        )}
      </div>
      {shown.length === 0 ? (
        <p className="admin-muted">
          {onlyMandatory && !text ? "No section is mandatory yet." : "No section matches."}
        </p>
      ) : (
        <ol className="tpl-tree" aria-label="Sections">
          {shown.map((section) => {
            const title = plainTitle(section.title, section.number);
            const closed = folded.has(section.id);
            return (
              <li
                key={section.id}
                className={section.level === 1 ? "tpl-chapter" : undefined}
                style={{ paddingLeft: `${filtering ? 4 : Math.max(0, section.level - 1) * 22 + 4}px` }}
              >
                {!filtering && parents.has(section.id) ? (
                  <button
                    type="button"
                    className="tpl-fold"
                    aria-expanded={!closed}
                    aria-label={`${closed ? "Open" : "Close"} ${title}`}
                    onClick={() => toggle(section.id)}
                  >
                    <span aria-hidden="true">{closed ? "▸" : "▾"}</span>
                  </button>
                ) : (
                  <span className="tpl-fold" aria-hidden="true" />
                )}
                <span className="tpl-title">
                  {section.number && <b>{section.number}</b>}
                  <span>{title}</span>
                  {section.is_front_matter && <em>Before the first heading</em>}
                  {section.used_in_mappings && <em className="tpl-used">In mappings</em>}
                </span>
                <span className="tpl-actions">
                  <label className="admin-check" title="A mapping that leaves this out gets a warning">
                    <input
                      type="checkbox"
                      checked={section.is_mandatory}
                      disabled={!canEdit || busyId === section.id}
                      onChange={(event) => onMandatory(section, event.target.checked)}
                      aria-label={`${title} is mandatory`}
                    />
                    Mandatory
                  </label>
                  <button
                    type="button"
                    className="secondary"
                    aria-label={`Preview ${title}`}
                    onClick={() => onPreview(section)}
                  >
                    Preview
                  </button>
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}

export function TemplateDetail({ templateId }: { templateId: string }) {
  const { mode, can } = useAuth();
  const canEdit = can("templates", "edit");
  const [template, setTemplate] = useState<Template | null>(null);
  const [versions, setVersions] = useState<TemplateVersion[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [sections, setSections] = useState<TemplateSection[] | null>(null);
  /** What the engine noted about the version uploaded just now. */
  const [noted, setNoted] = useState<{ version: string; warnings: string[] } | null>(null);
  const [formError, setFormError] = useState("");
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
    setFormError("");
    setNotice("");
    try {
      const saved = await uploadVersion(templateId, file, {
        ...draft,
        version_label: draft.version_label.trim(),
        change_note: draft.change_note?.trim() || null,
      });
      const { warnings: found, sections: tree, ...version } = saved;
      setVersions((list) => [version, ...(list ?? [])].sort(byDate));
      setSelected(version.id);
      setSections(tree);
      setNoted(found.length ? { version: version.id, warnings: found } : null);
      setNotice(
        `Version ${version.version_label} was split into ${tree.length} ${tree.length === 1 ? "section" : "sections"}.`,
      );
      setUploadOpen(false);
      setFile(null);
      setDraft({ version_label: "", effective_date: today(), change_note: null });
    } catch (failure) {
      setFormError(
        errorText(failure, "The version could not be uploaded. If the file is very large, wait a minute and reload the page before trying again."),
      );
    } finally {
      setUploading(false);
    }
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    setUploading(true);
    setFormError("");
    try {
      const saved = await updateVersion(editing.id, {
        version_label: editing.version_label.trim(),
        effective_date: editing.effective_date,
        change_note: editing.change_note?.trim() || null,
      });
      setVersions((list) => (list ?? []).map((row) => (row.id === saved.id ? saved : row)).sort(byDate));
      setEditing(null);
      setNotice(`Version ${saved.version_label} was saved.`);
    } catch (failure) {
      setFormError(errorText(failure, "The version could not be saved."));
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
    const show = (mandatory: boolean) =>
      setSections(
        (list) => list?.map((row) => (row.id === section.id ? { ...row, is_mandatory: mandatory } : row)) ?? null,
      );
    setBusyId(section.id);
    setError("");
    show(value);
    try {
      await setMandatory(section.id, value);
    } catch (failure) {
      show(!value);
      setError(errorText(failure, "That could not be changed."));
    } finally {
      setBusyId(null);
    }
  }

  const current = versions?.find((row) => row.id === selected) ?? null;
  // Sorted by effective date, so the first one that has started is the one in use.
  const active = versions?.find(inEffect);

  return (
    <PageFrame
      wide
      back={{ href: "/admin/templates", label: "Source templates" }}
      eyebrow={template ? `${template.source} TEMPLATE` : "TEMPLATE"}
      title={template?.name ?? "Template"}
      lead="Each upload is split at its headings. Mark the sections every mapping must include as mandatory."
      actions={
        template && can("templates", "create") ? (
          <button type="button" className="admin-primary" onClick={() => {
              setFormError("");
              setUploadOpen(true);
            }}>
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
      {template && !template.is_active && (
        <p className="admin-notice tpl-warnings">
          This template is deactivated, so it is not offered in new mappings. Mappings that use it keep working.
        </p>
      )}
      {noted && noted.version === selected && (
        <div className="admin-notice tpl-warnings" role="status">
          <strong>Please check this version:</strong>
          <ul>
            {noted.warnings.map((warning) => (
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
                      <span className="tpl-version-name">
                        <strong>{version.version_label}</strong>
                        {version.id === active?.id && <em className="tpl-now">In effect</em>}
                        {!inEffect(version) && <em>Not in effect yet</em>}
                      </span>
                      <small>Effective {dayText(version.effective_date)}</small>
                      {version.change_note && <span className="tpl-note">{version.change_note}</span>}
                      <small>
                        {version.section_count} {version.section_count === 1 ? "section" : "sections"} ·{" "}
                        {sizeText(version.size_bytes)} · uploaded by {version.uploaded_by ?? "someone"},{" "}
                        {timeText(version.uploaded_at)}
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
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => {
                            setFormError("");
                            setEditing({ ...version });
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
                key={selected}
                sections={sections}
                canEdit={canEdit}
                busyId={busyId}
                onMandatory={(section, value) => void toggleMandatory(section, value)}
                onPreview={(section) =>
                  setPreview({
                    title: [section.number, plainTitle(section.title, section.number)].filter(Boolean).join(" "),
                    load: () => previewSection(section.id),
                  })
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
            {uploading && (
              <p className="admin-field-hint tpl-wait" role="status">
                Splitting the file at its headings. A big file can take a minute.
              </p>
            )}
            {formError && (
              <p className="delete-error" role="alert">
                {formError}
              </p>
            )}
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
            {formError && (
              <p className="delete-error" role="alert">
                {formError}
              </p>
            )}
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
