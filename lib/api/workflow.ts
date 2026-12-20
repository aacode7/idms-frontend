import { send } from "../auth/api";
import type { OutlineNode } from "../../types/contracts";
import type {
  AuditPage,
  AuditQuery,
  CommentCreate,
  CommentStatusAction,
  CommentSummary,
  CommentThread,
  QueueQuery,
  WorkflowAction,
  WorkflowPage,
  WorkflowState,
  WorkflowTransition,
} from "../../types/workflow";

export type { CommentSummary } from "../../types/workflow";

const post = <T>(path: string, body: unknown = {}) =>
  send<T>(path, { method: "POST", body: JSON.stringify(body) });

function query(params: Record<string, unknown>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "" || value === false) continue;
    if (Array.isArray(value)) value.forEach((item) => search.append(key, String(item)));
    else search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

// --- workflow -----------------------------------------------------------------

export const getWorkflow = (documentId: string) =>
  send<WorkflowState>(`/documents/${documentId}/workflow`);

export const getWorkflowHistory = (documentId: string) =>
  send<WorkflowTransition[]>(`/documents/${documentId}/workflow/history`);

export const getQueue = (params: QueueQuery = {}) =>
  send<WorkflowPage>(`/workflow/queue${query(params)}`);

/** URL segment of each action (the API names a few differently). */
const actionPath: Record<WorkflowAction, string> = {
  send_for_review: "send-for-review",
  recall: "recall",
  return_to_editor: "return",
  forward: "forward",
  reject: "reject",
  approve: "approve",
  finalize: "finalize",
  start_next_revision: "next-revision",
  reassign: "reassign",
  open: "open",
};

export type ActionInput = {
  assignee_id?: string;
  reason?: string;
  target?: "editor" | "reviewer";
};

export const performAction = (documentId: string, action: WorkflowAction, input: ActionInput = {}) =>
  post<WorkflowState>(`/documents/${documentId}/workflow/${actionPath[action]}`, input);

/** Records that the holder (Reviewer or Approver) opened the document; safe to call repeatedly. */
export const markOpened = (documentId: string) => performAction(documentId, "open");

// --- comments -----------------------------------------------------------------

export const listComments = (documentId: string) =>
  send<CommentThread[]>(`/documents/${documentId}/comments`);

export const getCommentSummary = (documentId: string) =>
  send<CommentSummary>(`/documents/${documentId}/comments/summary`);

export const createComment = (documentId: string, comment: CommentCreate) =>
  post<CommentThread>(`/documents/${documentId}/comments`, comment);

const mentioning = (mentionIds?: string[]) => (mentionIds?.length ? { mention_ids: mentionIds } : {});

export const replyToComment = (commentId: string, body: string, mentionIds?: string[]) =>
  post<CommentThread>(`/comments/${commentId}/replies`, { body, ...mentioning(mentionIds) });

/** Mentions count only with a reply. */
export const changeCommentStatus = (
  commentId: string,
  action: CommentStatusAction,
  reply?: string,
  mentionIds?: string[],
) => post<CommentThread>(`/comments/${commentId}/${action}`, reply ? { reply, ...mentioning(mentionIds) } : {});

/** Headings of the latest version, for anchoring a comment. 409 until analysis finished. */
export const getOutline = (documentId: string) =>
  send<OutlineNode[]>(`/documents/${documentId}/outline`);

type EditableSection = { key: string; title: string; level: number; block_index: number };

/** Sections of a merged (generated) version, as the editor lists them. Merged documents
 * have no basic analysis, so /outline answers 409 for them. Other documents: 422. */
export const getVersionSections = async (versionId: string): Promise<OutlineNode[]> =>
  (await send<EditableSection[]>(`/versions/${versionId}/editable-sections`)).map((section) => ({
    node_key: section.key,
    title: section.title,
    level: section.level,
    parent_node_key: null,
    block_index: section.block_index,
    end_block_index: section.block_index,
  }));

// --- audit --------------------------------------------------------------------

export const listAudit = (params: AuditQuery = {}) => send<AuditPage>(`/audit${query(params)}`);

export const listDocumentAudit = (
  documentId: string,
  params: Pick<AuditQuery, "limit" | "offset" | "sort" | "order"> = {},
) =>
  send<AuditPage>(`/documents/${documentId}/audit${query(params)}`);
