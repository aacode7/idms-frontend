"use client";

import { FormEvent, useState } from "react";
import { performAction, type ActionInput } from "../../lib/api/workflow";
import { useAuth } from "../../lib/auth/session";
import type { ProjectMember, ProjectRole } from "../../types/auth";
import {
  actionLabels,
  holderRole,
  statusLabels,
  type WorkflowAction,
  type WorkflowState,
} from "../../types/workflow";
import { actionError, formatDays, formatWhen, StageBadge, StageSteps } from "./common";

type Choice = { role: ProjectRole; label: string; required: boolean; preset: string | null };

type DialogSpec = {
  title: string;
  explain: string;
  confirm: string;
  person?: Choice;
  reason: "required" | "optional" | "none";
  reasonLabel?: string;
  target?: boolean;
  danger?: boolean;
};

/** What each action needs from the user before it is sent. */
function dialogFor(action: WorkflowAction, state: WorkflowState, userId: string | undefined): DialogSpec {
  const holder = state.stage === "review" ? "reviewer" : state.stage === "approval" ? "approver" : "editor";
  switch (action) {
    case "send_for_review":
      return {
        title: "Send for review",
        explain: "The document is locked for editing until it comes back to you.",
        confirm: "Send for review",
        person: { role: "reviewer", label: "Reviewer", required: true, preset: state.reviewer_id },
        reason: "optional",
        reasonLabel: "Note for the Reviewer (optional)",
      };
    case "forward":
      return {
        title: "Forward for approval",
        explain: "The Approver decides whether the document can be finalized.",
        confirm: "Forward",
        person: { role: "approver", label: "Approver", required: true, preset: state.approver_id },
        reason: "optional",
        reasonLabel: "Note for the Approver (optional)",
      };
    case "return_to_editor":
      return {
        title: "Return to the Editor",
        explain: "The Editor can revise the document and send it again. Your comments stay with it.",
        confirm: "Return to Editor",
        reason: "optional",
        reasonLabel: "What should change (optional)",
      };
    case "reject":
      return {
        title: "Reject",
        explain: "Choose who gets the document back. The reason is kept in the workflow history.",
        confirm: "Reject",
        reason: "required",
        reasonLabel: "Reason for rejecting",
        target: true,
        danger: true,
      };
    case "approve":
      return {
        title: "Approve",
        explain: "The Editor can then finalize the document.",
        confirm: "Approve",
        reason: "optional",
        reasonLabel: "Note (optional)",
      };
    case "finalize":
      return {
        title: "Finalize",
        explain: "A finalized document can no longer be edited. To change it later, start the next revision.",
        confirm: "Finalize",
        reason: "none",
      };
    case "start_next_revision":
      return {
        title: "Start the next revision",
        explain: "The document goes back to Editing as a new review cycle. Earlier versions and history stay.",
        confirm: "Start next revision",
        reason: "optional",
        reasonLabel: "Why a new revision (optional)",
      };
    case "recall": {
      const own = userId !== undefined && userId === state.editor_id;
      return {
        title: "Recall",
        explain: own
          ? "Take the document back before the Reviewer opens it."
          : "Take the document back to Editing. The reason is kept in the workflow history.",
        confirm: "Recall",
        reason: own ? "optional" : "required",
        reasonLabel: own ? "Note (optional)" : "Reason for recalling",
      };
    }
    case "reassign":
      return {
        title: "Reassign",
        explain: `Give the document to another ${holderRole[state.stage]}. It stays in the same stage.`,
        confirm: "Reassign",
        person: {
          role: holder,
          label: `New ${holderRole[state.stage]}`,
          required: true,
          preset: null,
        },
        reason: "optional",
        reasonLabel: "Note (optional)",
      };
    default:
      return { title: actionLabels[action], explain: "", confirm: actionLabels[action], reason: "none" };
  }
}

