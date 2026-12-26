"use client";

import { CommentsPanel } from "./comments-panel";
import { DocumentPage, type DocumentExtras } from "./document-page";
import { SectionsPanel } from "./sections-panel";
import { ActivityPanel, HistoryPanel, WorkflowActions, WorkflowStatus } from "./workflow-panels";

const extras: DocumentExtras = {
  tabs: [
    { key: "sections", label: "Sections", render: (document) => <SectionsPanel document={document} /> },
    { key: "comments", label: "Comments", count: (document) => document.open_comments, render: (document, reload) => <CommentsPanel key={document.revision_id} document={document} onChanged={reload} /> },
    { key: "history", label: "History", render: (document) => <HistoryPanel document={document} /> },
    { key: "activity", label: "Activity", render: (document) => <ActivityPanel document={document} /> },
  ],
  status: (document) => <WorkflowStatus document={document} />,
  actions: (document, reload) => <WorkflowActions document={document} onDone={reload} />,
};

/** The document page with every part plugged in. */
export function DocumentWorkspace({ documentId }: { documentId: string }) {
  return <DocumentPage documentId={documentId} extras={extras} />;
}
