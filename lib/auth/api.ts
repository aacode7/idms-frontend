// Sign-in, the signed-in person, users and roles (backend rewrite/schema-v2).
// Sign-in is Microsoft only: the browser goes to /auth/login, Microsoft sends
// it back to /auth/callback, and the API sets the session cookie.

import { apiUrl, del, get, post, put, send, upload } from "../api/client";
import type {
  CurrentUser,
  DirectoryLookup,
  DirectoryUser,
  ManagedUser,
  PermissionMap,
  ProfileInput,
  Role,
  RoleInput,
  UserInput,
} from "../../types/auth";
import type {
  AuditEventPage,
  ListEntry,
  WorkflowItem,
  WorkflowPage,
  WorkflowTransition,
} from "../../types/workflow";

export { ApiError, apiUrl } from "../api/client";

/** True when the value has the shape of a signed-in user. Guards against
 * catch-all responses being mistaken for a session. */
export function isCurrentUser(value: unknown): value is CurrentUser {
  if (!value || typeof value !== "object") return false;
  const user = value as Record<string, unknown>;
  return (
    typeof user.id === "string" &&
    typeof user.email === "string" &&
    typeof user.name === "string" &&
    typeof user.workflow_role === "string"
  );
}

export type SessionCheck =
  | { kind: "signed-in"; user: CurrentUser }
  | { kind: "signed-out" }
  /** The server could not answer (down, or not reachable in time). */
  | { kind: "unavailable" };

/** A server that does not answer in time is treated as unavailable, so a
 * hung API never leaves the app stuck on the loading screen. */
const sessionCheckTimeoutMs = 8000;

export async function checkSession(): Promise<SessionCheck> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), sessionCheckTimeoutMs);
  try {
    const response = await fetch(`${apiUrl}/auth/me`, {
      cache: "no-store",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (response.status === 401) return { kind: "signed-out" };
    if (response.ok) {
      const user = (await response.json().catch(() => null)) as unknown;
      if (isCurrentUser(user)) {
        return {
          kind: "signed-in",
          user: {
            ...user,
            permissions:
              user.permissions && typeof user.permissions === "object"
                ? (user.permissions as PermissionMap)
                : {},
            project_roles: Array.isArray(user.project_roles)
              ? user.project_roles
              : [],
          },
        };
      }
    }
  } catch {
    // Network failure or timeout: treated as unavailable below.
  } finally {
    clearTimeout(timer);
  }
  return { kind: "unavailable" };
}

/** A full-page link that starts Microsoft sign-in. Not a fetch: the answer is
 * a redirect to Microsoft. */
export const signInUrl = (next: string) =>
  `${apiUrl}/auth/login?next=${encodeURIComponent(safeNextPath(next))}`;

/** Signs out of IDMS only, not out of Microsoft. */
export const logout = () => post<void>("/auth/logout");

/* ---------- The signed-in person ---------- */

export const updateProfile = (profile: ProfileInput) =>
  put<CurrentUser>("/me", profile);
export const getSignature = () => get<{ url: string }>("/me/signature");
export const uploadSignature = (file: File) =>
  upload<{ url: string }>("/me/signature", file);
export const removeSignature = () => del("/me/signature");

/* ---------- Users (Admin) ---------- */

export const listUsers = (
  query: { active?: boolean; role_id?: string; q?: string } = {},
) => get<ManagedUser[]>("/users", query);
export const createUser = (user: UserInput) =>
  post<ManagedUser>("/users", user);
export const updateUser = (id: string, user: UserInput) =>
  put<ManagedUser>(`/users/${id}`, user);
/** Name and email from Microsoft. 404 when the lookup is switched off. */
export const lookupUser = (email: string) =>
  get<DirectoryLookup>("/users/lookup", { email });
/** Every active person, for pickers. */
export const listDirectory = () => get<DirectoryUser[]>("/users/directory");

/* ---------- Roles (Admin) ---------- */

export const listRoles = () =>
  get<{ modules: string[]; roles: Role[] }>("/roles");
export const createRole = (role: RoleInput) => post<Role>("/roles", role);
export const updateRole = (id: string, role: RoleInput) =>
  put<Role>(`/roles/${id}`, role);
export const deleteRole = (id: string) => del(`/roles/${id}`);

/* ---------- Helpers ---------- */

/** Only same-site paths are allowed after sign-in, never another origin. */
export function safeNextPath(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return "/dashboard";
  }
  if (value.includes("\\") || /[\u0000-\u001f]/.test(value)) {
    return "/dashboard";
  }
  const path = value.split(/[?#]/)[0];
  if (path === "/login" || path.startsWith("/login/")) return "/dashboard";
  return value;
}

export function initials(name: string, email: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return email.slice(0, 2).toUpperCase();
}

/* ---------- Kept until their parts move to the v2 API ---------- */

export const listLocations = () => send<ListEntry[]>("/locations");
export const createLocation = (name: string) =>
  post<ListEntry>("/locations", { name });
export const updateLocation = (
  id: string,
  changes: { name?: string; is_active?: boolean },
) =>
  send<ListEntry>(`/locations/${id}`, {
    method: "PATCH",
    body: JSON.stringify(changes),
  });

const QUEUE_PAGE = 500;

export async function listWorkflowQueue(): Promise<WorkflowItem[]> {
  const items: WorkflowItem[] = [];
  for (let offset = 0; ; offset += QUEUE_PAGE) {
    const page = await send<WorkflowPage>(
      `/workflow/queue?sort=updated&limit=${QUEUE_PAGE}&offset=${offset}`,
    );
    items.push(...page.items);
    if (page.items.length < QUEUE_PAGE || items.length >= page.total) break;
  }
  return items;
}
export const getWorkflowHistory = (documentId: string) =>
  send<WorkflowTransition[]>(`/documents/${documentId}/workflow/history`);
export const listAuditEvents = (limit = 20) =>
  send<AuditEventPage>(`/audit?limit=${limit}`);
