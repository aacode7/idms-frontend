// Shapes of the document workflow, audit and master-list APIs that the
// dashboard (FRS 4.1), the filtered document list and the Location page read.

export type WorkflowStage =
  "editing" | "review" | "approval" | "approved" | "finalized";

export type WorkflowStatus = "initiated" | "in_progress" | "finalized";

/** One document in the workflow, as GET /workflow/queue lists it. */
export type WorkflowItem = {
  document_id: string;
  project_id: string;
  project_name: string;
  filename: string;
  stage: WorkflowStage;
  status: WorkflowStatus;
  cycle: number;
  assignee_name: string | null;
  assignee_id: string | null;
  sent_by_name: string | null;
  sent_by_id: string | null;
  editor_name: string | null;
  reviewer_name: string | null;
  approver_name: string | null;
  stage_entered_at: string;
  days_in_stage: number;
  updated_at: string;
  unresolved_comments: number;
  closed_comments: number;
  /** FRS 3.6 planned and actual submission dates. Not every server sends
   * them yet; a missing value counts as "no date set". */
  planned_submission_date?: string | null;
  actual_submission_date?: string | null;
};

export type WorkflowPage = {
  items: WorkflowItem[];
  total: number;
  limit: number;
  offset: number;
};

/** One step in a document's workflow history. */
export type WorkflowTransition = {
  id: string;
  document_id: string;
  cycle: number;
  action: string;
  from_stage: WorkflowStage;
  to_stage: WorkflowStage;
  occurred_at: string;
  days_in_from_stage: number | null;
  actor_name: string | null;
  actor_id: string | null;
  reason: string | null;
};

export type AuditEvent = {
  id: string;
  occurred_at: string;
  actor_id: string | null;
  actor_name: string | null;
  action: string;
  project_id: string | null;
  document_id: string | null;
  target_label: string | null;
};

export type AuditEventPage = {
  items: AuditEvent[];
  total: number;
  limit: number;
  offset: number;
};

/** An entry of a master list such as Location (FRS 3.3). */
export type ListEntry = {
  id: string;
  name: string;
  is_active: boolean;
  /** How many people use it; an entry in use cannot be removed. */
  user_count?: number;
};

export const stageLabels: Record<WorkflowStage, string> = {
  editing: "Editing",
  review: "Review",
  approval: "Approval",
  approved: "Approved",
  finalized: "Finalized",
};

export const statusLabels: Record<WorkflowStatus, string> = {
  initiated: "Initiated",
  in_progress: "In Progress",
  finalized: "Finalized",
};
