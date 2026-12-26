// Documents (FRS 3.6, 3.7): the project document list, creating and
// planning documents, document numbers, revisions, compare, preview,
// export and customer submissions.

import { del, fileUrl, get, post, put, upload, type ImportResult } from "./client";
import type { ViewerConfig } from "./office";
import type { WorkflowAction } from "./workflow";

export type DocumentStatus = "initiated" | "in_progress" | "finalized";
export type WorkflowStage =
  | "editing"
  | "review"
  | "approval"
  | "approved"
  | "finalized"
  | "closed";

export type DocumentRow = {
  id: string;
  project_id: string;
  name: string;
  scope_id: string | null;
  scope: string | null;
  yokogawa_number: string | null;
  purchaser_number: string | null;
  revision_id: string | null;
  revision: string | null;
  status: DocumentStatus;
  workflow_stage: WorkflowStage | null;
  assigned_from_id: string | null;
  assigned_from: string | null;
  assigned_to_id: string | null;
  assigned_to: string | null;
  reviewer_id: string | null;
  approver_id: string | null;
  due_at: string | null;
  opened_at: string | null;
  editor_id: string | null;
  editor: string | null;
  planned_submission_date: string | null;
  /** null follows the project; true or false overrides it. */
  section_replacement: boolean | null;
  placeholder_replacement: boolean | null;
  mapping_id: string | null;
  needs_numbers: boolean;
  /** Late in its stage, or past its planned submission date. */
  overdue: boolean;
  /** Late in its stage only (`due_at` has passed). */
  stage_overdue: boolean;
  stage_entered_at: string | null;
  /** Waiting, but nobody active on the team holds it. */
  needs_holder: boolean;
  /** Threads on the current revision that are not closed yet, and closed ones. */
  open_comments: number;
  closed_comments: number;
  finalized_at: string | null;
  created_at: string;
  updated_at: string;
  /** Present in My Work and the queues. */
  project?: string | null;
};

export type Revision = {
  id: string;
  label: string;
  sequence: number;
  keep_highlights: boolean;
  created_at: string;
};

export type DocumentDetail = DocumentRow & {
  /** The workflow buttons for this person, decided by the server. */
  allowed_actions: WorkflowAction[];
  /** True only for the Editor holding the document in editing. */
  can_edit_content: boolean;
  revisions: Revision[];
};

export type RevisionListRow = {
  document_id: string;
  name: string;
  revision_id: string;
  revision: string;
  sequence: number;
  is_current: boolean;
  created_at: string;
};

export type DocumentFilters = {
  status?: DocumentStatus | "";
  scope_id?: string;
  assigned_to_id?: string;
  overdue?: boolean;
};

export type NewDocument = {
  name: string;
  scope_id: string | null;
  planned_submission_date: string | null;
  editor_id: string | null;
  mapping_id?: string | null;
};

export type FromMapping = {
  mapping_id: string;
  scope_id?: string | null;
  planned_submission_date?: string | null;
  editor_id?: string | null;
};

export type DocumentUpdate = {
  name: string;
  scope_id: string | null;
  planned_submission_date: string | null;
  editor_id: string | null;
  section_replacement: boolean | null;
  placeholder_replacement: boolean | null;
};

export type Change = {
  action: string;
  kind: string;
  location: string;
  before: unknown;
  after: unknown;
  [extra: string]: unknown;
};

export type Comparison = {
  from_revision: string;
  to_revision: string;
  changed: boolean;
  changes: Change[];
  details: unknown;
  diff: string[];
};

export type Job = {
  id: string;
  kind: string;
  status: "queued" | "running" | "succeeded" | "failed";
  document_id: string | null;
  project_id: string | null;
  revision_id: string | null;
  /** The revision label, e.g. "B". */
  revision: string | null;
  /** The worker's reason when the job failed. */
  error: string | null;
  created_at: string;
  finished_at: string | null;
  url: string | null;
  /** Queued or running for more than an hour. */
  stuck: boolean;
};

export type Submission = {
  id: string;
  revision_id: string;
  revision: string;
  submitted_on: string;
  customer_return_code: string | null;
  recorded_by: string | null;
  recorded_at: string;
};

export const statusLabels: Record<DocumentStatus, string> = {
  initiated: "Initiated",
  in_progress: "In progress",
  finalized: "Finalized",
};

