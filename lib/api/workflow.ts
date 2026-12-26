// Workflow (FRS 3.8): Editor → Reviewer → Approver → finalize, with recall,
// return, reject, reassign, remind and close. The server decides who may do
// what and sends it with each document (`allowed_actions`).

import type { CurrentUser } from "../../types/auth";
import { fileUrl, get, post } from "./client";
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
export type MyWorkCounts = Record<MyWorkTab, number>;
/** One row of every workflow list. */
export type WorkRow = DocumentRow & {
  project: string | null;
  reviewer: string | null;
  days_in_stage: number;
  allowed_actions: WorkflowAction[];
};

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

const readerZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const myWork = (tab: MyWorkTab) => get<WorkRow[]>("/my-work", { tab });
export const myWorkCounts = () => get<MyWorkCounts>("/my-work/counts");
export const reviewQueue = () => get<WorkRow[]>("/queues/review");
export const approvalQueue = () => get<WorkRow[]>("/queues/approval");
export const pendingWorkflow = () => get<WorkRow[]>("/workflow/pending");
/** The Excel file of a workflow list, with times in the reader's time zone. */
export const workExportUrl = (list: "my-work" | "queues/review" | "queues/approval" | "workflow/pending", query: { tab?: string; stage?: string } = {}) =>
  fileUrl(`/${list}/export`, { ...query, time_zone: readerZone() });

/** The person's workflow role on a project ("admin" for Admins everywhere). */
export function projectRole(user: CurrentUser | null, projectId: string) {
  if (!user) return null;
  if (user.workflow_role === "admin") return "admin";
  return user.project_roles.find((grant) => grant.project_id === projectId)?.workflow_role ?? null;
}
