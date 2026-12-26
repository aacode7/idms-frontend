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

export type MasterRow = SimpleEntry | Company | RevisionPattern;

const status = { name: "Status", help: "Active or Inactive. Empty means no change; new entries start active." };

/** One master list (FRS 3.3), with the field names of the requirement tables. */
export const masterKinds: Record<
  MasterKind,
  {
    title: string;
    placeholder: string;
    lead: string;
    /** The columns of its Excel file. */
    columns: { name: string; help: string; required?: boolean }[];
  }
> = {
  locations: {
    title: "Location",
    placeholder: "e.g. Abu Dhabi",
    lead: "The places you can choose for Yokogawa affiliates, users and end users.",
    columns: [{ name: "Location", help: "The name of the place", required: true }, status],
  },
  scopes: {
    title: "Scope",
    placeholder: "e.g. DCS",
    lead: "The scopes of work, such as DCS. Documents, document mappings and default Reviewers use them.",
    columns: [
      { name: "Scope", help: "The name of the scope", required: true },
      { name: "Scope Description", help: "What it covers" },
      status,
    ],
  },
  "customer-types": {
    title: "Customer Type",
    placeholder: "e.g. EPC",
    lead: "The kinds of customer, such as EPC. Projects, document mappings and cover sheets use them.",
    columns: [
      { name: "Customer Type", help: "The name of the type", required: true },
      { name: "Customer Type Description", help: "Who belongs to it" },
      status,
    ],
  },
  companies: {
    title: "Yokogawa Affiliate",
    placeholder: "e.g. Yokogawa India Limited",
    lead: "The Yokogawa companies that run projects. A project fills in the location from here.",
    columns: [
      { name: "Company Code", help: "Its own code, used once", required: true },
      { name: "Yokogawa Affiliate", help: "The company's name", required: true },
      { name: "Location", help: "Must already be in the Location list" },
      { name: "Company Address", help: "The full address" },
      status,
    ],
  },
  "revision-patterns": {
    title: "Revision Pattern",
    placeholder: "e.g. Letters then numbers",
    lead: "How revisions are numbered, such as A, B, C or 0, 1, 2. Every project uses one pattern.",
    columns: [
      { name: "Pattern Name", help: "Repeat it on every row of the pattern", required: true },
      { name: "Revision Name", help: "One revision per row, such as A", required: true },
      { name: "Revision Order", help: "1, 2, 3 … Without it, the order of the rows counts" },
      { name: "Revision Description", help: "Such as Issued for Review", required: true },
      status,
    ],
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
