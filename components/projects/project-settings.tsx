"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { ApiError, listEntries, send } from "../../lib/auth/api";
import {
  archiveProject,
  changeProjectStatus,
  projectStatusHistory,
  restoreProject,
  updateProject,
} from "../../lib/api/project-settings";
import { getProjectCoverSheet } from "../../lib/api/cover-sheets";
import { useAuth } from "../../lib/auth/session";
import { formatDateTime } from "../../lib/dates";
import type { ListEntry } from "../../types/auth";
import {
  projectCan,
  projectStatusLabels,
  type Project,
  type ProjectCoverSheet,
  type ProjectDetails,
  type ProjectStatus,
  type ProjectStatusChange,
} from "../../types/contracts";
import { ConfirmDialog, errorText, PageFrame } from "../admin/page-frame";
import { CloneProjectDialog } from "./clone-project-dialog";

type Form = ProjectDetails & { name: string };

const TEXT: { key: keyof Form; label: string; max: number }[] = [
  { key: "name", label: "Project name", max: 160 },
  { key: "project_number", label: "Project number", max: 100 },
  { key: "customer_name", label: "Customer name", max: 200 },
  { key: "po_number", label: "PO number", max: 100 },
  { key: "end_user_name", label: "End user name", max: 200 },
  { key: "end_user_location", label: "End user location", max: 200 },
  { key: "affiliate_name", label: "Yokogawa affiliate name", max: 200 },
  { key: "affiliate_location", label: "Yokogawa affiliate location", max: 200 },
];

function formOf(project: Project): Form {
  return {
    name: project.name,
    description: project.description ?? null,
    project_number: project.project_number ?? null,
    customer_name: project.customer_name ?? null,
    customer_type_id: project.customer_type_id ?? null,
    revision_pattern_id: project.revision_pattern_id ?? null,
    end_user_name: project.end_user_name ?? null,
    end_user_location: project.end_user_location ?? null,
    affiliate_name: project.affiliate_name ?? null,
    affiliate_location: project.affiliate_location ?? null,
    po_number: project.po_number ?? null,
    remarks: project.remarks ?? null,
    cover_sheet: project.cover_sheet ?? "generic",
    section_replacement: project.section_replacement ?? true,
    placeholder_replacement: project.placeholder_replacement ?? true,
  };
}

/** Active entries, plus the one the project already has (even if deactivated since). */
function listChoices(entries: ListEntry[], current: string | null) {
  return entries.filter((entry) => entry.is_active || entry.id === current);
}

