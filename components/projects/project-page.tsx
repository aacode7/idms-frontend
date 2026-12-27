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
import { RowMenu } from "../row-menu";
import { CloneDialog, StatusDialog } from "./project-dialogs";
import { ProjectForm } from "./project-form";
import { ProjectNotices } from "./project-notices";
import { dateText, timeText } from "../../lib/dates";
import { StatusPill } from "./projects-list";

const yesNo = (value: boolean) => (value ? "On" : "Off");

const tabs = [
  { key: "documents", label: "Documents" },
  { key: "details", label: "Details" },
  { key: "replacements", label: "Section replacements" },
] as const;
type Tab = (typeof tabs)[number]["key"];

/** One project: its documents, its details and its section replacements (FRS 3.5, 3.6). */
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

  const [tab, setTab] = useState<Tab>("documents");
  // Links can open a tab: /projects/{id}?tab=details
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get("tab");
    if (tabs.some((item) => item.key === asked)) setTab(asked as Tab);
  }, []);
  const openTab = (next: Tab) => {
    setTab(next);
    window.history.replaceState(window.history.state, "", next === "documents" ? window.location.pathname : `?tab=${next}`);
  };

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
          failure instanceof ApiError && (failure.status === 404 || failure.status === 403)
            ? "This project was not found, or you are not on its team. Its Project Manager can add you."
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

  const details: { title: string; rows: [string, string | null][] }[] = project
    ? [
        {
          title: "Project",
          rows: [
            ["Project number", project.project_number],
            ["PO number", project.po_number],
            ["Revision pattern", project.revision_pattern],
            ["Created", dateText(project.created_at)],
            ["Remarks", project.remarks],
          ],
        },
        {
          title: "Customer",
          rows: [
            ["Customer", project.customer_name],
            ["Customer type", project.customer_type],
            ["End user", project.end_user_name],
            ["End user location", project.end_user_location],
          ],
        },
        {
          title: "Yokogawa",
          rows: [
            ["Affiliate", project.affiliate],
            ["Affiliate location", project.affiliate_location],
          ],
        },
        {
          title: "Finished documents",
          rows: [
            ["Cover sheet", coverSheetLabels[project.cover_sheet_mode]],
            ["Section replacements", yesNo(project.section_replacement)],
            ["Fill in values", yesNo(project.placeholder_replacement)],
          ],
        },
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
            {project.customer_name && <span>{project.customer_name}</span>}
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
            {canChange && (
              <button type="button" className="secondary" onClick={() => setDialog("edit")}>
                Edit project
              </button>
            )}
            {(canEdit || can("projects", "create")) && (
              <RowMenu label="More for this project">
                {canEdit && !project.archived_at && (
                  <button type="button" onClick={() => setDialog("status")}>
                    Change status
                  </button>
                )}
                {can("projects", "create") && (
                  <button type="button" onClick={() => setDialog("clone")}>
                    Clone
                  </button>
                )}
                {canEdit && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        setProject(project.archived_at ? await unarchiveProject(project.id) : await archiveProject(project.id));
                      }, project.archived_at ? "The project was unarchived." : "The project was archived.")
                    }
                  >
                    {project.archived_at ? "Unarchive" : "Archive"}
                  </button>
                )}
              </RowMenu>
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
        <section className="admin-card doc-tabs-card">
          <div className="rep-tabs" role="tablist" aria-label="Project">
            {tabs.map((item) => (
              <button key={item.key} type="button" role="tab" aria-selected={item.key === tab} onClick={() => openTab(item.key)}>
                {item.label}
                {item.key === "replacements" && replacements.length > 0 && ` ${replacements.length}`}
              </button>
            ))}
          </div>
          <div role="tabpanel" aria-label={tabs.find((item) => item.key === tab)!.label}>
            {tab === "documents" && <ProjectDocuments project={project} />}

            {tab === "details" && (
              <div className="pdetails">
                {details.map((group) => (
                  <section key={group.title}>
                    <h2>{group.title}</h2>
                    <dl>
                      {group.rows.map(([label, value]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{value || "—"}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                ))}
                <section className="pdetails-history">
                  <h2>Status history</h2>
                  <ol className="wf-history" aria-label="Status history">
                    {history.map((change) => (
                      <li key={change.changed_at}>
                        <span className="wf-dot" aria-hidden="true" />
                        <div>
                          <strong>
                            {statusLabels[change.from_status]} → {statusLabels[change.to_status]}
                          </strong>
                          <p>
                            {change.changed_by ?? "Someone"}
                            <span className="admin-muted"> · {timeText(change.changed_at)}</span>
                          </p>
                          {change.reason && <blockquote>{change.reason}</blockquote>}
                        </div>
                      </li>
                    ))}
                    <li>
                      <span className="wf-dot" aria-hidden="true" />
                      <div>
                        <strong>Created</strong>
                        <p className="admin-muted">{timeText(project.created_at)}</p>
                      </div>
                    </li>
                  </ol>
                </section>
              </div>
            )}

            {tab === "replacements" && (
              <div>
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
              </div>
            )}
          </div>
        </section>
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
