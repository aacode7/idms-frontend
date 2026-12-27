"use client";

import { FormEvent, useEffect, useState, type ReactNode } from "react";
import { errorText } from "../../lib/api/client";
import type { DocumentDetail, DocumentRow } from "../../lib/api/documents";
import { documentAudit, type AuditRow } from "../../lib/api/insights";
import { listMembers, type ProjectMember } from "../../lib/api/team";
import {
  actionLabels,
  takeAction,
  workflowHistory,
  type HistoryRow,
  type WorkflowAction,
} from "../../lib/api/workflow";
import { auditWords, detailText } from "../insights/audit-text";
import { RowMenu } from "../row-menu";
import { dateText, dayText, Dialog, dueState, timeText } from "./doc-ui";
import { useProjectClosed } from "./project-closed";

type Spec = {
  button: string;
  title: string;
  confirm: string;
  /** The project role the chosen person must hold. */
  person?: "editor" | "reviewer" | "approver";
  reason: "none" | "optional" | "required";
  reasonLabel?: string;
  primary?: boolean;
  danger?: boolean;
  text?: string;
};

const stageRole = { editing: "editor", review: "reviewer", approval: "approver", approved: "editor" } as const;

function spec(action: WorkflowAction, document: DocumentRow): Spec {
  const stage = document.workflow_stage;
  switch (action) {
    case "send_for_review":
      return { button: "Send for review", title: "Send for review", confirm: "Send", person: "reviewer", reason: "optional", reasonLabel: "Note for the Reviewer", primary: true, text: "Your open sections are closed and the Reviewer is told." };
    case "forward_for_approval":
      return { button: "Forward for approval", title: "Forward for approval", confirm: "Forward", person: "approver", reason: "optional", reasonLabel: "Note for the Approver", primary: true };
    case "return_to_editor":
      return { button: "Return to Editor", title: "Return to the Editor", confirm: "Return", reason: "optional", reasonLabel: "What should change", text: `${document.editor ?? "The Editor"} gets the document back with your comments.` };
    case "approve":
      return { button: "Approve", title: "Approve this document", confirm: "Approve", reason: "optional", reasonLabel: "Note", primary: true, text: "The Editor can then finalize it." };
    case "reject":
      return { button: "Reject", title: "Reject this document", confirm: "Reject", reason: "required", reasonLabel: "Reason for the rejection", danger: true };
    case "finalize":
      return { button: "Finalize", title: "Finalize this revision", confirm: "Finalize", reason: "none", primary: true, text: "The revision is locked. It can then be exported and submitted to the customer." };
    case "recall":
      return { button: "Recall", title: "Recall to editing", confirm: "Recall", reason: "optional", reasonLabel: "Reason", text: `The document goes back to ${document.editor ?? "the Editor"}.` };
    case "reassign":
      return { button: "Reassign", title: `Reassign the ${stage === "review" ? "Reviewer" : stage === "approval" ? "Approver" : "Editor"}`, confirm: "Reassign", person: stage && stage in stageRole ? stageRole[stage as keyof typeof stageRole] : "editor", reason: "optional", reasonLabel: "Reason" };
    case "remind":
      return { button: "Remind", title: `Remind ${document.assigned_to ?? "the holder"}`, confirm: "Send reminder", reason: "optional", reasonLabel: "Message (optional)" };
    case "close":
      return { button: "Close workflow", title: "Close this workflow", confirm: "Close workflow", reason: "required", reasonLabel: "Reason for closing", danger: true, text: "This is for a document that will not be completed. Nobody holds it afterwards, and it cannot be reopened." };
  }
}

/** The words on the button of an action. */
export const actionButton = (action: WorkflowAction, document: DocumentRow) => spec(action, document).button;

/** Steps that move a document forward, so an unanswered comment is worth a second look. */
const forward: WorkflowAction[] = ["send_for_review", "forward_for_approval", "approve", "finalize"];
/** The person's own next steps are buttons; everything else is in the menu. */
const nextSteps: WorkflowAction[] = [...forward, "return_to_editor", "reject"];

