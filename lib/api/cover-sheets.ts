// Cover sheets (FRS 3.4). A project uses the generic one, its own, or none.

import { get } from "./client";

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
