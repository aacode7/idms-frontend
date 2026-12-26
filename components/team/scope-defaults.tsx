"use client";

import { FormEvent, useEffect, useState } from "react";
import { errorText } from "../../lib/api/client";
import { listScopes, type SimpleEntry } from "../../lib/api/master-data";
import {
  listScopeDefaults,
  removeScopeDefault,
  setScopeDefault,
  type ScopeDefault,
} from "../../lib/api/projects";
import type { ProjectMember } from "../../lib/api/team";

type Slot = "editor" | "reviewer" | "approver";
const slots: [Slot, string][] = [
  ["editor", "Editor"],
  ["reviewer", "Reviewer"],
  ["approver", "Approver"],
];

/** Who gets new documents in each scope (FRS 3.5). Only team members qualify. */
export function ScopeDefaults({
  projectId,
  members,
  canManage,
}: {
  projectId: string;
  members: ProjectMember[];
  canManage: boolean;
}) {
  const [rows, setRows] = useState<ScopeDefault[] | null>(null);
  const [scopes, setScopes] = useState<SimpleEntry[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [scopeId, setScopeId] = useState("");
  const [people, setPeople] = useState<Record<Slot, string>>({
    editor: "",
    reviewer: "",
    approver: "",
  });

  useEffect(() => {
    Promise.all([listScopeDefaults(projectId), listScopes().catch(() => [] as SimpleEntry[])])
      .then(([defaults, scopeList]) => {
        setRows(defaults);
        setScopes(scopeList);
      })
      .catch((failure) => setError(errorText(failure, "Scope defaults could not be loaded.")));
    // A person who leaves the team or changes role is no longer a default.
  }, [projectId, members]);

  const active = members.filter((member) => member.is_active);
  const choices = (slot: Slot) =>
    // A Project Manager can do Editor, Reviewer and Approver work.
    active.filter((member) => member.workflow_role === slot || member.workflow_role === "project_manager");

  const edit = (row: ScopeDefault) => {
    setScopeId(row.scope_id);
    setPeople({
      editor: row.default_editor_id ?? "",
      reviewer: row.default_reviewer_id ?? "",
      approver: row.default_approver_id ?? "",
    });
  };

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!scopeId) return;
    if (!people.editor && !people.reviewer && !people.approver) {
      setError("Choose at least one person for this scope.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      setRows(
        await setScopeDefault(projectId, {
          scope_id: scopeId,
          default_editor_id: people.editor || null,
          default_reviewer_id: people.reviewer || null,
          default_approver_id: people.approver || null,
        }),
      );
      setScopeId("");
      setPeople({ editor: "", reviewer: "", approver: "" });
    } catch (failure) {
      setError(errorText(failure, "The defaults could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  async function remove(row: ScopeDefault) {
    setBusy(true);
    setError("");
    try {
      await removeScopeDefault(projectId, row.scope_id);
      setRows((list) => (list ?? []).filter((item) => item.scope_id !== row.scope_id));
    } catch (failure) {
      setError(errorText(failure, "The defaults could not be removed."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-card" aria-labelledby="scope-defaults-title">
      <h2 id="scope-defaults-title">Scope defaults</h2>
      <p className="admin-muted">
        A new document in a scope is given to these people automatically.
      </p>
      {error && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
      {canManage && rows && (
        <form className="settings-inline" onSubmit={save} aria-label="Set scope defaults">
          <label>
            Scope
            <select value={scopeId} onChange={(event) => setScopeId(event.target.value)} required>
              <option value="" disabled>
                Choose a scope
              </option>
              {/* Only active scopes, plus one whose default is being edited. */}
              {scopes
                .filter((scope) => scope.is_active || (rows ?? []).some((row) => row.scope_id === scope.id && scope.id === scopeId))
                .map((scope) => (
                <option key={scope.id} value={scope.id}>
                  {scope.name}
                </option>
              ))}
            </select>
          </label>
          {slots.map(([slot, label]) => (
            <label key={slot}>
              {label}
              <select
                value={people[slot]}
                onChange={(event) => setPeople({ ...people, [slot]: event.target.value })}
              >
                <option value="">Nobody</option>
                {choices(slot).map((member) => (
                  <option key={member.user_id} value={member.user_id}>
                    {member.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <button className="admin-primary" disabled={busy}>
            Save defaults
          </button>
        </form>
      )}
      {!rows && !error && <p className="admin-muted">Loading…</p>}
      {rows && rows.length === 0 && <p className="admin-muted">No scope has defaults yet.</p>}
      {rows && rows.length > 0 && (
        <table className="admin-table">
          <thead>
            <tr>
              <th scope="col">Scope</th>
              <th scope="col">Editor</th>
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
            {rows.map((row) => (
              <tr key={row.scope_id}>
                <td>
                  <strong>{row.scope ?? "—"}</strong>
                </td>
                <td>{row.default_editor ?? "—"}</td>
                <td>{row.default_reviewer ?? "—"}</td>
                <td>{row.default_approver ?? "—"}</td>
                {canManage && (
                  <td className="admin-actions-cell">
                    <div className="admin-row-actions">
                      <button type="button" className="secondary" onClick={() => edit(row)}>
                        Edit
                      </button>
                      <button
                        type="button"
                        className="danger-link"
                        disabled={busy}
                        onClick={() => void remove(row)}
                      >
                        Remove
                      </button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
