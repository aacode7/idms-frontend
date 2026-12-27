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

/** What someone did, as the middle of a sentence: "Asha *added a person to* Habshan". */
const verbs: Record<string, string> = {
  add_section: "added a section to",
  approve: "approved",
  archive: "archived",
  assign_editor: "chose the Editor of",
  blocked_save: "tried to save a locked part of",
  clone: "copied",
  close: "closed",
  comment: "commented on",
  create: "created",
  create_revision: "started a new revision of",
  delete: "deleted",
  delete_comment: "deleted a comment on",
  download: "downloaded",
  edit: "edited",
  edit_section: "edited a section of",
  edit_submission: "changed a submission of",
  finalize: "finalized",
  forward_for_approval: "sent for approval",
  import_word: "added a Word file to",
  new_revision: "started a new revision of",
  reassign: "reassigned",
  recall: "recalled",
  record_submission: "recorded the submission of",
  reject: "rejected",
  remind: "sent a reminder about",
  remove_member: "removed a person from",
  remove_replacement: "removed a replacement text from",
  remove_scope_defaults: "changed the default people of",
  remove_section: "removed a section from",
  reorder_sections: "reordered the sections of",
  replace_file: "replaced the file of",
  replace_text: "replaced text in",
  resubmit: "sent for review again",
  return_to_editor: "returned to the Editor",
  send_for_review: "sent for review",
  set_member: "added or changed a person in",
  set_numbers: "changed the numbers of",
  set_planned_dates: "changed the planned dates of",
  set_replacement: "changed a replacement text of",
  set_scope_defaults: "changed the default people of",
  status_change: "changed the status of",
  unarchive: "restored",
};
export const activityVerb = (action: string) => verbs[action] ?? `${auditWords(action).toLowerCase()}:`;