export const stageLabels: Record<WorkflowStage, string> = {
  editing: "Editing",
  review: "Review",
  approval: "Approval",
  approved: "Approved",
  finalized: "Finalized",
  closed: "Closed",
};

export const listDocuments = (projectId: string, filters: DocumentFilters = {}) =>
  get<DocumentRow[]>(`/projects/${projectId}/documents`, {
    status: filters.status || undefined,
    scope_id: filters.scope_id || undefined,
    assigned_to_id: filters.assigned_to_id || undefined,
    overdue: filters.overdue === undefined ? undefined : String(filters.overdue),
  });
/** One row per revision, for the "latest revisions only" toggle switched off. */
export const listAllRevisions = (projectId: string) =>
  get<RevisionListRow[]>(`/projects/${projectId}/documents/revisions`);
export const createDocument = (projectId: string, body: NewDocument) =>
  post<DocumentRow>(`/projects/${projectId}/documents`, body);
export const createFromMappings = (projectId: string, items: FromMapping[]) =>
  post<DocumentRow[]>(`/projects/${projectId}/documents/from-mappings`, items);
/** Columns: Name, Scope, Planned Submission Date. */
export const importDocuments = (projectId: string, file: File) =>
  upload<ImportResult>(`/projects/${projectId}/documents/import`, file);
export const setPlannedDates = (projectId: string, documentIds: string[], date: string | null) =>
  post<{ updated: number }>(`/projects/${projectId}/documents/planned-dates`, {
    document_ids: documentIds,
    planned_submission_date: date,
  });
export const assignEditorByScope = (projectId: string, scopeId: string, editorId: string) =>
  post<{ updated: number }>(`/projects/${projectId}/documents/assign-editor`, {
    scope_id: scopeId,
    editor_id: editorId,
  });

export const getDocument = (id: string) => get<DocumentDetail>(`/documents/${id}`);
export const updateDocument = (id: string, body: DocumentUpdate) =>
  put<DocumentRow>(`/documents/${id}`, body);
export const deleteDocument = (id: string) => del(`/documents/${id}`);
/** 409 for a duplicate number, 422 for a bad format. */
export const setNumbers = (
  id: string,
  body: { yokogawa_number: string; purchaser_number: string },
) => put<DocumentRow>(`/documents/${id}/numbers`, body);

/** Only after the document is finalized. */
export const createRevision = (id: string, keepHighlights: boolean) =>
  post<DocumentDetail>(`/documents/${id}/revisions`, { keep_highlights: keepHighlights });
export const compareRevisions = (id: string, fromRevisionId?: string, toRevisionId?: string) =>
  get<Comparison>(`/documents/${id}/compare`, {
    from_revision_id: fromRevisionId,
    to_revision_id: toRevisionId,
  });
export const previewDocument = (id: string, revisionId?: string) =>
  get<ViewerConfig>(`/documents/${id}/preview`, { revision_id: revisionId });
export const exportDocxUrl = (id: string, revisionId?: string) =>
  fileUrl(`/documents/${id}/export.docx`, { revision_id: revisionId });
export const exportPdf = (id: string, revisionId?: string) =>
  post<Job>(`/documents/${id}/export-pdf${revisionId ? `?revision_id=${encodeURIComponent(revisionId)}` : ""}`);
export const getJob = (id: string) => get<Job>(`/jobs/${id}`);

/** Polls a job every 2 seconds until it succeeds or fails. */
export async function waitForJob(
  job: Job,
  onUpdate?: (job: Job) => void,
  signal?: AbortSignal,
): Promise<Job> {
  let current = job;
  while (current.status === "queued" || current.status === "running") {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    if (signal?.aborted) return current;
    current = await getJob(current.id);
    onUpdate?.(current);
  }
  return current;
}

export const listSubmissions = (id: string) =>
  get<Submission[]>(`/documents/${id}/submissions`);
export const recordSubmission = (
  id: string,
  body: { submitted_on: string; customer_return_code: string | null; revision_id: string | null },
) => post<Submission>(`/documents/${id}/submissions`, body);
export const updateSubmission = (
  submissionId: string,
  body: { submitted_on: string; customer_return_code: string | null },
) => put<Submission>(`/submissions/${submissionId}`, body);