/** The workflow buttons in the document header, and a menu with the rest. */
export function WorkflowActions({
  document,
  quiet,
  menu,
  onStart,
  before,
  onDone,
}: {
  document: DocumentDetail;
  /** Another button is the main one now. */
  quiet?: boolean;
  /** More entries for the menu. */
  menu?: ReactNode;
  /** An action was chosen. */
  onStart: () => void;
  /** Waited for before the action is sent. */
  before: () => Promise<void>;
  onDone: () => void;
}) {
  const [open, setOpen] = useState<WorkflowAction | null>(null);
  const [done, setDone] = useState("");
  const closed = useProjectClosed();
  const actions = closed ? [] : document.allowed_actions;
  const start = (action: WorkflowAction) => () => {
    setDone("");
    setOpen(action);
    onStart();
  };
  const others = actions.filter((action) => !nextSteps.includes(action));
  return (
    <>
      {done && (
        <span className="wf-done" role="status">
          {done}
        </span>
      )}
      {actions.filter((action) => nextSteps.includes(action)).map((action) => {
        const item = spec(action, document);
        return (
          <button
            key={action}
            type="button"
            className={item.primary && !quiet ? "admin-primary" : item.danger ? "secondary wf-danger" : "secondary"}
            onClick={start(action)}
          >
            {item.button}
          </button>
        );
      })}
      {(others.length > 0 || menu) && (
        <RowMenu label="More for this document">
          {others.map((action) => (
            <button key={action} type="button" className={action === "close" ? "row-menu-danger" : undefined} onClick={start(action)}>
              {spec(action, document).button}
            </button>
          ))}
          {menu}
        </RowMenu>
      )}
      {open && (
        <ActionDialog
          document={document}
          action={open}
          before={before}
          onClose={() => setOpen(null)}
          onDone={(message) => {
            setOpen(null);
            setDone(message);
            onDone();
          }}
        />
      )}
    </>
  );
}

