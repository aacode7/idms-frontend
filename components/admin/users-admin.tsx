"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  ApiError,
  createUser,
  exportUsersUrl,
  importUsers,
  listRoles,
  listUsers,
  lookupUser,
  updateUser,
} from "../../lib/auth/api";
import {
  listCompanies,
  listLocations,
  type Company,
  type SimpleEntry,
} from "../../lib/api/master-data";
import type { ImportResult } from "../../lib/api/client";
import { useAuth } from "../../lib/auth/session";
import type { ManagedUser, Role, UserInput } from "../../types/auth";
import { DataTable, type Column } from "../data-table";
import { UserProjectsDialog } from "./user-projects";
import {
  ConfirmDialog,
  errorText,
  formatDateTime,
  PageFrame,
} from "./page-frame";

type StatusFilter = "all" | "active" | "inactive" | "never";
const filterLabels: Record<StatusFilter, string> = {
  all: "All",
  active: "Active",
  inactive: "Deactivated",
  never: "Not signed in yet",
};

type Editing = { user: ManagedUser | null } & UserInput;

const toInput = (user: ManagedUser): UserInput => ({
  email: user.email,
  name: user.name,
  role_id: user.role_id,
  company_id: user.company_id,
  location_id: user.location_id,
  is_active: user.is_active,
});

