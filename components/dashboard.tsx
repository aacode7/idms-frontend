"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import {
  confirmProjectDeleted,
  createProject,
  deleteProject,
  listProjects,
} from "../lib/api/projects";
import { projectCan, type Project } from "../types/contracts";
import { useAuth } from "../lib/auth/session";
import { DocumentMergesList } from "./document-merges-list";
import { DashboardIcon } from "./dashboard-icon";
import { AppBar } from "./app-bar";
import { WaitingForYou } from "./workflow/waiting-for-you";

const steps = [
  {
    icon: "upload",
    title: "Upload DOCX files",
    text: "Add the master document and the source files.",
  },
  {
    icon: "crown",
    title: "Choose the master",
    text: "Its layout and style stay as the baseline.",
  },
  {
    icon: "layers",
    title: "Pick sections to merge",
    text: "Place source sections and preview the result.",
  },
  {
    icon: "edit",
    title: "Edit and export",
    text: "Review the new version, then download it.",
  },
] as const;

export function Dashboard() {
  const { user, can } = useAuth();
  const canCreate = can("projects.create");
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
  const nameInput = useRef<HTMLInputElement>(null);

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

  const isNewUser = state === "ready" && projects.length === 0;
  const emptyText = canCreate
    ? "Your projects will appear here. Create one above to begin composing a document."
    : "You are not a member of any project yet. When someone adds you to a project, it appears here.";
  const totalDocuments = projects.reduce(
    (sum, project) => sum + (project.document_count ?? 0),
    0,
  );

  return (
    <main className="home">
      <AppBar>
        <a className="app-bar-link" href="#how-idms-works">
          How it works
        </a>
      </AppBar>

      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-hero-inner">
          <h1 id="home-title">
            {user ? `Welcome, ${user.name.split(" ")[0]}` : "Welcome to IDMS"}
          </h1>
          <p className="home-lead">
            Build one polished document from several DOCX files. Your original
            files are never changed — every merge and edit is saved as a new
            version.
          </p>
          {state === "ready" && projects.length > 0 && (
            <dl className="home-stats">
              <div>
                <dt>Projects</dt>
                <dd>{projects.length}</dd>
              </div>
              <div>
                <dt>Documents</dt>
                <dd>{totalDocuments}</dd>
              </div>
            </dl>
          )}
        </div>
      </section>

      <div className="home-body">
        <WaitingForYou />
        <section className="home-paths" aria-label="Create or merge documents">
          <p className="home-section-label">
            {isNewUser
              ? "Start here — choose what you want to do"
              : "What would you like to do?"}
          </p>
          <div className="home-path-grid">
            <form className="home-path home-path-primary" onSubmit={submit}>
              <div className="home-path-head">
                <span className="home-path-icon">
                  <DashboardIcon name="create" />
                </span>
                <div>
                  <span className="home-tag">Recommended</span>
                  <h2>Create a project</h2>
                </div>
              </div>
              <p className="home-path-text">
                A workspace for one deliverable. Upload a master and its source
                documents, choose sections, and keep every version in one place.
              </p>
              {canCreate ? (
                <>
                  <label htmlFor="project-name">Project name</label>
                  <div className="home-create-row">
                    <input
                      id="project-name"
                      ref={nameInput}
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      placeholder="e.g. Campus expansion proposal"
                      maxLength={160}
                      required
                    />
                    <button
                      className="home-btn home-btn-primary"
                      disabled={state === "submitting"}
                    >
                      <span aria-hidden="true">＋</span>
                      {state === "submitting" ? "Creating…" : "Create project"}
                    </button>
                  </div>
                </>
              ) : (
                <p className="home-note home-note-info" role="note">
                  Projects are created by Project Managers and Admins. Ask one
                  of them to add you to a project; it will appear below.
                </p>
              )}
              {message && (
                <p
                  className={
                    state === "error"
                      ? "home-note home-note-error"
                      : "home-note"
                  }
                  role="status"
                >
                  {message}
                </p>
              )}
              <ul className="home-assurances">
                <li>Original files stay unchanged</li>
                <li>Every save becomes a version</li>
                <li>Export as DOCX or PDF</li>
              </ul>
            </form>

            <section className="home-path">
              <div className="home-path-head">
                <span className="home-path-icon">
                  <DashboardIcon name="merge" />
                </span>
                <div>
                  <span className="home-tag home-tag-muted">Quick task</span>
                  <h2>Merge documents</h2>
                </div>
              </div>
              <p className="home-path-text">
                No project needed. Combine a master document with selected
                source files in one go and download the result.
              </p>
              <ul className="home-path-points">
                <li>Upload two or more DOCX files</li>
                <li>Set the order and merge</li>
                <li>View or download the merged file</li>
              </ul>
              <a
                className="home-btn home-btn-outline"
                href="/document-merges/new"
              >
                <DashboardIcon name="merge" />
                Merge documents
                <DashboardIcon name="arrow" />
              </a>
            </section>
          </div>
        </section>

        <section
          className="home-steps"
          id="how-idms-works"
          aria-labelledby="workflow-title"
        >
          <div className="home-steps-head">
            <h2 id="workflow-title">How a project works</h2>
            <span>4 steps</span>
          </div>
          <ol>
            {steps.map((step, index) => (
              <li key={step.title}>
                <span className="home-step-num">{index + 1}</span>
                <div>
                  <strong>{step.title}</strong>
                  <p>{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <div className="home-lists">
          <section className="dashboard-recent">
            <div className="recent-heading">
              <div>
                <h2>
                  <DashboardIcon name="folder" />
                  Recent workspaces
                </h2>
              </div>
              {projects.length > 3 && (
                <button
                  className="studio-view-all"
                  type="button"
                  onClick={() => setShowAll(!showAll)}
                >
                  {showAll ? "Show recent" : `View all ${projects.length}`}
                  <DashboardIcon name="arrow" />
                </button>
              )}
            </div>
            {state === "loading" && <p className="muted">Loading projects…</p>}
            {isNewUser && (
              <div className="home-empty">
                <span className="home-empty-icon">
                  <DashboardIcon name="folder" />
                </span>
                <strong>No projects yet</strong>
                <p>{emptyText}</p>
                {canCreate && (
                  <button
                    type="button"
                    className="home-btn home-btn-soft"
                    onClick={() => nameInput.current?.focus()}
                  >
                    Name your first project
                  </button>
                )}
              </div>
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
