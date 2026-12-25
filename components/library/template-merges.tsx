"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, errorText } from "../../lib/api/client";
import { waitForJob, type Job } from "../../lib/api/documents";
import {
  buildMerge,
  createMerge,
  deleteMerge,
  getMerge,
  listMerges,
  mergeFileUrl,
  mergeStatusLabels,
  saveChoices,
  viewMerge,
  type MergeChoice,
  type MergeDetail,
  type MergeSource,
  type TemplateMerge,
} from "../../lib/api/merges";
import { listTemplates, listVersions, type Template, type TemplateVersion } from "../../lib/api/templates";
import { useAuth } from "../../lib/auth/session";
import { ConfirmDialog, PageFrame } from "../admin/page-frame";
import { timeText } from "../documents/doc-ui";
import { OfficeViewer } from "../office/office-viewer";

const sourceText = (source: Pick<MergeSource, "source" | "template" | "version_label">) =>
  `${source.source} · ${source.template} · ${source.version_label}`;

function StatusPill({ status }: { status: TemplateMerge["status"] }) {
  return <span className={`admin-status tm-status tm-status-${status}`}>{mergeStatusLabels[status]}</span>;
}

/** Merge history and new merges (FRS 3.4). */
export function TemplateMerges() {
  const { mode, can } = useAuth();
  const [rows, setRows] = useState<TemplateMerge[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [creating, setCreating] = useState(false);
  const [toDelete, setToDelete] = useState<TemplateMerge | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    if (mode === "checking") return;
    listMerges()
      .then(setRows)
      .catch((failure) =>
        setError(
          failure instanceof ApiError && failure.status === 403
            ? "Your role cannot see template merges."
            : errorText(failure, "Template merges could not be loaded."),
        ),
      );
  }, [mode]);

  async function remove() {
    if (!toDelete) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteMerge(toDelete.id);
      setRows((list) => (list ?? []).filter((row) => row.id !== toDelete.id));
      setNotice(`${toDelete.name} was deleted.`);
      setToDelete(null);
    } catch (failure) {
      setDeleteError(errorText(failure, "The merge could not be deleted."));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <PageFrame
      back={{ href: "/dashboard", label: "Home" }}
      eyebrow="DOCUMENT SETUP"
      title="Template merge"
      lead="Merge template versions from several sources into one Word file. Where two sources have the same section, you pick one or keep both, and see the result before saving. Every merge is kept here."
      actions={
        can("templates", "create") && rows ? (
          <button type="button" className="admin-primary" onClick={() => setCreating(true)}>
            ＋ New merge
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
      {!rows && !error && <p className="admin-muted">Loading merges…</p>}
      {rows && (
        <section className="admin-card" aria-label="Merge history">
          {rows.length === 0 ? (
            <p className="admin-muted">No merges yet.</p>
          ) : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">Merge</th>
                  <th scope="col">Sources</th>
                  <th scope="col">Same sections</th>
                  <th scope="col">Status</th>
                  <th scope="col">Saved</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <a className="projects-name" href={`/admin/template-merges/${row.id}`}>
                        {row.name}
                      </a>
                      <small>
                        Started by {row.created_by ?? "someone"} · {timeText(row.created_at)}
                      </small>
                    </td>
                    <td>
                      <ol className="tm-source-list">
                        {[...row.sources]
                          .sort((a, b) => a.position - b.position)
                          .map((source) => (
                            <li key={source.template_version_id}>{sourceText(source)}</li>
                          ))}
                      </ol>
                    </td>
                    <td>
                      {row.conflict_count === 0
                        ? "None"
                        : row.open_conflicts > 0
                          ? `${row.conflict_count - row.open_conflicts} of ${row.conflict_count} decided`
                          : `${row.conflict_count} decided`}
                    </td>
                    <td>
                      <StatusPill status={row.status} />
                    </td>
                    <td>{row.saved_at ? timeText(row.saved_at) : "—"}</td>
                    <td className="admin-actions-cell">
                      <div className="admin-row-actions">
                        <a className="button secondary" href={`/admin/template-merges/${row.id}`}>
                          Open
                        </a>
                        {row.status === "saved" && (
                          <a className="button secondary" href={mergeFileUrl(row.id)}>
                            Download
                          </a>
                        )}
                        {can("templates", "delete") && (row.status === "draft" || row.status === "failed") && (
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

      {creating && <NewMerge onClose={() => setCreating(false)} />}

      {toDelete && (
        <ConfirmDialog
          title={`Delete ${toDelete.name}?`}
          confirmLabel="Delete merge"
          busyLabel="Deleting…"
          danger
          busy={deleting}
          error={deleteError}
          onCancel={() => setToDelete(null)}
          onConfirm={() => void remove()}
        >
          <p>This draft and its choices are deleted. Saved merges stay in the history.</p>
        </ConfirmDialog>
      )}
    </PageFrame>
  );
}

type Picked = { template: Template; versions: TemplateVersion[] | null; versionId: string };

/** Choose a name and two or more template versions, in merge order. */
function NewMerge({ onClose }: { onClose: () => void }) {
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<Picked[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    listTemplates({ active: true })
      .then((list) => setTemplates(list.filter((row) => row.latest_version)))
      .catch((failure) => setError(errorText(failure, "Templates could not be loaded.")));
  }, []);

  const toggle = (template: Template, on: boolean) => {
    if (!on) {
      setPicked((list) => list.filter((item) => item.template.id !== template.id));
      return;
    }
    setPicked((list) => [...list, { template, versions: null, versionId: template.latest_version!.id }]);
    listVersions(template.id)
      .then((versions) =>
        setPicked((list) => list.map((item) => (item.template.id === template.id ? { ...item, versions } : item))),
      )
      .catch(() => undefined);
  };
  const move = (index: number) =>
    setPicked((list) => {
      const next = [...list];
      [next[index - 1], next[index]] = [next[index], next[index - 1]];
      return next;
    });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (picked.length < 2) {
      setError("Choose at least two templates to merge.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const merge = await createMerge({
        name: name.trim(),
        template_version_ids: picked.map((item) => item.versionId),
      });
      window.location.assign(`/admin/template-merges/${merge.id}`);
    } catch (failure) {
      setError(errorText(failure, "The merge could not be started."));
      setBusy(false);
    }
  }

  return (
    <div className="delete-backdrop" role="presentation">
      <form
        className="delete-dialog admin-dialog tm-new"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tm-new-title"
        onSubmit={submit}
      >
        <h2 id="tm-new-title">New template merge</h2>
        <div className="admin-form">
          <label htmlFor="merge-name">Name</label>
          <input
            id="merge-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={200}
            required
            autoFocus
          />
        </div>
        <fieldset className="tm-pick">
          <legend>Templates to merge</legend>
          {!templates && !error && <p className="admin-muted">Loading templates…</p>}
          {templates?.length === 0 && <p className="admin-muted">No active template has a version yet.</p>}
          {templates?.map((template) => {
            const on = picked.some((item) => item.template.id === template.id);
            return (
              <label key={template.id} className="admin-check">
                <input type="checkbox" checked={on} onChange={(event) => toggle(template, event.target.checked)} />
                <span className="admin-role">{template.source}</span> {template.name}
              </label>
            );
          })}
        </fieldset>
        {picked.length > 0 && (
          <section className="tm-order" aria-label="Merge order">
            <strong>Merge order</strong>
            <p className="admin-field-hint">Sections of earlier templates come first in the merged file.</p>
            <ol aria-label="Merge order">
              {picked.map((item, index) => (
                <li key={item.template.id}>
                  <span>
                    <span className="admin-role">{item.template.source}</span> {item.template.name}
                  </span>
                  <select
                    aria-label={`Version of ${item.template.name}`}
                    value={item.versionId}
                    onChange={(event) =>
                      setPicked((list) =>
                        list.map((row) => (row.template.id === item.template.id ? { ...row, versionId: event.target.value } : row)),
                      )
                    }
                  >
                    {(item.versions ?? [item.template.latest_version!]).map((version) => (
                      <option key={version.id} value={version.id}>
                        {version.version_label}
                        {version.id === item.template.latest_version?.id ? " (latest)" : ""}
                      </option>
                    ))}
                  </select>
                  {index > 0 && (
                    <button
                      type="button"
                      className="secondary"
                      aria-label={`Move ${item.template.name} up`}
                      onClick={() => move(index)}
                    >
                      ↑
                    </button>
                  )}
                </li>
              ))}
            </ol>
          </section>
        )}
        {error && (
          <p className="delete-error" role="alert">
            {error}
          </p>
        )}
        <div>
          <button className="secondary" type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button className="admin-primary" disabled={busy}>
            {busy ? "Starting…" : "Start merge"}
          </button>
        </div>
      </form>
    </div>
  );
}

type Draft = Record<string, { choice: MergeChoice; chosen_section_id: string | null } | undefined>;

const draftFrom = (merge: MergeDetail): Draft =>
  Object.fromEntries(
    merge.conflicts.map((item) => [
      item.section_title,
      item.choice ? { choice: item.choice, chosen_section_id: item.chosen_section_id } : undefined,
    ]),
  );

/** One merge: decide the shared sections, preview the result, save it. */
export function MergeWorkspace({ mergeId }: { mergeId: string }) {
  const { mode, can } = useAuth();
  const [merge, setMerge] = useState<MergeDetail | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [savingChoices, setSavingChoices] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [viewing, setViewing] = useState(false);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);

  useEffect(() => {
    if (mode === "checking") return;
    getMerge(mergeId)
      .then((loaded) => {
        setMerge(loaded);
        setDraft(draftFrom(loaded));
      })
      .catch((failure) =>
        setError(
          failure instanceof ApiError && failure.status === 404
            ? "This merge was not found."
            : errorText(failure, "The merge could not be loaded."),
        ),
      );
  }, [mergeId, mode]);

  const editable = Boolean(merge && can("templates", "edit") && (merge.status === "draft" || merge.status === "failed"));
  const changed = useMemo(() => {
    if (!merge) return false;
    const saved = draftFrom(merge);
    return merge.conflicts.some((item) => {
      const a = saved[item.section_title];
      const b = draft[item.section_title];
      return a?.choice !== b?.choice || (a?.chosen_section_id ?? null) !== (b?.chosen_section_id ?? null);
    });
  }, [merge, draft]);
  const undecided = merge ? merge.conflicts.filter((item) => !draft[item.section_title]).length : 0;
  const building = job ? job.status === "queued" || job.status === "running" : merge?.status === "building";

  async function storeChoices() {
    if (!merge) return;
    setSavingChoices(true);
    setError("");
    setNotice("");
    try {
      const body = merge.conflicts.flatMap((item) => {
        const value = draft[item.section_title];
        return value ? [{ section_title: item.section_title, ...value }] : [];
      });
      const saved = await saveChoices(merge.id, body);
      setMerge(saved);
      setDraft(draftFrom(saved));
      setNotice("Your choices were saved. The preview shows the result.");
    } catch (failure) {
      setError(errorText(failure, "The choices could not be saved."));
    } finally {
      setSavingChoices(false);
    }
  }

  async function save() {
    if (!merge) return;
    setError("");
    setNotice("");
    stop.current?.abort();
    stop.current = new AbortController();
    try {
      const queued = await buildMerge(merge.id);
      setJob(queued);
      const finished = await waitForJob(queued, setJob, stop.current.signal);
      if (stop.current.signal.aborted) return;
      const fresh = await getMerge(merge.id);
      setMerge(fresh);
      setDraft(draftFrom(fresh));
      if (finished.status === "succeeded") setNotice(`${fresh.name} was saved.`);
      else
        setError(
          finished.error
            ? `The merge could not be saved: ${finished.error}`
            : "The merge could not be saved. Try again or ask an Admin.",
        );
    } catch (failure) {
      setJob(null);
      setError(errorText(failure, "The merge could not be started."));
    }
  }

  return (
    <PageFrame
      back={{ href: "/admin/template-merges", label: "Template merges" }}
      eyebrow="TEMPLATE MERGE"
      title={merge?.name ?? "Template merge"}
      lead={
        merge ? (
          <>
            <StatusPill status={merge.status} />{" "}
            {merge.saved_at ? `Saved ${timeText(merge.saved_at)}` : `Started ${timeText(merge.created_at)}`}
            {merge.created_by ? ` by ${merge.created_by}` : ""}
          </>
        ) : undefined
      }
      actions={
        merge?.status === "saved" ? (
          <div className="admin-row-actions">
            <button type="button" className="secondary" onClick={() => setViewing(true)}>
              View merged file
            </button>
            <a className="button admin-primary" href={mergeFileUrl(merge.id)}>
              Download
            </a>
          </div>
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
      {merge?.status === "failed" && merge.error && !job && (
        <p className="admin-notice admin-notice-error">The last save failed: {merge.error}</p>
      )}
      {!merge && !error && <p className="admin-muted">Loading merge…</p>}
      {merge && (
        <div className="tm-grid">
          <div className="tm-main">
            <section className="admin-card" aria-label="Sources">
              <h2>Sources, in merge order</h2>
              <ol className="tm-source-list">
                {[...merge.sources]
                  .sort((a, b) => a.position - b.position)
                  .map((source) => (
                    <li key={source.template_version_id}>
                      <a href={`/admin/templates/${source.template_id}`}>{sourceText(source)}</a>
                    </li>
                  ))}
              </ol>
            </section>

            <section className="admin-card" aria-label="Same sections">
              <h2>Same section in more than one source</h2>
              {merge.conflicts.length === 0 ? (
                <p className="admin-muted">No section appears in more than one source. Every section is kept.</p>
              ) : (
                <>
                  <p className="admin-muted">
                    {editable
                      ? "For each section, keep one source's version or keep both."
                      : "The choices made for this merge."}
                  </p>
                  <div className="tm-conflicts">
                    {merge.conflicts.map((item) => {
                      const value = draft[item.section_title];
                      const group = `conflict-${item.section_title}`;
                      return (
                        <fieldset key={item.section_title} className="tm-conflict">
                          <legend>{item.section_title}</legend>
                          {item.options.map((option) => (
                            <label key={option.section_id} className="admin-check">
                              <input
                                type="radio"
                                name={group}
                                disabled={!editable}
                                checked={value?.choice === "pick" && value.chosen_section_id === option.section_id}
                                onChange={() =>
                                  setDraft({
                                    ...draft,
                                    [item.section_title]: { choice: "pick", chosen_section_id: option.section_id },
                                  })
                                }
                              />
                              Keep {option.source} · {option.version_label}
                              {option.number ? ` (section ${option.number})` : ""}
                            </label>
                          ))}
                          <label className="admin-check">
                            <input
                              type="radio"
                              name={group}
                              disabled={!editable}
                              checked={value?.choice === "both"}
                              onChange={() =>
                                setDraft({ ...draft, [item.section_title]: { choice: "both", chosen_section_id: null } })
                              }
                            />
                            Keep both
                          </label>
                          {item.decided_by && !changed && (
                            <small className="admin-muted">
                              Decided by {item.decided_by}
                              {item.decided_at ? ` · ${timeText(item.decided_at)}` : ""}
                            </small>
                          )}
                        </fieldset>
                      );
                    })}
                  </div>
                </>
              )}
              {editable && (
                <div className="tm-actions">
                  {merge.conflicts.length > 0 && (
                    <button
                      type="button"
                      className="secondary"
                      disabled={!changed || savingChoices || building}
                      onClick={() => void storeChoices()}
                    >
                      {savingChoices ? "Saving…" : "Save choices"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="admin-primary"
                    disabled={undecided > 0 || changed || building}
                    onClick={() => void save()}
                  >
                    {building ? (job?.stuck ? "Still working…" : "Merging…") : "Save merge"}
                  </button>
                  <small className="admin-muted" role="status">
                    {building
                      ? "Merging runs in the background and can take a minute. You can leave this page."
                      : undecided > 0
                        ? `Choose for ${undecided} more ${undecided === 1 ? "section" : "sections"} first.`
                        : changed
                          ? "Save your choices to update the preview first."
                          : "Check the preview, then save the merge."}
                  </small>
                </div>
              )}
            </section>
          </div>

          <section className="admin-card tm-preview" aria-label="Preview">
            <h2>Preview</h2>
            <p className="admin-muted">
              {merge.sections.length} sections{changed ? " (before your unsaved choices)" : ""}.
            </p>
            <ol className="tpl-tree" aria-label="Merged sections">
              {merge.sections.map((section) => (
                <li key={section.key} style={{ paddingLeft: `${Math.max(0, section.level - 1) * 22 + 10}px` }}>
                  <span className="tpl-title">
                    {section.number && <b>{section.number}</b>}
                    {section.title}
                    {section.kept_both && <em className="tpl-used">Kept both</em>}
                  </span>
                  <span className="admin-role">
                    {section.source} · {section.version_label}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
      {viewing && merge && (
        <OfficeViewer title={merge.name} load={() => viewMerge(merge.id)} onClose={() => setViewing(false)} />
      )}
    </PageFrame>
  );
}
