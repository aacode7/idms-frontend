// Template merge (FRS 3.4): merge source-template versions from several
// sources into one Word file. Where two sources have a section with the same
// title, the Admin picks one or keeps both. A preview of the merged section
// tree is shown before saving, and every merge is kept as history.
//
// The backend has the tables (template_merges, template_merge_sources,
// template_merge_choices) but no routes yet. These calls follow the contract
// in TEMPLATE_MERGE_API.md (shared with the backend owner).

import { del, get, post, put, fileUrl } from "./client";
import type { Job } from "./documents";
import type { ViewerConfig } from "./office";
import type { TemplateSource } from "./templates";

export type MergeStatus = "draft" | "building" | "saved" | "failed";

export type MergeSource = {
  template_version_id: string;
  template_id: string;
  template: string;
  source: TemplateSource;
  version_label: string;
  /** Order of the sources; earlier sources come first in the merged file. */
  position: number;
};

export type TemplateMerge = {
  id: string;
  name: string;
  status: MergeStatus;
  sources: MergeSource[];
  /** Sections with the same title in more than one source. */
  conflict_count: number;
  /** Conflicts still waiting for a choice. */
  open_conflicts: number;
  created_by: string | null;
  created_at: string;
  saved_at: string | null;
  /** Download link once saved. */
  url: string | null;
  /** Why the last build failed. */
  error: string | null;
};

export type ConflictOption = {
  section_id: string;
  template_version_id: string;
  source: TemplateSource;
  template: string;
  version_label: string;
  number: string | null;
};

export type MergeChoice = "pick" | "both";

export type MergeConflict = {
  section_title: string;
  options: ConflictOption[];
  choice: MergeChoice | null;
  /** The kept section when choice is "pick". */
  chosen_section_id: string | null;
  decided_by: string | null;
  decided_at: string | null;
};

/** One section of the merged result, following the current choices. */
export type MergedSection = {
  key: string;
  level: number;
  number: string | null;
  title: string;
  source: TemplateSource;
  version_label: string;
  /** True when this section appears twice because "keep both" was chosen. */
  kept_both: boolean;
};

export type MergeDetail = TemplateMerge & {
  conflicts: MergeConflict[];
  sections: MergedSection[];
};

export const listMerges = () => get<TemplateMerge[]>("/template-merges");
export const getMerge = (id: string) => get<MergeDetail>(`/template-merges/${id}`);
/** At least two versions, from different templates, in merge order. */
export const createMerge = (body: { name: string; template_version_ids: string[] }) =>
  post<MergeDetail>("/template-merges", body);
export const saveChoices = (
  id: string,
  choices: { section_title: string; choice: MergeChoice; chosen_section_id: string | null }[],
) => put<MergeDetail>(`/template-merges/${id}/choices`, choices);
/** Builds and saves the merged Word file in the background (it takes a while). */
export const buildMerge = (id: string) => post<Job>(`/template-merges/${id}/save`, {});
export const viewMerge = (id: string) => get<ViewerConfig>(`/template-merges/${id}/view`);
export const mergeFileUrl = (id: string) => fileUrl(`/template-merges/${id}/file`);
/** Only drafts and failed merges; saved merges stay as history. */
export const deleteMerge = (id: string) => del(`/template-merges/${id}`);

export const mergeStatusLabels: Record<MergeStatus, string> = {
  draft: "Draft",
  building: "Saving…",
  saved: "Saved",
  failed: "Failed",
};
