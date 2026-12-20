"use client";

import { useRef, useState } from "react";
import { confirmProjectDeleted, deleteProject } from "../../lib/api/projects";
import { projectCan, type Project } from "../../types/contracts";
import { DashboardIcon } from "../dashboard-icon";

/**
 * Project cards with the ••• menu and the permanent-delete dialog, for the
 * dashboard's recent workspaces. All workspaces (/projects) is a table instead
 * (all-projects.tsx).
 * Styles: .project-list / .project in app/home.css (inside main.home).
 */
export function ProjectList({
  projects,
  onDeleted,
  onDeleteFailed,
  onDeleteOpened,
}: {
  projects: Project[];
  /** The project is gone: remove it from the list. */
  onDeleted: (project: Project) => void;
  /** Shown in the dialog already; the page may repeat it. */
  onDeleteFailed?: (message: string) => void;
  /** The confirmation dialog opened: clear older page messages. */
  onDeleteOpened?: () => void;
}) {
  const [menuProjectId, setMenuProjectId] = useState<string | null>(null);
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const deleteInFlight = useRef(false);

  async function confirmDelete() {
    if (!projectToDelete || deleteInFlight.current) return;
    deleteInFlight.current = true;
    setDeleteError("");
    setDeleting(true);
    const deletedProject = projectToDelete;
    const removed = () => {
      setProjectToDelete(null);
      onDeleted(deletedProject);
    };
    try {
      await deleteProject(deletedProject.id);
      removed();
    } catch (error) {
      if (await confirmProjectDeleted(deletedProject.id)) {
        removed();
        return;
      }
      const detail =
        error instanceof Error && error.message ? ` ${error.message}` : "";
      const message = `The project could not be deleted. Its records were kept so you can retry safely.${detail}`;
      setDeleteError(message);
      onDeleteFailed?.(message);
    } finally {
      deleteInFlight.current = false;
      setDeleting(false);
    }
  }

  return (
    <>
      <div className="project-list">
        {projects.map((project) => (
          <article className="project" key={project.id}>
            <a className="project-open" href={`/projects/${project.id}`}>
              <span className="project-file-icon" aria-hidden="true">
                <DashboardIcon name="folder" />
              </span>
              <strong>{project.name}</strong>
              <p>{project.description || "Document composition workspace"}</p>
              <span className="project-meta">
                <b>{project.document_count}</b>{" "}
                {project.document_count === 1 ? "document" : "documents"}
                <em>Open workspace →</em>
              </span>
            </a>
            {projectCan(project, "project.delete") && (
              <button
                className="project-menu"
                type="button"
                aria-label={`Actions for ${project.name}`}
                aria-expanded={menuProjectId === project.id}
                onClick={() =>
                  setMenuProjectId((current) =>
                    current === project.id ? null : project.id,
                  )
                }
              >
                •••
              </button>
            )}
            {menuProjectId === project.id && (
              <div className="project-actions" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuProjectId(null);
                    // Do not show a prior deletion failure behind a new
                    // confirmation dialog for a different project.
                    setDeleteError("");
                    onDeleteOpened?.();
                    setProjectToDelete(project);
                  }}
                >
                  Delete project
                </button>
              </div>
            )}
          </article>
        ))}
      </div>

      {projectToDelete && (
        <div className="delete-backdrop" role="presentation">
          <section
            className="delete-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-project-title"
            aria-busy={deleting}
          >
            <p className="eyebrow">PERMANENT DELETION</p>
            <h2 id="delete-project-title">Delete “{projectToDelete.name}”?</h2>
            <p>
              This permanently deletes the project, its{" "}
              {projectToDelete.document_count}{" "}
              {projectToDelete.document_count === 1 ? "document" : "documents"},
              every version, analysis, job record, and all associated DOCX/PDF
              files from object storage. This cannot be undone.
            </p>
            {deleteError && (
              <p className="delete-error" role="alert">
                {deleteError}
              </p>
            )}
            <div>
              <button
                className="secondary"
                type="button"
                disabled={deleting}
                onClick={() => {
                  setDeleteError("");
                  setProjectToDelete(null);
                }}
              >
                Cancel
              </button>
              <button
                className="danger"
                type="button"
                disabled={deleting}
                onClick={confirmDelete}
              >
                {deleting && (
                  <span className="button-spinner" aria-hidden="true" />
                )}
                {deleting ? "Deleting permanently…" : "Delete permanently"}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
