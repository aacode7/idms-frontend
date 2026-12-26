// Shapes of the sign-in, user and role API (backend rewrite/schema-v2).
// Sign-in is Microsoft only (SSO); IDMS keeps no passwords.

/** The workflow position a role acts as. Roles have free names ("Senior
 * Editor"); this is what the workflow and the dashboard go by. */
export type UserRole =
  "admin" | "project_manager" | "editor" | "reviewer" | "approver";

/** The workflow position of a role inside one project. Admin is global only. */
export type ProjectRole = Exclude<UserRole, "admin">;

export type PermissionAction = "view" | "create" | "edit" | "delete" | "approve";

export type PermissionModule =
  | "roles_users"
  | "master_data"
  | "templates"
  | "cover_sheets"
  | "projects"
  | "project_team"
  | "document_list"
  | "document_content"
  | "comments"
  | "workflow"
  | "reports"
  | "audit_settings";

export const permissionModules: PermissionModule[] = [
  "roles_users",
  "master_data",
  "templates",
  "cover_sheets",
  "projects",
  "project_team",
  "document_list",
  "document_content",
  "comments",
  "workflow",
  "reports",
  "audit_settings",
];

export const permissionActions: PermissionAction[] = [
  "view",
  "create",
  "edit",
  "delete",
  "approve",
];

/** "own" means only projects the person is a member of. */
export type Permission = { scope: "all" | "own" } & Record<
  PermissionAction,
  boolean
>;
export type PermissionMap = Partial<Record<PermissionModule, Permission>>;

export type ProjectRoleGrant = {
  project_id: string;
  role_id: string;
  role_name: string;
  workflow_role: ProjectRole;
  permissions: PermissionMap;
};

export type CurrentUser = {
  id: string;
  email: string;
  name: string;
  /** The role's name, e.g. "Editor" or a custom "Senior Editor". */
  role: string;
  role_id: string;
  workflow_role: UserRole;
  permissions: PermissionMap;
  project_roles: ProjectRoleGrant[];
  company_id: string | null;
  company_name: string | null;
  location_id: string | null;
  location_name: string | null;
  time_zone: string | null;
  date_format: string | null;
  email_notifications: boolean;
  has_signature: boolean;
  last_login_at: string | null;
};

export type ManagedUser = {
  id: string;
  email: string;
  name: string;
  role_id: string;
  role_name: string;
  workflow_role: UserRole;
  company_id: string | null;
  location_id: string | null;
  is_active: boolean;
  /** True once they have signed in with Microsoft; the email is then fixed. */
  sso_linked: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
};

/** One person, with the projects they are on. */
export type UserDetail = ManagedUser & {
  projects: {
    project_id: string;
    project_name: string;
    role_id: string;
    role_name: string;
  }[];
};

export type UserInput = {
  email: string;
  name: string;
  role_id: string;
  company_id: string | null;
  location_id: string | null;
  is_active: boolean;
};

/** Active people, for pickers. */
export type DirectoryUser = {
  id: string;
  name: string;
  email: string;
  workflow_role: UserRole;
};

export type DirectoryLookup = {
  name: string | null;
  email: string | null;
  account_enabled: boolean | null;
};

export type Role = {
  id: string;
  name: string;
  workflow_role: UserRole;
  /** The five FRS roles: never deleted, deactivated or moved. */
  is_system: boolean;
  is_active: boolean;
  user_count: number;
  permissions: PermissionMap;
  created_at: string;
  updated_at: string;
};

export type RoleInput = {
  name: string;
  workflow_role: UserRole;
  is_active: boolean;
  permissions: PermissionMap;
};

export type ProfileInput = {
  name: string;
  time_zone: string | null;
  date_format: string | null;
  email_notifications: boolean;
};

export const roleLabels: Record<UserRole, string> = {
  admin: "Admin",
  project_manager: "Project Manager",
  editor: "Editor",
  reviewer: "Reviewer",
  approver: "Approver",
};

export const projectRoles: ProjectRole[] = [
  "project_manager",
  "editor",
  "reviewer",
  "approver",
];

export const userRoles: UserRole[] = ["admin", ...projectRoles];

export const moduleLabels: Record<PermissionModule, string> = {
  roles_users: "Roles and users",
  master_data: "Master data",
  templates: "Templates and mappings",
  cover_sheets: "Cover sheets",
  projects: "Projects",
  project_team: "Project team",
  document_list: "Document list",
  document_content: "Document content",
  comments: "Comments",
  workflow: "Workflow",
  reports: "Reports",
  audit_settings: "Audit and settings",
};

/** Which buttons to show. Inside a project a person acts with their project
 * role; an Admin always acts with the Admin role. The server enforces it. */
export function canDo(
  user: CurrentUser,
  module: PermissionModule,
  action: PermissionAction,
  projectId?: string,
): boolean {
  const inProject =
    projectId && user.workflow_role !== "admin"
      ? user.project_roles.find((item) => item.project_id === projectId)
      : undefined;
  const permission = (inProject?.permissions ?? user.permissions)[module];
  if (!permission?.[action]) return false;
  // "own" scope only reaches projects the person belongs to.
  if (projectId && permission.scope === "own" && user.workflow_role !== "admin")
    return Boolean(inProject);
  return true;
}
