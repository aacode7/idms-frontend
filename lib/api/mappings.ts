// Document mappings (FRS 3.4): the outline of a document, built from
// template sections and new, empty ones, for a customer type and scopes.

import { del, get, post, put } from "./client";

export type MappingItemInput = {
  title: string;
  /** Starts at 1 and can only go one deeper than the item above. */
  level: number;
  source_section_id?: string | null;
};

export type SourceLabel = {
  source_section_id: string;
  source_title: string;
  source_number: string | null;
  source_level: number;
  template_version_id: string;
  template: string;
  template_source: string;
  version_label: string;
};

export type MappingItem = {
  id: string;
  parent_item_id: string | null;
  position: number;
  level: number;
  title: string;
  source_section_id: string | null;
} & Partial<Omit<SourceLabel, "source_section_id">>;

export type Mapping = {
  id: string;
  document_name: string;
  customer_type_id: string;
  customer_type: string;
  scopes: { id: string; name: string }[];
  cloned_from_id: string | null;
  is_active: boolean;
  item_count: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  documents_using: number;
};

export type MappingDetail = Mapping & { items: MappingItem[] };

export type MappingCheck = {
  duplicates: (SourceLabel & { times: number })[];
  /** The same heading twice in one chapter, from different templates. */
  same_headings: { title: string; times: number }[];
  unmapped: SourceLabel[];
  missing_mandatory: SourceLabel[];
  new_sections: string[];
  unknown_sections: string[];
};

export type MappingInput = {
  document_name: string;
  customer_type_id: string;
  scope_ids: string[];
  is_active: boolean;
  items: MappingItemInput[];
};

export type MappingFilters = {
  customer_type_id?: string;
  scope_id?: string;
  active?: boolean;
  q?: string;
};

export const listMappings = (filters: MappingFilters = {}) =>
  get<Mapping[]>("/mappings", {
    customer_type_id: filters.customer_type_id,
    scope_id: filters.scope_id,
    active: filters.active === undefined ? undefined : String(filters.active),
    q: filters.q?.trim() || undefined,
  });
export const getMapping = (id: string) => get<MappingDetail>(`/mappings/${id}`);
/** Saving is allowed with warnings; the answer includes the check. */
export const createMapping = (body: MappingInput) =>
  post<MappingDetail & { check: MappingCheck }>("/mappings", body);
export const updateMapping = (id: string, body: MappingInput) =>
  put<MappingDetail & { check: MappingCheck }>(`/mappings/${id}`, body);
export const deleteMapping = (id: string) => del(`/mappings/${id}`);
export const checkItems = (items: MappingItemInput[]) =>
  post<MappingCheck>("/mappings/check", items);
export const cloneMapping = (
  id: string,
  body: { document_name: string; customer_type_id?: string | null },
) => post<MappingDetail>(`/mappings/${id}/clone`, body);

export const checkCount = (check: MappingCheck | null) =>
  check
    ? check.duplicates.length +
      (check.same_headings?.length ?? 0) +
      check.missing_mandatory.length +
      check.unknown_sections.length
    : 0;
