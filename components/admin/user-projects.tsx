"use client";

import { FormEvent, useEffect, useState } from "react";
import { errorText } from "../../lib/api/client";
import { listProjects, type Project } from "../../lib/api/projects";
import { getUser, setUserProjects } from "../../lib/auth/api";
import type { ManagedUser, Role } from "../../types/auth";

type Row = { project_id: string; project_name: string; role_id: string };

/** The projects a person is on, with their role in each (FRS 3.3). */
export function UserProjectsDialog({
  user,
  roles,
  onClose,
  onSaved,
}: {
  user: ManagedUser;
  roles: Role[];
  onClose: () => void;
  onSaved: (count: number) => void;
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const projectRoles = roles.filter((role) => role.workflow_role !== "admin");
  const firstRole =
    projectRoles.find((role) => role.is_active && role.id === user.role_id) ??
    projectRoles.find((role) => role.is_active);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getUser(user.id), listProjects()])
      .then(([person, projectList]) => {
        if (cancelled) return;
        setRows(person.projects);
        setProjects(projectList);
      })
      .catch((failure) => {
        if (!cancelled) setError(errorText(failure, "Their projects could not be loaded."));
      });
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  // On hold, completed and archived projects are read-only, so they cannot be added or changed.
  const isOpen = (id: string) => projects.some((project) => project.id === id && project.status === "active");
  const addable = projects.filter(
    (project) => project.status === "active" && !rows?.some((row) => row.project_id === project.id),
  );

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!rows) return;
    setSaving(true);
    setError("");
    try {
      const saved = await setUserProjects(
        user.id,
        rows.map(({ project_id, role_id }) => ({ project_id, role_id })),
      );
      onSaved(saved.projects.length);
    } catch (failure) {
      setError(errorText(failure, "The projects could not be saved."));
      setSaving(false);
    }
  }

  return (
    <div className="delete-backdrop" role="presentation">
      <form
        className="delete-dialog admin-dialog user-projects"
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-projects-title"
        onSubmit={save}
      >
        <h2 id="user-projects-title">Projects of {user.name}</h2>
        <p>Their role in a project decides what they can do there.</p>
        {!rows && !error && <p className="admin-muted">Loading projects…</p>}
        {rows && (
          <section className="user-projects-list">
            {rows.length === 0 && <p className="admin-muted">Not on any project yet.</p>}
            {rows.map((row) => (
              <div key={row.project_id} className="user-projects-row">
                <span>
                  {row.project_name}
                  {!isOpen(row.project_id) && <small>Not active, so it cannot be changed</small>}
                </span>
                <select
                  aria-label={`Role in ${row.project_name}`}
                  value={row.role_id}
                  disabled={!isOpen(row.project_id)}
                  onChange={(event) =>
                    setRows(rows.map((item) => (item === row ? { ...row, role_id: event.target.value } : item)))
                  }
                >
                  {projectRoles
                    .filter((role) => role.is_active || role.id === row.role_id)
                    .map((role) => (
                      <option key={role.id} value={role.id}>
                        {role.name}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  className="danger-link"
                  aria-label={`Remove from ${row.project_name}`}
                  disabled={!isOpen(row.project_id)}
                  onClick={() => setRows(rows.filter((item) => item !== row))}
                >
                  Remove
                </button>
              </div>
            ))}
            {addable.length > 0 && firstRole ? (
              <select
                aria-label="Add to a project"
                value=""
                onChange={(event) => {
                  const project = addable.find((item) => item.id === event.target.value);
                  if (project)
                    setRows([...rows, { project_id: project.id, project_name: project.name, role_id: firstRole.id }]);
                }}
              >
                <option value="">＋ Add to a project…</option>
                {addable.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                    {project.project_number ? ` (${project.project_number})` : ""}
                  </option>
                ))}
              </select>
            ) : (
              <p className="admin-muted">
                {projects.some((project) => project.status === "active")
                  ? "They are on every active project."
                  : "There is no active project yet."}
              </p>
            )}
          </section>
        )}
        {error && (
          <p className="delete-error" role="alert">
            {error}
          </p>
        )}
        <div>
          <button className="secondary" type="button" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button className="admin-primary" disabled={saving || !rows}>
            {saving ? "Saving…" : "Save projects"}
          </button>
        </div>
      </form>
    </div>
  );
}
