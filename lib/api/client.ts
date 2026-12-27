// One client for every IDMS API call. The browser talks to the API on the
// same origin through the Next.js proxy, and the session travels in a cookie.

export const apiUrl = (
  process.env.NEXT_PUBLIC_IDMS_API_URL ?? "/api/v1"
).replace(/\/$/, "");

/** An API failure. `message` is the server's sentence for the user. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly data: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const fieldNames: Record<string, string> = {
  body: "text",
  query: "text to find",
  replacement: "new text",
  po_number: "PO number",
  yokogawa_number: "Yokogawa document number",
};

/** One field error of the API as a sentence a person can act on. */
function fieldMessage(
  error: { type?: string; msg?: string; loc?: unknown[]; ctx?: { max_length?: number } } | undefined,
): string {
  const key = Array.isArray(error?.loc) ? error.loc.filter((part) => typeof part === "string").at(-1) : null;
  const field = key ? (fieldNames[String(key)] ?? String(key).replace(/_id$/, "").replaceAll("_", " ")) : null;
  const limit = error?.ctx?.max_length;
  if (field && /_ids$|^labels$/.test(String(key)) && /too_short$/.test(error?.type ?? "")) return "Choose at least one.";
  if (field && /^(string_too_short|too_short|missing)$/.test(error?.type ?? "")) return `Enter the ${field}.`;
  if (field && limit && /too_long$/.test(error?.type ?? ""))
    return `The ${field} is too long. Use at most ${limit.toLocaleString("en")} characters.`;
  return error?.msg ? `${field ? `${field}: ` : ""}${error.msg}` : "Some fields are not valid. Check them and try again.";
}

/** `{detail: "sentence"}`, or FastAPI's `{detail: [...]}` for field errors. */
export async function toApiError(response: Response): Promise<ApiError> {
  const payload = (await response.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const detail = payload?.detail;
  let message = `IDMS API returned ${response.status}`;
  if (typeof detail === "string") {
    message = detail;
  } else if (Array.isArray(detail)) {
    message = fieldMessage(detail[0]);
  } else if (response.status === 403) {
    message = "You don't have permission to do that.";
  } else if (response.status >= 500) {
    message = "IDMS is temporarily unavailable. Try again in a moment.";
  }
  return new ApiError(message, response.status, payload ?? {});
}

export type Query = Record<
  string,
  string | number | boolean | null | undefined
>;

/** `?a=1&b=x`, leaving out empty values. */
export function queryString(query: Query = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

export async function send<T>(path: string, init: RequestInit = {}): Promise<T> {
  const isForm = init.body instanceof FormData;
  const response = await fetch(`${apiUrl}${path}`, {
    cache: "no-store",
    credentials: "same-origin",
    ...init,
    headers: {
      Accept: "application/json",
      ...(init.body && !isForm ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  });
  if (!response.ok) throw await toApiError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json().catch(() => undefined)) as T;
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});

export const get = <T>(path: string, query?: Query) =>
  send<T>(`${path}${queryString(query)}`);
export const post = <T>(path: string, body?: unknown) =>
  send<T>(path, json("POST", body));
export const put = <T>(path: string, body?: unknown) =>
  send<T>(path, json("PUT", body));
export const del = (path: string) => send<void>(path, { method: "DELETE" });

/** Multipart upload; `fields` go next to the file. */
export function upload<T>(
  path: string,
  file: File,
  fields: Record<string, string | null | undefined> = {},
): Promise<T> {
  const form = new FormData();
  form.set("file", file);
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null && value !== "")
      form.set(key, value);
  }
  return send<T>(path, { method: "POST", body: form });
}

/** A same-origin link for downloads the API streams itself (Excel exports). */
export const fileUrl = (path: string, query?: Query) =>
  `${apiUrl}${path}${queryString(query)}`;

/** The result of an Excel import. */
export type ImportResult = {
  created: number;
  updated?: number;
  /** Rows that were already the same (master data). */
  unchanged?: number;
  errors: { row: number; error: string }[];
};

/** A message the user can act on, with a fallback for server failures. */
export function errorText(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return "You don't have permission to do that.";
    if (error.status === 503) return `${fallback} ${error.message}`; // the server says what is not available
    if (error.status >= 500) return fallback;
    return error.message;
  }
  return fallback;
}
