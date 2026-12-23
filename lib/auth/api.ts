import type {
  AuthProviders,
  CurrentUser,
  DirectoryUser,
  ManagedUser,
  PasswordTokenInfo,
  ProjectMember,
  ProjectRole,
  UserCreate,
  UserUpdate,
} from "../../types/auth";
import type {
  AuditEventPage,
  ListEntry,
  WorkflowItem,
  WorkflowPage,
  WorkflowTransition,
} from "../../types/workflow";

export const apiUrl = (
  process.env.NEXT_PUBLIC_IDMS_API_URL ?? "/api/v1"
).replace(/\/$/, "");

/** An API failure with the HTTP status and the server's machine-readable code. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null = null,
    readonly data: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Accepts `{detail: "text"}`, `{detail: {code, message}}` and `{code, detail}`. */
async function toApiError(response: Response): Promise<ApiError> {
  const payload = (await response.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const detail = payload?.detail;
  let message = `IDMS API returned ${response.status}`;
  let code: string | null =
    typeof payload?.code === "string" ? payload.code : null;
  let data: Record<string, unknown> = payload ?? {};
  if (typeof detail === "string") {
    message = detail;
  } else if (detail && typeof detail === "object" && !Array.isArray(detail)) {
    const inner = detail as Record<string, unknown>;
    if (typeof inner.message === "string") message = inner.message;
    if (typeof inner.code === "string") code = inner.code;
    data = inner;
  } else if (Array.isArray(detail)) {
    message = "Some fields are not valid. Check them and try again.";
    code = code ?? "validation_error";
  }
  return new ApiError(message, response.status, code, data);
}

async function send<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${apiUrl}${path}`, {
    cache: "no-store",
    credentials: "same-origin",
    ...init,
    headers: {
      Accept: "application/json",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  });
  if (!response.ok) throw await toApiError(response);
  if (response.status === 204 || response.status === 202) {
    // 202 bodies are optional in the contract; ignore them.
    return (await response.json().catch(() => undefined)) as T;
  }
  return (await response.json()) as T;
}

const post = <T>(path: string, body?: unknown) =>
  send<T>(path, {
    method: "POST",
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** True when the value has the shape of a signed-in user. Guards against
 * catch-all responses being mistaken for a session. */
export function isCurrentUser(value: unknown): value is CurrentUser {
  if (!value || typeof value !== "object") return false;
  const user = value as Record<string, unknown>;
  return (
    typeof user.id === "string" &&
    typeof user.email === "string" &&
    typeof user.name === "string" &&
    typeof user.role === "string"
  );
}

export type SessionCheck =
  | { kind: "signed-in"; user: CurrentUser }
  | { kind: "signed-out" }
  /** The server has no sign-in yet (endpoint missing) or could not answer. */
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
            permissions: Array.isArray(user.permissions)
              ? user.permissions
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

export async function getProviders(): Promise<AuthProviders | null> {
  try {
    const value = await send<AuthProviders>("/auth/providers");
    return {
      password: value?.password !== false,
      microsoft: { enabled: Boolean(value?.microsoft?.enabled) },
    };
  } catch {
    return null;
  }
}

export const login = (email: string, password: string) =>
  post<CurrentUser>("/auth/login", { email, password });
export const logout = () => post<void>("/auth/logout");
export const forgotPassword = (email: string) =>
  post<void>("/auth/forgot-password", { email });
export const inspectPasswordToken = (token: string) =>
  post<PasswordTokenInfo>("/auth/password-tokens/inspect", { token });
export const resetPassword = (token: string, password: string) =>
  post<void>("/auth/reset-password", { token, password });
export const changePassword = (
  current_password: string,
  new_password: string,
) => post<void>("/auth/change-password", { current_password, new_password });

/** Full URL that starts Microsoft sign-in in the browser. */
export const microsoftStartUrl = (next: string) =>
  `${apiUrl}/auth/microsoft/start?next=${encodeURIComponent(next)}`;

export const listUsers = () => send<ManagedUser[]>("/users");
export const createUser = (user: UserCreate) =>
  post<ManagedUser>("/users", user);
export const updateUser = (id: string, changes: UserUpdate) =>
  send<ManagedUser>(`/users/${id}`, {
    method: "PATCH",
    body: JSON.stringify(changes),
  });
export const unlockUser = (id: string) =>
  post<ManagedUser>(`/users/${id}/unlock`);
export const sendPasswordReset = (id: string) =>
  post<void>(`/users/${id}/password-reset`);
export const resendInvite = (id: string) => post<void>(`/users/${id}/invite`);
export const searchDirectory = (query: string) =>
  send<DirectoryUser[]>(`/users/directory?q=${encodeURIComponent(query)}`);

export const listMembers = (projectId: string) =>
  send<ProjectMember[]>(`/projects/${projectId}/members`);
export const setMember = (
  projectId: string,
  userId: string,
  role: ProjectRole,
) =>
  send<ProjectMember>(`/projects/${projectId}/members/${userId}`, {
    method: "PUT",
    body: JSON.stringify({ role }),
  });
export const removeMember = (projectId: string, userId: string) =>
  send<void>(`/projects/${projectId}/members/${userId}`, { method: "DELETE" });

/** Only same-site paths are allowed after sign-in, never another origin. */
export function safeNextPath(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return "/dashboard";
  }
  if (value.includes("\\") || /[\u0000-\u001f]/.test(value)) {
    return "/dashboard";
  }
  const path = value.split(/[?#]/)[0];
  const authPages = ["/login", "/forgot-password", "/reset-password"];
  if (authPages.some((page) => path === page || path.startsWith(`${page}/`))) {
    return "/dashboard";
  }
  return value;
}

export function initials(name: string, email: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return email.slice(0, 2).toUpperCase();
}

/* Location master list (FRS 3.3). There is no delete: an entry is renamed or
   deactivated, and people who have it keep it. */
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

/* Workflow and audit reads for the dashboard (FRS 4.1). The server already
   limits every list to the projects the caller can see. */
const QUEUE_PAGE = 500;

/** Every document in the workflow that the caller can see, all pages. */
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
