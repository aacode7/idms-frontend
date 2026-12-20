"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  ApiError,
  createUser,
  getUserProjects,
  listEntries,
  listUsers,
  resendInvite,
  sendPasswordReset,
  setUserProjects,
  unlockUser,
  updateUser,
} from "../../lib/auth/api";
import { listProjects } from "../../lib/api/projects";
import { useAuth } from "../../lib/auth/session";
import { roleOptions, useRoles } from "../../lib/roles";
import { DataTable, type Column } from "../data-table";
import { AdminTabs } from "./admin-tabs";
import {
  type ListEntry,
  type ManagedUser,
  type UserProject,
  type UserRole,
  type UserStatus,
} from "../../types/auth";
import {
  ConfirmDialog,
  errorText,
  formatDateTime,
  PageFrame,
} from "./page-frame";

const statusLabels: Record<UserStatus, string> = {
  active: "Active",
  invited: "Invited",
  locked: "Locked",
  inactive: "Deactivated",
};

type Editing = {
  user: ManagedUser | null;
  name: string;
  email: string;
  role: UserRole;
  company_id: string;
  location_id: string;
  /** Project memberships: null while loading, or when they could not be loaded. */
  projects: UserProject[] | null;
  /** Project id -> chosen role ("" = not a member), only for changed rows. */
  projectChanges: Record<string, string>;
};
type Pending = {
  kind: "deactivate" | "activate" | "reset" | "invite";
  user: ManagedUser;
} | null;

