// Sections (FRS 3.7): a document is stored chapter by chapter. Each heading
// with its text is one small Word file, edited on its own in ONLYOFFICE
// under a 30-minute lock that the open editor renews.

import { del, get, post, put, queryString, send, upload } from "./client";
import type { ViewerConfig } from "./office";
import { plainTitle } from "./templates";

export type Section = {
  id: string;
  parent_id: string | null;
  position: number;
  /** 0 is the front matter before the first heading. */
  level: number;
  number: string | null;
  title: string;
  is_front_matter: boolean;
  edit_count: number;
  source_section_id: string | null;
  updated_by: string | null;
  updated_at: string;
  locked_by_id: string | null;
  locked_by: string | null;
  lock_expires_at: string | null;
};

export type EditorConfig = Omit<ViewerConfig, "download_url"> & {
  /** True opens edit mode; without a lock it opens read-only. */
  editing: boolean;
  lock_expires_at: string | null;
};

export type SearchResult = {
  total: number;
  sections: {
    section_id: string;
    title: string;
    total: number;
    /** Each match with a few words around it. */
    matches: { text: string; before: string; after: string }[];
  }[];
};

export type SearchInput = { query: string; match_case: boolean; whole_word: boolean };

/** How often an open editor renews its lock (the lock lasts 30 minutes). */
export const lockRenewMs = 10 * 60 * 1000;

/** Imported Word headings bring their number inside the title; the screens show `number` beside it. */
const plain = (sections: Section[]) =>
  sections.map((section) => ({ ...section, title: plainTitle(section.title, section.number) }));

export const listSections = (revisionId: string) =>
  get<Section[]>(`/revisions/${revisionId}/sections`).then(plain);
export const addSection = (
  revisionId: string,
  body: { title: string; level: number; after_section_id?: string | null },
) => post<Section[]>(`/revisions/${revisionId}/sections`, body).then(plain);
/** A section with sub-sections must be emptied first (422). */
export const deleteSection = (sectionId: string) => del(`/sections/${sectionId}`);
/** Every section once; front matter stays first. */
export const reorderSections = (revisionId: string, sectionIds: string[]) =>
  put<Section[]>(`/revisions/${revisionId}/sections/order`, { section_ids: sectionIds }).then(plain);
/** Adds the file's sections after one of the document's, or replaces every section with them. */
export const importWord = (revisionId: string, file: File, afterSectionId?: string) =>
  upload<Section[]>(`/revisions/${revisionId}/import${queryString({ after_section_id: afterSectionId })}`, file).then(plain);

/** 409: someone else is editing it. 403: not the Editor holding it. 422: numbers missing or not the current revision. */
export const lockSection = (sectionId: string) =>
  post<{ section_id: string; locked_by_id: string; expires_at: string }>(`/sections/${sectionId}/lock`);
export const unlockSection = (sectionId: string) => del(`/sections/${sectionId}/lock`);
/** For a page that is closing: the request outlives the page. */
export const unlockOnExit = (sectionId: string) =>
  send<void>(`/sections/${sectionId}/lock`, { method: "DELETE", keepalive: true }).catch(() => undefined);
export const editorConfig = (sectionId: string) => get<EditorConfig>(`/sections/${sectionId}/editor`);
export const sectionFile = (sectionId: string) => get<{ url: string }>(`/sections/${sectionId}/file`);

export const searchRevision = (revisionId: string, body: SearchInput) =>
  post<SearchResult>(`/revisions/${revisionId}/search`, body);
/** Sections someone has open are skipped and listed. */
export const replaceInRevision = (revisionId: string, body: SearchInput & { replacement: string }) =>
  post<{ replaced: number; skipped: { section_id: string; title: string; reason: string }[] }>(
    `/revisions/${revisionId}/replace`,
    body,
  );
