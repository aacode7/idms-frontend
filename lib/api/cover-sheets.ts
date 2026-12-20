import { apiUrl, send } from "../auth/api";
import type { CoverSheetFile, CoverSheetsOverview, Job, ProjectCoverSheet } from "../../types/contracts";

/** Cover sheets (FRS 3.4): the Admin uploads the generic sheet and each project's own. */
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const put = (path: string, file: File) =>
  send<CoverSheetFile>(`${path}?filename=${encodeURIComponent(file.name)}`, {
    method: "PUT",
    body: file,
    headers: { "Content-Type": file.type || DOCX },
  });

export const getCoverSheets = () => send<CoverSheetsOverview>("/cover-sheets");
export const uploadGenericCoverSheet = (file: File) => put("/cover-sheets/generic", file);
export const removeGenericCoverSheet = () => send<void>("/cover-sheets/generic", { method: "DELETE" });
export const getProjectCoverSheet = (projectId: string) =>
  send<ProjectCoverSheet>(`/projects/${projectId}/cover-sheet`);
export const uploadProjectCoverSheet = (projectId: string, file: File) =>
  put(`/projects/${projectId}/cover-sheet`, file);
export const removeProjectCoverSheet = (projectId: string) =>
  send<void>(`/projects/${projectId}/cover-sheet`, { method: "DELETE" });
/** The uploaded template as it was stored (logged, then redirected). */
export const coverSheetFileUrl = (sheetId: string) => `${apiUrl}/cover-sheets/${sheetId}/file`;

/** The clean Word download with the cover sheet in front. */
export const withCoverDocxUrl = (documentId: string, versionId: string) =>
  `${apiUrl}/documents/${documentId}/versions/${versionId}/download-with-cover`;
export const exportPdfWithCover = (versionId: string) =>
  send<Job>(`/versions/${versionId}/exports`, { method: "POST", body: JSON.stringify({ cover_sheet: true }) });
export const getExportJob = (jobId: string) => send<Job>(`/jobs/${jobId}`);
