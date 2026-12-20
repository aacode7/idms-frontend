"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ApiError, listMembers } from "../../lib/auth/api";
import { getProject } from "../../lib/api/projects";
import { getDocument } from "../../lib/api/search";
import { getWorkflow, getWorkflowHistory } from "../../lib/api/workflow";
import type { ProjectMember } from "../../types/auth";
import { projectCan, type Document, type Project } from "../../types/contracts";
import { stageLabels, type WorkflowState, type WorkflowTransition } from "../../types/workflow";
import { errorText, PageFrame } from "../admin/page-frame";
import { AuditList } from "../audit/audit-list";
import { CommentsPanel } from "../comments/comments-panel";
import { DocumentNumbersDialog } from "../documents/document-numbers-dialog";
import { CoverSheetExport } from "../documents/cover-sheet-export";
import { DocumentOptionsDialog } from "../documents/document-options-dialog";
import { WorkflowCard } from "./workflow-card";
import { WorkflowHistory } from "./workflow-history";

type Tab = "comments" | "history" | "activity";

/** One merged document: where it is in the workflow, its comments and its history (FRS 2, 3.7-3.9). */
export function DocumentPage() {
  const { documentId } = useParams<{ documentId: string }>();
  const [state, setState] = useState<WorkflowState | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [history, setHistory] = useState<WorkflowTransition[]>([]);
  const [load, setLoad] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("comments");
  const [notice, setNotice] = useState("");
  const [record, setRecord] = useState<Document | null>(null);
  const [editingNumbers, setEditingNumbers] = useState(false);
  const [editingOptions, setEditingOptions] = useState(false);
  const [coverExport, setCoverExport] = useState(false);

  const refreshHistory = useCallback(
    () =>
      getWorkflowHistory(documentId)
        .then(setHistory)
        .catch(() => undefined),
    [documentId],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const workflow = await getWorkflow(documentId);
        const [loadedProject, loadedMembers, loadedHistory, loadedRecord] = await Promise.all([
          getProject(workflow.project_id),
          listMembers(workflow.project_id).catch(() => [] as ProjectMember[]),
          getWorkflowHistory(documentId),
          getDocument(documentId).catch(() => null), // numbers: older servers have no such route
        ]);
        if (cancelled) return;
        setRecord(loadedRecord);
        setState(workflow);
        setProject(loadedProject);
        setMembers(loadedMembers);
        setHistory(loadedHistory);
        setLoad("ready");
      } catch (failure) {
        if (cancelled) return;
        setLoad("error");
        setError(
          failure instanceof ApiError && failure.status === 404
            ? "This document was not found, or you are not on its project team."
            : failure instanceof ApiError && failure.status === 409
              ? "Only the merged working document of a project has a review workflow."
              : errorText(failure, "The document could not be loaded."),
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [documentId]);

  const permissions = project?.permissions ?? [];
  const here = `/documents/${documentId}`;
  const readVersion = state?.submitted_version_id && state.stage !== "editing"
    ? { id: state.submitted_version_id, number: state.submitted_version_number }
    : state?.latest_version_id
      ? { id: state.latest_version_id, number: state.latest_version_number }
      : null;
  // The server decides (stage, role and who holds the document, FRS 5); older APIs without can_edit fall back.
  const canEdit =
    state?.latest_version_id &&
    (state.can_edit ?? (state.stage === "editing" && projectCan(project, "content.write")));
  const canAudit = projectCan(project, "audit.read") && project?.permissions !== undefined;

  return (
    <PageFrame
      back={
        state
          ? { href: `/projects/${state.project_id}`, label: state.project_name ?? "Back to project" }
          : { href: "/my-work", label: "My work" }
      }
      eyebrow="DOCUMENT"
      title={state?.filename ?? "Document"}
      lead={project ? `Project ${project.name}` : undefined}
      actions={
        state && (
          <>
            {readVersion && (
              <a
                className="button secondary"
                href={`${here}/versions/${readVersion.id}/view?returnTo=${encodeURIComponent(here)}`}
              >
                Read version {readVersion.number}
              </a>
            )}
            {canEdit && (
              <a
                className="button"
                href={`${here}/versions/${state.latest_version_id}/edit?mode=edit&returnTo=${encodeURIComponent(here)}`}
              >
                Open in editor
              </a>
            )}
            {readVersion && (
              <button type="button" className="button secondary" onClick={() => setCoverExport(true)}>
                With cover sheet
              </button>
            )}
            <a className="button secondary" href={`${here}/versions`}>
              All versions
            </a>
          </>
        )
      }
    >
      {load === "loading" && <p className="admin-muted">Loading document…</p>}
      {load === "error" && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="admin-notice admin-notice-ok" role="status">
          {notice}
        </p>
      )}

      {state && record && (
        <p className="wf-doc-numbers">
          <span>
            Yokogawa no. <strong>{record.yokogawa_number || "—"}</strong>
          </span>
          <span>
            Purchaser no. <strong>{record.purchaser_number || "—"}</strong>
          </span>
          {projectCan(project, "content.write") && (
            <button type="button" className="admin-link" onClick={() => setEditingNumbers(true)}>
              Edit numbers
            </button>
          )}
          <button type="button" className="admin-link" onClick={() => setEditingOptions(true)}>
            Options
          </button>
        </p>
      )}
      {state && readVersion && coverExport && (
        <CoverSheetExport
          documentId={documentId}
          projectId={state.project_id}
          version={readVersion}
          onClose={() => setCoverExport(false)}
        />
      )}
      {record && editingOptions && (
        <DocumentOptionsDialog
          document={record}
          canEdit={projectCan(project, "project.edit")}
          onClose={() => setEditingOptions(false)}
        />
      )}
      {record && editingNumbers && (
        <DocumentNumbersDialog
          document={record}
          onClose={() => setEditingNumbers(false)}
          onSaved={(updated) => {
            setRecord(updated);
            setEditingNumbers(false);
            setNotice("The document numbers were saved.");
          }}
        />
      )}

      {state && (
        <>
          <WorkflowCard
            state={state}
            members={members}
            defaults={{ reviewer: project?.default_reviewer_id, approver: project?.default_approver_id }}
            onChanged={(next) => {
              setState(next);
              setNotice(
                next.stage === "finalized"
                  ? "The document is finalized."
                  : `The document is now ${stageLabels[next.stage].toLowerCase()}${
                      next.assignee_name ? `, with ${next.assignee_name}` : ""
                    }.`,
              );
              void refreshHistory();
            }}
          />

          <div className="wf-tabs" role="tablist" aria-label="Document details">
            {(
              [
                ["comments", `Comments (${state.unresolved_comments} unresolved)`],
                ["history", "Workflow history"],
                ...(canAudit ? [["activity", "Activity"]] : []),
              ] as [Tab, string][]
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={tab === value}
                className={tab === value ? "wf-tab-on" : ""}
                onClick={() => setTab(value)}
              >
                {label}
              </button>
            ))}
          </div>

          <section className="admin-card" role="tabpanel">
            {tab === "comments" && (
              <CommentsPanel
                documentId={documentId}
                members={members}
                versionId={state?.latest_version_id ?? undefined}
                permissions={permissions}
                onCountsChanged={(unresolved) =>
                  setState((current) =>
                    current && current.unresolved_comments !== unresolved
                      ? { ...current, unresolved_comments: unresolved }
                      : current,
                  )
                }
              />
            )}
            {tab === "history" && <WorkflowHistory items={history} />}
            {tab === "activity" && canAudit && <AuditList documentId={documentId} />}
          </section>
        </>
      )}
    </PageFrame>
  );
}
