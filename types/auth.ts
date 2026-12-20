// Shapes of the authentication API. The contract is in docs/AUTH_API.md.

/** A user's global role. Admin is only ever global. */
export type UserRole =
  "admin" | "project_manager" | "editor" | "reviewer" | "approver";

/** The role a member holds inside one project. One person can hold a
 * different role in each project. */
export type ProjectRole = Exclude<UserRole, "admin">;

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
};

export type UserCreate = { name: string; email: string; role: UserRole };
export type UserUpdate = Partial<{
  name: string;
  role: UserRole;
  is_active: boolean;
}>;

export type DirectoryUser = { id: string; name: string; email: string };

export type ProjectMember = {
  user: DirectoryUser;
  role: ProjectRole;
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

/** Password rule shown to users. The server is the authority. */
export const minPasswordLength = 12;
