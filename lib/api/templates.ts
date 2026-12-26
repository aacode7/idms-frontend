// Source templates (FRS 3.4): GES, IDM and YMA Word templates, their dated
// versions and the section tree split from each version.

import { del, get, post, put, upload } from "./client";
import type { ViewerConfig } from "./office";

export type TemplateSource = "GES" | "IDM" | "YMA";
export const templateSources: TemplateSource[] = ["GES", "IDM", "YMA"];

export type TemplateVersion = {
  id: string;
  template_id: string;
  version_label: string;
  effective_date: string;
  change_note: string | null;
  size_bytes: number;
  section_count: number;
  uploaded_by: string | null;
  uploaded_at: string;
};

export type Template = {
  id: string;
  source: TemplateSource;
  name: string;
  is_active: boolean;
  version_count: number;
  latest_version: TemplateVersion | null;
  created_at: string;
};

export type TemplateSection = {
  id: string;
  parent_id: string | null;
  position: number;
  /** 0 is the front matter before the first heading. */
  level: number;
  number: string | null;
  title: string;
  is_mandatory: boolean;
  is_front_matter: boolean;
  used_in_mappings: boolean;
};

export type VersionDetail = TemplateVersion & {
  template: Template;
  sections: TemplateSection[];
};

export type TemplateInput = { source: TemplateSource; name: string; is_active: boolean };
export type VersionInput = {
  version_label: string;
  effective_date: string;
  change_note: string | null;
};

export const listTemplates = (filters: { source?: TemplateSource; active?: boolean } = {}) =>
  get<Template[]>("/templates", {
    source: filters.source,
    active: filters.active === undefined ? undefined : String(filters.active),
  });
export const createTemplate = (body: TemplateInput) => post<Template>("/templates", body);
export const updateTemplate = (id: string, body: TemplateInput) =>
  put<Template>(`/templates/${id}`, body);
export const deleteTemplate = (id: string) => del(`/templates/${id}`);

export const listVersions = (templateId: string) =>
  get<TemplateVersion[]>(`/templates/${templateId}/versions`);
/** The answer carries the new section tree and the engine's warnings. */
export const uploadVersion = (templateId: string, file: File, body: VersionInput) =>
  upload<TemplateVersion & { warnings: string[]; sections: TemplateSection[] }>(
    `/templates/${templateId}/versions`,
    file,
    {
      version_label: body.version_label,
      effective_date: body.effective_date,
      ...(body.change_note ? { change_note: body.change_note } : {}),
    },
  );
export const getVersion = (versionId: string) =>
  get<VersionDetail>(`/template-versions/${versionId}`);
export const updateVersion = (versionId: string, body: VersionInput) =>
  put<TemplateVersion>(`/template-versions/${versionId}`, body);
export const deleteVersion = (versionId: string) => del(`/template-versions/${versionId}`);
export const previewVersion = (versionId: string) =>
  get<ViewerConfig>(`/template-versions/${versionId}/preview`);

/** Returns the whole section tree of that version. */
export const setMandatory = (sectionId: string, isMandatory: boolean) =>
  put<TemplateSection[]>(`/template-sections/${sectionId}`, { is_mandatory: isMandatory });
export const previewSection = (sectionId: string) =>
  get<ViewerConfig>(`/template-sections/${sectionId}/preview`);

/** The title without its own number: Word headings with automatic numbers arrive as "1.1<tab>Purpose". */
export const plainTitle = (title: string, number?: string | null) =>
  number && title.startsWith(number) && /^[\s.)]/.test(title.slice(number.length))
    ? title.slice(number.length).replace(/^[\s.)]+/, "") || title
    : title;
