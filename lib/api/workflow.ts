// Workflow (FRS 3.8): Editor → Reviewer → Approver → finalize, with recall,
// return, reject, reassign, remind and close. The server checks every rule;
// these helpers only offer the actions that make sense.

import type { CurrentUser } from "../../types/auth";
import { get, post } from "./client";
import type { DocumentRow } from "./documents";

export type WorkflowAction =
  | "send_for_review"
  | "recall"
  | "return_to_editor"
  | "forward_for_approval"
  | "approve"
  | "reject"
  | "finalize"
  | "reassign"
  | "remind"
  | "close";

export type ActionInput = {
  to_user_id?: string | null;
  reason?: string | null;
  /** Reject only: back to the Editor (default) or to the Reviewer. */
  to?: "editor" | "reviewer";
};

export type HistoryRow = {
  action: string;
  from_stage: string | null;
  to_stage: string | null;
  revision: string | null;
  actor: string | null;
  from_user: string | null;
  to_user: string | null;
  reason: string | null;
  occurred_at: string;
};

export type MyWorkTab = "assigned" | "sent" | "overdue" | "due_week";
export type ReviewRow = DocumentRow & { project: string | null; age_days: number; days_remaining: number | null };
export type ApprovalRow = DocumentRow & {
  reviewer: string | null;
  open_comments: number;
  closed_comments: number;
  days_waiting: number;
};
export type PendingRow = DocumentRow & { project: string | null; days_in_stage: number };

export const actionLabels: Record<string, string> = {
  send_for_review: "Sent for review",
  resubmit: "Resubmitted for review",
  recall: "Recalled",
  return_to_editor: "Returned to the Editor",
  forward_for_approval: "Forwarded for approval",
  approve: "Approved",
  reject: "Rejected",
  finalize: "Finalized",
  reassign: "Reassigned",
  remind: "Reminder sent",
  close: "Closed",
  create: "Created",
  new_revision: "New revision started",
};

export const takeAction = (documentId: string, action: WorkflowAction, body: ActionInput = {}) =>
  post<DocumentRow>(`/documents/${documentId}/workflow/${action}`, body);
export const workflowHistory = (documentId: string) => get<HistoryRow[]>(`/documents/${documentId}/history`);
export const myWork = (tab: MyWorkTab) => get<DocumentRow[]>("/my-work", { tab });
export const reviewQueue = () => get<ReviewRow[]>("/queues/review");
export const approvalQueue = () => get<ApprovalRow[]>("/queues/approval");
export const pendingWorkflow = () => get<PendingRow[]>("/workflow/pending");

/** The person's workflow role on a project ("admin" for Admins everywhere). */
export function projectRole(user: CurrentUser | null, projectId: string) {
  if (!user) return null;
  if (user.workflow_role === "admin") return "admin";
  return user.project_roles.find((grant) => grant.project_id === projectId)?.workflow_role ?? null;
}

const active = ["editing", "review", "approval"];

/** The actions to offer this person on this document, in button order. */
export function availableActions(document: DocumentRow, user: CurrentUser | null, canAct: boolean): WorkflowAction[] {
  if (!user || !canAct || !document.workflow_stage) return [];
  const stage = document.workflow_stage;
  const role = projectRole(user, document.project_id);
  const manager = role === "admin" || role === "project_manager";
  const holder = document.assigned_to_id === user.id;
  const actions: WorkflowAction[] = [];
  if (stage === "editing" && holder) actions.push("send_for_review");
  if (stage === "review" && holder) actions.push("forward_for_approval", "return_to_editor");
  if (stage === "approval" && holder) actions.push("approve", "reject");
  if (stage === "approved" && (holder || document.editor_id === user.id)) actions.push("finalize");
  const sender = stage === "review" && document.assigned_from_id === user.id && !document.opened_at;
  if ((manager && active.includes(stage) && stage !== "editing") || sender) actions.push("recall");
  if (manager && active.includes(stage)) actions.push("reassign", "remind");
  if (role === "admin" && stage !== "finalized" && stage !== "closed") actions.push("close");
  return actions;
}
