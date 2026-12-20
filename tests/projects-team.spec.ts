import { expect, test, type Page } from "@playwright/test";

// Projects and team (FRS 3.5) against a mocked API: project details and options, status
// with a reason, clone and archive, default Reviewer and Approver, and document options.

type Call = { method: string; path: string; search: string; body: unknown };
type Handler = (call: Call) => unknown;

class Reply {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {}
}

const me = {
  id: "u-pm",
  name: "Priya PM",
  email: "priya@example.test",
  role: "project_manager",
  permissions: ["projects.create", "merges.create"],
  email_notifications: true,
  time_zone: "UTC",
  date_format: "DD-MM-YYYY",
  signature_updated_at: null,
};

const PM_PERMISSIONS = [
  "project.read",
  "content.read",
  "content.write",
  "project.edit",
  "project.team.manage",
  "audit.read",
  "comment.create",
  "workflow.manage",
];

const baseProject = {
  id: "p1",
  name: "Refinery upgrade",
  description: null,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
  document_count: 1,
  member_count: 3,
  project_number: "P-1001",
  customer_name: "Acme Oil",
  customer_type_id: "ct-epc",
  customer_type_name: "EPC",
  revision_pattern_id: null,
  revision_pattern_name: null,
  end_user_name: null,
  end_user_location: null,
  affiliate_name: null,
  affiliate_location: null,
  po_number: null,
  remarks: null,
  cover_sheet: "generic",
  section_replacement: true,
  placeholder_replacement: true,
  status: "active",
  archived_at: null,
  read_only_reason: null,
  default_reviewer_id: null,
  default_approver_id: null,
  my_role: "project_manager",
  permissions: PM_PERMISSIONS,
};

const member = (id: string, name: string, role: string) => ({
  user: { id, name, email: `${id}@example.test` },
  role,
  base_role: role,
  added_at: "2026-12-01T10:00:00Z",
});
const members = [
  member("u-pm", "Priya PM", "project_manager"),
  member("u-ravi", "Ravi Reviewer", "reviewer"),
  member("u-rahul", "Rahul Reviewer", "reviewer"),
  member("u-asha", "Asha Approver", "approver"),
];

const roles = [
  ["admin", "Admin"],
  ["project_manager", "Project Manager"],
  ["editor", "Editor"],
  ["reviewer", "Reviewer"],
  ["approver", "Approver"],
].map(([key, name]) => ({
  key,
  name,
  base_role: key,
  built_in: true,
  is_active: true,
  customized: false,
  permissions: [],
  locked: [],
  editable: key !== "admin",
  user_count: 1,
  member_count: 1,
}));

const entry = (id: string, name: string, is_active = true) => ({ id, name, is_active, user_count: 0 });

async function mockApi(page: Page, handlers: Record<string, Handler> = {}) {
  const calls: Call[] = [];
  const defaults: Record<string, Handler> = {
    "GET /auth/me": () => me,
    "GET /auth/providers": () => ({ password: true, microsoft: { enabled: false } }),
    "GET /roles": () => roles,
    "GET /projects": () => [baseProject],
    "GET /projects/p1": () => baseProject,
    "GET /projects/p1/members": () => members,
    "GET /projects/p1/status-history": () => [],
    "GET /projects/p1/defaults": () => ({ reviewer_id: null, approver_id: null, scopes: [] }),
    "GET /customer-types": () => [entry("ct-epc", "EPC"), entry("ct-owner", "Owner")],
    "GET /revision-patterns": () => [entry("rp-abc", "A/B/C"), entry("rp-012", "0/1/2", false)],
    "GET /scopes": () => [entry("s-dcs", "DCS"), entry("s-sis", "SIS")],
    "GET /document-merges": () => [],
  };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api\/v1/, "");
    const raw = request.postData();
    const call = { method: request.method(), path, search: url.search, body: raw ? JSON.parse(raw) : undefined };
    calls.push(call);
    const handler = handlers[`${call.method} ${path}`] ?? defaults[`${call.method} ${path}`];
    if (!handler) return route.fulfill({ status: 404, json: { detail: "Not Found" } });
    const result = handler(call);
    if (result instanceof Reply) return route.fulfill({ status: result.status, json: result.body });
    return route.fulfill({ json: result });
  });
  return calls;
}

const sent = (calls: Call[], method: string, path: string) =>
  calls.filter((call) => call.method === method && call.path === path).map((call) => call.body);

