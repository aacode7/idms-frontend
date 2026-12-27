"use client";

import { useEffect, useState } from "react";
import { errorText } from "../../lib/api/client";
import { listCustomerTypes, type SimpleEntry } from "../../lib/api/master-data";
import {
  archiveProject,
  closedReason,
  deleteProject,
  exportProjectsUrl,
  listProjects,
  statusLabels,
  unarchiveProject,
  type Project,
  type ProjectFilters,
  type ProjectStatus,
} from "../../lib/api/projects";
import { useAuth } from "../../lib/auth/session";
import { dateText } from "../../lib/dates";
import { ConfirmDialog } from "../admin/page-frame";
import { DataTable, type Column } from "../data-table";
import { RowMenu } from "../row-menu";
import { CloneDialog } from "./project-dialogs";
import { ProjectForm } from "./project-form";

export function StatusPill({ project }: { project: Project }) {
  if (project.archived_at)
    return <span className="project-status project-status-archived">Archived</span>;
  return (
    <span className={`project-status project-status-${project.status}`}>
      {statusLabels[project.status]}
    </span>
  );
}

/** A column of plain text; the less used ones start hidden (Columns menu). */
const textColumn = (
  key: "project_number" | "customer_type" | "revision_pattern" | "end_user_name" | "end_user_location" | "affiliate" | "affiliate_location" | "po_number" | "remarks",
  label: string,
  defaultHidden = false,
): Column<Project> => ({
  key,
  label,
  defaultHidden,
  sortValue: (project) => project[key],
  render: (project) => project[key] || "—",
});

const dateColumn = (
  key: "created_at" | "updated_at",
  label: string,
  defaultHidden = false,
): Column<Project> => ({
  key,
  label,
  defaultHidden,
  className: "projects-date",
  firstOrder: "desc",
  sortValue: (project) => project[key],
  render: (project) => dateText(project[key]),
});

