"use client";

import { FormEvent, useEffect, useState } from "react";
import { ApiError, errorText } from "../../lib/api/client";
import {
  createRole,
  deleteRole,
  listRoles,
  updateRole,
} from "../../lib/auth/api";
import { useAuth } from "../../lib/auth/session";
import {
  moduleLabels,
  permissionActions,
  permissionModules,
  roleLabels,
  userRoles,
  type Permission,
  type PermissionMap,
  type PermissionModule,
  type Role,
  type UserRole,
} from "../../types/auth";
import { ConfirmDialog, PageFrame } from "./page-frame";

type Draft = {
  role: Role | null;
  name: string;
  workflow_role: UserRole;
  is_active: boolean;
  permissions: Record<PermissionModule, Permission>;
};

const none = (): Permission => ({
  scope: "own",
  view: false,
  create: false,
  edit: false,
  delete: false,
  approve: false,
});

const fullMap = (permissions: PermissionMap = {}) =>
  Object.fromEntries(
    permissionModules.map((module) => [
      module,
      { ...none(), ...permissions[module] },
    ]),
  ) as Record<PermissionModule, Permission>;

const actionLabels = {
  view: "View",
  create: "Create",
  edit: "Edit",
  delete: "Delete",
  approve: "Approve",
};

/** Roles and their permissions per module (FRS 3.3). */
export function RolesAdmin() {
  const { mode, user, can } = useAuth();
  const [roles, setRoles] = useState<Role[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [toDelete, setToDelete] = useState<Role | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const canCreate = can("roles_users", "create");
  const canEdit = can("roles_users", "edit");
  const canDelete = can("roles_users", "delete");

  useEffect(() => {
    if (mode === "checking") return;
    listRoles()
      .then((value) => setRoles(value.roles))
      .catch((failure) =>
        setError(
          failure instanceof ApiError && failure.status === 403
            ? "Your role cannot see roles."
            : errorText(failure, "Roles could not be loaded."),
        ),
      );
  }, [mode]);

  const open = (role: Role | null) => {
    setFormError("");
    setDraft(
      role
        ? {
            role,
            name: role.name,
            workflow_role: role.workflow_role,
            is_active: role.is_active,
            permissions: fullMap(role.permissions),
          }
        : {
            role: null,
            name: "",
            workflow_role: "editor",
            is_active: true,
            permissions: fullMap(),
          },
    );
  };

  const setPermission = (
    module: PermissionModule,
    change: Partial<Permission>,
  ) =>
    setDraft((current) => {
      if (!current) return current;
      const next = { ...current.permissions[module], ...change };
      // Nobody can change what they may not open: the other rights need View.
      if (change.view === false) Object.assign(next, { create: false, edit: false, delete: false, approve: false });
      else if (permissionActions.some((action) => next[action])) next.view = true;
      return { ...current, permissions: { ...current.permissions, [module]: next } };
    });

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    setSaving(true);
    setFormError("");
    const body = {
      name: draft.name.trim(),
      workflow_role: draft.workflow_role,
      is_active: draft.is_active,
      permissions: draft.permissions,
    };
    try {
      const saved = draft.role
        ? await updateRole(draft.role.id, body)
        : await createRole(body);
      setRoles((list) =>
        (list ?? []).some((role) => role.id === saved.id)
          ? (list ?? []).map((role) => (role.id === saved.id ? saved : role))
          : [...(list ?? []), saved],
      );
      setNotice(`${saved.name} was saved.`);
      setDraft(null);
    } catch (failure) {
      setFormError(errorText(failure, "The role could not be saved."));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!toDelete) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteRole(toDelete.id);
      setRoles((list) => (list ?? []).filter((role) => role.id !== toDelete.id));
      setNotice(`${toDelete.name} was deleted.`);
      setToDelete(null);
    } catch (failure) {
      setDeleteError(errorText(failure, "The role could not be deleted."));
    } finally {
      setDeleting(false);
    }
  }

  const system = Boolean(draft?.role?.is_system);

  return (
    <PageFrame
      back={{ href: "/dashboard", label: "Home" }}
      eyebrow="ADMIN"
      title="Roles"
      lead="Each role acts as one workflow position and has its own rights per module. “Own” limits a right to the projects the person belongs to."
      actions={
        roles && canCreate ? (
          <button type="button" className="admin-primary" onClick={() => open(null)}>
            ＋ Add role
          </button>
        ) : undefined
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
      {!roles && !error && <p className="admin-muted">Loading roles…</p>}
      {roles && (
        <section className="admin-card" aria-label="Roles">
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">Role</th>
                <th scope="col">Acts as</th>
                <th scope="col">People</th>
                <th scope="col">Status</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {roles.map((role) => (
                <tr key={role.id}>
                  <td>
                    <strong>{role.name}</strong>
                    {role.is_system && <span className="admin-you">Built-in</span>}
                  </td>
                  <td>{roleLabels[role.workflow_role] ?? role.workflow_role}</td>
                  <td>{role.user_count}</td>
                  <td>
                    <span
                      className={`admin-status admin-status-${role.is_active ? "active" : "inactive"}`}
                    >
                      {role.is_active ? "Active" : "Deactivated"}
                    </span>
                  </td>
                  <td className="admin-actions-cell">
                    <div className="admin-row-actions">
                      {canEdit && (
                        <button type="button" className="secondary" onClick={() => open(role)}>
                          Edit
                        </button>
                      )}
                      {canDelete && !role.is_system && (
                        <button
                          type="button"
                          className="danger-link"
                          onClick={() => {
                            setDeleteError("");
                            setToDelete(role);
                          }}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {draft && (
        <div className="delete-backdrop" role="presentation">
          <form
            className="delete-dialog admin-dialog roles-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="role-form-title"
            onSubmit={save}
          >
            <h2 id="role-form-title">
              {draft.role ? `Edit ${draft.role.name}` : "Add a role"}
            </h2>
            <div className="admin-form roles-form-head">
              <div>
                <label htmlFor="role-name">Name</label>
                <input
                  id="role-name"
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                  maxLength={100}
                  required
                  autoFocus
                />
              </div>
              <div>
                <label htmlFor="role-workflow">Acts as (workflow position)</label>
                <select
                  id="role-workflow"
                  value={draft.workflow_role}
                  disabled={system}
                  onChange={(event) =>
                    setDraft({ ...draft, workflow_role: event.target.value as UserRole })
                  }
                >
                  {userRoles.map((role) => (
                    <option key={role} value={role}>
                      {roleLabels[role]}
                    </option>
                  ))}
                </select>
              </div>
              <label className="admin-check">
                <input
                  type="checkbox"
                  checked={draft.is_active}
                  disabled={system}
                  onChange={(event) => setDraft({ ...draft, is_active: event.target.checked })}
                />
                Active
              </label>
            </div>
            {!system && draft.is_active === false && (
              <p className="admin-field-hint" role="note">
                Deactivating blocks everyone whose main role this is at once: they are
                signed out and their open chapters are closed. People who hold it as a
                project role lose access to that project only.
              </p>
            )}
            {system && (
              <p className="admin-field-hint">
                Built-in roles keep their workflow position and cannot be
                deactivated. Their rights can still change.
              </p>
            )}
            <div className="roles-matrix-wrap" tabIndex={0} role="region" aria-label="Rights per module">
              <table className="roles-matrix">
                <thead>
                  <tr>
                    <th scope="col">Module</th>
                    <th scope="col">Scope</th>
                    {permissionActions.map((action) => (
                      <th key={action} scope="col">
                        {actionLabels[action]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {permissionModules.map((module) => {
                    const permission = draft.permissions[module];
                    return (
                      <tr key={module}>
                        <th scope="row">{moduleLabels[module]}</th>
                        <td>
                          <select
                            aria-label={`${moduleLabels[module]} scope`}
                            value={permission.scope}
                            onChange={(event) =>
                              setPermission(module, {
                                scope: event.target.value as "all" | "own",
                              })
                            }
                          >
                            <option value="all">All</option>
                            <option value="own">Own</option>
                          </select>
                        </td>
                        {permissionActions.map((action) => (
                          <td key={action}>
                            <input
                              type="checkbox"
                              aria-label={`${moduleLabels[module]}: ${actionLabels[action]}`}
                              checked={permission[action]}
                              onChange={(event) =>
                                setPermission(module, { [action]: event.target.checked })
                              }
                            />
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {draft.role?.id === user?.role_id && (
              <p className="admin-field-hint">
                This is your own role. You cannot remove your own right to edit
                roles.
              </p>
            )}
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
                onClick={() => setDraft(null)}
              >
                Cancel
              </button>
              <button className="admin-primary" disabled={saving}>
                {saving ? "Saving…" : "Save role"}
              </button>
            </div>
          </form>
        </div>
      )}

      {toDelete && (
        <ConfirmDialog
          title={`Delete ${toDelete.name}?`}
          confirmLabel="Delete role"
          busyLabel="Deleting…"
          danger
          busy={deleting}
          error={deleteError}
          onCancel={() => setToDelete(null)}
          onConfirm={() => void remove()}
        >
          <p>
            A role still given to people cannot be deleted. Deactivate it
            instead, or give those people another role first.
          </p>
        </ConfirmDialog>
      )}
    </PageFrame>
  );
}
