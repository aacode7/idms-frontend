"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import {
  ApiError,
  listMembers,
  removeMember,
  searchDirectory,
  setMember,
} from "../../lib/auth/api";
import { getProject } from "../../lib/api/projects";
import { useAuth } from "../../lib/auth/session";
import {
  type DirectoryUser,
  type ProjectMember,
  type ProjectRole,
} from "../../types/auth";
import { roleOptions, roleOrder, useRoles } from "../../lib/roles";
import { projectCan, type Project } from "../../types/contracts";
import { ConfirmDialog, errorText, formatDateTime, PageFrame } from "../admin/page-frame";
import { DataTable, type Column } from "../data-table";
import { TeamDefaults } from "./team-defaults";

const roleHelp: Record<string, string> = {
  project_manager: "Plans the document list, assigns the team, tracks dates",
  editor: "Writes and revises documents, sends them for review",
  reviewer: "Checks documents, comments, returns or forwards them",
  approver: "Approves or rejects documents",
};

export function ProjectTeam() {
  const { projectId } = useParams<{ projectId: string }>();
  const { mode, user } = useAuth();
  const { roles, label: roleLabel } = useRoles();
  const choices = useMemo(() => roleOptions(roles, { main: false }), [roles]);
  const [project, setProject] = useState<Project | null>(null);
  const [members, setMembers] = useState<ProjectMember[]>([]);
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
  const [results, setResults] = useState<DirectoryUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<DirectoryUser | null>(null);
  const [newRole, setNewRole] = useState<ProjectRole>("editor");
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getProject(projectId), listMembers(projectId)])
      .then(([loadedProject, loadedMembers]) => {
        if (cancelled) return;
        setProject(loadedProject);
        setMembers(loadedMembers);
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

  const canManage =
    mode === "enabled" && projectCan(project, "project.team.manage");
  const memberIds = useMemo(
    () => new Set(members.map((member) => member.user.id)),
    [members],
  );

  useEffect(() => {
    if (!canManage || picked) return;
    const text = query.trim();
    if (text.length < 2) {
      setResults([]);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      searchDirectory(text)
        .then((found) => {
          if (!cancelled) setResults(found);
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, canManage, picked]);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!picked) return;
    setAdding(true);
    setError("");
    setNotice("");
    try {
      const member = await setMember(projectId, picked.id, newRole);
      setMembers((current) => [
        ...current.filter((item) => item.user.id !== member.user.id),
        member,
      ]);
      setNotice(`${picked.name} was added as ${roleLabel(newRole)}.`);
      setPicked(null);
      setQuery("");
      setResults([]);
    } catch (failure) {
      setError(errorText(failure, "The member could not be added."));
    } finally {
      setAdding(false);
    }
  }

  async function changeRole(member: ProjectMember, role: ProjectRole) {
    setSavingUserId(member.user.id);
    setError("");
    setNotice("");
    try {
      const saved = await setMember(projectId, member.user.id, role);
      setMembers((current) =>
        current.map((item) => (item.user.id === saved.user.id ? saved : item)),
      );
      setNotice(`${member.user.name} is now ${roleLabel(role)}.`);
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
      await removeMember(projectId, toRemove.user.id);
      setMembers((current) =>
        current.filter((item) => item.user.id !== toRemove.user.id),
      );
      setNotice(`${toRemove.user.name} was removed from the project.`);
      const removedSelf = toRemove.user.id === user?.id;
      setToRemove(null);
      if (removedSelf) window.location.assign("/dashboard");
    } catch (failure) {
      setRemoveError(errorText(failure, "The member could not be removed."));
    } finally {
      setRemoving(false);
    }
  }

  const teamColumns: Column<ProjectMember>[] = [
    {
      key: "person",
      label: "Person",
      required: true,
      sortValue: (member) => member.user.name,
      searchText: (member) => `${member.user.name} ${member.user.email}`,
      render: (member) => (
        <>
          <strong>{member.user.name}</strong>
          {member.user.id === user?.id && <span className="admin-you">You</span>}
          <small>{member.user.email}</small>
        </>
      ),
    },
    {
      key: "role",
      label: "Project role",
      // Workflow order (Project Manager first), then name.
      sortValue: (member) =>
        `${String(roleOrder(member.role, roles)).padStart(3, "0")} ${member.user.name.toLowerCase()}`,
      filter: {
        value: (member) => member.role,
        options: roleOptions(roles, { main: false }).map((role) => ({ value: role.key, label: role.name })),
      },
      render: (member) =>
        canManage ? (
          <select
            aria-label={`Project role for ${member.user.name}`}
            value={member.role}
            disabled={savingUserId === member.user.id}
            onChange={(event) => void changeRole(member, event.target.value as ProjectRole)}
          >
            {roleOptions(roles, { main: false, keep: member.role }).map((role) => (
              <option key={role.key} value={role.key}>
                {role.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="admin-role">{roleLabel(member.role)}</span>
        ),
    },
    {
      key: "added",
      label: "Added",
      defaultHidden: true,
      firstOrder: "desc",
      className: "admin-date",
      sortValue: (member) => (member.added_at ? new Date(member.added_at).getTime() : null),
      render: (member) => formatDateTime(member.added_at),
    },
    ...(canManage
      ? [
          {
            key: "actions",
            label: "Actions",
            required: true,
            srOnlyLabel: true,
            className: "admin-actions-cell",
            render: (member: ProjectMember) => (
              <button
                type="button"
                className="admin-link admin-link-danger"
                onClick={() => {
                  setRemoveError("");
                  setToRemove(member);
                }}
              >
                Remove
              </button>
            ),
          },
        ]
      : []),
  ];

  return (
    <PageFrame
      back={{ href: `/projects/${projectId}`, label: "Back to project" }}
      eyebrow="PROJECT TEAM"
      title={project ? `${project.name} — team` : "Project team"}
      lead="Each person has one role in this project. The same person can hold a different role in another project. A project can have more than one Project Manager."
    >
      {state === "loading" && <p className="admin-muted">Loading team…</p>}
      {project?.read_only_reason && (
        <p className="admin-notice" role="note">
          {project.read_only_reason}
        </p>
      )}
      {state === "unavailable" && (
        <p className="admin-notice">
          Team management becomes available when sign-in is switched on for this
          server.
        </p>
      )}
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
                  {searching && (
                    <li className="team-results-note">Searching…</li>
                  )}
                  {!searching && results.length === 0 && (
                    <li className="team-results-note">
                      No active user matches. Admins can invite new users.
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
                onChange={(event) =>
                  setNewRole(event.target.value as ProjectRole)
                }
              >
                {choices.map((role) => (
                  <option key={role.key} value={role.key}>
                    {role.name}
                  </option>
                ))}
              </select>
            </div>
            <button className="admin-primary" disabled={!picked || adding}>
              {adding ? "Adding…" : "Add to project"}
            </button>
          </div>
          <p className="admin-muted team-role-help">{roleHelp[newRole] ??
              `Works as ${roleLabel(choices.find((role) => role.key === newRole)?.base_role)}: ${
                roleHelp[choices.find((role) => role.key === newRole)?.base_role ?? ""]?.toLowerCase() ?? ""
              }`}.</p>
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
            <DataTable
              id="project-team"
              label="Team members"
              columns={teamColumns}
              rows={members}
              rowKey={(member) => member.user.id}
              emptyText="Nobody is in this project yet."
              noMatchText="No team members match."
              searchLabel="Search team members"
              searchPlaceholder="Search by name or email"
              defaultSort={{ key: "role", order: "asc" }}
            />
          )}
        </section>
      )}

      {state === "ready" && mode === "enabled" && (
        <TeamDefaults projectId={projectId} members={members} canManage={canManage} />
      )}

      {toRemove && (
        <ConfirmDialog
          title={`Remove ${toRemove.user.name}?`}
          confirmLabel="Remove from project"
          busyLabel="Removing…"
          danger
          busy={removing}
          error={removeError}
          onCancel={() => setToRemove(null)}
          onConfirm={() => void confirmRemove()}
        >
          <p>
            {toRemove.user.id === user?.id
              ? "You are removing yourself. You will lose access to this project."
              : `${toRemove.user.name} will no longer see this project or its documents. Their past work and versions stay.`}
          </p>
        </ConfirmDialog>
      )}
    </PageFrame>
  );
}
