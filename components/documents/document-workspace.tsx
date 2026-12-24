"use client";

import { CommentsPanel } from "./comments-panel";
import { DocumentPage, type DocumentExtras } from "./document-page";
import { SectionsPanel } from "./sections-panel";
import { ActivityPanel, HistoryPanel, WorkflowActions } from "./workflow-panels";

const extras: DocumentExtras = {
  tabs: [
    { key: "sections", label: "Sections", render: (document) => <SectionsPanel document={document} /> },
    { key: "comments", label: "Comments", render: (document) => <CommentsPanel key={document.revision_id} document={document} /> },
    { key: "history", label: "History", render: (document) => <HistoryPanel document={document} /> },
    { key: "activity", label: "Activity", render: (document) => <ActivityPanel document={document} /> },
  ],
  actions: (document, reload) => <WorkflowActions document={document} onDone={reload} />,
};

/** The document page with every part plugged in. */
export function DocumentWorkspace({ documentId }: { documentId: string }) {
  return <DocumentPage documentId={documentId} extras={extras} />;
}
