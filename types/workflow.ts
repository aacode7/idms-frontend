// Shapes of the workflow, comments and audit APIs (idms-backend README:
// "Document workflow", "Comments", "Audit trail").

export type Stage = "editing" | "review" | "approval" | "approved" | "finalized";
export type DocumentStatus = "initiated" | "in_progress" | "finalized";

export type WorkflowAction =
  | "send_for_review"
  | "recall"
  | "return_to_editor"
  | "forward"
  | "reject"
  | "approve"
  | "finalize"
  | "start_next_revision"
  | "reassign"
  | "open";

export type WorkflowState = {
  document_id: string;
  project_id: string;
  project_name: string | null;
  filename: string;
  yokogawa_number?: string | null;
  purchaser_number?: string | null;
  stage: Stage;
  status: DocumentStatus;
  cycle: number;
  assignee_id: string | null;
  assignee_name: string | null;
  sent_by_id: string | null;
  sent_by_name: string | null;
  editor_id: string | null;
  editor_name: string | null;
  reviewer_id: string | null;
  reviewer_name: string | null;
  approver_id: string | null;
  approver_name: string | null;
  latest_version_id: string | null;
  latest_version_number: number | null;
  submitted_version_id: string | null;
  submitted_version_number: number | null;
  stage_entered_at: string;
  days_in_stage: number;
  opened_at: string | null;
  last_action: string | null;
  updated_at: string | null;
  unresolved_comments: number;
  closed_comments: number;
  /** What the signed-in user can do now. Only on the single-document read. */
  allowed_actions: WorkflowAction[] | null;
  /** Whether the signed-in user may edit the content now: Editing, content.write and holding the
   * document (Project Managers and Admins always). Only on the single-document read. */
  can_edit?: boolean | null;
};

export type WorkflowPage = {
  items: WorkflowState[];
  total: number;
  limit: number;
  offset: number;
};

export type WorkflowTransition = {
  id: string;
  document_id: string;
  cycle: number;
  action: WorkflowAction;
  from_stage: Stage;
  to_stage: Stage;
  from_status: DocumentStatus;
  to_status: DocumentStatus;
  from_stage_entered_at: string;
  occurred_at: string;
  days_in_from_stage: number;
  actor_id: string | null;
  actor_name: string;
  assignee_id: string | null;
  assignee_name: string | null;
  version_id: string | null;
  reason: string | null;
};

export type QueueQuery = {
  assigned_to_me?: boolean;
  sent_by_me?: boolean;
  stage?: Stage[];
  project_id?: string;
  /** Server-side sort (the list is paged). Each sort has its own default order. */
  sort?: QueueSort;
  order?: "asc" | "desc";
  limit?: number;
  offset?: number;
};

export type QueueSort = "waiting" | "updated" | "document" | "project" | "stage" | "with";

export type Severity = "major" | "minor" | "info";
export type CommentStatus = "open" | "addressed" | "closed";

export type CommentEntry = {
  id: string;
  document_id: string;
  version_id: string;
  version_number: number | null;
  parent_id: string | null;
  section_key: string | null;
  section_title: string | null;
  severity: Severity | null;
  status: CommentStatus | null;
  body: string;
  mentions: string[];
  /** Project members picked with @; the server emailed them. Older servers omit it. */
  mention_ids?: string[];
  author_id: string | null;
  author_name: string;
  created_at: string;
  updated_at: string;
  addressed_by_name: string | null;
  addressed_at: string | null;
  closed_by_name: string | null;
  closed_at: string | null;
  reopened_by_name: string | null;
  reopened_at: string | null;
};

export type CommentThread = CommentEntry & {
  severity: Severity;
  status: CommentStatus;
  replies: CommentEntry[];
};

export type CommentCreate = {
  body: string;
  severity: Severity;
  version_id?: string;
  section_key?: string;
  section_title?: string;
  /** Project members picked with @ (FRS 3.2); the server emails them. */
  mention_ids?: string[];
};

