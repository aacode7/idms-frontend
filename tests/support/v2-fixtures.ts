import type { Page } from "@playwright/test";

// Shared v2 rows for the document, editing and workflow tests.
export const now = "2026-12-24T10:00:00+00:00";

export const project = {
  id: "p1", name: "Habshan Upgrade", project_number: "P-1", customer_name: "ADNOC", customer_type_id: "ct1",
  customer_type: "EPC", revision_pattern_id: "rp1", revision_pattern: "Letters", end_user_name: "ADNOC Onshore",
  end_user_location_id: null, end_user_location: null, company_id: "c1", affiliate: "Yokogawa Middle East",
  affiliate_location: null, po_number: "PO-7", remarks: null, status: "active", archived_at: null, cloned_from_id: null,
  cover_sheet_mode: "generic", cover_sheet_id: null, section_replacement: true, placeholder_replacement: true,
  member_count: 3, created_at: now, updated_at: now,
};

export const members = [
  { user_id: "u-ed", name: "Ravi Kumar", email: "ravi@example.test", is_active: true, role_id: "r-ed", role_name: "Editor", workflow_role: "editor", added_at: now },
  { user_id: "u-rv", name: "Mia Chen", email: "mia@example.test", is_active: true, role_id: "r-rv", role_name: "Reviewer", workflow_role: "reviewer", added_at: now },
  { user_id: "u-ap", name: "Omar Haddad", email: "omar@example.test", is_active: true, role_id: "r-ap", role_name: "Approver", workflow_role: "approver", added_at: now },
];

export const documentRow = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, project_id: "p1", name, scope_id: "s1", scope: "Instrumentation", yokogawa_number: `YK-${id}`,
  purchaser_number: `PU-${id}`, revision_id: `${id}-r1`, revision: "A", status: "in_progress", workflow_stage: "editing",
  assigned_from_id: "u-admin", assigned_from: "Temporary Admin", assigned_to_id: "u-ed", assigned_to: "Ravi Kumar",
  reviewer_id: "u-rv", approver_id: "u-ap", due_at: "2026-12-30T10:00:00+00:00", opened_at: null, editor_id: "u-ed",
  editor: "Ravi Kumar", planned_submission_date: "2027-01-15", section_replacement: null, placeholder_replacement: null,
  mapping_id: null, needs_numbers: false, overdue: false, stage_overdue: false,
  stage_entered_at: now, needs_holder: false, open_comments: 0, closed_comments: 0, reviewer: "Mia Chen", days_in_stage: 0, allowed_actions: [] as string[], finalized_at: null, created_at: now, updated_at: now, ...extra,
});

export const detail = (row: ReturnType<typeof documentRow>, extra: Record<string, unknown> = {}) => ({
  ...row, can_edit_content: false,
  revisions: [{ id: row.revision_id, label: row.revision, sequence: 1, keep_highlights: false, created_at: now }],
  ...extra,
});

export const scopes = [{ id: "s1", name: "Instrumentation", is_active: true }, { id: "s2", name: "Control System", is_active: true }];

/** ONLYOFFICE without its server: shows which file it was given, and `window.__type()` acts as typing. */
export const mockOffice = (page: Page) =>
  page.route("**/onlyoffice/web-apps/apps/api/documents/api.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.DocsAPI = { DocEditor: function (id, config) {
        window.__editorConfig = config;
        window.__type = function () { config.events.onDocumentStateChange({ data: true }); };
        document.getElementById(id).textContent = "ONLYOFFICE " + config.editorConfig.mode + ": " + config.document.title;
        setTimeout(function () { config.events.onDocumentReady(); }, 10);
        this.destroyEditor = function () {};
      } };`,
    }),
  );

/** What `GET /documents/{id}/preview` answers. */
export const preview = (key = "pv-1", report: Record<string, unknown> = {}) => ({
  config: { document: { title: "Final output.docx", key }, documentType: "word", editorConfig: { mode: "view" }, token: "signed" },
  document_server_url: "/onlyoffice",
  download_url: "/files/final.docx",
  report: { filling: true, cover_sheet: false, fields: [], unknown: [], ...report },
});
