"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { ApiError, createRole, listRoles, updateRole } from "../../lib/auth/api";
import { useAuth } from "../../lib/auth/session";
import { storeRole } from "../../lib/roles";
import { roleLabels, type RoleDefinition, type WorkflowRole } from "../../types/auth";
import { AdminTabs } from "./admin-tabs";
import { ConfirmDialog, errorText, PageFrame } from "./page-frame";

/** FRS 3.3: the actions of the permission grid. */
const ACTIONS = ["view", "create", "edit", "delete", "approve"] as const;
type Action = (typeof ACTIONS)[number];
const actionLabels: Record<Action, string> = {
  view: "View",
  create: "Create",
  edit: "Edit",
  delete: "Delete",
  approve: "Approve",
};

/** Permissions the Admin can switch (the server's access.EDITABLE). */
const EDITABLE = new Set([
  "projects.create",
  "merges.create",
  "project.edit",
  "project.delete",
  "project.team.manage",
  "content.write",
  "comment.create",
  "comment.address",
  "comment.close",
  "workflow.manage",
  "audit.read",
]);
/** Main-role permissions: they count when this is a person's main role. */
const MAIN_ROLE = new Set(["projects.create", "merges.create"]);

type Cell = { permissions: string[]; what: string };
type Module = { label: string; cells: Partial<Record<Action, Cell>> };

/** The grid: each module's actions and the permissions behind them. */
const MODULES: Module[] = [
  {
    label: "Projects",
    cells: {
      view: { permissions: ["project.read"], what: "open the projects they are a member of" },
      create: { permissions: ["projects.create"], what: "create and clone projects" },
      edit: {
        permissions: ["project.edit"],
        what: "change project details, options and status, and document options",
      },
      delete: { permissions: ["project.delete"], what: "delete projects" },
    },
  },
  {
    label: "Project team",
    cells: {
      view: { permissions: ["project.read"], what: "see the team" },
      edit: { permissions: ["project.team.manage"], what: "add, change and remove team members" },
    },
  },
  {
    label: "Documents",
    cells: {
      view: { permissions: ["content.read"], what: "view, download and compare documents" },
      edit: {
        permissions: ["content.write"],
        what: "upload, merge, edit, restore and export documents, and set document numbers",
      },
    },
  },
  {
    label: "Quick merges",
    cells: { create: { permissions: ["merges.create"], what: "merge documents outside a project" } },
  },
  {
    label: "Comments",
    cells: {
      view: { permissions: ["content.read"], what: "read comments" },
      create: { permissions: ["comment.create"], what: "start comment threads and reply" },
      edit: { permissions: ["comment.address"], what: "mark threads as addressed" },
      approve: { permissions: ["comment.close"], what: "close and reopen threads" },
    },
  },
  {
    label: "Workflow",
    cells: {
      create: { permissions: ["workflow.send"], what: "send documents for review and finalize them" },
      edit: { permissions: ["workflow.manage"], what: "reassign and recall any document" },
      approve: {
        permissions: ["workflow.review", "workflow.approve"],
        what: "review or approve documents",
      },
    },
  },
  {
    label: "Audit trail",
    cells: { view: { permissions: ["audit.read"], what: "see the project's audit trail" } },
  },
  {
    label: "Users and roles",
    cells: Object.fromEntries(
      (["view", "create", "edit", "delete"] as const).map((action) => [
        action,
        { permissions: ["users.manage"], what: "manage users, roles, companies and locations (Admin only)" },
      ]),
    ),
  },
];

const workflowRoles: WorkflowRole[] = ["project_manager", "editor", "reviewer", "approver"];

function describe(role: RoleDefinition) {
  if (role.key === "admin") return "Built-in · every permission";
  if (role.built_in) return "Built-in";
  return `Based on ${roleLabels[role.base_role]}`;
}

function sameSet(a: Set<string>, b: string[]) {
  return a.size === b.length && b.every((item) => a.has(item));
}

