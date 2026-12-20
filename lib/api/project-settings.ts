import { send } from "../auth/api";
import type {
  DocumentOptions,
  Project,
  ProjectDefaults,
  ProjectStatus,
  ProjectStatusChange,
  ProjectUpdate,
} from "../../types/contracts";

/** FRS 3.5 projects and team: details, status, archive, clone, defaults, document options. */
const json = <T>(path: string, method: string, body?: unknown) =>
  send<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

/** Archived projects are listed only on request. */
export const listProjectsWith = (archived: boolean) =>
  send<Project[]>(`/projects${archived ? "?archived=true" : ""}`);

export const updateProject = (projectId: string, changes: ProjectUpdate) =>
  json<Project>(`/projects/${projectId}`, "PATCH", changes);

export const changeProjectStatus = (projectId: string, status: ProjectStatus, reason: string) =>
  json<Project>(`/projects/${projectId}/status`, "POST", { status, reason });

export const projectStatusHistory = (projectId: string) =>
  send<ProjectStatusChange[]>(`/projects/${projectId}/status-history`);

export const archiveProject = (projectId: string) => json<Project>(`/projects/${projectId}/archive`, "POST");
export const restoreProject = (projectId: string) => json<Project>(`/projects/${projectId}/restore`, "POST");

export const cloneProject = (projectId: string, name: string) =>
  json<Project>(`/projects/${projectId}/clone`, "POST", { name });

export const getProjectDefaults = (projectId: string) =>
  send<ProjectDefaults>(`/projects/${projectId}/defaults`);

export const setProjectDefaults = (projectId: string, defaults: ProjectDefaults) =>
  json<ProjectDefaults>(`/projects/${projectId}/defaults`, "PUT", defaults);

export const getDocumentOptions = (documentId: string) =>
  send<DocumentOptions>(`/documents/${documentId}/options`);

export const setDocumentOptions = (
  documentId: string,
  options: Pick<DocumentOptions, "section_replacement" | "placeholder_replacement">,
) => json<DocumentOptions>(`/documents/${documentId}/options`, "PUT", options);