export function ActionDialog({
  document,
  action,
  before,
  onClose,
  onDone,
}: {
  document: DocumentRow;
  action: WorkflowAction;
  before?: () => Promise<void>;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const item = spec(action, document);
  const [members, setMembers] = useState<ProjectMember[] | null>(null);
  const preset =
    action === "send_for_review" ? document.reviewer_id : action === "forward_for_approval" ? document.approver_id : null;
  const [person, setPerson] = useState(preset ?? "");
  const [reason, setReason] = useState("");
  const [rejectTo, setRejectTo] = useState<"editor" | "reviewer">("editor");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!item.person) return;
    listMembers(document.project_id)
      .then(setMembers)
      .catch((failure) => setError(errorText(failure, "The project team could not be loaded.")));
  }, [document.project_id, item.person]);

  const choices = (members ?? []).filter(
    // A Project Manager can also do Editor, Reviewer and Approver work.
    (member) =>
      member.is_active &&
      (member.workflow_role === item.person || member.workflow_role === "project_manager") &&
      !(action === "reassign" && member.user_id === document.assigned_to_id),
  );

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await before?.();
      const row = await takeAction(document.id, action, {
        to_user_id: item.person ? person || null : undefined,
        reason: reason.trim() || null,
        ...(action === "reject" ? { to: rejectTo } : {}),
      });
      const label = actionLabels[action] ?? item.button;
      onDone(row.assigned_to ? `${label}. It is now with ${row.assigned_to}.` : `${label}.`);
    } catch (failure) {
      setError(errorText(failure, "The action could not be completed."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={item.title} onClose={onClose}>
      <form onSubmit={submit}>
        <p className="wf-document">
          {document.name} · Rev {document.revision ?? "—"}
        </p>
        {item.text && <p>{item.text}</p>}
        {forward.includes(action) && document.open_comments > 0 && (
          <p className="admin-notice wf-warning" role="note">
            {document.open_comments === 1 ? "1 comment is" : `${document.open_comments} comments are`} not closed yet.
          </p>
        )}
        <div className="admin-form">
          {item.person && (
            <>
              <label htmlFor="wf-person">{item.person === "reviewer" ? "Reviewer" : item.person === "approver" ? "Approver" : "Editor"}</label>
              <select id="wf-person" value={person} onChange={(event) => setPerson(event.target.value)} required>
                <option value="">{members ? "Choose a person" : "Loading the team…"}</option>
                {choices.map((member) => (
                  <option key={member.user_id} value={member.user_id}>
                    {member.name} ({member.role_name})
                  </option>
                ))}
              </select>
              {members && choices.length === 0 && (
                <small className="admin-muted">Nobody active on the team holds this role or is a Project Manager. Add one on the Team page first.</small>
              )}
            </>
          )}
          {action === "reject" && document.reviewer_id && (
            <>
              <label htmlFor="wf-to">Send it back to</label>
              <select id="wf-to" value={rejectTo} onChange={(event) => setRejectTo(event.target.value as "editor" | "reviewer")}>
                <option value="editor">The Editor ({document.editor ?? "editor"})</option>
                <option value="reviewer">The Reviewer</option>
              </select>
            </>
          )}
          {item.reason !== "none" && (
            <>
              <label htmlFor="wf-reason">{item.reasonLabel}</label>
              <textarea
                id="wf-reason"
                rows={3}
                maxLength={4000}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                required={item.reason === "required"}
              />
            </>
          )}
        </div>
        {error && (
          <p className="delete-error" role="alert">
            {error}
          </p>
        )}
        <div>
          <button type="button" className="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button className={item.danger ? "danger" : "admin-primary"} disabled={busy || (item.reason === "required" && !reason.trim())}>
            {busy ? "Working…" : item.confirm}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

const stageText: Record<string, string> = {
  editing: "Editing",
  review: "Review",
  approval: "Approval",
  approved: "Approved",
  finalized: "Finalized",
  closed: "Closed",
};

const steps = ["editing", "review", "approval", "approved", "finalized"] as const;

/** Where the document stands: the five steps, who has it, since when and until when (FRS 2, 3.6, 4.2). */
export function WorkflowStatus({ document }: { document: DocumentDetail }) {
  const closed = useProjectClosed();
  const stage = document.workflow_stage;
  if (!stage) return null;
  const at = steps.indexOf(stage as (typeof steps)[number]);
  const waiting = at >= 0 && stage !== "finalized";
  const planned = document.planned_submission_date;
  const missed = waiting && document.overdue && !document.stage_overdue;
  return (
    <section className="wf-status" aria-label="Workflow status">
      {stage === "closed" ? (
        <p className="wf-now">
          <strong>Closed.</strong> This document will not be completed. The reason is in the History tab.
        </p>
      ) : (
        <ol className="wf-steps">
          {steps.map((step, index) => (
            <li key={step} className={index < at || stage === "finalized" ? "is-done" : index === at ? "is-current" : undefined} aria-current={index === at ? "step" : undefined}>
              {stageText[step]}
            </li>
          ))}
        </ol>
      )}
      {stage === "finalized" && <p className="wf-now">Finalized {dateText(document.finalized_at)}. It can be exported and submitted.</p>}
      {waiting && (
        <p className="wf-now">
          {document.needs_holder ? (
            <span className="work-nobody">
              {document.assigned_to ? `${document.assigned_to} is not active on the team any more.` : "Nobody has this document."} A Project Manager or Admin can reassign it.
            </span>
          ) : (
            <span>
              With <strong>{document.assigned_to}</strong> since {dateText(document.stage_entered_at)}
              {document.assigned_from && document.assigned_from !== document.assigned_to && `, sent by ${document.assigned_from}`}
            </span>
          )}
          {document.due_at && !closed && (
            <span className={document.stage_overdue ? "doc-overdue-text" : undefined}>
              Due {dateText(document.due_at)} · {dueState(document)}
            </span>
          )}
          {missed && !closed && <span className="doc-overdue-text">Planned submission {dayText(planned)} has passed</span>}
        </p>
      )}
    </section>
  );
}

/** Every workflow step, newest first (FRS 3.8). */
export function HistoryPanel({ document }: { document: DocumentDetail }) {
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    workflowHistory(document.id)
      .then(setRows)
      .catch((failure) => setError(errorText(failure, "The history could not be loaded.")));
  }, [document.id, document.updated_at]);

  if (error)
    return (
      <p className="admin-notice admin-notice-error" role="alert">
        {error}
      </p>
    );
  if (!rows) return <p className="admin-muted">Loading the history…</p>;
  if (!rows.length) return <p className="loc-empty">No workflow steps yet.</p>;
  return (
    <ol className="wf-history" aria-label="Workflow history">
      {rows.map((row, index) => (
        <li key={index}>
          <span className="wf-dot" aria-hidden="true" />
          <div>
            <strong>{actionLabels[row.action] ?? row.action.replace(/_/g, " ")}</strong>
            {row.from_stage !== row.to_stage && row.to_stage && (
              <span className="admin-muted">
                {" "}
                · {row.from_stage ? `${stageText[row.from_stage] ?? row.from_stage} → ` : ""}
                {stageText[row.to_stage] ?? row.to_stage}
              </span>
            )}
            {row.revision && <span className="admin-muted"> · Rev {row.revision}</span>}
            <p>
              {row.actor ?? "Someone"}
              {row.to_user && row.to_user !== row.actor ? ` → ${row.to_user}` : ""}
              <span className="admin-muted"> · {timeText(row.occurred_at)}</span>
            </p>
            {row.reason && <blockquote>{row.reason}</blockquote>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Every recorded change to this document, newest first (FRS 3.2). */
export function ActivityPanel({ document }: { document: DocumentDetail }) {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    documentAudit(document.id)
      .then(setRows)
      .catch((failure) => setError(errorText(failure, "The activity could not be loaded.")));
  }, [document.id, document.updated_at]);

  if (error)
    return (
      <p className="admin-notice admin-notice-error" role="alert">
        {error}
      </p>
    );
  if (!rows) return <p className="admin-muted">Loading the activity…</p>;
  if (!rows.length) return <p className="loc-empty">Nothing has been recorded yet.</p>;
  return (
    <div className="loc-table-wrap">
      <table className="loc-table projects-table insight-table" aria-label="Document activity">
        <thead>
          <tr>
            <th>Time</th>
            <th>User</th>
            <th>Action</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>{timeText(row.occurred_at)}</td>
              <td>{row.actor ?? "System"}</td>
              <td>{actionLabels[row.action] ?? auditWords(row.action)}</td>
              <td className="insight-details">{detailText(row.details)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
