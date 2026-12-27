"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, errorText } from "../../lib/api/client";
import { exportDocxUrl, getDocument, type DocumentDetail, type DocumentRow } from "../../lib/api/documents";
import { closedReason, closedText, getProject, type Project } from "../../lib/api/projects";
import { useAuth } from "../../lib/auth/session";
import { PageFrame } from "../admin/page-frame";
import { StagePill } from "./doc-ui";
import { DetailsPanel, NumbersDialog, PdfButton, RevisionsPanel, SubmissionsPanel } from "./document-panels";
import { DocumentView, keepInAddress, useSaves } from "./document-view";
import { ClosedContext } from "./project-closed";
import { ActivityPanel, HistoryPanel, WorkflowActions, WorkflowStatus } from "./workflow-panels";

const tabs = [
  { key: "document", label: "Document" },
  { key: "revisions", label: "Revisions" },
  { key: "submissions", label: "Submissions" },
  { key: "history", label: "History" },
  { key: "details", label: "Details" },
] as const;
type Tab = (typeof tabs)[number]["key"];

/** One document: where it stands, its text with every tool, and its records (FRS 3.6-3.9). */
export function DocumentPage({ documentId }: { documentId: string }) {
  const { mode, can } = useAuth();
  const [document, setDocument] = useState<DocumentDetail | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("document");
  const [asked, setAsked] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [numbersOpen, setNumbersOpen] = useState(false);
  const [editAfterNumbers, setEditAfterNumbers] = useState(false);
  const saves = useSaves(document?.revision_id ?? null);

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
    if (mode === "checking") return;
    setAsked(new URLSearchParams(window.location.search).get("revision"));
    reload();
  }, [mode, reload]);
  useEffect(() => {
    if (document && !project) getProject(document.project_id).then(setProject).catch(() => undefined);
  }, [document, project]);

  // FRS 3.7: the numbers are asked for once, when the person who will edit opens the document.
  const numbersAsked = useRef(false);
  useEffect(() => {
    if (!project || !document?.needs_numbers || !document.can_edit_content || closedReason(project) || numbersAsked.current) return;
    numbersAsked.current = true;
    setNumbersOpen(true);
  }, [project, document]);

  const closed = closedReason(project);
  const canEdit = Boolean(document?.can_edit_content && !closed);
  const canSetNumbers = Boolean(document && !closed && (can("document_list", "edit", document.project_id) || document.can_edit_content));
  const revision = document?.revisions.find((item) => item.id === asked) ?? document?.revisions.find((item) => item.id === document.revision_id);

  const openRevision = (revisionId: string | null) => {
    setEditing(false);
    setAsked(revisionId);
    setTab("document");
    keepInAddress({ section: null, revision: revisionId === document?.revision_id ? null : revisionId });
  };
  const edit = () => {
    if (document?.needs_numbers) {
      setEditAfterNumbers(true);
      setNumbersOpen(true);
      return;
    }
    if (revision?.id !== document?.revision_id) openRevision(null);
    setTab("document");
    setEditing(true);
  };
  const merge = (row: DocumentRow) => setDocument((current) => (current ? { ...current, ...row } : current));

  return (
    <ClosedContext.Provider value={closed}>
      <PageFrame
        wide
        back={
          document
            ? { href: `/projects/${document.project_id}`, label: project?.name ?? "Project" }
            : { href: "/dashboard", label: "Projects" }
        }
        title={document?.name ?? "Document"}
        lead={
          document && (
            <span className="project-head-meta doc-head-meta">
              <StagePill row={document} />
              <span>Rev {document.revision ?? "—"}</span>
              {document.needs_numbers ? (
                <span className="doc-needs">Numbers needed</span>
              ) : (
                <span>
                  {document.yokogawa_number} / {document.purchaser_number}
                </span>
              )}
              {document.scope && <span>{document.scope}</span>}
            </span>
          )
        }
        actions={
          document && (
            <>
              {canEdit && !editing && (
                <button type="button" className="admin-primary" onClick={edit}>
                  Edit document
                </button>
              )}
              {document.status === "finalized" && (
                <>
                  <a className="button secondary" href={exportDocxUrl(document.id)}>
                    Export Word
                  </a>
                  <PdfButton documentId={document.id} />
                </>
              )}
              <WorkflowActions
                document={document}
                quiet={canEdit && !editing}
                onStart={() => setEditing(false)}
                before={saves.settled}
                onDone={reload}
                menu={
                  document.status === "finalized"
                    ? !closed &&
                      can("document_content", "edit", document.project_id) && (
                        <button type="button" onClick={() => setTab("revisions")}>
                          Start the next revision
                        </button>
                      )
                    : canSetNumbers && (
                        <button type="button" onClick={() => setNumbersOpen(true)}>
                          Document numbers
                        </button>
                      )
                }
              />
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
        {document && <WorkflowStatus document={document} />}
        {document && (
          <section className="admin-card doc-tabs-card">
            <div className="rep-tabs" role="tablist" aria-label="Document">
              {tabs.map((item) => (
                <button key={item.key} type="button" role="tab" aria-selected={item.key === tab} onClick={() => setTab(item.key)}>
                  {item.label}
                </button>
              ))}
            </div>
            {/* The text stays open behind the other tabs, so nobody loses their place. */}
            <div role="tabpanel" aria-label="Document" hidden={tab !== "document"}>
              {revision ? (
                <DocumentView
                  key={revision.id}
                  document={document}
                  revision={revision}
                  onRevision={openRevision}
                  projectClosed={Boolean(closed)}
                  editing={editing}
                  onEditing={setEditing}
                  saves={saves}
                  onNumbers={() => setNumbersOpen(true)}
                  onReload={reload}
                />
              ) : (
                <p className="admin-muted">This document has no revision yet.</p>
              )}
            </div>
            {tab !== "document" && (
              <div role="tabpanel" aria-label={tabs.find((item) => item.key === tab)!.label}>
                {tab === "revisions" && (
                  <RevisionsPanel
                    document={document}
                    onOpen={openRevision}
                    onChanged={(next) => {
                      setDocument(next);
                      openRevision(null);
                    }}
                  />
                )}
                {tab === "submissions" && <SubmissionsPanel document={document} />}
                {tab === "history" && (
                  <div className="doc-history">
                    <section aria-labelledby="steps-title">
                      <h3 id="steps-title">Workflow</h3>
                      <HistoryPanel document={document} />
                    </section>
                    <section aria-labelledby="activity-title">
                      <h3 id="activity-title">All activity</h3>
                      <ActivityPanel document={document} />
                    </section>
                  </div>
                )}
                {tab === "details" && (
                  <DetailsPanel
                    document={document}
                    onSaved={(row) => {
                      merge(row);
                      reload(); // another Editor changes who may do what
                    }}
                  />
                )}
              </div>
            )}
          </section>
        )}
        {document && numbersOpen && (
          <NumbersDialog
            document={document}
            onClose={() => {
              setNumbersOpen(false);
              setEditAfterNumbers(false);
            }}
            onSaved={(row) => {
              merge(row);
              setNumbersOpen(false);
              setEditAfterNumbers(false);
              if (editAfterNumbers) {
                setTab("document");
                setEditing(true);
              }
            }}
          />
        )}
      </PageFrame>
    </ClosedContext.Provider>
  );
}
