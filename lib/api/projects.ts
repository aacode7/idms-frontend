// Projects (FRS 3.5): the project record, its status, clone and archive,
// scope defaults and section replacements. The team is in ./team.

import { del, fileUrl, get, post, put, upload } from "./client";

export type ProjectStatus = "active" | "on_hold" | "completed";
export type CoverSheetMode = "generic" | "project" | "skip";

export type Project = {
  id: string;
  name: string;
  project_number: string;
  customer_name: string;
  customer_type_id: string | null;
  customer_type: string | null;
  revision_pattern_id: string;
  revision_pattern: string | null;
  end_user_name: string;
  end_user_location_id: string | null;
  end_user_location: string | null;
  company_id: string;
  affiliate: string;
  affiliate_location: string | null;
  po_number: string;
  remarks: string | null;
  status: ProjectStatus;
  archived_at: string | null;
  cloned_from_id: string | null;
  cover_sheet_mode: CoverSheetMode;
  cover_sheet_id: string | null;
  section_replacement: boolean;
  placeholder_replacement: boolean;
  member_count: number;
  /** Gentle notices such as "No one on this project has the Reviewer role…". They never block. */
  team_warnings?: string[];
  created_at: string;
  updated_at: string;
};

export type ProjectInput = {
  name: string;
  project_number: string;
  customer_name: string;
  customer_type_id: string | null;
  revision_pattern_id: string;
  end_user_name: string;
  end_user_location_id: string | null;
  company_id: string;
  po_number: string;
  remarks: string | null;
  cover_sheet_mode: CoverSheetMode;
  cover_sheet_id: string | null;
  section_replacement: boolean;
  placeholder_replacement: boolean;
  /** Create only: users whose main role is a Project Manager role. A Project
   * Manager creating a project counts as one; an Admin must choose one. */
  project_manager_ids?: string[];
};

/** Why a project is read-only, or null when it is active. */
export function closedReason(project: Pick<Project, "status" | "archived_at"> | null | undefined) {
  if (!project) return null;
  if (project.archived_at) return "archived";
  if (project.status === "on_hold") return "on hold";
  if (project.status === "completed") return "completed";
  return null;
}

/** The sentence the server uses for changes in a read-only project. */
export const closedText = (reason: string) =>
  `This project is ${reason}. It can only be viewed and exported until it is active again.`;

export type ProjectFilters = {
  status?: ProjectStatus | "";
  archived?: boolean;
  customer_type_id?: string;
  q?: string;
};

export type StatusChange = {
  from_status: ProjectStatus;
  to_status: ProjectStatus;
  reason: string;
  changed_by: string | null;
  changed_at: string;
};

export type ScopeDefault = {
  scope_id: string;
  scope: string | null;
  default_editor_id: string | null;
  default_editor: string | null;
  default_reviewer_id: string | null;
  default_reviewer: string | null;
  default_approver_id: string | null;
  default_approver: string | null;
};

export type ScopeDefaultInput = {
  scope_id: string;
  default_editor_id: string | null;
  default_reviewer_id: string | null;
  default_approver_id: string | null;
};

export type SectionReplacement = {
  id: string;
  project_id: string;
  document_id: string | null;
  section_title: string;
  /** How many documents have a section with this title now. */
  used_in?: number;
  url: string;
  created_at: string;
  updated_at: string;
};

export const statusLabels: Record<ProjectStatus, string> = {
  active: "Active",
  on_hold: "On hold",
  completed: "Completed",
};

export const coverSheetLabels: Record<CoverSheetMode, string> = {
  generic: "Generic cover sheet",
  project: "This project's own cover sheet",
  skip: "No cover sheet",
};

const filterQuery = (filters: ProjectFilters) => ({
  status: filters.status || undefined,
  archived: filters.archived ? "true" : undefined,
  customer_type_id: filters.customer_type_id || undefined,
  q: filters.q?.trim() || undefined,
});

export const listProjects = (filters: ProjectFilters = {}) =>
  get<Project[]>("/projects", filterQuery(filters));
export const exportProjectsUrl = (filters: ProjectFilters = {}) =>
  fileUrl("/projects/export", filterQuery(filters));
export const getProject = (id: string) => get<Project>(`/projects/${id}`);
export const createProject = (body: ProjectInput) =>
  post<Project>("/projects", body);
export const updateProject = (id: string, body: ProjectInput) =>
  put<Project>(`/projects/${id}`, body);
export const deleteProject = (id: string) => del(`/projects/${id}`);

/** A reason is required for every status change. */
export const changeStatus = (
  id: string,
  status: ProjectStatus,
  reason: string,
) => post<Project>(`/projects/${id}/status`, { status, reason });
export const statusHistory = (id: string) =>
  get<StatusChange[]>(`/projects/${id}/status-history`);

/** Copies the details, team and scope defaults, not the documents. */
export const cloneProject = (
  id: string,
  body: { name: string; project_number: string },
) => post<Project>(`/projects/${id}/clone`, body);
export const archiveProject = (id: string) =>
  post<Project>(`/projects/${id}/archive`);
export const unarchiveProject = (id: string) =>
  post<Project>(`/projects/${id}/unarchive`);

export const listScopeDefaults = (id: string) =>
  get<ScopeDefault[]>(`/projects/${id}/scope-defaults`);
export const setScopeDefault = (id: string, body: ScopeDefaultInput) =>
  put<ScopeDefault[]>(`/projects/${id}/scope-defaults`, body);
export const removeScopeDefault = (id: string, scopeId: string) =>
  del(`/projects/${id}/scope-defaults/${scopeId}`);

export const listReplacements = (id: string) =>
  get<SectionReplacement[]>(`/projects/${id}/section-replacements`);
/** Uploading a title that already has a replacement replaces its file. */
export const addReplacement = (
  id: string,
  file: File,
  sectionTitle: string,
  documentId?: string,
) =>
  upload<SectionReplacement>(`/projects/${id}/section-replacements`, file, {
    section_title: sectionTitle,
    ...(documentId ? { document_id: documentId } : {}),
  });
export const removeReplacement = (id: string, replacementId: string) =>
  del(`/projects/${id}/section-replacements/${replacementId}`);

export const projectInput = (project: Project): ProjectInput => ({
  name: project.name,
  project_number: project.project_number,
  customer_name: project.customer_name,
  customer_type_id: project.customer_type_id,
  revision_pattern_id: project.revision_pattern_id,
  end_user_name: project.end_user_name,
  end_user_location_id: project.end_user_location_id,
  company_id: project.company_id,
  po_number: project.po_number,
  remarks: project.remarks,
  cover_sheet_mode: project.cover_sheet_mode,
  cover_sheet_id: project.cover_sheet_id,
  section_replacement: project.section_replacement,
  placeholder_replacement: project.placeholder_replacement,
});
