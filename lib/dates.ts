/**
 * Dates and times in the signed-in person's time zone and date format (FRS 3.2 Profile).
 * The session sets the preferences once /auth/me has loaded; until then, and without
 * sign-in, the browser's time zone and DD-MM-YYYY are used. Times are 24-hour.
 */
import type { DateFormat } from "../types/auth";

export const DATE_FORMATS: { value: DateFormat; example: string }[] = [
  { value: "DD-MM-YYYY", example: "20-12-2026" },
  { value: "MM/DD/YYYY", example: "12/20/2026" },
  { value: "YYYY-MM-DD", example: "2026-12-20" },
  { value: "DD MMM YYYY", example: "20 Dec 2026" },
];

const DEFAULT_FORMAT: DateFormat = "DD-MM-YYYY";

let preferences: { timeZone?: string; format: DateFormat } = { format: DEFAULT_FORMAT };
const formatters = new Map<string, Intl.DateTimeFormat>();

function usableZone(zone: string | null | undefined): string | undefined {
  if (!zone) return undefined;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: zone });
    return zone;
  } catch {
    return undefined; // unknown to this browser: use its own time zone
  }
}

export function setDatePreferences(user: { time_zone?: string | null; date_format?: DateFormat | null } | null) {
  preferences = {
    timeZone: usableZone(user?.time_zone),
    format: user?.date_format ?? DEFAULT_FORMAT,
  };
}

/** The time zone used for display: the profile's, else the browser's. */
export const displayTimeZone = () =>
  currentZoneName(preferences.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);

function parts(value: Date) {
  const key = preferences.timeZone ?? "";
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone: preferences.timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(key, formatter);
  }
  const found: Record<string, string> = {};
  for (const part of formatter.formatToParts(value)) found[part.type] = part.value;
  return found;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function toDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Format a date in a given format and time zone (also used for the Account page preview). */
export function formatDateIn(date: Date, format: DateFormat): string {
  const p = parts(date);
  switch (format) {
    case "MM/DD/YYYY":
      return `${p.month}/${p.day}/${p.year}`;
    case "YYYY-MM-DD":
      return `${p.year}-${p.month}-${p.day}`;
    case "DD MMM YYYY":
      return `${p.day} ${MONTHS[Number(p.month) - 1]} ${p.year}`;
    default:
      return `${p.day}-${p.month}-${p.year}`;
  }
}

/** "20-12-2026", or `empty` when there is no date. */
export function formatDate(value: string | number | Date | null | undefined, empty = "—"): string {
  const date = toDate(value);
  return date ? formatDateIn(date, preferences.format) : empty;
}

/** "20-12-2026 14:05", or `empty` when there is no date. */
export function formatDateTime(value: string | number | Date | null | undefined, empty = "—"): string {
  const date = toDate(value);
  if (!date) return empty;
  const p = parts(date);
  return `${formatDateIn(date, preferences.format)} ${p.hour}:${p.minute}`;
}

// Browsers still list some zones by their old names; show and save the current ones.
const RENAMED: Record<string, string> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Asia/Rangoon": "Asia/Yangon",
  "Europe/Kiev": "Europe/Kyiv",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "America/Godthab": "America/Nuuk",
  "Pacific/Truk": "Pacific/Chuuk",
  "Pacific/Ponape": "Pacific/Pohnpei",
};

export const currentZoneName = (zone: string) => RENAMED[zone] ?? zone;

/** Time zones this browser knows, by their current names, for the Account page. */
export function timeZones(): string[] {
  const supported = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
  const zones = (supported ? supported("timeZone") : []).map(currentZoneName);
  const unique = Array.from(new Set(zones)).sort();
  return unique.includes("UTC") ? unique : ["UTC", ...unique];
}