const primaryActions: WorkflowAction[] = ["send_for_review", "forward", "approve", "finalize", "start_next_revision"];

/** The project's default Reviewer and Approver (FRS 3.5), pre-selected when the
 * document has had none in this cycle. */
export type WorkflowDefaults = { reviewer?: string | null; approver?: string | null };

export function WorkflowCard({
  state,
  members,
  defaults,
  onChanged,
}: {
  state: WorkflowState;
  members: ProjectMember[];
  defaults?: WorkflowDefaults;
  onChanged: (next: WorkflowState) => void;
}) {
  const { user } = useAuth();
  const [action, setAction] = useState<WorkflowAction | null>(null);
  const actions = (state.allowed_actions ?? []).filter((item) => item !== "open");
  const isHolder = user?.id !== undefined && user.id === state.assignee_id;
  const blocked = state.stage === "approved" && state.unresolved_comments > 0;

  return (
    <section className="admin-card wf-card" aria-labelledby="wf-title">
      <div className="wf-card-head">
        <div>
          <h2 id="wf-title">Workflow</h2>
          <p className="admin-muted">
            {statusLabels[state.status]} · Cycle {state.cycle}
          </p>
        </div>
        <StageBadge stage={state.stage} />
      </div>
      <StageSteps stage={state.stage} />

      <dl className="wf-facts">
        <div>
          <dt>{state.stage === "finalized" ? "Status" : "With"}</dt>
          <dd>
            {state.stage === "finalized"
              ? "Finalized"
              : state.assignee_name
                ? `${state.assignee_name} (${holderRole[state.stage]})`
                : `Any ${holderRole[state.stage]} of the project`}
            {isHolder && <span className="admin-you">You</span>}
          </dd>
        </div>
        {state.sent_by_name && (
          <div>
            <dt>From</dt>
            <dd>{state.sent_by_name}</dd>
          </div>
        )}
        <div>
          <dt>In this stage</dt>
          <dd>{formatDays(state.days_in_stage)}</dd>
        </div>
        {state.submitted_version_number !== null && (
          <div>
            <dt>Submitted version</dt>
            <dd>Version {state.submitted_version_number}</dd>
          </div>
        )}
        <div>
          <dt>Comments</dt>
          <dd>
            {state.unresolved_comments} unresolved · {state.closed_comments} closed
          </dd>
        </div>
        {state.opened_at && (
          <div>
            <dt>Opened by holder</dt>
            <dd>{formatWhen(state.opened_at)}</dd>
          </div>
        )}
      </dl>

      {blocked && (
        <p className="admin-notice" role="status">
          {state.unresolved_comments} comment thread(s) are still open or addressed. They must be closed before the
          document can be finalized.
        </p>
      )}

      {actions.length > 0 ? (
        <div className="wf-actions">
          {actions.map((item) => (
            <button
              key={item}
              type="button"
              className={
                primaryActions.includes(item) ? "admin-primary" : item === "reject" ? "wf-danger" : "secondary"
              }
              onClick={() => setAction(item)}
            >
              {actionLabels[item]}
            </button>
          ))}
        </div>
      ) : (
        <p className="admin-muted">
          {state.stage === "finalized"
            ? "This document is finalized."
            : "Nothing for you to do here right now."}
        </p>
      )}

      {action && (
        <ActionDialog
          action={action}
          state={state}
          members={members}
          defaults={defaults}
          userId={user?.id}
          onCancel={() => setAction(null)}
          onDone={(next) => {
            setAction(null);
            onChanged(next);
          }}
        />
      )}
    </section>
  );
}

