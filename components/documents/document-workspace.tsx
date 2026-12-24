"use client";

import { DocumentPage } from "./document-page";

/** The document page with every part plugged in. */
export function DocumentWorkspace({ documentId }: { documentId: string }) {
  return <DocumentPage documentId={documentId} />;
}