export function RolesAdmin() {
  const { mode, can } = useAuth();
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "forbidden" | "unavailable" | "error">("loading");
  const [selectedKey, setSelectedKey] = useState("project_manager");
  const [draft, setDraft] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [creating, setCreating] = useState<{ name: string; base_role: WorkflowRole } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [formError, setFormError] = useState("");
  const [confirm, setConfirm] = useState<"reset" | "deactivate" | null>(null);
  const [confirmError, setConfirmError] = useState("");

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
    listRoles()
      .then((values) => {
        if (cancelled) return;
        setRoles(values);
        setState("ready");
      })
      .catch((failure) => {
        if (cancelled) return;
        if (failure instanceof ApiError && failure.status === 403) {
          setState("forbidden");
          return;
        }
        setState("error");
        setError(errorText(failure, "Roles could not be loaded."));
      });
    return () => {
      cancelled = true;
    };
  }, [mode, can]);

  const selected = roles.find((role) => role.key === selectedKey) ?? roles[0];
  useEffect(() => {
    if (selected) setDraft(new Set(selected.permissions));
  }, [selected]);
  const dirty = selected ? !sameSet(draft, selected.permissions) : false;
  const locked = useMemo(() => new Set(selected?.locked ?? []), [selected]);

  function keep(saved: RoleDefinition) {
    setRoles((current) =>
      current.some((role) => role.key === saved.key)
        ? current.map((role) => (role.key === saved.key ? saved : role))
        : [...current, saved],
    );
    storeRole(saved);
  }

  function choose(key: string) {
    if (dirty && !window.confirm("Leave without saving the permission changes?")) return;
    setNotice("");
    setError("");
    setSelectedKey(key);
  }

  async function savePermissions() {
    if (!selected) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const saved = await updateRole(selected.key, { permissions: [...draft].sort() });
      keep(saved);
      setNotice(`Permissions for ${saved.name} were saved. They apply at once; menus update when people next load a page.`);
    } catch (failure) {
      setError(errorText(failure, "The permissions could not be saved."));
    } finally {
      setSaving(false);
    }
  }

  async function submitNew(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!creating) return;
    setSaving(true);
    setFormError("");
    try {
      const saved = await createRole({ name: creating.name.trim(), base_role: creating.base_role });
      keep(saved);
      setSelectedKey(saved.key);
      setCreating(null);
      setNotice(`${saved.name} was created with the permissions of ${roleLabels[saved.base_role]}. Adjust them below.`);
    } catch (failure) {
      setFormError(errorText(failure, "The role could not be created."));
    } finally {
      setSaving(false);
    }
  }

  async function submitRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || renaming === null) return;
    setSaving(true);
    setFormError("");
    try {
      const saved = await updateRole(selected.key, { name: renaming.trim() });
      keep(saved);
      setRenaming(null);
      setNotice(`The role is now called ${saved.name}.`);
    } catch (failure) {
      setFormError(errorText(failure, "The role could not be renamed."));
    } finally {
      setSaving(false);
    }
  }

  async function runConfirm() {
    if (!selected || !confirm) return;
    setSaving(true);
    setConfirmError("");
    try {
      const saved = await updateRole(
        selected.key,
        confirm === "reset" ? { reset: true } : { is_active: false },
      );
      keep(saved);
      setConfirm(null);
      setNotice(
        confirm === "reset"
          ? `${saved.name} has its default permissions again.`
          : `${saved.name} was deactivated. It can no longer be given to anyone.`,
      );
    } catch (failure) {
      setConfirmError(errorText(failure, "That did not work. Try again."));
    } finally {
      setSaving(false);
    }
  }

  async function activate() {
    if (!selected) return;
    setError("");
    try {
      keep(await updateRole(selected.key, { is_active: true }));
      setNotice(`${selected.name} can be given to people again.`);
    } catch (failure) {
      setError(errorText(failure, "The role could not be activated."));
    }
  }

  function toggle(cell: Cell, on: boolean) {
    setDraft((current) => {
      const next = new Set(current);
      for (const permission of cell.permissions) {
        if (on) next.add(permission);
        else next.delete(permission);
      }
      return next;
    });
  }

  return (
    <PageFrame
      back={{ href: "/dashboard", label: "Dashboard" }}
      eyebrow="ADMIN"
      title="Roles and permissions"
      lead="Choose what each role may do in each module. A new role is based on a workflow role, which decides its place in the review and approval flow."
      actions={
        state === "ready" ? (
          <button
            type="button"
            className="admin-primary"
            onClick={() => {
              setFormError("");
              setCreating({ name: "", base_role: "reviewer" });
            }}
          >
            ＋ New role
          </button>
        ) : undefined
      }
    >
      <AdminTabs />
      {state === "loading" && <p className="admin-muted">Loading roles…</p>}
      {state === "unavailable" && (
        <p className="admin-notice">Roles become available when sign-in is switched on for this server.</p>
      )}
      {state === "forbidden" && (
        <p className="admin-notice admin-notice-error" role="alert">
          Only Admins can manage roles.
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

      {state === "ready" && selected && (
        <div className="roles-layout">
          <nav className="roles-list" aria-label="Roles">
            {roles.map((role) => (
              <button
                key={role.key}
                type="button"
                aria-current={role.key === selected.key ? "true" : undefined}
                onClick={() => choose(role.key)}
              >
                <strong>{role.name}</strong>
                <small>
                  {describe(role)} · {role.user_count + role.member_count}{" "}
                  {role.user_count + role.member_count === 1 ? "assignment" : "assignments"}
                </small>
                {role.customized && <span className="roles-badge">Changed</span>}
                {!role.is_active && <span className="roles-badge roles-badge-off">Deactivated</span>}
              </button>
            ))}
          </nav>

          <section className="admin-card roles-detail" aria-labelledby="role-title">
            <div className="roles-detail-head">
              <div>
                <h2 id="role-title">{selected.name}</h2>
                <p className="admin-muted">
                  {describe(selected)}. Main role of {selected.user_count}{" "}
                  {selected.user_count === 1 ? "person" : "people"}; used in {selected.member_count} project{" "}
                  {selected.member_count === 1 ? "team" : "teams"}.
                </p>
              </div>
              {!selected.built_in && (
                <div className="roles-detail-actions">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setFormError("");
                      setRenaming(selected.name);
                    }}
                  >
                    Rename
                  </button>
                  {selected.is_active ? (
                    <button
                      type="button"
                      className="secondary admin-link-danger"
                      onClick={() => {
                        setConfirmError("");
                        setConfirm("deactivate");
                      }}
                    >
                      Deactivate
                    </button>
                  ) : (
                    <button type="button" className="secondary" onClick={() => void activate()}>
                      Activate
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="permission-grid-wrap">
              <table className="permission-grid" aria-label={`Permissions for ${selected.name}`}>
                <thead>
                  <tr>
                    <th scope="col">Module</th>
                    {ACTIONS.map((action) => (
                      <th key={action} scope="col">
                        {actionLabels[action]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {MODULES.map((module) => (
                    <tr key={module.label}>
                      <th scope="row">{module.label}</th>
                      {ACTIONS.map((action) => {
                        const cell = module.cells[action];
                        if (!cell) {
                          return (
                            <td key={action} className="permission-none" aria-label="Not applicable">
                              —
                            </td>
                          );
                        }
                        const fixed = cell.permissions.some((permission) => locked.has(permission));
                        const on = fixed || cell.permissions.some((permission) => draft.has(permission));
                        const switchable =
                          selected.editable && !fixed && cell.permissions.every((permission) => EDITABLE.has(permission));
                        const mainOnly = cell.permissions.some((permission) => MAIN_ROLE.has(permission));
                        const why = fixed
                          ? "comes with this role"
                          : switchable
                            ? mainOnly
                              ? "counts when this is a person's main role"
                              : "you can switch this"
                            : cell.permissions.includes("users.manage")
                              ? "Admin only"
                              : "follows the workflow role";
                        return (
                          <td key={action}>
                            <label className={`permission-cell${switchable ? "" : " permission-fixed"}`}>
                              <input
                                type="checkbox"
                                checked={on}
                                disabled={!switchable}
                                aria-label={`${module.label}: ${actionLabels[action]}`}
                                onChange={(event) => toggle(cell, event.target.checked)}
                              />
                              <span className="permission-tip">
                                {on ? "Can" : "Cannot"} {cell.what} ({why}).
                              </span>
                              {mainOnly && <sup aria-hidden="true">†</sup>}
                            </label>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="admin-muted permission-legend">
              Grey ticks come with the role: viewing comes with every role, and workflow steps follow the workflow role
              ({selected.base_role === "admin" ? "Admin" : roleLabels[selected.base_role]}). † Counts when this is a
              person&apos;s main role. Hover over a box to see what it allows.
            </p>

            {selected.editable && (
              <div className="roles-save">
                {selected.built_in && selected.customized && (
                  <button
                    type="button"
                    className="secondary"
                    disabled={saving}
                    onClick={() => {
                      setConfirmError("");
                      setConfirm("reset");
                    }}
                  >
                    Reset to default
                  </button>
                )}
                <button
                  type="button"
                  className="secondary"
                  disabled={!dirty || saving}
                  onClick={() => setDraft(new Set(selected.permissions))}
                >
                  Undo changes
                </button>
                <button
                  type="button"
                  className="admin-primary"
                  disabled={!dirty || saving}
                  onClick={() => void savePermissions()}
                >
                  {saving ? "Saving…" : "Save permissions"}
                </button>
              </div>
            )}
            {!selected.editable && (
              <p className="admin-notice">Admin always has every permission, so nobody can lock themselves out.</p>
            )}
          </section>
        </div>
      )}

      {creating && (
        <div className="delete-backdrop" role="presentation">
          <form
            className="delete-dialog admin-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-role-title"
            onSubmit={submitNew}
          >
            <h2 id="new-role-title">New role</h2>
            <p>
              It starts with the permissions of the role it is based on. You can change them after creating it.
            </p>
            <div className="admin-form">
              <label htmlFor="role-name">Role name</label>
              <input
                id="role-name"
                value={creating.name}
                maxLength={100}
                required
                autoFocus
                onChange={(event) => setCreating({ ...creating, name: event.target.value })}
              />
              <label htmlFor="role-base">Based on</label>
              <select
                id="role-base"
                value={creating.base_role}
                onChange={(event) =>
                  setCreating({ ...creating, base_role: event.target.value as WorkflowRole })
                }
              >
                {workflowRoles.map((role) => (
                  <option key={role} value={role}>
                    {roleLabels[role]}
                  </option>
                ))}
              </select>
              <p className="admin-field-hint">
                People with this role take the {roleLabels[creating.base_role]}&apos;s place in the document
                workflow.
              </p>
            </div>
            {formError && (
              <p className="delete-error" role="alert">
                {formError}
              </p>
            )}
            <div>
              <button className="secondary" type="button" disabled={saving} onClick={() => setCreating(null)}>
                Cancel
              </button>
              <button className="admin-primary" disabled={saving}>
                {saving ? "Creating…" : "Create role"}
              </button>
            </div>
          </form>
        </div>
      )}

      {renaming !== null && selected && (
        <div className="delete-backdrop" role="presentation">
          <form
            className="delete-dialog admin-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rename-role-title"
            onSubmit={submitRename}
          >
            <h2 id="rename-role-title">Rename {selected.name}</h2>
            <div className="admin-form">
              <label htmlFor="role-rename">Role name</label>
              <input
                id="role-rename"
                value={renaming}
                maxLength={100}
                required
                autoFocus
                onChange={(event) => setRenaming(event.target.value)}
              />
            </div>
            {formError && (
              <p className="delete-error" role="alert">
                {formError}
              </p>
            )}
            <div>
              <button className="secondary" type="button" disabled={saving} onClick={() => setRenaming(null)}>
                Cancel
              </button>
              <button className="admin-primary" disabled={saving}>
                {saving ? "Saving…" : "Save name"}
              </button>
            </div>
          </form>
        </div>
      )}

      {confirm && selected && (
        <ConfirmDialog
          title={confirm === "reset" ? `Reset ${selected.name} to default?` : `Deactivate ${selected.name}?`}
          confirmLabel={confirm === "reset" ? "Reset to default" : "Deactivate"}
          busyLabel={confirm === "reset" ? "Resetting…" : "Deactivating…"}
          danger={confirm === "deactivate"}
          busy={saving}
          error={confirmError}
          onCancel={() => setConfirm(null)}
          onConfirm={() => void runConfirm()}
        >
          <p>
            {confirm === "reset"
              ? "Its permissions go back to the IDMS defaults for this role."
              : "It can no longer be given to anyone. A role that people still hold cannot be deactivated: move them to another role first. You can activate it again later."}
          </p>
        </ConfirmDialog>
      )}
    </PageFrame>
  );
}