export function UsersAdmin() {
  const { mode, user: me, can } = useAuth();
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [locations, setLocations] = useState<SimpleEntry[]>([]);
  const [state, setState] = useState<
    "loading" | "ready" | "forbidden" | "error"
  >("loading");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("all");
  // The dashboard links here with ?status=active&q=Editor.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.get("q")) setSearch(query.get("q")!);
    if (query.get("status") === "active") setFilter("active");
  }, []);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [lookupOn, setLookupOn] = useState(true);
  const [lookingUp, setLookingUp] = useState(false);
  const [projectsOf, setProjectsOf] = useState<ManagedUser | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<ManagedUser | null>(null);
  const [pendingBusy, setPendingBusy] = useState(false);
  const [pendingError, setPendingError] = useState("");

  const canView = can("roles_users", "view");
  const canCreate = can("roles_users", "create");
  const canEdit = can("roles_users", "edit");

  useEffect(() => {
    if (mode === "checking") return;
    if (!canView) {
      setState("forbidden");
      return;
    }
    let cancelled = false;
    Promise.all([
      listUsers(),
      listRoles(),
      // Master data may be closed to this role; the form still works.
      listCompanies().catch(() => [] as Company[]),
      listLocations().catch(() => [] as SimpleEntry[]),
    ])
      .then(([people, roleList, companyList, locationList]) => {
        if (cancelled) return;
        setUsers(people);
        setRoles(roleList.roles);
        setCompanies(companyList);
        setLocations(locationList);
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
  }, [mode, canView]);

  const counts = useMemo(
    () => ({
      all: users.length,
      active: users.filter((user) => user.is_active).length,
      inactive: users.filter((user) => !user.is_active).length,
      never: users.filter((user) => !user.sso_linked).length,
    }),
    [users],
  );

  const visible = useMemo(() => {
    const text = search.trim().toLowerCase();
    return users
      .filter((user) =>
        filter === "all"
          ? true
          : filter === "active"
            ? user.is_active
            : filter === "inactive"
              ? !user.is_active
              : !user.sso_linked,
      )
      .filter(
        (user) =>
          !text ||
          user.name.toLowerCase().includes(text) ||
          user.email.toLowerCase().includes(text) ||
          user.role_name.toLowerCase().includes(text),
      );
  }, [users, search, filter]);

  const companyName = (id: string | null) =>
    companies.find((company) => company.id === id)?.affiliate ?? "—";
  const locationName = (id: string | null) =>
    locations.find((location) => location.id === id)?.name ?? "—";

  const replace = (saved: ManagedUser) =>
    setUsers((current) =>
      current.some((user) => user.id === saved.id)
        ? current.map((user) => (user.id === saved.id ? saved : user))
        : [...current, saved].sort((a, b) => a.name.localeCompare(b.name)),
    );

  const openEditor = (user: ManagedUser | null) => {
    setFormError("");
    const firstRole =
      roles.find((role) => role.is_active && role.workflow_role === "editor") ??
      roles.find((role) => role.is_active);
    setEditing(
      user
        ? { user, ...toInput(user) }
        : {
            user: null,
            email: "",
            name: "",
            role_id: firstRole?.id ?? "",
            company_id: null,
            location_id: null,
            is_active: true,
          },
    );
  };

  async function lookup() {
    if (!editing || !editing.email.includes("@")) {
      setFormError("Type the work email first.");
      return;
    }
    setLookingUp(true);
    setFormError("");
    try {
      const found = await lookupUser(editing.email.trim());
      setEditing({
        ...editing,
        name: found.name ?? editing.name,
        email: found.email ?? editing.email,
      });
    } catch (failure) {
      if (
        failure instanceof ApiError &&
        failure.status === 404 &&
        /switched off/i.test(failure.message)
      ) {
        setLookupOn(false);
      }
      setFormError(errorText(failure, "The directory could not be searched."));
    } finally {
      setLookingUp(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const { user, ...input } = editing;
    const body: UserInput = {
      ...input,
      email: input.email.trim(),
      name: input.name.trim(),
    };
    setSaving(true);
    setFormError("");
    try {
      if (user) {
        const saved = await updateUser(user.id, body);
        replace(saved);
        setNotice(`${saved.name} was updated.`);
      } else {
        const saved = await createUser(body);
        replace(saved);
        setNotice(
          `${saved.name} was added. They can now sign in with Microsoft using ${saved.email}.`,
        );
      }
      setEditing(null);
    } catch (failure) {
      setFormError(
        errorText(failure, "The user could not be saved."),
      );
    } finally {
      setSaving(false);
    }
  }

  async function runImport(file: File | undefined) {
    if (!file) return;
    setImporting(true);
    setImportResult(null);
    setNotice("");
    setError("");
    try {
      setImportResult(await importUsers(file));
      setUsers(await listUsers());
    } catch (failure) {
      setError(errorText(failure, "The file could not be imported."));
    } finally {
      setImporting(false);
    }
  }

  async function toggleActive() {
    if (!pending) return;
    setPendingBusy(true);
    setPendingError("");
    try {
      const saved = await updateUser(pending.id, {
        ...toInput(pending),
        is_active: !pending.is_active,
      });
      replace(saved);
      setNotice(
        saved.is_active
          ? `${saved.name} can sign in again.`
          : `${saved.name} was deactivated and signed out at once.`,
      );
      setPending(null);
    } catch (failure) {
      setPendingError(errorText(failure, "That did not work. Try again."));
    } finally {
      setPendingBusy(false);
    }
  }

  const editingSelf = editing?.user?.id === me?.id;
  const assignableRoles = roles.filter(
    (role) => role.is_active || role.id === editing?.role_id,
  );

  const columns: Column<ManagedUser>[] = [
    {
      key: "name",
      label: "Name",
      required: true,
      sortValue: (user) => user.name,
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
      label: "Role",
      sortValue: (user) => user.role_name,
      render: (user) => <span className="admin-role">{user.role_name}</span>,
    },
    {
      key: "company",
      label: "Company",
      sortValue: (user) => (user.company_id ? companyName(user.company_id) : null),
      render: (user) => companyName(user.company_id),
    },
    {
      key: "location",
      label: "Location",
      sortValue: (user) => (user.location_id ? locationName(user.location_id) : null),
      render: (user) => locationName(user.location_id),
    },
    {
      key: "status",
      label: "Status",
      sortValue: (user) => (user.is_active ? "Active" : "Deactivated"),
      render: (user) => (
        <span
          className={`admin-status admin-status-${user.is_active ? "active" : "inactive"}`}
        >
          {user.is_active ? "Active" : "Deactivated"}
        </span>
      ),
    },
    {
      key: "last_login",
      label: "Last sign-in",
      className: "admin-date",
      firstOrder: "desc",
      sortValue: (user) => user.last_login_at,
      render: (user) =>
        user.sso_linked ? formatDateTime(user.last_login_at) : "Not signed in yet",
    },
    {
      key: "created_at",
      label: "Added",
      className: "admin-date",
      defaultHidden: true,
      firstOrder: "desc",
      sortValue: (user) => user.created_at,
      render: (user) => formatDateTime(user.created_at),
    },
    ...(canEdit
      ? [
          {
            key: "actions",
            label: "Actions",
            required: true,
            srOnlyLabel: true,
            className: "admin-actions-cell",
            render: (user: ManagedUser) => (
              <div className="admin-row-actions">
                <button type="button" className="secondary" onClick={() => openEditor(user)}>
                  Edit
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setNotice("");
                    setProjectsOf(user);
                  }}
                >
                  Projects
                </button>
                {user.id !== me?.id && (
                  <button
                    type="button"
                    className={user.is_active ? "danger-link" : "secondary"}
                    onClick={() => {
                      setPendingError("");
                      setPending(user);
                    }}
                  >
                    {user.is_active ? "Deactivate" : "Reactivate"}
                  </button>
                )}
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <PageFrame
      wide
      back={{ href: "/dashboard", label: "Home" }}
      eyebrow="ADMIN"
      title="Users"
      lead="Add people by their work email. They sign in with their company Microsoft account."
      actions={
        state === "ready" ? (
          <>
            <a
              className="button secondary"
              href={exportUsersUrl({ status: filter === "all" ? "" : filter, q: search.trim() })}
            >
              Export to Excel
            </a>
            {canCreate && (
              <>
                <button
                  type="button"
                  className="secondary"
                  title="Columns: Name, Email, Role, Company (code), Location"
                  disabled={importing}
                  onClick={() => fileInput.current?.click()}
                >
                  {importing ? "Importing…" : "Import from Excel"}
                </button>
                <input
                  ref={fileInput}
                  type="file"
                  accept=".xlsx"
                  aria-label="Excel file with users"
                  hidden
                  onChange={(event) => {
                    void runImport(event.target.files?.[0]);
                    event.target.value = "";
                  }}
                />
                <button
                  type="button"
                  className="admin-primary"
                  onClick={() => openEditor(null)}
                >
                  ＋ Add user
                </button>
              </>
            )}
          </>
        ) : undefined
      }
    >
      {state === "loading" && <p className="admin-muted">Loading users…</p>}
      {state === "forbidden" && (
        <p className="admin-notice admin-notice-error" role="alert">
          Your role cannot see users.
        </p>
      )}
      {notice && (
        <p className="admin-notice admin-notice-ok" role="status">
          {notice}
        </p>
      )}
      {importResult && (
        <div
          className={`admin-notice ${importResult.errors.length ? "admin-notice-error" : "admin-notice-ok"}`}
          role="status"
        >
          Imported: {importResult.created} added, {importResult.updated ?? 0} updated
          {importResult.errors.length > 0 && `, ${importResult.errors.length} not imported`}.
          {importResult.errors.length > 0 && (
            <ul className="loc-import-errors">
              {importResult.errors.map((item) => (
                <li key={item.row}>
                  Row {item.row}: {item.error}
                </li>
              ))}
            </ul>
          )}
        </div>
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
            columns={columns}
            rows={visible}
            rowKey={(user) => user.id}
            emptyText="No users match."
            toolbar={
              <>
                <input
                  type="search"
                  className="data-table-search"
                  aria-label="Search users"
                  placeholder="Search by name, email or role"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
                <div className="admin-filters" role="group" aria-label="Status">
                  {(Object.keys(filterLabels) as StatusFilter[]).map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={filter === value}
                      onClick={() => setFilter(value)}
                    >
                      {filterLabels[value]}
                      <span>{counts[value]}</span>
                    </button>
                  ))}
                </div>
              </>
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
              {editing.user ? `Edit ${editing.user.name}` : "Add a user"}
            </h2>
            {!editing.user && (
              <p>
                No email is sent. Once added, they sign in with their company
                Microsoft account using this email.
              </p>
            )}
            <div className="admin-form">
              <label htmlFor="user-email">Work email</label>
              <div className="admin-inline">
                <input
                  id="user-email"
                  type="email"
                  value={editing.email}
                  onChange={(event) =>
                    setEditing({ ...editing, email: event.target.value })
                  }
                  disabled={Boolean(editing.user?.sso_linked)}
                  required
                  autoFocus={!editing.user}
                />
                {!editing.user && lookupOn && (
                  <button
                    type="button"
                    className="secondary"
                    disabled={lookingUp}
                    onClick={() => void lookup()}
                  >
                    {lookingUp ? "Looking up…" : "Look up in Microsoft"}
                  </button>
                )}
              </div>
              {editing.user?.sso_linked && (
                <p className="admin-field-hint">
                  They have signed in with Microsoft, so the email comes from
                  their Microsoft account.
                </p>
              )}
              <label htmlFor="user-name">Full name</label>
              <input
                id="user-name"
                value={editing.name}
                onChange={(event) =>
                  setEditing({ ...editing, name: event.target.value })
                }
                maxLength={200}
                required
              />
              <label htmlFor="user-role">Role</label>
              <select
                id="user-role"
                value={editing.role_id}
                disabled={editingSelf}
                onChange={(event) =>
                  setEditing({ ...editing, role_id: event.target.value })
                }
                required
              >
                {assignableRoles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                    {role.is_active ? "" : " (deactivated)"}
                  </option>
                ))}
              </select>
              {editingSelf && (
                <p className="admin-field-hint">
                  You cannot change your own role.
                </p>
              )}
              <label htmlFor="user-company">Company</label>
              <select
                id="user-company"
                value={editing.company_id ?? ""}
                onChange={(event) =>
                  setEditing({
                    ...editing,
                    company_id: event.target.value || null,
                  })
                }
              >
                <option value="">None</option>
                {companies
                  .filter(
                    (company) =>
                      company.is_active || company.id === editing.company_id,
                  )
                  .map((company) => (
                    <option key={company.id} value={company.id}>
                      {company.affiliate} ({company.code})
                    </option>
                  ))}
              </select>
              <label htmlFor="user-location">Location</label>
              <select
                id="user-location"
                value={editing.location_id ?? ""}
                onChange={(event) =>
                  setEditing({
                    ...editing,
                    location_id: event.target.value || null,
                  })
                }
              >
                <option value="">None</option>
                {locations
                  .filter(
                    (location) =>
                      location.is_active ||
                      location.id === editing.location_id,
                  )
                  .map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.name}
                    </option>
                  ))}
              </select>
              <label className="admin-check">
                <input
                  type="checkbox"
                  checked={editing.is_active}
                  disabled={editingSelf}
                  onChange={(event) =>
                    setEditing({ ...editing, is_active: event.target.checked })
                  }
                />
                Active (can sign in)
              </label>
            </div>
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
                {saving ? "Saving…" : editing.user ? "Save changes" : "Add user"}
              </button>
            </div>
          </form>
        </div>
      )}

      {projectsOf && (
        <UserProjectsDialog
          user={projectsOf}
          roles={roles}
          onClose={() => setProjectsOf(null)}
          onSaved={(count) => {
            setNotice(
              `${projectsOf.name} is on ${count === 1 ? "1 project" : `${count} projects`} now.`,
            );
            setProjectsOf(null);
          }}
        />
      )}

      {pending && (
        <ConfirmDialog
          title={
            pending.is_active
              ? `Deactivate ${pending.name}?`
              : `Reactivate ${pending.name}?`
          }
          confirmLabel={pending.is_active ? "Deactivate" : "Reactivate"}
          busyLabel="Saving…"
          danger={pending.is_active}
          busy={pendingBusy}
          error={pendingError}
          onCancel={() => setPending(null)}
          onConfirm={() => void toggleActive()}
        >
          <p>
            {pending.is_active
              ? "They are signed out at once and can no longer sign in. Any chapter they have open is closed and unlocked, and unsaved edits from their editor are refused. Their projects, documents and history stay."
              : "They can sign in with Microsoft again and see the projects they belong to."}
          </p>
        </ConfirmDialog>
      )}
    </PageFrame>
  );
}
