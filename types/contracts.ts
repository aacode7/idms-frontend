export type ProjectStatus = "active" | "on_hold" | "completed";
export const projectStatusLabels: Record<ProjectStatus, string> = {
  active: "Active",
  on_hold: "On Hold",
  completed: "Completed",
};
export type CoverSheet = "generic" | "skip";

/** FRS 3.5 project details and options (editable fields). */
export type ProjectDetails = {
  description: string | null;
  project_number: string | null;
  customer_name: string | null;
  customer_type_id: string | null;
  revision_pattern_id: string | null;
  end_user_name: string | null;
  end_user_location: string | null;
  affiliate_name: string | null;
  affiliate_location: string | null;
  po_number: string | null;
  remarks: string | null;
  cover_sheet: CoverSheet;
  section_replacement: boolean;
  placeholder_replacement: boolean;
};

export type Project = Partial<ProjectDetails> & {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
  document_count: number;
  member_count?: number;
  customer_type_name?: string | null;
  revision_pattern_name?: string | null;
  status?: ProjectStatus;
  archived_at?: string | null;
  /** Why nothing can change now (On Hold, Completed, archived), or null. */
  read_only_reason?: string | null;
  default_reviewer_id?: string | null;
  default_approver_id?: string | null;
  /** With sign-in: the caller's role in this project (null for an Admin who
   * is not a member) and what the server lets them do here. */
  my_role?: import("./auth").ProjectRole | null;
  permissions?: string[];
};

/** Without sign-in on the server there are no permissions: show everything
 * and let the server decide. */
export const projectCan = (
  project: Pick<Project, "permissions"> | null | undefined,
  permission: string,
) => !project?.permissions || project.permissions.includes(permission);

export type ProjectCreate = Pick<Project, "name"> & Partial<ProjectDetails>;
export type ProjectUpdate = Partial<ProjectDetails> & { name?: string };

export type ProjectStatusChange = {
  id: string;
  from_status: ProjectStatus;
  to_status: ProjectStatus;
  reason: string;
  actor_name: string;
  occurred_at: string;
};

export type ScopeDefault = {
  scope_id: string;
  scope_name?: string | null;
  reviewer_id: string | null;
  approver_id: string | null;
};

/** Default Reviewer and Approver: project-wide and per scope (FRS 3.5). */
export type ProjectDefaults = {
  reviewer_id: string | null;
  approver_id: string | null;
  scopes: ScopeDefault[];
};

/** A document's override of the project's options; null follows the project. */
export type DocumentOptions = {
  section_replacement: boolean | null;
  placeholder_replacement: boolean | null;
  effective_section_replacement: boolean;
  effective_placeholder_replacement: boolean;
};

export type Document = {
  id: string;
  project_id: string;
  filename: string;
  size_bytes: number;
  role: "master_candidate" | "master" | "source" | "generated";
  status:
    | "upload_pending"
    | "upload_failed"
    | "upload_expired"
    | "uploaded"
    | "completed";
  analysis_status:
    "not_started" | "queued" | "running" | "completed" | "failed";
  extraction_status?:
    | "not_started"
    | "queued"
    | "running"
    | "retry_wait"
    | "completed"
    | "failed";
  extraction_stage?: string | null;
  extraction_error_code?: string | null;
  extraction_validated_records?: number | null;
  extraction_total_records?: number | null;
  /** Heading labels are published; merging and editing need no further parse. */
  outline_ready?: boolean;
  version_id: string;
  created_at: string;
  /** Document numbers (FRS 3.2), found by global search. Older servers omit them. */
  yokogawa_number?: string | null;
  purchaser_number?: string | null;
};

export type UploadIntent = {
  document_id: string;
  version_id: string;
  object_key: string;
  upload_url: string;
  expires_in_seconds: number;
  upload_required?: boolean;
};

export type OutlineNode = {
  automatic_label?: string | null;
  label_status?: string;
  display_title?: string | null;
  node_key: string;
  title: string;
  level: number;
  parent_node_key: string | null;
  block_index: number;
  end_block_index: number;
};
export type Job = {
  id: string;
  kind: string;
  status: string;
  stage: string;
  error_code: string | null;
  download_url: string | null;
};
export type Diagnostic = {
  code: string;
  severity: "info" | "warning" | "error";
  message: string;
  operation_index: number | null;
  resolution_key: string | null;
  resolution_label: string | null;
  resolution_default: boolean | null;
  resolution_required: boolean;
  source_value: string | null;
  master_value: string | null;
  merge_effect: string | null;
};
export type MergePreview = { warnings: string[]; diagnostics: Diagnostic[] };
export type SourceSectionChoice = {
  node_key: string;
  content: "section" | "heading";
};

export type MergeResult = {
  generated_version_id: string;
  generated_document_id: string;
  generated_version_number?: number;
  insertions?: {
    source_version_id: string;
    source_node_key: string;
    source_title?: string | null;
    source_filename?: string | null;
    source_version_number?: number | null;
    destination_node_key?: string | null;
    destination_title?: string | null;
    destination_parent_title?: string | null;
    position: "before" | "after";
    heading_mode: "same" | "chapter" | "parent";
    included_sections?:
      | (SourceSectionChoice & {
          title?: string | null;
          level?: number | null;
          parent_node_key?: string | null;
        })[]
      | null;
    excluded_sections?: string[];
  }[];
  source_node_keys: string[];
  editor_anchor_ids: string[];
  preservation_status?: string;
  toc_refresh_status?: string;
};

export type DocumentVersion = {
  id: string;
  version_number: number;
  created_at: string;
  created_by: string;
  description: string | null;
  parent_version_id: string | null;
  is_latest: boolean;
  download_url: string;
  comparison: VersionComparison | null;
};

export type VersionComparison = {
  base_version_id: string | null;
  target_version_id: string;
  base_version_number: number | null;
  target_version_number: number;
  changed: boolean;
  diff: string[];
  revision_history?: {
    status: "embedded" | "not_present";
    created_at: string;
    created_by: string;
    details: string[];
    context: { operation: string };
  };
};

/** Cover sheets (FRS 3.4). */
export type CoverSheetFile = {
  id: string;
  project_id: string | null;
  filename: string;
  size_bytes: number;
  fields: string[];
  /** Fields that are not filled (they stay as typed). */
  unknown_fields: string[];
  uploaded_by_name: string;
  created_at: string;
};
export type CoverSheetsOverview = {
  generic: CoverSheetFile | null;
  projects: { project_id: string; project_name: string; sheet: CoverSheetFile }[];
  supported_fields: { name: string; source: "project" | "document" | "workflow" | "export"; aliases?: string[] }[];
};
export type ProjectCoverSheet = {
  option: CoverSheet;
  /** Which sheet a "with cover sheet" export uses. */
  applies: "skip" | "project" | "generic" | "none";
  own: CoverSheetFile | null;
  generic: CoverSheetFile | null;
};
