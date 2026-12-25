"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { ApiError, listDirectory, listRoles } from "../../lib/auth/api";
import { closedReason, getProject, type Project } from "../../lib/api/projects";
import { ProjectNotices } from "../projects/project-notices";
import {
  listMembers,
  removeMember,
  setMember,
  type ProjectMember,
} from "../../lib/api/team";
import { useAuth } from "../../lib/auth/session";
import { ScopeDefaults } from "./scope-defaults";
import {
  projectRoles,
  type DirectoryUser,
  type ProjectRole,
  type Role,
} from "../../types/auth";

type RoleChoice = Pick<Role, "id" | "name" | "workflow_role">;
import { ConfirmDialog, errorText, PageFrame } from "../admin/page-frame";

const roleHelp: Record<ProjectRole, string> = {
  project_manager: "Plans the document list, assigns the team, tracks dates",
  editor: "Writes and revises documents, sends them for review",
  reviewer: "Checks documents, comments, returns or forwards them",
  approver: "Approves or rejects documents",
};

export function ProjectTeam() {
  const { projectId } = useParams<{ projectId: string }>();
  const { mode, user, can } = useAuth();
  const [project, setProject] = useState<Project | null>(null);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [roles, setRoles] = useState<RoleChoice[]>([]);
  const [directory, setDirectory] = useState<DirectoryUser[]>([]);
  const [state, setState] = useState<
    "loading" | "ready" | "unavailable" | "error"
  >("loading");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [savingUserId, setSavingUserId] = useState<string | null>(null);
  const [toRemove, setToRemove] = useState<ProjectMember | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState("");

  // Add-member form
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<DirectoryUser | null>(null);
  const [newRole, setNewRole] = useState("");
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getProject(projectId),
      listMembers(projectId),
      // The role list is open to roles that manage users. Others choose
      // among the roles already used on this project.
      listRoles()
        .then((value) => value.roles)
        .catch(() => null),
      listDirectory().catch(() => [] as DirectoryUser[]),
    ])
      .then(([loadedProject, loadedMembers, loadedRoles, people]) => {
        if (cancelled) return;
        setProject(loadedProject);
        setMembers(loadedMembers);
        setDirectory(people);
        const choices: RoleChoice[] = loadedRoles
          ? loadedRoles.filter(
              (role) => role.is_active && role.workflow_role !== "admin",
            )
          : [
              ...new Map(
                loadedMembers.map((member) => [
                  member.role_id,
                  {
                    id: member.role_id,
                    name: member.role_name,
                    workflow_role: member.workflow_role,
                  },
                ]),
              ).values(),
            ];
        setRoles(
          choices.sort(
            (a, b) =>
              projectRoles.indexOf(a.workflow_role as ProjectRole) -
                projectRoles.indexOf(b.workflow_role as ProjectRole) ||
              a.name.localeCompare(b.name),
          ),
        );
        setNewRole(
          (
            choices.find((role) => role.workflow_role === "editor") ??
            choices[0]
          )?.id ?? "",
        );
        setState("ready");
      })
      .catch((failure) => {
        if (cancelled) return;
        if (failure instanceof ApiError && failure.status === 404) {
          setState(mode === "enabled" ? "error" : "unavailable");
          setError(mode === "enabled" ? "This project was not found." : "");
          return;
        }
        setState("error");
        setError(errorText(failure, "The team could not be loaded."));
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, mode]);

  // Read-only projects (on hold, completed, archived) cannot change their team.
  const canManage = can("project_team", "edit", projectId) && !closedReason(project);
  const activeManagers = members.filter(
    (member) => member.is_active && member.workflow_role === "project_manager",
  );
  /** The last active Project Manager stays until another one is added, even for Admins. */
  const isLastManager = (member: ProjectMember) =>
    activeManagers.length === 1 && activeManagers[0].user_id === member.user_id;
  // Team warnings change with the team, so read the project again after a change.
  const refreshProject = () =>
    getProject(projectId)
      .then(setProject)
      .catch(() => undefined);
  const memberIds = useMemo(
    () => new Set(members.map((member) => member.user_id)),
    [members],
  );
  const roleName = (id: string) =>
    roles.find((role) => role.id === id)?.name ?? "the chosen role";
  const results = useMemo(() => {
    const text = query.trim().toLowerCase();
    if (text.length < 2) return [];
    return directory
      .filter(
        (person) =>
          person.name.toLowerCase().includes(text) ||
          person.email.toLowerCase().includes(text),
      )
      .slice(0, 12);
  }, [directory, query]);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!picked) return;
    setAdding(true);
    setError("");
    setNotice("");
    try {
      setMembers(await setMember(projectId, picked.id, newRole));
      setNotice(`${picked.name} was added as ${roleName(newRole)}.`);
      void refreshProject();
      setPicked(null);
      setQuery("");
    } catch (failure) {
      setError(errorText(failure, "The member could not be added."));
    } finally {
      setAdding(false);
    }
  }

  async function changeRole(member: ProjectMember, roleId: string) {
    setSavingUserId(member.user_id);
    setError("");
    setNotice("");
    try {
      setMembers(await setMember(projectId, member.user_id, roleId));
      setNotice(`${member.name} is now ${roleName(roleId)}.`);
      void refreshProject();
    } catch (failure) {
      setError(errorText(failure, "The role could not be changed."));
    } finally {
      setSavingUserId(null);
    }
  }

  async function confirmRemove() {
    if (!toRemove) return;
    setRemoving(true);
    setRemoveError("");
    try {
      await removeMember(projectId, toRemove.user_id);
      setMembers((current) =>
        current.filter((item) => item.user_id !== toRemove.user_id),
      );
      setNotice(`${toRemove.name} was removed from the project.`);
      void refreshProject();
      const removedSelf = toRemove.user_id === user?.id;
      setToRemove(null);
      if (removedSelf) window.location.assign("/dashboard");
    } catch (failure) {
      setRemoveError(errorText(failure, "The member could not be removed."));
    } finally {
      setRemoving(false);
    }
  }

  const sorted = [...members].sort(
    (a, b) =>
      projectRoles.indexOf(a.workflow_role as ProjectRole) -
        projectRoles.indexOf(b.workflow_role as ProjectRole) ||
      a.name.localeCompare(b.name),
  );

  return (
    <PageFrame
      back={{ href: `/projects/${projectId}`, label: "Back to project" }}
      eyebrow="PROJECT TEAM"
      title={project ? `${project.name} — team` : "Project team"}
      lead="Each person has one role in this project. The same person can hold a different role in another project."
    >
      {state === "loading" && <p className="admin-muted">Loading team…</p>}
      {state === "unavailable" && (
        <p className="admin-notice">
          Team management becomes available when sign-in is switched on for this
          server.
        </p>
      )}
      {state === "ready" && <ProjectNotices project={project} />}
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

      {state === "ready" && canManage && (
        <form className="admin-card team-add" onSubmit={add}>
          <h2>Add a member</h2>
          <div className="team-add-row">
            <div className="team-search">
              <label htmlFor="member-search">Person</label>
              {picked ? (
                <div className="team-picked">
                  <span>
                    <strong>{picked.name}</strong>
                    <small>{picked.email}</small>
                  </span>
                  <button
                    type="button"
                    className="admin-link"
                    onClick={() => setPicked(null)}
                  >
                    Change
                  </button>
                </div>
              ) : (
                <input
                  id="member-search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search by name or email"
                  autoComplete="off"
                  role="combobox"
                  aria-expanded={results.length > 0}
                  aria-controls="member-results"
                />
              )}
              {!picked && query.trim().length >= 2 && (
                <ul
                  id="member-results"
                  className="team-results"
                  role="listbox"
                  aria-label="Matching people"
                >
                  {results.length === 0 && (
                    <li className="team-results-note">
                      No active user matches. An Admin can add new users.
                    </li>
                  )}
                  {results.map((person) => {
                    const already = memberIds.has(person.id);
                    return (
                      <li key={person.id} role="option" aria-selected={false}>
                        <button
                          type="button"
                          disabled={already}
                          onClick={() => setPicked(person)}
                        >
                          <strong>{person.name}</strong>
                          <small>
                            {person.email}
                            {already ? " · already a member" : ""}
                          </small>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <div>
              <label htmlFor="member-role">Project role</label>
              <select
                id="member-role"
                value={newRole}
                onChange={(event) => setNewRole(event.target.value)}
              >
                {roles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              className="admin-primary"
              disabled={!picked || !newRole || adding}
            >
              {adding ? "Adding…" : "Add to project"}
            </button>
          </div>
          {roleHelp[
            roles.find((role) => role.id === newRole)
              ?.workflow_role as ProjectRole
          ] && (
            <p className="admin-muted team-role-help">
              {
                roleHelp[
                  roles.find((role) => role.id === newRole)
                    ?.workflow_role as ProjectRole
                ]
              }
              .
            </p>
          )}
        </form>
      )}

      {state === "ready" && (
        <section className="admin-card" aria-labelledby="members-title">
          <div className="admin-card-head">
            <h2 id="members-title">Members</h2>
            <span className="admin-count">{members.length}</span>
          </div>
          {members.length === 0 ? (
            <p className="admin-muted">
              Nobody is in this project yet.
              {canManage ? " Add the first member above." : ""}
            </p>
          ) : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">Person</th>
                  <th scope="col">Project role</th>
                  {canManage && (
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {sorted.map((member) => (
                  <tr key={member.user_id}>
                    <td>
                      <strong>{member.name}</strong>
                      {member.user_id === user?.id && (
                        <span className="admin-you">You</span>
                      )}
                      {!member.is_active && (
                        <span className="admin-status admin-status-inactive">
                          Deactivated
                        </span>
                      )}
                      <small>{member.email}</small>
                    </td>
                    <td>
                      {canManage ? (
                        <select
                          aria-label={`Project role for ${member.name}`}
                          value={member.role_id}
                          disabled={savingUserId === member.user_id || isLastManager(member)}
                          title={isLastManager(member) ? "The last active Project Manager keeps this role. Add another Project Manager first." : undefined}
                          onChange={(event) =>
                            void changeRole(member, event.target.value)
                          }
                        >
                          {!roles.some((role) => role.id === member.role_id) && (
                            <option value={member.role_id}>
                              {member.role_name}
                            </option>
                          )}
                          {roles.map((role) => (
                            <option key={role.id} value={role.id}>
                              {role.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="admin-role">{member.role_name}</span>
                      )}
                    </td>
                    {canManage && (
                      <td className="admin-actions-cell">
                        <button
                          type="button"
                          className="admin-link admin-link-danger"
                          disabled={isLastManager(member)}
                          title={isLastManager(member) ? "The last active Project Manager cannot be removed. Add another Project Manager first." : undefined}
                          onClick={() => {
                            setRemoveError("");
                            setToRemove(member);
                          }}
                        >
                          Remove
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {state === "ready" && (
        <ScopeDefaults projectId={projectId} members={members} canManage={canManage} />
      )}

      {toRemove && (
        <ConfirmDialog
          title={`Remove ${toRemove.name}?`}
          confirmLabel="Remove from project"
          busyLabel="Removing…"
          danger
          busy={removing}
          error={removeError}
          onCancel={() => setToRemove(null)}
          onConfirm={() => void confirmRemove()}
        >
          <p>
            {toRemove.user_id === user?.id
              ? "You are removing yourself. You will lose access to this project."
              : `${toRemove.name} will no longer see this project or its documents. Their past work and versions stay.`}
          </p>
        </ConfirmDialog>
      )}
    </PageFrame>
  );
}
