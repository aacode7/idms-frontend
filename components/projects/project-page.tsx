"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { ApiError, errorText } from "../../lib/api/client";
import {
  addReplacement,
  archiveProject,
  closedReason,
  coverSheetLabels,
  getProject,
  listReplacements,
  removeReplacement,
  statusHistory,
  statusLabels,
  unarchiveProject,
  type Project,
  type SectionReplacement,
  type StatusChange,
} from "../../lib/api/projects";
import { useAuth } from "../../lib/auth/session";
import { ConfirmDialog, PageFrame } from "../admin/page-frame";
import { ProjectDocuments } from "../documents/project-documents";
import { CloneDialog, StatusDialog } from "./project-dialogs";
import { ProjectForm } from "./project-form";
import { ProjectNotices } from "./project-notices";
import { dateText } from "../../lib/dates";
import { StatusPill } from "./projects-list";

const yesNo = (value: boolean) => (value ? "On" : "Off");

/** One project: its details, status history and section replacements. */
export function ProjectPage({ projectId }: { projectId: string }) {
  const { mode, can } = useAuth();
  const [project, setProject] = useState<Project | null>(null);
  const [history, setHistory] = useState<StatusChange[]>([]);
  const [replacements, setReplacements] = useState<SectionReplacement[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dialog, setDialog] = useState<"edit" | "status" | "clone" | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<SectionReplacement | null>(null);

  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const canEdit = can("projects", "edit", projectId);
  // On hold, completed and archived projects can only be viewed and exported;
  // status, archive and delete still work.
  const canChange = canEdit && !closedReason(project);

  useEffect(() => {
    if (mode === "checking") return;
    Promise.all([
      getProject(projectId),
      statusHistory(projectId).catch(() => [] as StatusChange[]),
      listReplacements(projectId).catch(() => [] as SectionReplacement[]),
    ])
      .then(([loaded, changes, rows]) => {
        setProject(loaded);
        setHistory(changes);
        setReplacements(rows);
      })
      .catch((failure) =>
        setError(
          failure instanceof ApiError && failure.status === 404
            ? "This project was not found, or you are not on its team."
            : errorText(failure, "The project could not be loaded."),
        ),
      );
  }, [mode, projectId]);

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

  const uploadReplacement = (event: FormEvent) => {
    event.preventDefault();
    if (!file || !title.trim()) return;
    void run(async () => {
      const saved = await addReplacement(projectId, file, title.trim());
      setReplacements((rows) =>
        [...rows.filter((row) => row.id !== saved.id), saved].sort((a, b) =>
          a.section_title.localeCompare(b.section_title),
        ),
      );
      setTitle("");
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
    }, `Sections titled “${title.trim()}” use your file in the preview and exports.`);
  };

  const details: [string, string | null][] = project
    ? [
        ["Project number", project.project_number],
        ["PO number", project.po_number],
        ["Customer", project.customer_name],
        ["Customer type", project.customer_type],
        ["End user", project.end_user_name],
        ["End user location", project.end_user_location],
        ["Yokogawa affiliate", project.affiliate],
        ["Affiliate location", project.affiliate_location],
        ["Revision pattern", project.revision_pattern],
        ["Created", dateText(project.created_at)],
      ]
    : [];

  return (
    <PageFrame
      back={{ href: "/dashboard", label: "Projects" }}
      wide
      eyebrow="PROJECT"
      title={project?.name ?? "Project"}
      lead={
        project && (
          <span className="project-head-meta">
            <StatusPill project={project} />
            <span>{project.project_number}</span>
            <span>·</span>
            <span>
              {project.member_count} {project.member_count === 1 ? "member" : "members"}
            </span>
          </span>
        )
      }
      actions={
        project && (
          <>
            <a className="button secondary" href={`/projects/${project.id}/team`}>
              Team
            </a>
            {canEdit && !project.archived_at && (
              <button type="button" className="secondary" onClick={() => setDialog("status")}>
                Change status
              </button>
            )}
            {can("projects", "create") && (
              <button type="button" className="secondary" onClick={() => setDialog("clone")}>
                Clone
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    setProject(
                      project.archived_at
                        ? await unarchiveProject(project.id)
                        : await archiveProject(project.id),
                    );
                  }, project.archived_at ? "The project was unarchived." : "The project was archived.")
                }
              >
                {project.archived_at ? "Unarchive" : "Archive"}
              </button>
            )}
            {canChange && (
              <button type="button" className="admin-primary" onClick={() => setDialog("edit")}>
                Edit project
              </button>
            )}
          </>
        )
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
      {!project && !error && <p className="admin-muted">Loading project…</p>}
      {project?.archived_at && (
        <p className="admin-notice project-archived-banner">
          Archived on {dateText(project.archived_at)}. It is hidden from the
          project list and can only be viewed and exported until it is
          unarchived. Unarchive it before changing its status.
        </p>
      )}
      <ProjectNotices project={project} warnings={!closedReason(project)} />

      {project && (
        <div className="project-grid">
          <section className="admin-card" aria-labelledby="details-title">
            <h2 id="details-title">Details</h2>
            <dl className="project-details">
              {details.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value || "—"}</dd>
                </div>
              ))}
              {project.remarks && (
                <div className="project-wide">
                  <dt>Remarks</dt>
                  <dd>{project.remarks}</dd>
                </div>
              )}
            </dl>
          </section>

          <div>
            <section className="admin-card" aria-labelledby="output-title">
              <h2 id="output-title">Output</h2>
              <dl className="project-details">
                <div className="project-wide">
                  <dt>Cover sheet</dt>
                  <dd>{coverSheetLabels[project.cover_sheet_mode]}</dd>
                </div>
                <div>
                  <dt>Section replacement</dt>
                  <dd>{yesNo(project.section_replacement)}</dd>
                </div>
                <div>
                  <dt>Placeholders</dt>
                  <dd>{yesNo(project.placeholder_replacement)}</dd>
                </div>
              </dl>
            </section>

            <section className="admin-card" aria-labelledby="history-title">
              <h2 id="history-title">Status history</h2>
              {history.length === 0 ? (
                <p className="admin-muted">
                  {statusLabels[project.status]} since it was created.
                </p>
              ) : (
                <ol className="project-history">
                  {history.map((change) => (
                    <li key={change.changed_at}>
                      <strong>
                        {statusLabels[change.from_status]} → {statusLabels[change.to_status]}
                      </strong>
                      <span> — {change.reason}</span>
                      <small>
                        {change.changed_by ?? "Someone"}, {dateText(change.changed_at)}
                      </small>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>

          <ProjectDocuments project={project} />

          <section className="admin-card project-wide" aria-labelledby="replacements-title">
            <h2 id="replacements-title">Section replacements</h2>
            <p className="admin-muted">
              {project.section_replacement
                ? "In the preview and the exported Word or PDF file, a section with this title is swapped for your Word file. The heading number does not matter. The document itself is not changed."
                : "Section replacement is off for this project, so these files are not used until it is switched on."}
            </p>
            {canChange && (
              <form className="settings-inline" onSubmit={uploadReplacement}>
                <label>
                  Section title
                  <input
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    placeholder="e.g. Scope of Supply"
                    maxLength={300}
                    required
                  />
                </label>
                <label>
                  Word file (.docx)
                  <input
                    ref={fileInput}
                    type="file"
                    accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                    required
                  />
                </label>
                <button className="admin-primary" disabled={busy || !file}>
                  Upload replacement
                </button>
              </form>
            )}
            {replacements.length === 0 ? (
              <p className="admin-muted">No section replacements yet.</p>
            ) : (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th scope="col">Section title</th>
                    <th scope="col">Applies to</th>
                    <th scope="col">Found in</th>
                    <th scope="col">Updated</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {replacements.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <strong>{row.section_title}</strong>
                      </td>
                      <td>{row.document_id ? "One document" : "Every document"}</td>
                      <td>
                        {row.used_in ? (
                          `${row.used_in} ${row.used_in === 1 ? "document" : "documents"}`
                        ) : (
                          <span className="repl-unused">No document has this section</span>
                        )}
                      </td>
                      <td>{dateText(row.updated_at)}</td>
                      <td className="admin-actions-cell">
                        <div className="admin-row-actions">
                          <a className="button secondary" href={row.url}>
                            Download
                          </a>
                          {canChange && (
                            <button
                              type="button"
                              className="danger-link"
                              disabled={busy}
                              onClick={() => setRemoving(row)}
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
        </div>
      )}

      {project && removing && (
        <ConfirmDialog
          title="Remove this section replacement?"
          confirmLabel="Remove"
          busyLabel="Removing…"
          danger
          busy={busy}
          onCancel={() => setRemoving(null)}
          onConfirm={() =>
            void run(async () => {
              await removeReplacement(project.id, removing.id);
              setReplacements((rows) => rows.filter((item) => item.id !== removing.id));
            }, `The replacement for “${removing.section_title}” was removed.`).finally(() => setRemoving(null))
          }
        >
          <p>
            The uploaded Word file for “{removing.section_title}” is deleted.
            Documents use their own section again.
          </p>
        </ConfirmDialog>
      )}
      {project && dialog === "edit" && (
        <ProjectForm
          project={project}
          onCancel={() => setDialog(null)}
          onSaved={(saved) => {
            setProject(saved);
            setDialog(null);
            setNotice("The project was saved.");
          }}
        />
      )}
      {project && dialog === "status" && (
        <StatusDialog
          project={project}
          onCancel={() => setDialog(null)}
          onSaved={(saved) => {
            setProject(saved);
            setDialog(null);
            setNotice(`The project is now ${statusLabels[saved.status].toLowerCase()}.`);
            statusHistory(saved.id).then(setHistory).catch(() => undefined);
          }}
        />
      )}
      {project && dialog === "clone" && (
        <CloneDialog
          project={project}
          onCancel={() => setDialog(null)}
          onSaved={(saved) => window.location.assign(`/projects/${saved.id}`)}
        />
      )}
    </PageFrame>
  );
}