/** The project list (FRS 3.5): filters, Excel export and project actions. */
export function ProjectsList() {
  const { mode, can } = useAuth();
  const [filters, setFilters] = useState<ProjectFilters>({ status: "", archived: false, q: "" });
  const [search, setSearch] = useState("");
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [customerTypes, setCustomerTypes] = useState<SimpleEntry[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<Project | "new" | null>(null);
  const [cloning, setCloning] = useState<Project | null>(null);
  const [toDelete, setToDelete] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const canCreate = can("projects", "create");

  // The dashboard links here with ?status=on_hold.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const status = query.get("status") as ProjectStatus | null;
    const customer_type_id = query.get("customer_type_id") ?? "";
    if ((status && status in statusLabels) || customer_type_id)
      setFilters((current) => ({ ...current, customer_type_id, status: status && status in statusLabels ? status : "" }));
  }, []);

  useEffect(() => {
    if (mode === "checking") return;
    listCustomerTypes()
      .then(setCustomerTypes)
      .catch(() => setCustomerTypes([]));
  }, [mode]);

  // The search box waits for a pause in typing before asking again.
  useEffect(() => {
    const timer = window.setTimeout(
      () => setFilters((current) => (current.q === search ? current : { ...current, q: search })),
      300,
    );
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (mode === "checking") return;
    let cancelled = false;
    setError("");
    listProjects(filters)
      .then((rows) => !cancelled && setProjects(rows))
      .catch((failure) => {
        if (cancelled) return;
        setProjects([]);
        setError(errorText(failure, "Projects could not be loaded."));
      });
    return () => {
      cancelled = true;
    };
  }, [mode, filters]);

  const replace = (saved: Project) =>
    setProjects((rows) => {
      const list = rows ?? [];
      // A project that no longer matches the archive filter leaves the list.
      if (Boolean(saved.archived_at) !== Boolean(filters.archived))
        return list.filter((row) => row.id !== saved.id);
      return list.some((row) => row.id === saved.id)
        ? list.map((row) => (row.id === saved.id ? saved : row))
        : [saved, ...list];
    });

  async function toggleArchive(project: Project) {
    setBusyId(project.id);
    setNotice("");
    setError("");
    try {
      const saved = project.archived_at
        ? await unarchiveProject(project.id)
        : await archiveProject(project.id);
      replace(saved);
      setNotice(
        saved.archived_at
          ? `${saved.name} was archived. Find it under “Show archived”.`
          : `${saved.name} is back in the project list.`,
      );
    } catch (failure) {
      setError(errorText(failure, "That could not be changed."));
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteProject(toDelete.id);
      setProjects((rows) => (rows ?? []).filter((row) => row.id !== toDelete.id));
      setNotice(`${toDelete.name} was deleted.`);
      setToDelete(null);
    } catch (failure) {
      setDeleteError(errorText(failure, "The project could not be deleted."));
    } finally {
      setDeleting(false);
    }
  }

  const emptyText = filters.q || filters.status || filters.customer_type_id
    ? "No project matches these filters."
    : filters.archived
      ? "No project is archived."
      : canCreate
        ? "No projects yet. Create the first one."
        : "You are not on any project yet. When a Project Manager adds you, it appears here.";

  const toolbar = (
    <div className="loc-toolbar projects-toolbar">
      <label className="loc-search">
        <span className="sr-only">Search projects</span>
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by name or number…"
          title="Finds project names and numbers, customers and PO numbers"
        />
      </label>
      <select
        aria-label="Status"
        value={filters.status ?? ""}
        onChange={(event) =>
          setFilters({ ...filters, status: event.target.value as ProjectStatus | "" })
        }
      >
        <option value="">All statuses</option>
        {(Object.keys(statusLabels) as ProjectStatus[]).map((status) => (
          <option key={status} value={status}>
            {statusLabels[status]}
          </option>
        ))}
      </select>
      <select
        aria-label="Customer type"
        value={filters.customer_type_id ?? ""}
        onChange={(event) => setFilters({ ...filters, customer_type_id: event.target.value })}
      >
        <option value="">All customer types</option>
        {customerTypes.map((row) => (
          <option key={row.id} value={row.id}>
            {row.name}
          </option>
        ))}
      </select>
      <label className="admin-check">
        <input
          type="checkbox"
          checked={Boolean(filters.archived)}
          onChange={(event) => setFilters({ ...filters, archived: event.target.checked })}
        />
        Show archived
      </label>
    </div>
  );

  const columns: Column<Project>[] = [
    {
      key: "name",
      label: "Project",
      required: true,
      sortValue: (project) => project.name,
      render: (project) => (
        <a className="projects-name" href={`/projects/${project.id}`}>
          {project.name}
          <small className="loc-muted">{project.project_number}</small>
        </a>
      ),
    },
    textColumn("project_number", "Number", true),
    {
      key: "customer_name",
      label: "Customer",
      sortValue: (project) => project.customer_name,
      render: (project) => (
        <>
          {project.customer_name}
          {project.customer_type && <small className="loc-muted">{project.customer_type}</small>}
        </>
      ),
    },
    textColumn("customer_type", "Customer type", true),
    textColumn("revision_pattern", "Revision pattern", true),
    textColumn("end_user_name", "End user", true),
    textColumn("end_user_location", "End user location", true),
    textColumn("affiliate", "Yokogawa affiliate"),
    textColumn("affiliate_location", "Affiliate location", true),
    textColumn("po_number", "PO number", true),
    textColumn("remarks", "Remarks", true),
    {
      key: "status",
      label: "Status",
      sortValue: (project) => (project.archived_at ? "Archived" : statusLabels[project.status]),
      render: (project) => <StatusPill project={project} />,
    },
    {
      key: "member_count",
      label: "Members",
      firstOrder: "desc",
      sortValue: (project) => project.member_count,
      render: (project) => project.member_count,
    },
    dateColumn("created_at", "Created"),
    dateColumn("updated_at", "Updated", true),
    {
      key: "actions",
      label: "Actions",
      required: true,
      srOnlyLabel: true,
      className: "admin-actions-cell",
      render: (project) => {
        const canEdit = can("projects", "edit", project.id);
        const canDelete = can("projects", "delete", project.id);
        return (
          <div className="admin-row-actions">
            <a className="button secondary projects-open" href={`/projects/${project.id}`} aria-label={`Open ${project.name}`}>
              Open
            </a>
            {canEdit && !closedReason(project) && (
              <button type="button" className="secondary" onClick={() => setEditing(project)}>
                Edit
              </button>
            )}
            {(canCreate || canEdit || canDelete) && (
              <RowMenu label={`More actions for ${project.name}`}>
                {canCreate && (
                  <button type="button" onClick={() => setCloning(project)}>
                    Clone
                  </button>
                )}
                {canEdit && (
                  <button
                    type="button"
                    disabled={busyId === project.id}
                    onClick={() => void toggleArchive(project)}
                  >
                    {project.archived_at ? "Unarchive" : "Archive"}
                  </button>
                )}
                {canDelete && (
                  <button
                    type="button"
                    className="row-menu-danger"
                    onClick={() => {
                      setDeleteError("");
                      setToDelete(project);
                    }}
                  >
                    Delete…
                  </button>
                )}
              </RowMenu>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <>
    <section className="projects-card" aria-labelledby="projects-title">
      <div className="loc-head projects-head">
        <h2 id="projects-title">Projects</h2>
        <div className="loc-head-actions">
          {projects && projects.length > 0 && (
            <a className="button secondary" href={exportProjectsUrl(filters)}>
              Export to Excel
            </a>
          )}
          {canCreate && (
            <button type="button" className="admin-primary" onClick={() => setEditing("new")}>
              ＋ New project
            </button>
          )}
        </div>
      </div>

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
      {!projects && <p className="admin-muted">Loading projects…</p>}
      {projects && (
        <DataTable
          id="projects"
          label="Projects"
          tableClassName="loc-table projects-table projects-home"
          columns={columns}
          rows={projects}
          rowKey={(project) => project.id}
          emptyText={error ? "" : emptyText}
          toolbar={toolbar}
        />
      )}
    </section>

      {/* Outside the card: the card is a layer below the top bar. */}
      {editing && (
        <ProjectForm
          project={editing === "new" ? null : editing}
          onCancel={() => setEditing(null)}
          onSaved={(saved) => {
            const created = editing === "new";
            setEditing(null);
            if (created) {
              window.location.assign(`/projects/${saved.id}`);
              return;
            }
            replace(saved);
            setNotice(`${saved.name} was saved.`);
          }}
        />
      )}
      {cloning && (
        <CloneDialog
          project={cloning}
          onCancel={() => setCloning(null)}
          onSaved={(saved) => window.location.assign(`/projects/${saved.id}`)}
        />
      )}
      {toDelete && (
        <ConfirmDialog
          title={`Delete ${toDelete.name}?`}
          confirmLabel="Delete permanently"
          busyLabel="Deleting…"
          danger
          busy={deleting}
          error={deleteError}
          onCancel={() => setToDelete(null)}
          onConfirm={() => void confirmDelete()}
        >
          <p>
            This permanently deletes the project with its documents, revisions
            and files. It cannot be undone. To keep it out of the way instead,
            archive it.
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}