/** FRS 3.5: a project's details, options and status, plus clone and archive. */
export function ProjectSettings() {
  const { projectId } = useParams<{ projectId: string }>();
  const { mode, can } = useAuth();
  const [project, setProject] = useState<Project | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [history, setHistory] = useState<ProjectStatusChange[]>([]);
  const [customerTypes, setCustomerTypes] = useState<ListEntry[]>([]);
  const [patterns, setPatterns] = useState<ListEntry[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [newStatus, setNewStatus] = useState<ProjectStatus | "">("");
  const [reason, setReason] = useState("");
  const [archiving, setArchiving] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const [cloning, setCloning] = useState(false);
  const [coverInfo, setCoverInfo] = useState<ProjectCoverSheet | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      send<Project>(`/projects/${projectId}`),
      projectStatusHistory(projectId).catch(() => []),
      listEntries("customer-types").catch(() => []),
      listEntries("revision-patterns").catch(() => []),
      getProjectCoverSheet(projectId).catch(() => null),
    ])
      .then(([loaded, changes, types, revisionPatterns, cover]) => {
        if (cancelled) return;
        setCoverInfo(cover);
        setProject(loaded);
        setForm(formOf(loaded));
        setHistory(changes);
        setCustomerTypes(types);
        setPatterns(revisionPatterns);
        setState("ready");
      })
      .catch((failure) => {
        if (cancelled) return;
        setState("error");
        setError(
          failure instanceof ApiError && failure.status === 404
            ? "This project was not found."
            : errorText(failure, "The project could not be loaded."),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const editable = mode !== "enabled" || projectCan(project, "project.edit");
  const original = useMemo(() => (project ? formOf(project) : null), [project]);
  const changes = useMemo(() => {
    if (!form || !original) return {};
    return Object.fromEntries(
      (Object.keys(form) as (keyof Form)[])
        .filter((key) => form[key] !== original[key])
        .map((key) => [key, typeof form[key] === "string" ? (form[key] as string).trim() || null : form[key]]),
    ) as Partial<Form>;
  }, [form, original]);
  const dirty = Object.keys(changes).length > 0;

  function loaded(next: Project, message: string) {
    setProject(next);
    setForm(formOf(next));
    setNotice(message);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dirty) return;
    if (changes.name === null) {
      setError("Enter a project name.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      loaded(await updateProject(projectId, changes as Partial<Form>), "Project details saved.");
    } catch (failure) {
      setError(errorText(failure, "The project could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newStatus || !reason.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const next = await changeProjectStatus(projectId, newStatus, reason.trim());
      loaded(next, `The project is now ${projectStatusLabels[newStatus]}.`);
      setHistory(await projectStatusHistory(projectId).catch(() => history));
      setNewStatus("");
      setReason("");
    } catch (failure) {
      setError(errorText(failure, "The status could not be changed."));
    } finally {
      setBusy(false);
    }
  }

  async function setArchived(archived: boolean) {
    setBusy(true);
    setError("");
    setNotice("");
    setDialogError("");
    try {
      const next = await (archived ? archiveProject(projectId) : restoreProject(projectId));
      setArchiving(false);
      loaded(next, archived ? "The project was archived. It is now read-only." : "The project was restored.");
    } catch (failure) {
      const text = errorText(failure, "The project could not be changed.");
      if (archived) setDialogError(text);
      else setError(text);
    } finally {
      setBusy(false);
    }
  }

  const status = project?.status ?? "active";
  const set = <K extends keyof Form>(key: K, value: Form[K]) => form && setForm({ ...form, [key]: value });

  return (
    <PageFrame
      back={{ href: `/projects/${projectId}`, label: "Back to project" }}
      eyebrow="PROJECT DETAILS"
      title={project ? project.name : "Project details"}
      lead={
        project ? (
          <span className="project-settings-lead">
            <span className={`project-status project-status-${status}`}>{projectStatusLabels[status]}</span>
            {project.archived_at && <span className="project-status project-status-archived">Archived</span>}
            {project.read_only_reason && <span>{project.read_only_reason}</span>}
          </span>
        ) : undefined
      }
      actions={
        project ? (
          <a className="secondary project-settings-team" href={`/projects/${projectId}/team`}>
            Team and defaults
          </a>
        ) : undefined
      }
    >
      {state === "loading" && <p className="admin-muted">Loading project…</p>}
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

      {state === "ready" && project && form && (
        <div className="project-settings">
          <form className="project-settings-main" onSubmit={save} aria-label="Project details and options">
            <section className="admin-card" aria-labelledby="details-title">
              <h2 id="details-title">Details</h2>
              <fieldset className="project-fields" disabled={!editable || busy}>
                {TEXT.map((field) => (
                  <div key={field.key} className={field.key === "name" ? "project-field-wide" : undefined}>
                    <label htmlFor={`project-${field.key}`}>{field.label}</label>
                    <input
                      id={`project-${field.key}`}
                      value={(form[field.key] as string | null) ?? ""}
                      maxLength={field.max}
                      required={field.key === "name"}
                      onChange={(event) => set(field.key, event.target.value as never)}
                    />
                  </div>
                ))}
                <div>
                  <label htmlFor="project-customer-type">Customer type</label>
                  <select
                    id="project-customer-type"
                    value={form.customer_type_id ?? ""}
                    onChange={(event) => set("customer_type_id", event.target.value || null)}
                  >
                    <option value="">Not set</option>
                    {listChoices(customerTypes, original?.customer_type_id ?? null).map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.name}
                        {entry.is_active ? "" : " (deactivated)"}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="project-revision-pattern">Revision pattern</label>
                  <select
                    id="project-revision-pattern"
                    value={form.revision_pattern_id ?? ""}
                    onChange={(event) => set("revision_pattern_id", event.target.value || null)}
                  >
                    <option value="">Not set</option>
                    {listChoices(patterns, original?.revision_pattern_id ?? null).map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.name}
                        {entry.is_active ? "" : " (deactivated)"}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="project-field-wide">
                  <label htmlFor="project-description">Description</label>
                  <input
                    id="project-description"
                    value={form.description ?? ""}
                    maxLength={1000}
                    onChange={(event) => set("description", event.target.value)}
                  />
                </div>
                <div className="project-field-wide">
                  <label htmlFor="project-remarks">Remarks</label>
                  <textarea
                    id="project-remarks"
                    rows={3}
                    value={form.remarks ?? ""}
                    maxLength={2000}
                    onChange={(event) => set("remarks", event.target.value)}
                  />
                </div>
              </fieldset>
              {customerTypes.length + patterns.length === 0 && editable && (
                <p className="admin-field-hint project-hint">
                  Customer types and revision patterns are added by an Admin on the Lists page.
                </p>
              )}
            </section>

            <section className="admin-card" aria-labelledby="options-title">
              <h2 id="options-title">Options</h2>
              <fieldset className="project-options" disabled={!editable || busy}>
                <legend>Cover sheet</legend>
                <label className="project-choice">
                  <input
                    type="radio"
                    name="cover-sheet"
                    checked={form.cover_sheet === "generic"}
                    onChange={() => set("cover_sheet", "generic")}
                  />
                  Use a cover sheet
                </label>
                <label className="project-choice">
                  <input
                    type="radio"
                    name="cover-sheet"
                    checked={form.cover_sheet === "skip"}
                    onChange={() => set("cover_sheet", "skip")}
                  />
                  Skip the cover sheet
                </label>
                <p className="admin-muted">
                  {coverSheetNote(form.cover_sheet, coverInfo)} It is added only to downloads and PDFs “with cover
                  sheet”; the document itself is not changed.
                </p>
              </fieldset>
              <fieldset className="project-options" disabled={!editable || busy}>
                <legend>Replacement</legend>
                <label className="project-choice">
                  <input
                    type="checkbox"
                    checked={form.section_replacement}
                    onChange={(event) => set("section_replacement", event.target.checked)}
                  />
                  <span>
                    Section replacement
                    <small>Merging sections from other files into the master document.</small>
                  </span>
                </label>
                <label className="project-choice">
                  <input
                    type="checkbox"
                    checked={form.placeholder_replacement}
                    onChange={(event) => set("placeholder_replacement", event.target.checked)}
                  />
                  <span>
                    Placeholder replacement
                    <small>Filling the &lt;…&gt; fields in the editor. When off, they are shown locked.</small>
                  </span>
                </label>
                <p className="admin-muted">A document can override these on its own page.</p>
              </fieldset>
            </section>

            {editable && (
              <div className="project-settings-save">
                {dirty && (
                  <button type="button" className="secondary" disabled={busy} onClick={() => setForm(original)}>
                    Undo changes
                  </button>
                )}
                <button className="admin-primary" disabled={!dirty || busy}>
                  {busy ? "Saving…" : "Save changes"}
                </button>
              </div>
            )}
          </form>

          <aside className="project-settings-side">
            <section className="admin-card" aria-labelledby="status-title">
              <h2 id="status-title">Status</h2>
              <p className="project-status-now">
                <span className={`project-status project-status-${status}`}>{projectStatusLabels[status]}</span>
              </p>
              <p className="admin-muted">On Hold and Completed projects are read-only until set back to Active.</p>
              {editable && !project.archived_at && (
                <form className="admin-form" onSubmit={changeStatus}>
                  <label htmlFor="new-status">Change to</label>
                  <select
                    id="new-status"
                    value={newStatus}
                    disabled={busy}
                    onChange={(event) => setNewStatus(event.target.value as ProjectStatus | "")}
                  >
                    <option value="">Choose a status</option>
                    {(Object.keys(projectStatusLabels) as ProjectStatus[])
                      .filter((value) => value !== status)
                      .map((value) => (
                        <option key={value} value={value}>
                          {projectStatusLabels[value]}
                        </option>
                      ))}
                  </select>
                  <label htmlFor="status-reason">Reason</label>
                  <textarea
                    id="status-reason"
                    rows={3}
                    maxLength={1000}
                    required
                    value={reason}
                    disabled={busy}
                    onChange={(event) => setReason(event.target.value)}
                  />
                  <button className="admin-primary" disabled={busy || !newStatus || !reason.trim()}>
                    Change status
                  </button>
                </form>
              )}
              <h3 className="project-history-title">History</h3>
              {history.length === 0 ? (
                <p className="admin-muted">No status changes yet.</p>
              ) : (
                <ol className="project-history">
                  {history.map((change) => (
                    <li key={change.id}>
                      <strong>
                        {projectStatusLabels[change.from_status]} → {projectStatusLabels[change.to_status]}
                      </strong>
                      <small>
                        {change.actor_name} · {formatDateTime(change.occurred_at)}
                      </small>
                      <p>{change.reason}</p>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            {(can("projects.create") || can("users.manage")) && (
              <section className="admin-card" aria-labelledby="copy-title">
                <h2 id="copy-title">Clone and archive</h2>
                {can("projects.create") && (
                  <p>
                    <button type="button" className="secondary" disabled={busy} onClick={() => setCloning(true)}>
                      Clone project
                    </button>
                    <small className="admin-muted"> Same details, options, team and defaults; no documents.</small>
                  </p>
                )}
                {can("users.manage") &&
                  (project.archived_at ? (
                    <p>
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy}
                        onClick={() => void setArchived(false)}
                      >
                        Restore project
                      </button>
                    </p>
                  ) : (
                    <p>
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy}
                        onClick={() => {
                          setDialogError("");
                          setArchiving(true);
                        }}
                      >
                        Archive project
                      </button>
                      <small className="admin-muted"> Read-only and hidden from the list; can be restored.</small>
                    </p>
                  ))}
              </section>
            )}
          </aside>
        </div>
      )}

      {archiving && project && (
        <ConfirmDialog
          title={`Archive “${project.name}”?`}
          confirmLabel="Archive project"
          busyLabel="Archiving…"
          busy={busy}
          error={dialogError}
          onCancel={() => setArchiving(false)}
          onConfirm={() => void setArchived(true)}
        >
          <p>
            The project becomes read-only and moves to Archived. Its members can still open and download its
            documents. You can restore it at any time.
          </p>
        </ConfirmDialog>
      )}
      {cloning && project && (
        <CloneProjectDialog
          project={project}
          onCancel={() => setCloning(false)}
          onCloned={(clone) => window.location.assign(`/projects/${clone.id}/settings`)}
        />
      )}
    </PageFrame>
  );
}

/** Which cover sheet "with cover sheet" exports use (FRS 3.4); the Admin uploads them. */
function coverSheetNote(option: string, info: ProjectCoverSheet | null): string {
  if (option === "skip") return "Exports of this project have no cover sheet.";
  if (!info) return "The project's own cover sheet, otherwise the generic one.";
  if (info.own) return `This project's own cover sheet: ${info.own.filename}.`;
  if (info.generic) return `The generic cover sheet: ${info.generic.filename}.`;
  return "No cover sheet has been uploaded yet (Admin → Cover sheets).";
}
