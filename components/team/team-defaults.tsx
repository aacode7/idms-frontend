"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { listEntries } from "../../lib/auth/api";
import { getProjectDefaults, setProjectDefaults } from "../../lib/api/project-settings";
import type { ListEntry, ProjectMember } from "../../types/auth";
import type { ProjectDefaults, ScopeDefault } from "../../types/contracts";
import { errorText } from "../admin/page-frame";

const baseRole = (member: ProjectMember) => member.base_role ?? member.role;

function PersonSelect({
  id,
  label,
  value,
  people,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: string | null;
  people: ProjectMember[];
  disabled: boolean;
  onChange: (value: string | null) => void;
}) {
  return (
    <select
      id={id}
      aria-label={label}
      value={value ?? ""}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value || null)}
    >
      <option value="">No default</option>
      {people.map((member) => (
        <option key={member.user.id} value={member.user.id}>
          {member.user.name}
        </option>
      ))}
    </select>
  );
}

/**
 * FRS 3.5: default Reviewer and Approver for the project, and per scope. They are
 * pre-selected in "Send for review" and "Forward for approval"; people can still pick
 * someone else. The server clears a default when that person leaves or changes role.
 */
export function TeamDefaults({
  projectId,
  members,
  canManage,
}: {
  projectId: string;
  members: ProjectMember[];
  canManage: boolean;
}) {
  const [saved, setSaved] = useState<ProjectDefaults | null>(null);
  const [draft, setDraft] = useState<ProjectDefaults | null>(null);
  const [scopes, setScopes] = useState<ListEntry[]>([]);
  const [newScope, setNewScope] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Reload when the team changes: the server may have cleared a default.
  useEffect(() => {
    let cancelled = false;
    getProjectDefaults(projectId)
      .then((value) => {
        if (cancelled) return;
        setSaved(value);
        setDraft(value);
      })
      .catch((failure) => !cancelled && setError(errorText(failure, "Defaults could not be loaded.")));
    return () => {
      cancelled = true;
    };
  }, [projectId, members]);

  useEffect(() => {
    let cancelled = false;
    listEntries("scopes")
      .then((values) => !cancelled && setScopes(values))
      .catch(() => !cancelled && setScopes([]));
    return () => {
      cancelled = true;
    };
  }, []);

  const reviewers = useMemo(() => members.filter((member) => baseRole(member) === "reviewer"), [members]);
  const approvers = useMemo(() => members.filter((member) => baseRole(member) === "approver"), [members]);
  const nameOf = (id: string | null) => members.find((member) => member.user.id === id)?.user.name ?? "No default";
  const scopeName = (item: ScopeDefault) =>
    item.scope_name ?? scopes.find((scope) => scope.id === item.scope_id)?.name ?? "Scope";
  const unused = scopes.filter((scope) => scope.is_active && !draft?.scopes.some((item) => item.scope_id === scope.id));
  const changed = JSON.stringify(saved) !== JSON.stringify(draft);

  if (!draft) {
    return error ? (
      <p className="admin-notice admin-notice-error" role="alert">
        {error}
      </p>
    ) : null;
  }

  const setScope = (scopeId: string, change: Partial<ScopeDefault>) =>
    setDraft({
      ...draft,
      scopes: draft.scopes.map((item) => (item.scope_id === scopeId ? { ...item, ...change } : item)),
    });

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const value = await setProjectDefaults(projectId, draft);
      setSaved(value);
      setDraft(value);
      setNotice("Defaults saved.");
    } catch (failure) {
      setError(errorText(failure, "The defaults could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="admin-card team-defaults" aria-labelledby="defaults-title" onSubmit={save}>
      <h2 id="defaults-title">Default Reviewer and Approver</h2>
      <p className="admin-muted">
        Pre-selected when a document is sent for review or forwarded for approval. A scope default is used for
        documents of that scope.
      </p>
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
      <table className="admin-table team-defaults-table">
        <thead>
          <tr>
            <th scope="col">Applies to</th>
            <th scope="col">Reviewer</th>
            <th scope="col">Approver</th>
            {canManage && (
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <strong>Whole project</strong>
            </td>
            <td>
              {canManage ? (
                <PersonSelect
                  id="default-reviewer"
                  label="Default Reviewer for the whole project"
                  value={draft.reviewer_id}
                  people={reviewers}
                  disabled={busy}
                  onChange={(value) => setDraft({ ...draft, reviewer_id: value })}
                />
              ) : (
                nameOf(draft.reviewer_id)
              )}
            </td>
            <td>
              {canManage ? (
                <PersonSelect
                  id="default-approver"
                  label="Default Approver for the whole project"
                  value={draft.approver_id}
                  people={approvers}
                  disabled={busy}
                  onChange={(value) => setDraft({ ...draft, approver_id: value })}
                />
              ) : (
                nameOf(draft.approver_id)
              )}
            </td>
            {canManage && <td />}
          </tr>
          {draft.scopes.map((item) => (
            <tr key={item.scope_id}>
              <td>
                <strong>{scopeName(item)}</strong>
                <small>Scope</small>
              </td>
              <td>
                {canManage ? (
                  <PersonSelect
                    id={`reviewer-${item.scope_id}`}
                    label={`Default Reviewer for ${scopeName(item)}`}
                    value={item.reviewer_id}
                    people={reviewers}
                    disabled={busy}
                    onChange={(value) => setScope(item.scope_id, { reviewer_id: value })}
                  />
                ) : (
                  nameOf(item.reviewer_id)
                )}
              </td>
              <td>
                {canManage ? (
                  <PersonSelect
                    id={`approver-${item.scope_id}`}
                    label={`Default Approver for ${scopeName(item)}`}
                    value={item.approver_id}
                    people={approvers}
                    disabled={busy}
                    onChange={(value) => setScope(item.scope_id, { approver_id: value })}
                  />
                ) : (
                  nameOf(item.approver_id)
                )}
              </td>
              {canManage && (
                <td>
                  <button
                    type="button"
                    className="admin-link admin-link-danger"
                    aria-label={`Remove the ${scopeName(item)} defaults`}
                    disabled={busy}
                    onClick={() =>
                      setDraft({ ...draft, scopes: draft.scopes.filter((other) => other.scope_id !== item.scope_id) })
                    }
                  >
                    Remove
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {canManage && (
        <div className="team-defaults-actions">
          {unused.length > 0 ? (
            <div className="team-defaults-add">
              <label htmlFor="default-scope">Add a scope</label>
              <select id="default-scope" value={newScope} onChange={(event) => setNewScope(event.target.value)}>
                <option value="">Choose a scope</option>
                {unused.map((scope) => (
                  <option key={scope.id} value={scope.id}>
                    {scope.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="secondary"
                disabled={!newScope || busy}
                onClick={() => {
                  const scope = scopes.find((item) => item.id === newScope);
                  setDraft({
                    ...draft,
                    scopes: [
                      ...draft.scopes,
                      { scope_id: newScope, scope_name: scope?.name, reviewer_id: null, approver_id: null },
                    ],
                  });
                  setNewScope("");
                }}
              >
                Add
              </button>
            </div>
          ) : (
            scopes.length === 0 && (
              <p className="admin-muted">An Admin adds scopes on the Lists page (Admin → Lists).</p>
            )
          )}
          <div className="team-defaults-save">
            {changed && (
              <button type="button" className="secondary" disabled={busy} onClick={() => setDraft(saved)}>
                Undo changes
              </button>
            )}
            <button className="admin-primary" disabled={!changed || busy}>
              {busy ? "Saving…" : "Save defaults"}
            </button>
          </div>
        </div>
      )}
    </form>
  );
}
