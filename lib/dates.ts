// Dates as the signed-in person wants them (FRS 3.2 Profile): their time zone and date format.
// AuthProvider sets both; they are kept in the browser so that a page that opens later has them at once.

type Preferences = { time_zone: string | null; date_format: string | null };

const storageKey = "idms-dates";
export const dateFormats = ["DD/MM/YYYY", "DD-MM-YYYY", "MM/DD/YYYY", "YYYY-MM-DD", "DD MMM YYYY"];
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

let preferences: Preferences | null = null;

function current(): Preferences {
  if (preferences) return preferences;
  preferences = { time_zone: null, date_format: null };
  try {
    const stored = JSON.parse(window.localStorage.getItem(storageKey) ?? "null") as Preferences | null;
    if (stored) preferences = checked(stored);
  } catch {
    // No storage: the browser's own zone and format are used until the session answers.
  }
  return preferences;
}

/** A zone this browser does not know would make every date fail. */
function checked({ time_zone, date_format }: Preferences): Preferences {
  try {
    if (time_zone) new Intl.DateTimeFormat("en", { timeZone: time_zone });
    return { time_zone, date_format };
  } catch {
    return { time_zone: null, date_format };
  }
}

export function setDatePreferences({ time_zone, date_format }: Preferences) {
  preferences = checked({ time_zone, date_format });
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(preferences));
  } catch {
    // Private mode: they hold for this page only.
  }
}

/** The zone the server uses for "today", for days in filters and for times in files. */
export const readerZone = () => current().time_zone ?? browserZone();

type Day = [year: number, month: number, day: number];

/** The calendar day of a moment, in the reader's zone. */
export function dayOf(value: string | Date): Day {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: readerZone(), year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(value));
  const part = (type: string) => Number(parts.find((item) => item.type === type)!.value);
  return [part("year"), part("month"), part("day")];
}

const two = (value: number) => String(value).padStart(2, "0");

export function formatDay([year, month, day]: Day, format = current().date_format, withYear = true) {
  const date = new Date(year, month - 1, day);
  const numbers: Record<string, string[]> = {
    "DD/MM/YYYY": [two(day), two(month), "/"],
    "DD-MM-YYYY": [two(day), two(month), "-"],
    "MM/DD/YYYY": [two(month), two(day), "/"],
    "YYYY-MM-DD": [two(month), two(day), "-"],
  };
  if (format === "DD MMM YYYY") return `${two(day)} ${date.toLocaleDateString("en", { month: "short" })}${withYear ? ` ${year}` : ""}`;
  if (!format || !numbers[format]) return date.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(withYear && { year: "numeric" }) });
  const [first, second, mark] = numbers[format];
  if (!withYear) return `${first}${mark}${second}`;
  return format === "YYYY-MM-DD" ? `${year}-${first}-${second}` : `${first}${mark}${second}${mark}${year}`;
}

const calendarDay = (value: string) => value.slice(0, 10).split("-").map(Number) as Day;

/** A day without a time ("2026-12-24"), never moved by a time zone. */
export const dayText = (value: string | null | undefined) => (value ? formatDay(calendarDay(value)) : "—");
/** The same without the year, for chart labels. */
export const shortDay = (value: string) => formatDay(calendarDay(value), undefined, false);
/** The day of a moment in time; timeText adds the hour. */
export const dateText = (value: string | null | undefined) => (value ? formatDay(dayOf(value)) : "—");
export const timeText = (value: string | null | undefined) =>
  value ? `${dateText(value)}, ${new Date(value).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZone: readerZone() })}` : "—";
