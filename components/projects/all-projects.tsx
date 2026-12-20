"use client";

import { useEffect, useRef, useState } from "react";
import { confirmProjectDeleted, deleteProject } from "../../lib/api/projects";
import { archiveProject, listProjectsWith, restoreProject } from "../../lib/api/project-settings";
import { formatDate } from "../../lib/dates";
import { useAuth } from "../../lib/auth/session";
import { projectCan, projectStatusLabels, type Project } from "../../types/contracts";
import { ConfirmDialog, errorText, PageFrame } from "../admin/page-frame";
import { DataTable, type Column } from "../data-table";
import { CloneProjectDialog } from "./clone-project-dialog";

type Show = "current" | "archived";

const joined = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(", ");

/** Distinct values of one column, for its filter. */
function choices(projects: Project[], value: (project: Project) => string) {
  const seen = new Set(projects.map(value));
  return [...seen].sort((a, b) => a.localeCompare(b)).map((name) => ({ value: name, label: name || "Not set" }));
}

/**
 * All workspaces (/projects, FRS 3.5 project list): every project the user can open, as the
 * shared list table. Archived projects are listed separately. The dashboard keeps its cards.
 */
export function AllProjects() {
  const { can } = useAuth();
  const [show, setShow] = useState<Show>("current");
  const [projects, setProjects] = useState<Project[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");
  const [menuId, setMenuId] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Project | null>(null);
  const [toArchive, setToArchive] = useState<Project | null>(null);
  const [toClone, setToClone] = useState<Project | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const inFlight = useRef(false);

  async function load(which: Show = show) {
    setState("loading");
    try {
      setProjects(await listProjectsWith(which === "archived"));
      setState("ready");
    } catch {
      setState("error");
    }
  }

  useEffect(() => {
    void load(show);
  }, [show]);

  useEffect(() => {
    if (!menuId) return;
    const close = (event: MouseEvent) => {
      if (!(event.target as HTMLElement).closest?.(".admin-actions-cell")) setMenuId(null);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menuId]);

  function openDialog(open: () => void) {
    setMenuId(null);
    setDialogError("");
    setMessage("");
    open();
  }

  async function confirmDelete() {
    if (!toDelete || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    const deleted = toDelete;
    const removed = () => {
      setToDelete(null);
      setProjects((current) => current.filter((project) => project.id !== deleted.id));
      setMessage(`“${deleted.name}” and all of its files were permanently deleted.`);
    };
    try {
      await deleteProject(deleted.id);
      removed();
    } catch (error) {
      if (await confirmProjectDeleted(deleted.id)) {
        removed();
        return;
      }
      const detail = error instanceof Error && error.message ? ` ${error.message}` : "";
      setDialogError(`The project could not be deleted. Its records were kept so you can retry safely.${detail}`);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function setArchived(project: Project, archived: boolean) {
    setBusy(true);
    setMessage("");
    try {
      await (archived ? archiveProject(project.id) : restoreProject(project.id));
      setToArchive(null);
      setProjects((current) => current.filter((item) => item.id !== project.id));
      setMessage(
        archived
          ? `“${project.name}” was archived. It is read-only; find it under Archived.`
          : `“${project.name}” was restored.`,
      );
    } catch (error) {
      const text = errorText(error, "The project could not be changed.");
      if (archived) setDialogError(text);
      else setMessage(text);
    } finally {
      setBusy(false);
    }
  }

  const statusOptions = Object.entries(projectStatusLabels).map(([value, label]) => ({ value, label }));
  const columns: Column<Project>[] = [
    {
      key: "name",
      label: "Project name",
      required: true,
      sortValue: (project) => project.name.toLowerCase(),
      searchText: (project) => joined(project.name, project.description),
      render: (project) => (
        <>
          <a className="project-table-name" href={`/projects/${project.id}`}>
            {project.name}
          </a>
          {project.description && <small>{project.description}</small>}
        </>
      ),
    },
    {
      key: "number",
      label: "Project number",
      sortValue: (project) => project.project_number ?? null,
      searchText: (project) => project.project_number,
      render: (project) => project.project_number ?? "—",
    },
    {
      key: "customer",
      label: "Customer",
      sortValue: (project) => project.customer_name?.toLowerCase() ?? null,
      searchText: (project) => project.customer_name,
      render: (project) => project.customer_name ?? "—",
    },
    {
      key: "customer_type",
      label: "Customer type",
      sortValue: (project) => project.customer_type_name ?? null,
      filter: {
        value: (project) => project.customer_type_name ?? "",
        options: choices(projects, (project) => project.customer_type_name ?? ""),
      },
      render: (project) => project.customer_type_name ?? "—",
    },
    {
      key: "revision_pattern",
      label: "Revision pattern",
      sortValue: (project) => project.revision_pattern_name ?? null,
      filter: {
        value: (project) => project.revision_pattern_name ?? "",
        options: choices(projects, (project) => project.revision_pattern_name ?? ""),
      },
      render: (project) => project.revision_pattern_name ?? "—",
    },
    {
      key: "end_user",
      label: "End user",
      defaultHidden: true,
      sortValue: (project) => project.end_user_name ?? null,
      searchText: (project) => joined(project.end_user_name, project.end_user_location),
      render: (project) => joined(project.end_user_name, project.end_user_location) || "—",
    },
    {
      key: "affiliate",
      label: "Yokogawa affiliate",
      defaultHidden: true,
      sortValue: (project) => project.affiliate_name ?? null,
      searchText: (project) => joined(project.affiliate_name, project.affiliate_location),
      render: (project) => joined(project.affiliate_name, project.affiliate_location) || "—",
    },
    {
      key: "po",
      label: "PO number",
      defaultHidden: true,
      sortValue: (project) => project.po_number ?? null,
      searchText: (project) => project.po_number,
      render: (project) => project.po_number ?? "—",
    },
    {
      key: "remarks",
      label: "Remarks",
      defaultHidden: true,
      searchText: (project) => project.remarks,
      render: (project) => project.remarks ?? "—",
    },
    {
      key: "status",
      label: "Status",
      sortValue: (project) => project.status ?? "active",
      filter: { value: (project) => project.status ?? "active", options: statusOptions },
      render: (project) => {
        const status = project.status ?? "active";
        return (
          <span className={`project-status project-status-${status}`}>{projectStatusLabels[status]}</span>
        );
      },
    },
    {
      key: "created",
      label: "Created",
      firstOrder: "desc",
      sortValue: (project) => project.created_at,
      render: (project) => formatDate(project.created_at),
    },
    {
      key: "members",
      label: "Members",
      firstOrder: "desc",
      sortValue: (project) => project.member_count ?? 0,
      render: (project) => project.member_count ?? "—",
    },
    {
      key: "documents",
      label: "Documents",
      firstOrder: "desc",
      sortValue: (project) => project.document_count,
      render: (project) => project.document_count,
    },
    {
      key: "actions",
      label: "Actions",
      required: true,
      srOnlyLabel: true,
      className: "admin-actions-cell",
      render: (project) => (
        <>
          <button
            type="button"
            className="admin-menu-button"
            aria-label={`Actions for ${project.name}`}
            aria-expanded={menuId === project.id}
            onClick={() => setMenuId((current) => (current === project.id ? null : project.id))}
          >
            •••
          </button>
          {menuId === project.id && (
            <div className="admin-menu" role="menu">
              <a role="menuitem" href={`/projects/${project.id}`}>
                Open workspace
              </a>
              <a role="menuitem" href={`/projects/${project.id}/settings`}>
                {projectCan(project, "project.edit") ? "Details and status" : "Details"}
              </a>
              {can("projects.create") && (
                <button type="button" role="menuitem" onClick={() => openDialog(() => setToClone(project))}>
                  Clone project
                </button>
              )}
              {can("users.manage") &&
                (project.archived_at ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuId(null);
                      void setArchived(project, false);
                    }}
                  >
                    Restore project
                  </button>
                ) : (
                  <button type="button" role="menuitem" onClick={() => openDialog(() => setToArchive(project))}>
                    Archive project
                  </button>
                ))}
              {projectCan(project, "project.delete") && (
                <button
                  type="button"
                  role="menuitem"
                  className="admin-menu-danger"
                  onClick={() => openDialog(() => setToDelete(project))}
                >
                  Delete project
                </button>
              )}
            </div>
          )}
        </>
      ),
    },
  ];

  const total = projects.length;
  const noun = (count: number) => `${count} ${count === 1 ? "workspace" : "workspaces"}`;

  return (
    <PageFrame
      back={{ href: "/dashboard", label: "Back to dashboard" }}
      eyebrow="PROJECTS"
      title="All workspaces"
      lead={
        state === "ready"
          ? show === "archived"
            ? `${noun(total)} archived`
            : `${noun(total)} you can open`
          : "Every project you are a member of"
      }
      actions={
        can("projects.create") ? (
          <a className="home-btn home-btn-primary" href="/dashboard#project-name">
            <span aria-hidden="true">＋</span> New project
          </a>
        ) : undefined
      }
    >
      {message && (
        <p className="admin-notice admin-notice-ok" role="status">
          {message}
        </p>
      )}
      <section className="admin-card all-projects-panel" aria-label="Workspaces">
        {state === "loading" && <p className="admin-muted">Loading workspaces…</p>}
        {state === "error" && (
          <div className="home-empty" role="alert">
            <strong>Workspaces could not be loaded</strong>
            <p>The IDMS API did not answer. Check your connection and try again.</p>
            <button type="button" className="secondary" onClick={() => void load()}>
              Try again
            </button>
          </div>
        )}
        {state === "ready" && (
          <DataTable
            id="projects"
            label="Workspaces"
            columns={columns}
            rows={projects}
            rowKey={(project) => project.id}
            rowClassName={(project) => (project.read_only_reason ? "project-row-read-only" : undefined)}
            emptyText={
              show === "archived"
                ? "No archived projects."
                : can("projects.create")
                  ? "No projects yet. Create one on the dashboard to begin composing a document."
                  : "You are not a member of any project yet. When someone adds you to a project, it appears here."
            }
            noMatchText="No workspaces match the search or filters."
            searchLabel="Search workspaces"
            searchPlaceholder="Search by name, number, customer or remarks"
            defaultSort={{ key: "created", order: "desc" }}
            toolbar={
              <div className="admin-filters" role="group" aria-label="Show">
                {(["current", "archived"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={show === value}
                    onClick={() => {
                      setMessage("");
                      setShow(value);
                    }}
                  >
                    {value === "current" ? "Current" : "Archived"}
                  </button>
                ))}
              </div>
            }
          />
        )}
      </section>

      {toDelete && (
        <ConfirmDialog
          title={`Delete “${toDelete.name}”?`}
          confirmLabel="Delete permanently"
          busyLabel="Deleting permanently…"
          danger
          busy={busy}
          error={dialogError}
          onCancel={() => setToDelete(null)}
          onConfirm={() => void confirmDelete()}
        >
          <p>
            This permanently deletes the project, its {toDelete.document_count}{" "}
            {toDelete.document_count === 1 ? "document" : "documents"}, every version, analysis, job record, and all
            associated DOCX/PDF files from object storage. This cannot be undone.
          </p>
        </ConfirmDialog>
      )}
      {toArchive && (
        <ConfirmDialog
          title={`Archive “${toArchive.name}”?`}
          confirmLabel="Archive project"
          busyLabel="Archiving…"
          busy={busy}
          error={dialogError}
          onCancel={() => setToArchive(null)}
          onConfirm={() => void setArchived(toArchive, true)}
        >
          <p>
            The project becomes read-only and moves to Archived. Its members can still open and download its
            documents. You can restore it at any time.
          </p>
        </ConfirmDialog>
      )}
      {toClone && (
        <CloneProjectDialog
          project={toClone}
          onCancel={() => setToClone(null)}
          onCloned={(clone) => window.location.assign(`/projects/${clone.id}/settings`)}
        />
      )}
    </PageFrame>
  );
}