export function UsersAdmin() {
  const { mode, user: me, can } = useAuth();
  const { roles, label: roleLabel } = useRoles();
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [companies, setCompanies] = useState<ListEntry[]>([]);
  const [locations, setLocations] = useState<ListEntry[]>([]);
  const [projectsError, setProjectsError] = useState("");
  const [state, setState] = useState<
    "loading" | "ready" | "forbidden" | "unavailable" | "error"
  >("loading");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState<UserStatus | "all">("all");
  const [menuUserId, setMenuUserId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const [pendingBusy, setPendingBusy] = useState(false);
  const [pendingError, setPendingError] = useState("");

  useEffect(() => {
    if (mode !== "enabled") {
      setState("unavailable");
      return;
    }
    if (!can("users.manage")) {
      setState("forbidden");
      return;
    }
    let cancelled = false;
    // Older servers have no company or location lists: the fields stay empty.
    listEntries("companies").then((values) => !cancelled && setCompanies(values)).catch(() => {});
    listEntries("locations").then((values) => !cancelled && setLocations(values)).catch(() => {});
    listUsers()
      .then((values) => {
        if (cancelled) return;
        setUsers(values);
        setState("ready");
      })
      .catch((failure) => {
        if (cancelled) return;
        if (failure instanceof ApiError && failure.status === 403) {
          setState("forbidden");
          return;
        }
        setState("error");
        setError(errorText(failure, "Users could not be loaded."));
      });
    return () => {
      cancelled = true;
    };
  }, [mode, can]);

  const companyName = useMemo(
    () => Object.fromEntries(companies.map((entry) => [entry.id, entry.name])),
    [companies],
  );
  const locationName = useMemo(
    () => Object.fromEntries(locations.map((entry) => [entry.id, entry.name])),
    [locations],
  );
  const statusFiltered = useMemo(
    () => users.filter((user) => statusFilter === "all" || user.status === statusFilter),
    [users, statusFilter],
  );
  const userColumns: Column<ManagedUser>[] = [
    {
      key: "name",
      label: "Name",
      required: true,
      sortValue: (user) => user.name,
      searchText: (user) => `${user.name} ${user.email}`,
      render: (user) => (
        <>
          <strong>{user.name}</strong>
          {user.id === me?.id && <span className="admin-you">You</span>}
          <small>{user.email}</small>
        </>
      ),
    },
    {
      key: "role",
      label: "Main role",
      sortValue: (user) => roleLabel(user.role),
      filter: {
        value: (user) => user.role,
        options: roleOptions(roles, { main: true }).map((role) => ({ value: role.key, label: role.name })),
      },
      render: (user) => <span className="admin-role">{roleLabel(user.role)}</span>,
    },
    {
      key: "company",
      label: "Company",
      sortValue: (user) => (user.company_id ? companyName[user.company_id] : null),
      searchText: (user) => (user.company_id ? companyName[user.company_id] : ""),
      filter: {
        value: (user) => user.company_id ?? "",
        options: companies.map((entry) => ({ value: entry.id, label: entry.name })),
      },
      render: (user) => (user.company_id ? companyName[user.company_id] : "—"),
    },
    {
      key: "location",
      label: "Location",
      sortValue: (user) => (user.location_id ? locationName[user.location_id] : null),
      filter: {
        value: (user) => user.location_id ?? "",
        options: locations.map((entry) => ({ value: entry.id, label: entry.name })),
      },
      render: (user) => (user.location_id ? locationName[user.location_id] : "—"),
    },
    {
      key: "status",
      label: "Status",
      sortValue: (user) => statusLabels[user.status] ?? user.status,
      render: (user) => (
        <span className={`admin-status admin-status-${user.status}`}>
          {statusLabels[user.status] ?? user.status}
        </span>
      ),
    },
    {
      key: "last_login",
      label: "Last sign-in",
      firstOrder: "desc",
      className: "admin-date",
      sortValue: (user) => (user.last_login_at ? new Date(user.last_login_at).getTime() : null),
      render: (user) => (user.status === "invited" ? "Not yet" : formatDateTime(user.last_login_at)),
    },
    {
      key: "actions",
      label: "Actions",
      required: true,
      srOnlyLabel: true,
      className: "admin-actions-cell",
      render: (user) => {
        const self = user.id === me?.id;
        return (
          <>
        <button
          type="button"
          className="admin-menu-button"
          aria-label={`Actions for ${user.name}`}
          aria-expanded={menuUserId === user.id}
          onClick={() =>
            setMenuUserId((current) =>
              current === user.id ? null : user.id,
            )
          }
        >
          •••
        </button>
        {menuUserId === user.id && (
          <div className="admin-menu" role="menu">
            <button
              type="button"
              role="menuitem"
              onClick={() => openEditor(user)}
            >
              Edit user
            </button>
            {user.status === "locked" && (
              <button
                type="button"
                role="menuitem"
                onClick={() => void unlock(user)}
              >
                Unlock account
              </button>
            )}
            {user.status === "invited" ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuUserId(null);
                  setPendingError("");
                  setPending({ kind: "invite", user });
                }}
              >
                Resend invitation
              </button>
            ) : (
              user.status !== "inactive" && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuUserId(null);
                    setPendingError("");
                    setPending({ kind: "reset", user });
                  }}
                >
                  Send password reset
                </button>
              )
            )}
            {!self && (
              <button
                type="button"
                role="menuitem"
                className={
                  user.status === "inactive"
                    ? ""
                    : "admin-menu-danger"
                }
                onClick={() => {
                  setMenuUserId(null);
                  setPendingError("");
                  setPending({
                    kind:
                      user.status === "inactive"
                        ? "activate"
                        : "deactivate",
                    user,
                  });
                }}
              >
                {user.status === "inactive"
                  ? "Reactivate"
                  : "Deactivate"}
              </button>
            )}
          </div>
        )}
          </>
        );
      },
    },
  ];

  const counts = useMemo(() => {
    const result: Record<UserStatus, number> = {
      active: 0,
      invited: 0,
      locked: 0,
      inactive: 0,
    };
    for (const user of users) result[user.status] += 1;
    return result;
  }, [users]);

  const replace = (saved: ManagedUser) =>
    setUsers((current) => {
      const exists = current.some((user) => user.id === saved.id);
      return exists
        ? current.map((user) => (user.id === saved.id ? saved : user))
        : [...current, saved];
    });

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    setSaving(true);
    setFormError("");
    const projectChanges = Object.entries(editing.projectChanges).map(([project_id, role]) => ({
      project_id,
      role: role || null,
    }));
    try {
      if (editing.user) {
        const user = editing.user;
        const changes: Parameters<typeof updateUser>[1] = { name: editing.name.trim() };
        if (editing.role !== user.role) changes.role = editing.role;
        if (editing.company_id !== (user.company_id ?? "")) changes.company_id = editing.company_id || null;
        if (editing.location_id !== (user.location_id ?? "")) changes.location_id = editing.location_id || null;
        const saved = await updateUser(user.id, changes);
        replace(saved);
        if (projectChanges.length) await setUserProjects(user.id, projectChanges);
        setNotice(`${saved.name} was updated.`);
      } else {
        const saved = await createUser({
          name: editing.name.trim(),
          email: editing.email.trim(),
          role: editing.role,
          company_id: editing.company_id || null,
          location_id: editing.location_id || null,
        });
        replace(saved);
        if (projectChanges.length) {
          try {
            await setUserProjects(saved.id, projectChanges);
          } catch (failure) {
            setEditing(null);
            setError(
              `${saved.name} was invited, but their projects were not saved: ${errorText(failure, "try again from Edit user")}.`,
            );
            return;
          }
        }
        setNotice(
          `${saved.name} was invited. They will get an email at ${saved.email} to set their password.`,
        );
      }
      setEditing(null);
    } catch (failure) {
      setFormError(
        failure instanceof ApiError && failure.status === 409
          ? "A user with this email already exists."
          : errorText(failure, "The user could not be saved."),
      );
    } finally {
      setSaving(false);
    }
  }

  async function unlock(user: ManagedUser) {
    setMenuUserId(null);
    setError("");
    try {
      replace(await unlockUser(user.id));
      setNotice(`${user.name} can sign in again.`);
    } catch (failure) {
      setError(errorText(failure, "The account could not be unlocked."));
    }
  }

  async function runPending() {
    if (!pending) return;
    setPendingBusy(true);
    setPendingError("");
    const { kind, user } = pending;
    try {
      if (kind === "deactivate" || kind === "activate") {
        replace(await updateUser(user.id, { is_active: kind === "activate" }));
        setNotice(
          kind === "activate"
            ? `${user.name} was reactivated.`
            : `${user.name} was deactivated and signed out everywhere.`,
        );
      } else if (kind === "reset") {
        await sendPasswordReset(user.id);
        setNotice(`A password reset link was sent to ${user.email}.`);
      } else {
        await resendInvite(user.id);
        setNotice(`A new invitation was sent to ${user.email}.`);
      }
      setPending(null);
    } catch (failure) {
      setPendingError(errorText(failure, "That did not work. Try again."));
    } finally {
      setPendingBusy(false);
    }
  }

  const openEditor = (user: ManagedUser | null) => {
    setMenuUserId(null);
    setFormError("");
    setProjectsError("");
    setEditing(
      user
        ? {
            user,
            name: user.name,
            email: user.email,
            role: user.role,
            company_id: user.company_id ?? "",
            location_id: user.location_id ?? "",
            projects: null,
            projectChanges: {},
          }
        : {
            user: null,
            name: "",
            email: "",
            role: "editor",
            company_id: "",
            location_id: "",
            projects: null,
            projectChanges: {},
          },
    );
    const loading: Promise<UserProject[]> = user
      ? getUserProjects(user.id)
      : listProjects().then((all) =>
          all // regular projects only: quick merges have their own list
            .map((project) => ({ project_id: project.id, project_name: project.name, role: null }))
            .sort((a, b) => a.project_name.localeCompare(b.project_name)),
        );
    loading
      .then((projects) =>
        setEditing((current) =>
          current && current.user?.id === user?.id ? { ...current, projects } : current,
        ),
      )
      .catch((failure) => setProjectsError(errorText(failure, "Projects could not be loaded.")));
  };

  const projectRole = (project: UserProject) =>
    editing?.projectChanges[project.project_id] ?? project.role ?? "";

  function chooseProjectRole(project: UserProject, role: string) {
    setEditing((current) => {
      if (!current) return current;
      const projectChanges = { ...current.projectChanges };
      if (role === (project.role ?? "")) delete projectChanges[project.project_id];
      else projectChanges[project.project_id] = role;
      return { ...current, projectChanges };
    });
  }

  const pendingCopy =
    pending &&
    {
      deactivate: {
        title: `Deactivate ${pending.user.name}?`,
        body: "They are signed out at once and can no longer sign in. Their projects, documents and history stay. You can reactivate them later.",
        confirm: "Deactivate",
        busy: "Deactivating…",
        danger: true,
      },
      activate: {
        title: `Reactivate ${pending.user.name}?`,
        body: "They can sign in again with their existing password and see the projects they belong to.",
        confirm: "Reactivate",
        busy: "Reactivating…",
        danger: false,
      },
      reset: {
        title: `Send a password reset to ${pending.user.name}?`,
        body: `An email with a one-time link goes to ${pending.user.email}. Their current password keeps working until they set a new one.`,
        confirm: "Send reset link",
        busy: "Sending…",
        danger: false,
      },
      invite: {
        title: `Resend the invitation to ${pending.user.name}?`,
        body: `A new invitation goes to ${pending.user.email}. Earlier invitation links stop working.`,
        confirm: "Resend invitation",
        busy: "Sending…",
        danger: false,
      },
    }[pending.kind];

  return (
    <PageFrame
      back={{ href: "/dashboard", label: "Dashboard" }}
      eyebrow="ADMIN"
      title="Users"
      lead="Invite people, set their main role, company, location and projects, and control who can sign in."
      actions={
        state === "ready" ? (
          <button
            type="button"
            className="admin-primary"
            onClick={() => openEditor(null)}
          >
            ＋ Invite user
          </button>
        ) : undefined
      }
    >
      <AdminTabs />
      {state === "loading" && <p className="admin-muted">Loading users…</p>}
      {state === "unavailable" && (
        <p className="admin-notice">
          User management becomes available when sign-in is switched on for this
          server.
        </p>
      )}
      {state === "forbidden" && (
        <p className="admin-notice admin-notice-error" role="alert">
          Only Admins can manage users.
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

      {state === "ready" && (
        <section className="admin-card" aria-label="All users">
          <DataTable
            id="users"
            label="Users"
            columns={userColumns}
            rows={statusFiltered}
            rowKey={(user) => user.id}
            emptyText="No users match."
            noMatchText="No users match."
            searchLabel="Search users"
            searchPlaceholder="Search by name or email"
            defaultSort={{ key: "name", order: "asc" }}
            toolbar={
              <div className="admin-filters" role="group" aria-label="Status">
                {(
                  ["all", "active", "invited", "locked", "inactive"] as const
                ).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={statusFilter === value}
                    onClick={() => setStatusFilter(value)}
                  >
                    {value === "all" ? "All" : statusLabels[value]}
                    <span>{value === "all" ? users.length : counts[value]}</span>
                  </button>
                ))}
              </div>
            }
          />
        </section>
      )}

      {editing && (
        <div className="delete-backdrop" role="presentation">
          <form
            className="delete-dialog admin-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="user-form-title"
            onSubmit={save}
          >
            <h2 id="user-form-title">
              {editing.user ? `Edit ${editing.user.name}` : "Invite a user"}
            </h2>
            {!editing.user && (
              <p>
                They get an email with a link to set their own password. You
                never see or choose it.
              </p>
            )}
            <div className="admin-form">
              <label htmlFor="user-name">Full name</label>
              <input
                id="user-name"
                value={editing.name}
                onChange={(event) =>
                  setEditing({ ...editing, name: event.target.value })
                }
                maxLength={120}
                required
                autoFocus
              />
              <label htmlFor="user-email">Work email</label>
              <input
                id="user-email"
                type="email"
                value={editing.email}
                onChange={(event) =>
                  setEditing({ ...editing, email: event.target.value })
                }
                disabled={Boolean(editing.user)}
                required
              />
              <label htmlFor="user-role">Main role</label>
              <select
                id="user-role"
                value={editing.role}
                disabled={editing.user?.id === me?.id}
                onChange={(event) =>
                  setEditing({
                    ...editing,
                    role: event.target.value as UserRole,
                  })
                }
              >
                {roleOptions(roles, { main: true, keep: editing.user?.role }).map((role) => (
                  <option key={role.key} value={role.key}>
                    {role.name}
                  </option>
                ))}
              </select>
              <p className="admin-field-hint">
                {editing.user?.id === me?.id
                  ? "You cannot change your own role."
                  : editing.role === "admin"
                    ? "Admins manage users, projects and teams across IDMS."
                    : "The default role. Each project can still give them a different role."}
              </p>
              <label htmlFor="user-company">Company</label>
              <select
                id="user-company"
                value={editing.company_id}
                onChange={(event) => setEditing({ ...editing, company_id: event.target.value })}
              >
                <option value="">Not set</option>
                {companies
                  .filter((entry) => entry.is_active || entry.id === editing.user?.company_id)
                  .map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name}
                      {entry.is_active ? "" : " (deactivated)"}
                    </option>
                  ))}
              </select>
              <label htmlFor="user-location">Location</label>
              <select
                id="user-location"
                value={editing.location_id}
                onChange={(event) => setEditing({ ...editing, location_id: event.target.value })}
              >
                <option value="">Not set</option>
                {locations
                  .filter((entry) => entry.is_active || entry.id === editing.user?.location_id)
                  .map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name}
                      {entry.is_active ? "" : " (deactivated)"}
                    </option>
                  ))}
              </select>
              {companies.length + locations.length === 0 && (
                <p className="admin-field-hint">
                  Add companies and locations on the <a href="/admin/lists">Companies and locations</a> page.
                </p>
              )}
            </div>
            <fieldset className="user-projects">
              <legend>Projects</legend>
              {projectsError ? (
                <p className="delete-error" role="alert">
                  {projectsError}
                </p>
              ) : editing.projects === null ? (
                <p className="admin-muted">Loading projects…</p>
              ) : editing.projects.length === 0 ? (
                <p className="admin-muted">There are no projects yet.</p>
              ) : (
                <ul>
                  {editing.projects.map((project) => {
                    const value = projectRole(project);
                    return (
                      <li
                        key={project.project_id}
                        className={project.project_id in editing.projectChanges ? "user-project-changed" : ""}
                      >
                        <label htmlFor={`user-project-${project.project_id}`}>{project.project_name}</label>
                        <select
                          id={`user-project-${project.project_id}`}
                          value={value}
                          onChange={(event) => chooseProjectRole(project, event.target.value)}
                        >
                          <option value="">Not a member</option>
                          {roleOptions(roles, { main: false, keep: project.role }).map((role) => (
                            <option key={role.key} value={role.key}>
                              {role.name}
                            </option>
                          ))}
                        </select>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="admin-field-hint">
                Each change is logged, as on the project&apos;s Team page.
              </p>
            </fieldset>
            {formError && (
              <p className="delete-error" role="alert">
                {formError}
              </p>
            )}
            <div>
              <button
                className="secondary"
                type="button"
                disabled={saving}
                onClick={() => setEditing(null)}
              >
                Cancel
              </button>
              <button className="admin-primary" disabled={saving}>
                {saving
                  ? "Saving…"
                  : editing.user
                    ? "Save changes"
                    : "Send invitation"}
              </button>
            </div>
          </form>
        </div>
      )}

      {pending && pendingCopy && (
        <ConfirmDialog
          title={pendingCopy.title}
          confirmLabel={pendingCopy.confirm}
          busyLabel={pendingCopy.busy}
          danger={pendingCopy.danger}
          busy={pendingBusy}
          error={pendingError}
          onCancel={() => setPending(null)}
          onConfirm={() => void runPending()}
        >
          <p>{pendingCopy.body}</p>
        </ConfirmDialog>
      )}
    </PageFrame>
  );
}