function ActionDialog({
  action,
  state,
  members,
  defaults,
  userId,
  onCancel,
  onDone,
}: {
  action: WorkflowAction;
  state: WorkflowState;
  members: ProjectMember[];
  defaults?: WorkflowDefaults;
  userId: string | undefined;
  onCancel: () => void;
  onDone: (next: WorkflowState) => void;
}) {
  const spec = dialogFor(action, state, userId);
  const candidates = spec.person
    ? members.filter(
        (member) =>
          // A custom role counts as the workflow role it is based on.
          (member.base_role ?? member.role) === spec.person!.role &&
          // Reassigning to the current holder is refused by the server.
          !(action === "reassign" && member.user.id === state.assignee_id),
      )
    : [];
  const isCandidate = (id: string | null | undefined) => Boolean(id && candidates.some((m) => m.user.id === id));
  const projectDefault =
    spec.person?.role === "reviewer" ? defaults?.reviewer : spec.person?.role === "approver" ? defaults?.approver : null;
  // This cycle's earlier Reviewer/Approver first, then the project's default, then the only choice.
  const preset = isCandidate(spec.person?.preset)
    ? spec.person!.preset!
    : isCandidate(projectDefault)
      ? projectDefault!
      : candidates.length === 1
        ? candidates[0].user.id
        : "";
  const [assignee, setAssignee] = useState(preset);
  const [reason, setReason] = useState("");
  const [target, setTarget] = useState<"editor" | "reviewer">("editor");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const missingPerson = Boolean(spec.person?.required && !assignee);
  const missingReason = spec.reason === "required" && !reason.trim();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (missingPerson || missingReason) return;
    const input: ActionInput = {};
    if (spec.person && assignee) input.assignee_id = assignee;
    if (spec.reason !== "none" && reason.trim()) input.reason = reason.trim();
    if (spec.target) input.target = target;
    setBusy(true);
    setError("");
    try {
      onDone(await performAction(state.document_id, action, input));
    } catch (failure) {
      setError(actionError(failure, "The action could not be completed. Try again."));
      setBusy(false);
    }
  }

  return (
    <div className="delete-backdrop" role="presentation">
      <form
        className="delete-dialog admin-dialog wf-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="wf-dialog-title"
        aria-busy={busy}
        onSubmit={submit}
      >
        <h2 id="wf-dialog-title">{spec.title}</h2>
        {spec.explain && <p>{spec.explain}</p>}

        {spec.person && (
          <label className="wf-field">
            <span>{spec.person.label}</span>
            {candidates.length === 0 ? (
              <span className="admin-notice admin-notice-error">
                Nobody in this project has the {spec.person.label.replace(/^New /, "")} role. Ask the Project Manager to
                add one on the Team page.
              </span>
            ) : (
              <select value={assignee} onChange={(event) => setAssignee(event.target.value)} required autoFocus>
                <option value="">Choose…</option>
                {candidates.map((member) => (
                  <option key={member.user.id} value={member.user.id}>
                    {member.user.name} · {member.user.email}
                  </option>
                ))}
              </select>
            )}
          </label>
        )}

        {spec.target && (
          <fieldset className="wf-field wf-target">
            <legend>Send back to</legend>
            <label>
              <input type="radio" checked={target === "editor"} onChange={() => setTarget("editor")} />
              Editor{state.editor_name ? ` (${state.editor_name})` : ""}
            </label>
            <label>
              <input type="radio" checked={target === "reviewer"} onChange={() => setTarget("reviewer")} />
              Reviewer{state.reviewer_name ? ` (${state.reviewer_name})` : ""}
            </label>
          </fieldset>
        )}

        {spec.reason !== "none" && (
          <label className="wf-field">
            <span>{spec.reasonLabel}</span>
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={2000}
              rows={3}
              required={spec.reason === "required"}
              autoFocus={!spec.person}
            />
          </label>
        )}

        {error && (
          <p className="delete-error" role="alert">
            {error}
          </p>
        )}
        <div>
          <button className="secondary" type="button" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button
            className={spec.danger ? "danger" : "admin-primary"}
            type="submit"
            disabled={busy || missingPerson || missingReason}
          >
            {busy ? "Working…" : spec.confirm}
          </button>
        </div>
      </form>
    </div>
  );
}
