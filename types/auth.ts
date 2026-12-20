// Shapes of the authentication API. The contract is in docs/AUTH_API.md.

/** The five built-in roles. Admin is only ever a main (global) role. */
export type BuiltInRole =
  "admin" | "project_manager" | "editor" | "reviewer" | "approver";
/** The workflow roles a custom role can be based on (FRS 3.3). */
export type WorkflowRole = Exclude<BuiltInRole, "admin">;

/** A user's main role: a built-in role or a custom role's key (GET /roles). */
export type UserRole = string;

/** The role a member holds inside one project (any role but Admin). One person
 * can hold a different role in each project. */
export type ProjectRole = string;

export type CurrentUser = {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  /** Global permissions computed by the server, e.g. "users.manage". */
  permissions: string[];
  session_expires_at?: string | null;
  /** FRS 3.2: notification emails on or off (Account page). Older servers omit it. */
  email_notifications?: boolean;
  /** Profile (FRS 3.2). Null or missing: the browser's time zone, DD-MM-YYYY. */
  time_zone?: string | null;
  date_format?: DateFormat | null;
  /** Set when the person has saved a signature image. */
  signature_updated_at?: string | null;
  /** FRS 3.3, set by the Admin. */
  company_name?: string | null;
  location_name?: string | null;
};

export type DateFormat = "DD-MM-YYYY" | "MM/DD/YYYY" | "YYYY-MM-DD" | "DD MMM YYYY";

export type UserStatus = "active" | "invited" | "locked" | "inactive";

export type ManagedUser = {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  status: UserStatus;
  last_login_at: string | null;
  created_at: string;
  company_id?: string | null;
  location_id?: string | null;
};

export type UserCreate = {
  name: string;
  email: string;
  role: UserRole;
  company_id?: string | null;
  location_id?: string | null;
};
export type UserUpdate = Partial<{
  name: string;
  role: UserRole;
  is_active: boolean;
  /** null clears it. */
  company_id: string | null;
  location_id: string | null;
}>;

/** A role and its permissions (FRS 3.3, GET /roles). */
export type RoleDefinition = {
  key: string;
  name: string;
  base_role: BuiltInRole;
  built_in: boolean;
  is_active: boolean;
  /** A built-in role whose permissions differ from the defaults. */
  customized: boolean;
  /** Switched-on editable permissions. */
  permissions: string[];
  /** Permissions that come with the role and cannot be switched. */
  locked: string[];
  /** Whether the Admin can change this role (not Admin). */
  editable: boolean;
  user_count: number;
  member_count: number;
};

export type RoleCreate = { name: string; base_role: WorkflowRole; permissions?: string[] };
export type RoleUpdate = Partial<{
  name: string;
  is_active: boolean;
  permissions: string[];
  /** Built-in roles: back to the default permissions. */
  reset: boolean;
}>;

/** A company or location from the Admin's lists (FRS 3.3). */
/** API path of an Admin list (FRS 3.3 master data). */
export type ListKind = "companies" | "locations" | "customer-types" | "revision-patterns" | "scopes";
export type ListEntry = { id: string; name: string; is_active: boolean; user_count: number };

/** One project and the person's role in it (null: not a member). */
export type UserProject = { project_id: string; project_name: string; role: ProjectRole | null };

export type DirectoryUser = { id: string; name: string; email: string };

export type ProjectMember = {
  user: DirectoryUser;
  role: ProjectRole;
  /** The workflow role the project role is based on (custom roles). */
  base_role?: WorkflowRole | null;
  added_at: string;
};

export type AuthProviders = {
  password: boolean;
  microsoft: { enabled: boolean };
};

export type PasswordTokenInfo = {
  purpose: "reset" | "invite";
  email: string;
  name: string;
};

/** Names of the built-in roles; custom role names come from GET /roles (lib/roles.ts). */
export const roleLabels: Record<string, string> = {
  admin: "Admin",
  project_manager: "Project Manager",
  editor: "Editor",
  reviewer: "Reviewer",
  approver: "Approver",
};

export const projectRoles: WorkflowRole[] = [
  "project_manager",
  "editor",
  "reviewer",
  "approver",
];

export const userRoles: BuiltInRole[] = ["admin", ...projectRoles];

/** Password rule shown to users. The server is the authority. */
export const minPasswordLength = 12;
