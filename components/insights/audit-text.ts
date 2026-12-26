// Plain words for the audit log. The server stores short codes ("set_member").

const actionLabels: Record<string, string> = {
  assign_projects: "Set projects",
  edit_label: "Edit revision label",
  append_label: "Add revision label",
  merge: "Merge templates",
  make_admin: "Make Admin",
  create_admin: "Create first Admin",
  set_member: "Add or change member",
  import_word: "Import Word file",
};

const keyLabels: Record<string, string> = {
  allowed_days: "Allowed days",
  is_active: "Active",
  max_size_bytes: "Max size",
  warn_days_before: "Warn days before",
};

export const auditWords = (value: string) =>
  actionLabels[value] ??
  value.replace(/[_-]/g, " ").replace(/^./, (first) => first.toUpperCase());

const uuid = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

function valueText(key: string, value: unknown): string {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (key === "max_size_bytes") return `${Math.round((Number(value) / 1024 / 1024) * 100) / 100} MB`;
  if (key === "event") return auditWords(String(value));
  return Array.isArray(value) ? value.join(", ") : String(value);
}

/** "Name: Ravi · Role: Editor". Ids mean nothing to a reader and are left out. */
export function detailText(details: Record<string, unknown> | null): string {
  return Object.entries(details ?? {})
    .filter(
      ([, value]) =>
        value !== null &&
        value !== "" &&
        !(typeof value === "string" && uuid.test(value)) &&
        (typeof value !== "object" || (Array.isArray(value) && value.length > 0)),
    )
    .map(([key, value]) => `${keyLabels[key] ?? auditWords(key)}: ${valueText(key, value)}`)
    .join(" · ");
}
