// Document merge (FRS 3.4 "Template merge"): several source templates become a new
// one, chapter by chapter. A draft holds the choices until it is saved.

import { ApiError, del, get, post } from "./client";
import type { ViewerConfig } from "./office";
import type { TemplateInput, TemplateSource, VersionInput } from "./templates";

export type MergeSource = {
  version_id: string;
  template_id: string;
  source: TemplateSource;
  template: string;
  version_label: string;
};

/** One place in the merged document, with the section each template has for it. */
export type ComparedSection = {
  key: string;
  parent_key: string | null;
  title: string;
  level: number;
  is_front_matter: boolean;
  /** Null when only one template has the section. */
  same_content: boolean | null;
  /** `excerpt` and `pictures` come only with sections that need a choice. */
  sections: {
    id: string;
    version_id: string;
    number: string | null;
    title: string;
    excerpt?: string;
    pictures?: number;
  }[];
};

export type MergeChoice = { key: string; choice: "keep_one" | "keep_both"; chosen_section_id: string | null };

export type Merge = {
  id: string;
  name: string;
  status: "draft" | "saved";
  /** The merged Word file is ready to preview. */
  is_built: boolean;
  sources: MergeSource[];
  /** Null for a draft, or when the new template was deleted later. */
  result: (MergeSource & { is_active: boolean }) | null;
  created_by: string | null;
  created_at: string;
  saved_at: string | null;
};

export type MergeDetail = Merge & {
  choices: (MergeChoice & { chosen_version_id: string | null })[];
  sections: {
    id: string;
    version_id: string;
    title: string;
    level: number;
    number: string | null;
    is_front_matter: boolean;
    is_mandatory: boolean;
  }[];
};

export const compareTemplates = (versionIds: string[]) =>
  post<{ sources: MergeSource[]; sections: ComparedSection[] }>("/template-merges/compare", { version_ids: versionIds });
export const listMerges = () => get<Merge[]>("/template-merges");
export const getMerge = (id: string) => get<MergeDetail>(`/template-merges/${id}`);
export const createMerge = (versionIds: string[], choices: MergeChoice[]) =>
  post<MergeDetail>("/template-merges", { version_ids: versionIds, choices });
export const deleteMerge = (id: string) => del(`/template-merges/${id}`);
export const previewMerge = (id: string) => get<ViewerConfig>(`/template-merges/${id}/preview`);
export const saveMerge = (id: string, body: TemplateInput & VersionInput) =>
  post<MergeDetail & { warnings: string[] }>(`/template-merges/${id}/save`, body);

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Joins the Word file. A very large one outlasts one request (504), so then this asks until it is ready. */
export async function buildMerge(id: string): Promise<void> {
  try {
    await post(`/template-merges/${id}/build`);
  } catch (failure) {
    if (!(failure instanceof ApiError) || failure.status !== 504) throw failure;
    for (let tries = 0; tries < 60; tries += 1) {
      await pause(5000);
      const merge = await getMerge(id).catch(() => null);
      if (merge?.is_built) return;
    }
    throw failure;
  }
}
