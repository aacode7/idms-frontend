// Master data (FRS 3.3): locations, scopes, customer types, companies
// ("Yokogawa Affiliate") and revision patterns. Each list has the same calls:
// list, create, update, delete, Excel export and Excel import.

import {
  del,
  fileUrl,
  get,
  post,
  put,
  upload,
  type ImportResult,
} from "./client";

export type SimpleEntry = {
  id: string;
  name: string;
  /** Scopes and customer types only. */
  description?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};
export type SimpleInput = {
  name: string;
  description?: string | null;
  is_active: boolean;
};

export type Company = {
  id: string;
  code: string;
  affiliate: string;
  location_id: string | null;
  address: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};
export type CompanyInput = Omit<Company, "id" | "created_at" | "updated_at">;

export type RevisionLabel = {
  /** Starts at 1. */
  position: number;
  label: string;
  description: string;
};

export type RevisionPattern = {
  id: string;
  name: string;
  is_active: boolean;
  /** In order; the first is used for a new document, each revision takes the next. */
  labels: RevisionLabel[];
  created_at: string;
  updated_at: string;
};
/** Creating takes the labels; updating takes only the name and status. */
export type RevisionPatternInput = {
  name: string;
  is_active: boolean;
  labels?: { label: string; description: string }[];
};

export type MasterKind =
  | "locations"
  | "scopes"
  | "customer-types"
  | "companies"
  | "revision-patterns";

type Shapes = {
  locations: [SimpleEntry, SimpleInput];
  scopes: [SimpleEntry, SimpleInput];
  "customer-types": [SimpleEntry, SimpleInput];
  companies: [Company, CompanyInput];
  "revision-patterns": [RevisionPattern, RevisionPatternInput];
};

/** One master list, as the IDMS 1.x screens showed it (FRS 3.3). */
export const masterKinds: Record<
  MasterKind,
  { title: string; singular: string; placeholder: string }
> = {
  locations: { title: "Location", singular: "Location", placeholder: "e.g. Abu Dhabi" },
  scopes: { title: "Scope", singular: "Scope", placeholder: "e.g. DCS" },
  "customer-types": {
    title: "Customer Type",
    singular: "Customer Type",
    placeholder: "e.g. EPC",
  },
  companies: {
    title: "Yokogawa Affiliate",
    singular: "Company",
    placeholder: "e.g. Yokogawa India",
  },
  "revision-patterns": {
    title: "Revision Pattern",
    singular: "Revision Pattern",
    placeholder: "e.g. Letters then numbers",
  },
};

const base = (kind: MasterKind) => `/master-data/${kind}`;

export const listMaster = <K extends MasterKind>(kind: K, active?: boolean) =>
  get<Shapes[K][0][]>(base(kind), { active });
export const createMaster = <K extends MasterKind>(
  kind: K,
  body: Shapes[K][1],
) => post<Shapes[K][0]>(base(kind), body);
export const updateMaster = <K extends MasterKind>(
  kind: K,
  id: string,
  body: Shapes[K][1],
) => put<Shapes[K][0]>(`${base(kind)}/${id}`, body);
/** 409 when the value is still in use: offer "Deactivate" then. */
export const deleteMaster = (kind: MasterKind, id: string) =>
  del(`${base(kind)}/${id}`);
export const exportMasterUrl = (kind: MasterKind) =>
  fileUrl(`${base(kind)}/export`);
export const importMaster = (kind: MasterKind, file: File) =>
  upload<ImportResult>(`${base(kind)}/import`, file);

export const listLocations = (active?: boolean) =>
  listMaster("locations", active);
export const listScopes = (active?: boolean) => listMaster("scopes", active);
export const listCustomerTypes = (active?: boolean) =>
  listMaster("customer-types", active);
export const listCompanies = (active?: boolean) =>
  listMaster("companies", active);
export const listRevisionPatterns = (active?: boolean) =>
  listMaster("revision-patterns", active);

/** Labels can only be edited in place or added at the end. Edits apply to
 * every document revision that uses the label. */
export const editPatternLabel = (
  patternId: string,
  position: number,
  body: { label: string; description: string },
) =>
  put<RevisionPattern>(`${base("revision-patterns")}/${patternId}/labels/${position}`, body);
export const addPatternLabel = (patternId: string, body: { label: string; description: string }) =>
  post<RevisionPattern>(`${base("revision-patterns")}/${patternId}/labels`, body);
