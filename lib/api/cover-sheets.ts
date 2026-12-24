// Cover sheets (FRS 3.4). A project uses the generic one, its own, or none.

import { del, get, put, upload } from "./client";
import type { ViewerConfig } from "./office";

export type CoverSheetKind = "generic" | "project";

export type CoverSheet = {
  id: string;
  name: string;
  kind: CoverSheetKind;
  customer_type_id: string | null;
  customer_type: string | null;
  placeholder_fields: string[];
  /** Placeholders in the file that IDMS cannot fill. */
  unknown_fields: string[];
  is_active: boolean;
  used_by_projects: string[];
  uploaded_by: string | null;
  uploaded_at: string;
};

export const listCoverSheets = (
  filters: { kind?: CoverSheetKind; customer_type_id?: string; active?: boolean } = {},
) =>
  get<CoverSheet[]>("/cover-sheets", {
    kind: filters.kind,
    customer_type_id: filters.customer_type_id,
    active: filters.active === undefined ? undefined : String(filters.active),
  });

export type CoverSheetInput = {
  name: string;
  customer_type_id: string | null;
  is_active: boolean;
};

export const uploadCoverSheet = (
  file: File,
  body: { name: string; kind: CoverSheetKind; customer_type_id?: string | null },
) =>
  upload<CoverSheet>("/cover-sheets", file, {
    name: body.name,
    kind: body.kind,
    ...(body.customer_type_id ? { customer_type_id: body.customer_type_id } : {}),
  });
export const replaceCoverFile = (id: string, file: File) =>
  upload<CoverSheet>(`/cover-sheets/${id}/file`, file);
export const updateCoverSheet = (id: string, body: CoverSheetInput) =>
  put<CoverSheet>(`/cover-sheets/${id}`, body);
export const deleteCoverSheet = (id: string) => del(`/cover-sheets/${id}`);
/** The placeholder names IDMS fills, such as {{Project Name}}. */
export const listPlaceholders = () => get<string[]>("/cover-sheets/placeholders");
/** With a project, the preview has that project's values filled in. */
export const previewCoverSheet = (id: string, projectId?: string) =>
  get<ViewerConfig>(`/cover-sheets/${id}/preview`, { project_id: projectId });
