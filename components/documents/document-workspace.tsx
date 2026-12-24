"use client";

import { DocumentPage, type DocumentTab } from "./document-page";
import { SectionsPanel } from "./sections-panel";

const tabs: DocumentTab[] = [
  { key: "sections", label: "Sections", render: (document) => <SectionsPanel document={document} /> },
];

/** The document page with every part plugged in. */
export function DocumentWorkspace({ documentId }: { documentId: string }) {
  return <DocumentPage documentId={documentId} extras={{ tabs }} />;
}