test("project details and options are saved, sending only what changed", async ({ page }) => {
  const calls = await mockApi(page, {
    "PATCH /projects/p1": ({ body }) => ({ ...baseProject, ...(body as object), revision_pattern_name: "A/B/C" }),
  });
  await page.goto("/projects/p1/settings");
  await expect(page.getByRole("heading", { name: "Refinery upgrade", level: 1 })).toBeVisible();
  await expect(page.getByLabel("Project number")).toHaveValue("P-1001");
  await expect(page.getByLabel("Customer type")).toHaveValue("ct-epc");
  // A deactivated revision pattern is not offered to a project that does not have it.
  await expect(page.getByLabel("Revision pattern").locator("option")).toHaveText(["Not set", "A/B/C"]);

  const save = page.getByRole("button", { name: "Save changes" });
  await expect(save).toBeDisabled();
  await page.getByLabel("PO number").fill("PO-77");
  await page.getByLabel("Revision pattern").selectOption("rp-abc");
  await page.getByLabel("Skip the cover sheet").check();
  await page.getByLabel(/Placeholder replacement/).uncheck();
  await save.click();
  await expect(page.getByRole("status")).toContainText("Project details saved.");
  expect(sent(calls, "PATCH", "/projects/p1")).toEqual([
    { po_number: "PO-77", revision_pattern_id: "rp-abc", cover_sheet: "skip", placeholder_replacement: false },
  ]);
  await expect(save).toBeDisabled();
});

test("the status changes with a reason and the history shows it", async ({ page }) => {
  let history: unknown[] = [];
  const calls = await mockApi(page, {
    "POST /projects/p1/status": () => {
      history = [
        {
          id: "h1",
          from_status: "active",
          to_status: "on_hold",
          reason: "Customer paused the job.",
          actor_name: "Priya PM",
          occurred_at: "2026-12-20T09:30:00Z",
        },
      ];
      return {
        ...baseProject,
        status: "on_hold",
        read_only_reason: "This project is On Hold, so it is read-only. Set it back to Active to make changes.",
      };
    },
    "GET /projects/p1/status-history": () => history,
  });
  await page.goto("/projects/p1/settings");
  const button = page.getByRole("button", { name: "Change status" });
  await page.getByLabel("Change to").selectOption("on_hold");
  await expect(button).toBeDisabled(); // a reason is required
  await page.getByLabel("Reason").fill("Customer paused the job.");
  await button.click();
  await expect(page.getByRole("status")).toContainText("The project is now On Hold.");
  expect(sent(calls, "POST", "/projects/p1/status")).toEqual([
    { status: "on_hold", reason: "Customer paused the job." },
  ]);
  const historyList = page.locator(".project-history");
  await expect(historyList).toContainText("Active → On Hold");
  await expect(historyList).toContainText("Customer paused the job.");
  await expect(page.getByText("This project is On Hold, so it is read-only.")).toBeVisible();
});

