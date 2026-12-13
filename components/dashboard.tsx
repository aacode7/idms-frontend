"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import {
  confirmProjectDeleted,
  createProject,
  deleteProject,
  listProjects,
} from "../lib/api/projects";
import type { Project } from "../types/contracts";
import { DocumentMergesList } from "./document-merges-list";
import { DashboardIcon } from "./dashboard-icon";

export function Dashboard() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [name, setName] = useState("");
  const [state, setState] = useState<
    "loading" | "ready" | "submitting" | "error"
  >("loading");
  const [message, setMessage] = useState("");
  const [menuProjectId, setMenuProjectId] = useState<string | null>(null);
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const deleteInFlight = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    const loadProjects = async () => {
      try {
        const values = await listProjects();
        if (cancelled) return;
        setProjects(values);
        setMessage("");
        setState("ready");
      } catch {
        if (cancelled) return;
        attempts += 1;
        setState("error");
        setMessage(
          "IDMS API is temporarily unavailable. Retrying automatically…",
        );
        retryTimer = setTimeout(loadProjects, Math.min(3000 * attempts, 15000));
      }
    };
    void loadProjects();
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) return;
    setState("submitting");
    try {
      const project = await createProject({ name: name.trim() });
      setProjects((current) => [project, ...current]);
      setName("");
      setMessage(
        `“${project.name}” is ready for its master and source documents.`,
      );
      setState("ready");
    } catch {
      setState("error");
      setMessage(
        "We could not create that project. Check the API connection and try again.",
      );
    }
  }

  async function confirmDelete() {
    if (!projectToDelete || deleteInFlight.current) return;
    deleteInFlight.current = true;
    setDeleteError("");
    setDeleting(true);
    const deletedProject = projectToDelete;
    const removeProjectFromDashboard = () => {
      setProjects((current) =>
        current.filter((project) => project.id !== deletedProject.id),
      );
      setMessage(
        `“${deletedProject.name}” and all of its files were permanently deleted.`,
      );
      setState("ready");
      setProjectToDelete(null);
      // The optimistic removal makes the card disappear immediately. Refresh
      // from the API in the background as a consistency check, without making
      // the user reload the browser themselves.
      void listProjects()
        .then(setProjects)
        .catch(() => {
          // The successful DELETE is authoritative; keep the local removal.
        });
    };
    try {
      await deleteProject(projectToDelete.id);
      removeProjectFromDashboard();
    } catch (error) {
      if (await confirmProjectDeleted(deletedProject.id)) {
        removeProjectFromDashboard();
        return;
      }
      const detail =
        error instanceof Error && error.message ? ` ${error.message}` : "";
      const retryMessage =
        "The project could not be deleted. Its records were kept so you can retry safely.";
      setMessage(`${retryMessage}${detail}`);
      setDeleteError(`${retryMessage}${detail}`);
      setState("error");
    } finally {
      deleteInFlight.current = false;
      setDeleting(false);
    }
  }

  return (
    <main className="dashboard-shell studio-home">
      <header className="dashboard-topbar">
        <a className="dashboard-brand" href="/dashboard">
          Document Composition Workspace
        </a>
        <div className="dashboard-topbar-actions">
          <a className="topbar-icon" href="#how-idms-works" aria-label="Help">
            ?
          </a>
          <span className="dashboard-avatar" aria-label="IDMS workspace">
            ID
          </span>
        </div>
      </header>
      <section className="dashboard-welcome">
        <p className="eyebrow">YOUR DOCUMENT STUDIO</p>
        <h1>Welcome to IDMS</h1>
        <p>
          Bring your source documents together, keep the original files safe,
          and
          <br className="welcome-break" /> create polished versions with
          confidence.
        </p>
      </section>
      <section
        className="dashboard-grid"
        aria-label="Create or merge documents"
      >
        <form className="dashboard-card project-creator" onSubmit={submit}>
          <div className="studio-card-intro">
            <span className="studio-card-icon">
              <DashboardIcon name="create" />
            </span>
            <div>
              <h2>Create a document workspace</h2>
              <p>
                Compose original DOCX files into a new, immutable document
                version with section-level control.
              </p>
            </div>
          </div>
          <label htmlFor="project-name">
            Project name <span aria-hidden="true">*</span>
          </label>
          <div className="project-create-row">
            <input
              id="project-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Campus expansion proposal"
              maxLength={160}
              required
            />
            <button disabled={state === "submitting"}>
              <span aria-hidden="true">＋</span>
              {state === "submitting" ? "Creating…" : "Create project"}
            </button>
          </div>
          {message && (
            <p
              className={state === "error" ? "feedback error" : "feedback"}
              role="status"
            >
              {message}
            </p>
          )}
        </form>
        <section className="dashboard-card studio-merge-card">
          <div className="studio-card-intro">
            <span className="studio-card-icon">
              <DashboardIcon name="merge" />
            </span>
            <div>
              <h2>Merge documents</h2>
              <p>
                Combine a master document with selected source files and export
                the resulting version.
              </p>
              <a className="studio-outline-button" href="/document-merges/new">
                <DashboardIcon name="merge" />
                Merge documents
                <DashboardIcon name="arrow" />
              </a>
            </div>
          </div>
        </section>
      </section>
      <section
        className="studio-workflow"
        id="how-idms-works"
        aria-labelledby="workflow-title"
      >
        <div className="studio-workflow-heading">
          <h2 id="workflow-title">
            <DashboardIcon name="layers" />
            How IDMS works
          </h2>
          <span className="project-count">4 quick steps</span>
        </div>
        <ol className="workflow-steps">
          {(
            [
              [
                "upload",
                "Upload original DOCX documents",
                "Add the master document and source files to your workspace.",
              ],
              [
                "file",
                "Choose the master document",
                "Keep its layout and style as the authoritative baseline.",
              ],
              [
                "layers",
                "Select position & merge sections",
                "Preview compatibility before creating a new version.",
              ],
              [
                "edit",
                "Edit and export the resulting version",
                "Review the composed document and export when ready.",
              ],
            ] as const
          ).map(([icon, title, description], index) => (
            <li key={title}>
              <span className="step-number">{index + 1}</span>
              <div>
                <DashboardIcon name={icon} />
                <strong>{title}</strong>
                <p>{description}</p>
              </div>
              {index < 3 && (
                <span className="step-arrow">
                  <DashboardIcon name="arrow" />
                </span>
              )}
            </li>
          ))}
        </ol>
      </section>
      <div className="studio-recent-grid">
        <section className="dashboard-recent">
          <div className="recent-heading">
            <div>
              <h2>
                <DashboardIcon name="folder" />
                Recent workspaces
              </h2>
            </div>
            <button
              className="studio-view-all"
              type="button"
              onClick={() => setShowAll(!showAll)}
            >
              {showAll ? "Show recent" : "View all"}
              <DashboardIcon name="arrow" />
            </button>
          </div>
          {state === "loading" && <p className="muted">Loading projects…</p>}
          {state === "ready" && projects.length === 0 && (
            <p className="empty">
              No projects yet. Create one to begin composing a document.
            </p>
          )}
          <div className="project-list">
            {(showAll ? projects : projects.slice(0, 3)).map((project) => (
              <article className="project" key={project.id}>
                <a className="project-open" href={`/projects/${project.id}`}>
                  <span className="project-file-icon" aria-hidden="true">
                    <DashboardIcon name="folder" />
                  </span>
                  <strong>{project.name}</strong>
                  <p>
                    {project.description || "Document composition workspace"}
                  </p>
                  <span className="project-meta">
                    <DashboardIcon name="file" />
                    <b>{project.document_count}</b>{" "}
                    {project.document_count === 1 ? "document" : "documents"}
                    <em>Open workspace →</em>
                  </span>
                </a>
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
                {menuProjectId === project.id && (
                  <div className="project-actions" role="menu">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuProjectId(null);
                        setDeleteError("");
                        // Do not show a prior deletion failure behind a new
                        // confirmation dialog for a different project.
                        setMessage("");
                        setState("ready");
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
        </section>
        <DocumentMergesList />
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
    </main>
  );
}
