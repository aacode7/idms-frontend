"use client";

import { useEffect, useState } from "react";
import { getProject } from "../../lib/api/projects";
import { getWorkflow, markOpened } from "../../lib/api/workflow";
import { useAuth } from "../../lib/auth/session";
import { stageLabels, type WorkflowState } from "../../types/workflow";
import { StageBadge } from "../workflow/common";
import { CommentsPanel } from "./comments-panel";

export type DocumentReview = {
  workflow: WorkflowState;
  permissions: string[];
};

/**
 * Workflow state and the user's project permissions for a document opened in the
 * viewer or editor. Null for documents without a workflow (only the merged working
 * document has one) or while loading. With markOpen, records that the holder
 * (Reviewer or Approver) opened it, which also stops the Editor's own recall.
 */
export function useDocumentReview(documentId: string, { markOpen = false } = {}): DocumentReview | null {
  const { mode } = useAuth();
  const [review, setReview] = useState<DocumentReview | null>(null);

  useEffect(() => {
    // The workflow needs a signed-in user; skip it until sign-in is confirmed.
    if (mode !== "enabled") return;
    let cancelled = false;
    (async () => {
      try {
        let workflow = await getWorkflow(documentId);
        if (!isWorkflow(workflow)) throw new Error("No workflow for this document.");
        if (markOpen && workflow.allowed_actions?.includes("open")) {
          workflow = await markOpened(documentId).catch(() => workflow);
        }
        const project = await getProject(workflow.project_id);
        if (!cancelled) setReview({ workflow, permissions: project.permissions ?? [] });
      } catch {
        // No workflow (not the working document) or no access: no panel.
        if (!cancelled) setReview(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [documentId, markOpen, mode]);

  return review;
}

const isWorkflow = (value: unknown): value is WorkflowState =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as WorkflowState).project_id === "string" &&
  (value as WorkflowState).stage in stageLabels;

/** Header button that shows or hides the comments panel, with the unresolved count. */
export function CommentsToggle({
  review,
  open,
  unresolved,
  onToggle,
}: {
  review: DocumentReview | null;
  open: boolean;
  unresolved: number | null;
  onToggle: () => void;
}) {
  if (!review) return null;
  const count = unresolved ?? review.workflow.unresolved_comments;
  return (
    <>
      <a className="wf-header-stage" href={`/documents/${review.workflow.document_id}`} title="Workflow and actions">
        <StageBadge stage={review.workflow.stage} />
      </a>
      <button
        type="button"
        className={`wf-comments-toggle${open ? " wf-comments-toggle-on" : ""}`}
        aria-expanded={open}
        aria-controls="wf-comments-side"
        onClick={onToggle}
      >
        Comments{count > 0 ? ` (${count})` : ""}
      </button>
    </>
  );
}

/** Comments beside the document. Rendered next to the viewer / editor frame. */
export function CommentsSide({
  review,
  versionId,
  onClose,
  onCountsChanged,
}: {
  review: DocumentReview;
  versionId: string;
  onClose: () => void;
  onCountsChanged: (unresolved: number) => void;
}) {
  return (
    <aside id="wf-comments-side" className="wf-side" aria-label="Comments">
      <div className="wf-side-head">
        <h2>Comments</h2>
        <a href={`/documents/${review.workflow.document_id}`}>Workflow →</a>
        <button type="button" className="wf-side-close" aria-label="Close comments" onClick={onClose}>
          ×
        </button>
      </div>
      <CommentsPanel
        documentId={review.workflow.document_id}
        projectId={review.workflow.project_id}
        versionId={versionId}
        permissions={review.permissions}
        compact
        onCountsChanged={onCountsChanged}
      />
    </aside>
  );
}