test("an Editor sees the details read-only", async ({ page }) => {
  await mockApi(page, {
    "GET /projects/p1": () => ({ ...baseProject, my_role: "editor", permissions: ["project.read", "content.read"] }),
  });
  await page.goto("/projects/p1/settings");
  await expect(page.getByLabel("Project number")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Change status" })).toHaveCount(0);
});

test("a project is cloned under a new name and opened", async ({ page }) => {
  const calls = await mockApi(page, {
    "POST /projects/p1/clone": () => new Reply(201, { ...baseProject, id: "p2", name: "Refinery phase 2" }),
    "GET /projects/p2": () => ({ ...baseProject, id: "p2", name: "Refinery phase 2" }),
    "GET /projects/p2/status-history": () => [],
  });
  await page.goto("/projects");
  await page.getByRole("button", { name: "Actions for Refinery upgrade" }).click();
  await page.getByRole("menuitem", { name: "Clone project" }).click();
  const dialog = page.getByRole("dialog", { name: "Clone “Refinery upgrade”?" });
  await expect(dialog.getByLabel("New project name")).toHaveValue("Copy of Refinery upgrade");
  await dialog.getByLabel("New project name").fill("Refinery phase 2");
  await dialog.getByRole("button", { name: "Clone project" }).click();
  await expect(page).toHaveURL(/\/projects\/p2\/settings$/);
  expect(sent(calls, "POST", "/projects/p1/clone")).toEqual([{ name: "Refinery phase 2" }]);
});

test("the Admin archives a project from the list and restores it from Archived", async ({ page }) => {
  const adminMe = { ...me, role: "admin", permissions: ["users.manage", "projects.create", "merges.create"] };
  let archived = false;
  const calls = await mockApi(page, {
    "GET /auth/me": () => adminMe,
    "GET /projects": ({ search }) =>
      search.includes("archived=true") === archived ? [{ ...baseProject, archived_at: archived ? "x" : null }] : [],
    "POST /projects/p1/archive": () => {
      archived = true;
      return { ...baseProject, archived_at: "2026-12-20T10:00:00Z" };
    },
    "POST /projects/p1/restore": () => {
      archived = false;
      return baseProject;
    },
  });
  await page.goto("/projects");
  await page.getByRole("button", { name: "Actions for Refinery upgrade" }).click();
  await page.getByRole("menuitem", { name: "Archive project" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Archive project" }).click();
  await expect(page.getByRole("status")).toContainText("was archived");
  await expect(page.locator(".project-table-name")).toHaveCount(0);

  await page.getByRole("button", { name: "Archived", exact: true }).click();
  await page.getByRole("button", { name: "Actions for Refinery upgrade" }).click();
  await page.getByRole("menuitem", { name: "Restore project" }).click();
  await expect(page.getByRole("status")).toContainText("was restored");
  expect(calls.filter((call) => call.method === "POST").map((call) => call.path)).toEqual([
    "/projects/p1/archive",
    "/projects/p1/restore",
  ]);
});

test("default Reviewer and Approver are set for the project and per scope", async ({ page }) => {
  const calls = await mockApi(page, {
    "PUT /projects/p1/defaults": ({ body }) => {
      const value = body as { scopes: { scope_id: string }[] };
      return { ...value, scopes: value.scopes.map((item) => ({ ...item, scope_name: "DCS" })) };
    },
  });
  await page.goto("/projects/p1/team");
  const card = page.locator(".team-defaults");
  await expect(card.getByRole("heading", { name: "Default Reviewer and Approver" })).toBeVisible();
  // Only members with the matching role are offered.
  await expect(card.getByLabel("Default Reviewer for the whole project").locator("option")).toHaveText([
    "No default",
    "Ravi Reviewer",
    "Rahul Reviewer",
  ]);
  await card.getByLabel("Default Reviewer for the whole project").selectOption("u-ravi");
  await card.getByLabel("Default Approver for the whole project").selectOption("u-asha");
  await card.getByLabel("Add a scope").selectOption("s-dcs");
  await card.getByRole("button", { name: "Add", exact: true }).click();
  await card.getByLabel("Default Reviewer for DCS").selectOption("u-rahul");
  await card.getByRole("button", { name: "Save defaults" }).click();
  await expect(card.getByRole("status")).toContainText("Defaults saved.");
  expect(sent(calls, "PUT", "/projects/p1/defaults")).toEqual([
    {
      reviewer_id: "u-ravi",
      approver_id: "u-asha",
      scopes: [{ scope_id: "s-dcs", scope_name: "DCS", reviewer_id: "u-rahul", approver_id: null }],
    },
  ]);
});

test("a document's options override the project's", async ({ page }) => {
  const calls = await mockApi(page, {
    "GET /projects/p1/documents": () => [
      {
        id: "d1",
        project_id: "p1",
        filename: "Design Basis.docx",
        size_bytes: 1000,
        role: "master",
        status: "uploaded",
        analysis_status: "completed",
        version_id: "v1",
        created_at: "2026-12-01T10:00:00Z",
        yokogawa_number: null,
        purchaser_number: null,
      },
    ],
    "GET /projects/p1/merge-results": () => [],
    "GET /documents/d1/options": () => ({
      section_replacement: null,
      placeholder_replacement: null,
      effective_section_replacement: true,
      effective_placeholder_replacement: false,
    }),
    "PUT /documents/d1/options": ({ body }) => ({
      ...(body as object),
      effective_section_replacement: false,
      effective_placeholder_replacement: false,
    }),
  });
  await page.goto("/projects/p1");
  await page.getByRole("button", { name: "Options of Design Basis.docx" }).click();
  const dialog = page.getByRole("dialog", { name: "Document options" });
  await expect(dialog.getByLabel("Placeholder replacement").locator("option").first()).toHaveText(
    "Same as the project (off)",
  );
  await dialog.getByLabel("Section replacement").selectOption("off");
  await dialog.getByRole("button", { name: "Save options" }).click();
  await expect(dialog).toHaveCount(0);
  expect(sent(calls, "PUT", "/documents/d1/options")).toEqual([
    { section_replacement: false, placeholder_replacement: null },
  ]);
});
