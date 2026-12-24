// Review comments (FRS 3.9): threads on a document or one of its sections,
// with severity, @mentions and open → addressed → closed.

import { del, get, post, put } from "./client";

export type Severity = "major" | "minor" | "info";
export type CommentStatus = "open" | "addressed" | "closed";

export type Comment = {
  id: string;
  document_id: string;
  revision_id: string;
  section_id: string | null;
  /** Replies point at the first comment of their thread. */
  parent_id: string | null;
  author_id: string | null;
  author: string | null;
  body: string;
  severity: Severity | null;
  status: CommentStatus;
  addressed_by: string | null;
  addressed_at: string | null;
  closed_by: string | null;
  closed_at: string | null;
  mentions: { user_id: string; name: string | null }[];
  created_at: string;
  updated_at: string;
};

export type CommentInput = {
  body: string;
  section_id?: string | null;
  parent_id?: string | null;
  severity?: Severity | null;
  mention_ids: string[];
};

export const severityLabels: Record<Severity, string> = { major: "Major", minor: "Minor", info: "Info" };
export const commentStatusLabels: Record<CommentStatus, string> = { open: "Open", addressed: "Addressed", closed: "Closed" };

export const listComments = (documentId: string, query: { revision_id?: string; section_id?: string; status?: string } = {}) =>
  get<Comment[]>(`/documents/${documentId}/comments`, query);
export const addComment = (documentId: string, body: CommentInput) =>
  post<Comment>(`/documents/${documentId}/comments`, body);
/** Author only; a closed comment is reopened first. */
export const editComment = (commentId: string, body: Omit<CommentInput, "section_id" | "parent_id">) =>
  put<Comment>(`/comments/${commentId}`, body);
/** Author only; not when it has replies. */
export const deleteComment = (commentId: string) => del(`/comments/${commentId}`);
export const addressComment = (commentId: string) => post<Comment>(`/comments/${commentId}/address`);
export const closeComment = (commentId: string) => post<Comment>(`/comments/${commentId}/close`);
export const reopenComment = (commentId: string) => post<Comment>(`/comments/${commentId}/reopen`);
