"use client";

import { FormEvent, useEffect, useState } from "react";
import { ApiError, errorText } from "../../lib/api/client";
import {
  listEmailTemplates,
  listFileTypeLimits,
  listStageLimits,
  removeFileType,
  saveEmailTemplate,
  saveFileTypeLimit,
  saveStageLimit,
  type EmailTemplate,
  type FileTypeLimit,
  type LimitedStage,
  type NotificationEvent,
  type StageLimit,
} from "../../lib/api/settings";
import { useAuth } from "../../lib/auth/session";
import { ConfirmDialog, PageFrame } from "./page-frame";

const eventLabels: Record<NotificationEvent, string> = {
  assigned: "A document is assigned to someone",
  comment: "A comment is added",
  mention: "Someone is mentioned",
  status_changed: "A document's status changes",
  due_soon: "A due date is near",
  overdue: "A document is overdue",
  reminder: "A reminder is sent",
};

const stageLabels: Record<LimitedStage, string> = {
  editing: "Editing",
  review: "Review",
  approval: "Approval",
};

const mb = (bytes: number) => Math.round((bytes / 1024 / 1024) * 100) / 100;

type Tab = "templates" | "files" | "stages";

/** Notification emails, upload limits and stage durations (FRS 3.3, 4.2). */
export function SettingsAdmin() {
  const { mode, can } = useAuth();
  const canEdit = can("audit_settings", "edit");
  const canDelete = can("audit_settings", "delete");
  const [tab, setTab] = useState<Tab>("templates");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [templates, setTemplates] = useState<EmailTemplate[] | null>(null);
  const [placeholders, setPlaceholders] = useState<string[]>([]);
  const [editingEvent, setEditingEvent] = useState<NotificationEvent | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");

  const [files, setFiles] = useState<FileTypeLimit[] | null>(null);
  const [newExtension, setNewExtension] = useState("");
  const [newSize, setNewSize] = useState("25");
  const [sizes, setSizes] = useState<Record<string, string>>({});

  const [stages, setStages] = useState<Record<LimitedStage, StageLimit>>({
    editing: { stage: "editing", allowed_days: 5, warn_days_before: 1 },
    review: { stage: "review", allowed_days: 3, warn_days_before: 1 },
    approval: { stage: "approval", allowed_days: 3, warn_days_before: 1 },
  });
  const [stagesLoaded, setStagesLoaded] = useState(false);
  /** As saved on the server, to know which rows were changed. */
  const [savedStages, setSavedStages] = useState<Partial<Record<LimitedStage, StageLimit>>>({});
  const loadFailed = Boolean(error) && !stagesLoaded;
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (mode === "checking") return;
    Promise.all([listEmailTemplates(), listFileTypeLimits(), listStageLimits()])
      .then(([templateList, fileList, stageList]) => {
        setTemplates(templateList.templates);
        setPlaceholders(templateList.placeholders);
        setFiles(fileList);
        setSizes(
          Object.fromEntries(
            fileList.map((row) => [row.extension, String(mb(row.max_size_bytes))]),
          ),
        );
        setStages((current) => {
          const next = { ...current };
          for (const row of stageList) next[row.stage] = row;
          return next;
        });
        setSavedStages(Object.fromEntries(stageList.map((row) => [row.stage, row])));
        setStagesLoaded(true);
      })
      .catch((failure) =>
        setError(
          failure instanceof ApiError && failure.status === 403
            ? "Your role cannot see settings."
            : errorText(failure, "Settings could not be loaded."),
        ),
      );
  }, [mode]);

  const run = async (work: () => Promise<void>, done: string) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
      setNotice(done);
    } catch (failure) {
      setError(errorText(failure, "That could not be saved."));
    } finally {
      setBusy(false);
    }
  };

  const openTemplate = (template: EmailTemplate) => {
    setError("");
    setNotice("");
    setEditingEvent(template.event);
    setSubject(template.subject);
    setBody(template.body);
  };

  const saveTemplate = (event: FormEvent) => {
    event.preventDefault();
    if (!editingEvent) return;
    void run(async () => {
      const saved = await saveEmailTemplate(editingEvent, { subject, body });
      setTemplates((list) =>
        (list ?? []).map((item) =>
          item.event === editingEvent
            ? { ...item, ...saved, updated_at: new Date().toISOString() }
            : item,
        ),
      );
      setEditingEvent(null);
    }, "The email template was saved.");
  };

  const addFileType = (event: FormEvent) => {
    event.preventDefault();
    const extension = newExtension.trim().toLowerCase().replace(/^\./, "");
    const size = Number(newSize);
    if (!extension || !(size > 0)) return;
    void run(async () => {
      const saved = await saveFileTypeLimit(extension, size);
      setFiles((list) => [
        ...(list ?? []).filter((row) => row.extension !== saved.extension),
        saved,
      ].sort((a, b) => a.extension.localeCompare(b.extension)));
      setSizes((current) => ({ ...current, [saved.extension]: String(mb(saved.max_size_bytes)) }));
      setNewExtension("");
    }, `The limit for .${extension} files was saved.`);
  };

  return (
    <PageFrame
      back={{ href: "/dashboard", label: "Home" }}
      eyebrow="ADMIN"
      title="Settings"
      lead="Notification emails, upload limits and how long each workflow stage may take."
    >
      {!loadFailed && <div className="admin-filters settings-tabs" role="tablist">
        {(
          [
            ["templates", "Email templates"],
            ["files", "File types"],
            ["stages", "Stage limits"],
          ] as [Tab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            aria-pressed={tab === key}
            onClick={() => {
              setTab(key);
              setError("");
              setNotice("");
            }}
          >
            {label}
          </button>
        ))}
      </div>}
      {error && !editingEvent && !removing && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="admin-notice admin-notice-ok" role="status">
          {notice}
        </p>
      )}

      {!loadFailed && tab === "templates" && (
        <section className="admin-card" aria-label="Email templates">
          {!templates ? (
            <p className="admin-muted">Loading…</p>
          ) : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Subject</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {templates.map((template) => (
                  <tr key={template.event}>
                    <td>
                      <strong>{eventLabels[template.event] ?? template.event}</strong>
                    </td>
                    <td>{template.subject || <span className="admin-muted">Default text</span>}</td>
                    <td className="admin-actions-cell">
                      {canEdit && (
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => openTemplate(template)}
                        >
                          Edit
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {!loadFailed && tab === "files" && (
        <section className="admin-card" aria-label="File types">
          <p className="admin-muted">
            Only the file types listed here can be uploaded, each up to its own
            size. IDMS works with Word (docx), Excel (xlsx) and image (png, jpg,
            jpeg) files; adding another type here does not make a screen accept it.
          </p>
          {canEdit && (
            <form className="settings-inline" onSubmit={addFileType}>
              <label>
                Extension
                <input
                  value={newExtension}
                  onChange={(event) => setNewExtension(event.target.value)}
                  placeholder="docx"
                  maxLength={10}
                  required
                />
              </label>
              <label>
                Max size (MB)
                <input
                  type="number"
                  min="0.1"
                  max="1024"
                  step="0.1"
                  value={newSize}
                  onChange={(event) => setNewSize(event.target.value)}
                  required
                />
              </label>
              <button className="admin-primary" disabled={busy}>
                Add file type
              </button>
            </form>
          )}
          {!files ? (
            <p className="admin-muted">Loading…</p>
          ) : files.length === 0 ? (
            <p className="admin-muted">No file type is allowed yet, so nothing can be uploaded.</p>
          ) : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">Type</th>
                  <th scope="col">Max size (MB)</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {files.map((row) => (
                  <tr key={row.extension}>
                    <td>
                      <strong>.{row.extension}</strong>
                    </td>
                    <td>
                      {canEdit ? (
                        <input
                          className="settings-number"
                          type="number"
                          min="0.1"
                          max="1024"
                          step="0.1"
                          aria-label={`Max size for .${row.extension} in MB`}
                          value={sizes[row.extension] ?? ""}
                          onChange={(event) =>
                            setSizes((current) => ({
                              ...current,
                              [row.extension]: event.target.value,
                            }))
                          }
                        />
                      ) : (
                        mb(row.max_size_bytes)
                      )}
                    </td>
                    <td className="admin-actions-cell">
                      <div className="admin-row-actions">
                        {canEdit &&
                          sizes[row.extension] !== String(mb(row.max_size_bytes)) && (
                            <button
                              type="button"
                              className="secondary"
                              disabled={busy}
                              onClick={() =>
                                void run(async () => {
                                  const saved = await saveFileTypeLimit(
                                    row.extension,
                                    Number(sizes[row.extension]),
                                  );
                                  setFiles((list) =>
                                    (list ?? []).map((item) =>
                                      item.extension === saved.extension ? saved : item,
                                    ),
                                  );
                                }, `.${row.extension} limit saved.`)
                              }
                            >
                              Save
                            </button>
                          )}
                        {canDelete && (
                          <button
                            type="button"
                            className="danger-link"
                            disabled={busy}
                            onClick={() => {
                              setError("");
                              setRemoving(row.extension);
                            }}
                          >
                            Remove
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

      {!loadFailed && tab === "stages" && (
        <section className="admin-card" aria-label="Stage limits">
          <p className="admin-muted">
            How many days a document may stay in each stage, and how many days
            before the end the person holding it is warned.
          </p>
          {!stagesLoaded ? (
            <p className="admin-muted">Loading…</p>
          ) : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">Stage</th>
                  <th scope="col">Allowed days</th>
                  <th scope="col">Warn days before</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {(Object.keys(stageLabels) as LimitedStage[]).map((stage) => {
                  const row = stages[stage];
                  const saved = savedStages[stage];
                  const changed =
                    row.allowed_days !== saved?.allowed_days ||
                    row.warn_days_before !== saved?.warn_days_before;
                  const set = (change: Partial<StageLimit>) =>
                    setStages((current) => ({
                      ...current,
                      [stage]: { ...current[stage], ...change },
                    }));
                  return (
                    <tr key={stage}>
                      <td>
                        <strong>{stageLabels[stage]}</strong>
                      </td>
                      <td>
                        <input
                          className="settings-number"
                          type="number"
                          min={1}
                          max={365}
                          disabled={!canEdit}
                          aria-label={`${stageLabels[stage]}: allowed days`}
                          value={row.allowed_days}
                          onChange={(event) => set({ allowed_days: Number(event.target.value) })}
                        />
                      </td>
                      <td>
                        <input
                          className="settings-number"
                          type="number"
                          min={0}
                          max={365}
                          disabled={!canEdit}
                          aria-label={`${stageLabels[stage]}: warn days before`}
                          value={row.warn_days_before}
                          onChange={(event) =>
                            set({ warn_days_before: Number(event.target.value) })
                          }
                        />
                      </td>
                      <td className="admin-actions-cell">
                        {canEdit && (
                          <button
                            type="button"
                            className={changed ? "admin-primary" : "secondary"}
                            disabled={busy || !changed}
                            onClick={() =>
                              void run(async () => {
                                await saveStageLimit(stage, {
                                  allowed_days: row.allowed_days,
                                  warn_days_before: row.warn_days_before,
                                });
                                setSavedStages((current) => ({ ...current, [stage]: row }));
                              }, `${stageLabels[stage]} limit saved.`)
                            }
                          >
                            Save
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      )}

      {removing && (
        <ConfirmDialog
          title={`Stop allowing .${removing} files?`}
          confirmLabel="Remove"
          busyLabel="Removing…"
          danger
          busy={busy}
          error={error}
          onCancel={() => {
            setError("");
            setRemoving(null);
          }}
          onConfirm={() =>
            void run(async () => {
              await removeFileType(removing);
              setFiles((list) => (list ?? []).filter((item) => item.extension !== removing));
              setRemoving(null);
            }, `.${removing} files can no longer be uploaded.`)
          }
        >
          <p>
            Nobody can upload a .{removing} file until you add the type again.
            Files already in IDMS stay.
          </p>
        </ConfirmDialog>
      )}

      {editingEvent && (
        <div className="delete-backdrop" role="presentation">
          <form
            className="delete-dialog admin-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="template-title"
            onSubmit={saveTemplate}
          >
            <h2 id="template-title">{eventLabels[editingEvent]}</h2>
            <div className="admin-form">
              <label htmlFor="template-subject">Subject</label>
              <input
                id="template-subject"
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
                maxLength={300}
                required
                autoFocus
              />
              <label htmlFor="template-body">Message</label>
              <textarea
                id="template-body"
                value={body}
                onChange={(event) => setBody(event.target.value)}
                rows={8}
                required
              />
              <p className="admin-field-hint">
                You can use {placeholders.join(" ")}. IDMS fills them in for each
                email.
              </p>
            </div>
            {error && (
              <p className="delete-error" role="alert">
                {error}
              </p>
            )}
            <div>
              <button
                className="secondary"
                type="button"
                disabled={busy}
                onClick={() => {
                  setError("");
                  setEditingEvent(null);
                }}
              >
                Cancel
              </button>
              <button className="admin-primary" disabled={busy}>
                {busy ? "Saving…" : "Save template"}
              </button>
            </div>
          </form>
        </div>
      )}
    </PageFrame>
  );
}
