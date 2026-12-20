import { send } from "../auth/api";
import type { Document } from "../../types/contracts";
import type { SearchDocument, SearchResults } from "../../types/search";

/** Projects and documents you can open, by name or Yokogawa / Purchaser number. */
export const search = (q: string, limit = 8, signal?: AbortSignal) =>
  send<SearchResults>(`/search?q=${encodeURIComponent(q)}&limit=${limit}`, { signal });

export const getDocument = (documentId: string) => send<Document>(`/documents/${documentId}`);

/** Set or clear the document's numbers; an empty string clears one. */
export const updateDocumentNumbers = (
  documentId: string,
  numbers: { yokogawa_number?: string; purchaser_number?: string },
) =>
  send<Document>(`/documents/${documentId}`, {
    method: "PATCH",
    body: JSON.stringify(numbers),
  });

/** Where a search result opens: merged documents have a document page, others their versions. */
export const documentHref = (document: Pick<SearchDocument, "id" | "role">) =>
  document.role === "generated" ? `/documents/${document.id}` : `/documents/${document.id}/versions`;
