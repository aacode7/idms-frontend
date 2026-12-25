"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../lib/api/client";
import {
  exportDocxUrl,
  getDocument,
  type DocumentDetail,
  type DocumentRow,
} from "../../lib/api/documents";
import { closedReason, closedText, getProject, type Project } from "../../lib/api/projects";
import { useAuth } from "../../lib/auth/session";
import { PageFrame } from "../admin/page-frame";
import { DueText, StagePill } from "./doc-ui";
import { ClosedContext } from "./project-closed";
import {
  DetailsPanel,
  NumbersDialog,
  PdfButton,
  PreviewButton,
  RevisionsPanel,
  SubmissionsPanel,
} from "./document-panels";

export type DocumentTab = {
  key: string;
  label: string;
  render: (document: DocumentDetail, reload: () => void) => ReactNode;
};

/** Tabs added by the section editor, workflow and comments. */
export type DocumentExtras = {
  tabs?: DocumentTab[];
  actions?: (document: DocumentDetail, reload: () => void) => ReactNode;
};

/** One document: header, numbers, tabs for its parts (FRS 3.6–3.9). */
export function DocumentPage({ documentId, extras = {} }: { documentId: string; extras?: DocumentExtras }) {
  const { mode, can } = useAuth();
  const [document, setDocument] = useState<DocumentDetail | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState("");
  const [numbersOpen, setNumbersOpen] = useState(false);
  const [askedNumbers, setAskedNumbers] = useState(false);
  const [tab, setTab] = useState<string>("");

  const reload = useCallback(() => {
    getDocument(documentId)
      .then(setDocument)
      .catch((failure) =>
        setError(
          failure instanceof ApiError && failure.status === 404
            ? "This document was not found, or you are not on its project."
            : errorText(failure, "The document could not be loaded."),
        ),
      );
  }, [documentId]);

  useEffect(() => {
    if (mode !== "checking") reload();
  }, [mode, reload]);

  useEffect(() => {
    if (document && !project) getProject(document.project_id).then(setProject).catch(() => undefined);
  }, [document, project]);

  const closed = closedReason(project);
  const canSetNumbers =
    document && !closed ? can("document_list", "edit", document.project_id) || document.can_edit_content : false;

  // Ask for the numbers once when the person who would edit opens the document.
  useEffect(() => {
    if (project && document?.needs_numbers && canSetNumbers && !askedNumbers && (document.can_edit_content || can("document_list", "create", document.project_id))) {
      setAskedNumbers(true);
      setNumbersOpen(true);
    }
  }, [project, document, canSetNumbers, askedNumbers, can]);

  const merge = (row: DocumentRow) => setDocument((current) => (current ? { ...current, ...row } : current));

  const tabs: DocumentTab[] = [
    ...(extras.tabs ?? []),
    { key: "revisions", label: "Revisions", render: (doc) => <RevisionsPanel document={doc} onChanged={setDocument} /> },
    { key: "submissions", label: "Submissions", render: (doc) => <SubmissionsPanel document={doc} /> },
    { key: "details", label: "Details", render: (doc) => <DetailsPanel key={doc.updated_at} document={doc} onSaved={merge} /> },
  ];
  const active = tabs.find((item) => item.key === tab) ?? tabs[0];

  return (
    <ClosedContext.Provider value={closed}>
    <PageFrame
      back={
        document
          ? { href: `/projects/${document.project_id}`, label: project?.name ?? "Project" }
          : { href: "/dashboard", label: "Projects" }
      }
      eyebrow="DOCUMENT"
      title={document?.name ?? "Document"}
      lead={
        document && (
          <span className="project-head-meta">
            <StagePill row={document} />
            <span>Rev {document.revision ?? "—"}</span>
            <span>·</span>
            {document.needs_numbers ? (
              <span className="doc-needs">Numbers needed</span>
            ) : (
              <span>
                {document.yokogawa_number} / {document.purchaser_number}
              </span>
            )}
            {document.assigned_to && (
              <>
                <span>·</span>
                <span>With {document.assigned_to}</span>
              </>
            )}
            {document.due_at && (
              <>
                <span>·</span>
                <span>
                  Due <DueText row={document} />
                </span>
              </>
            )}
          </span>
        )
      }
      actions={
        document && (
          <>
            {extras.actions?.(document, reload)}
            {canSetNumbers && (
              <button type="button" className="secondary" onClick={() => setNumbersOpen(true)}>
                {document.needs_numbers ? "Enter numbers" : "Numbers"}
              </button>
            )}
            <PreviewButton document={document} />
            {document.status === "finalized" && (
              <>
                <a className="button secondary" href={exportDocxUrl(document.id)}>
                  Export Word
                </a>
                <PdfButton documentId={document.id} />
              </>
            )}
          </>
        )
      }
    >
      {error && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
      {!document && !error && <p className="admin-muted">Loading document…</p>}
      {closed && (
        <p className="admin-notice project-closed-banner" role="status">
          {closedText(closed)}
        </p>
      )}
      {document?.overdue && !closed && (
        <p className="admin-notice admin-notice-error" role="status">
          This document is overdue.
        </p>
      )}
      {document && (
        <section className="admin-card doc-tabs-card">
          <div className="admin-filters doc-tabs" role="tablist" aria-label="Document">
            {tabs.map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={item.key === active.key}
                aria-pressed={item.key === active.key}
                onClick={() => setTab(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div role="tabpanel" aria-label={active.label}>
            {active.render(document, reload)}
          </div>
        </section>
      )}
      {document && numbersOpen && (
        <NumbersDialog
          document={document}
          onClose={() => setNumbersOpen(false)}
          onSaved={(row) => {
            merge(row);
            setNumbersOpen(false);
          }}
        />
      )}
    </PageFrame>
    </ClosedContext.Provider>
  );
}