export type CommentStatusAction = "address" | "close" | "reopen";

type StatusCounts = { open: number; addressed: number; closed: number };

export type CommentSummary = StatusCounts & {
  total: number;
  /** open + addressed: these block finalizing. */
  unresolved: number;
  by_severity: Record<Severity, StatusCounts>;
};

export type AuditEvent = {
  id: string;
  occurred_at: string;
  actor_id: string | null;
  actor_name: string;
  action: string;
  project_id: string | null;
  document_id: string | null;
  version_id: string | null;
  target_label: string | null;
  details: Record<string, unknown>;
};

export type AuditPage = {
  items: AuditEvent[];
  total: number;
  limit: number;
  offset: number;
};

export type AuditQuery = {
  project_id?: string;
  document_id?: string;
  action?: string;
  actor?: string;
  from?: string;
  to?: string;
  sort?: AuditSort;
  order?: "asc" | "desc";
  limit?: number;
  offset?: number;
};

export type AuditSort = "occurred_at" | "actor" | "action";

export const stageLabels: Record<Stage, string> = {
  editing: "Editing",
  review: "In review",
  approval: "In approval",
  approved: "Approved",
  finalized: "Finalized",
};

export const statusLabels: Record<DocumentStatus, string> = {
  initiated: "Initiated",
  in_progress: "In progress",
  finalized: "Finalized",
};

/** Who holds the document in each stage. */
export const holderRole: Record<Stage, string | null> = {
  editing: "Editor",
  review: "Reviewer",
  approval: "Approver",
  approved: "Editor",
  finalized: null,
};

export const actionLabels: Record<WorkflowAction, string> = {
  send_for_review: "Send for review",
  recall: "Recall",
  return_to_editor: "Return to Editor",
  forward: "Forward for approval",
  reject: "Reject",
  approve: "Approve",
  finalize: "Finalize",
  start_next_revision: "Start next revision",
  reassign: "Reassign",
  open: "Mark as opened",
};

export const severityLabels: Record<Severity, string> = {
  major: "Major",
  minor: "Minor",
  info: "Info",
};

export const commentStatusLabels: Record<CommentStatus, string> = {
  open: "Open",
  addressed: "Addressed",
  closed: "Closed",
};

/** Audit actions (idms-backend app/services/audit.py ACTIONS), in plain words. */
export const auditActionLabels: Record<string, string> = {
  "project.created": "Created project",
  "project.deleted": "Deleted project",
  "project.updated": "Changed project details",
  "project.status_changed": "Changed project status",
  "project.archived": "Archived project",
  "project.restored": "Restored project",
  "project.cloned": "Cloned project",
  "project.defaults_changed": "Changed default Reviewer and Approver",
  "document.options_changed": "Changed document options",
  "document.uploaded": "Uploaded document",
  "document.deleted": "Deleted document",
  "document.master_selected": "Chose master document",
  "document.master_cleared": "Cleared master document",
  "document.numbers_changed": "Changed document numbers",
  "team.member_added": "Added team member",
  "team.member_role_changed": "Changed team member's role",
  "team.member_removed": "Removed team member",
  "version.created": "Saved new version",
  "version.downloaded": "Downloaded version",
  "version.export_requested": "Requested PDF export",
  "comment.created": "Commented",
  "comment.replied": "Replied to comment",
  "comment.addressed": "Addressed comment",
  "comment.closed": "Closed comment",
  "comment.reopened": "Reopened comment",
  "workflow.sent_for_review": "Sent for review",
  "workflow.recalled": "Recalled",
  "workflow.returned": "Returned to Editor",
  "workflow.forwarded": "Forwarded for approval",
  "workflow.rejected": "Rejected",
  "workflow.approved": "Approved",
  "workflow.finalized": "Finalized",
  "workflow.next_revision_started": "Started next revision",
  "workflow.reassigned": "Reassigned",
  "workflow.opened": "Opened for review",
};
