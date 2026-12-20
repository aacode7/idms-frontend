import { expect, test, type Page } from "@playwright/test";

// Admin setup (FRS 3.3) against a mocked API: roles and their permission grid,
// company and location lists, and a person's company, location and projects.

type Call = { method: string; path: string; body: unknown };
type Handler = (call: Call) => unknown;

class Reply {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {}
}

const admin = {
  id: "u-me",
  name: "Asha Rao",
  email: "asha@example.test",
  role: "admin",
  permissions: ["users.manage", "projects.create", "merges.create", "audit.view"],
  email_notifications: true,
  time_zone: "UTC",
  date_format: "DD-MM-YYYY",
  signature_updated_at: null,
};

const READ = ["content.read", "project.read"];
function role(key: string, name: string, base: string, permissions: string[], extra: Record<string, unknown> = {}) {
  const locked: Record<string, string[]> = {
    admin: ["users.manage"],
    project_manager: [],
    editor: ["workflow.recall_own", "workflow.send"],
    reviewer: ["workflow.review"],
    approver: ["workflow.approve"],
  };
  return {
    key,
    name,
    base_role: base,
    built_in: ["admin", "project_manager", "editor", "reviewer", "approver"].includes(key),
    is_active: true,
    customized: false,
    permissions,
    locked: [...READ, ...locked[base]],
    editable: key !== "admin",
    user_count: 1,
    member_count: 2,
    ...extra,
  };
}

const builtIns = () => [
  role("admin", "Admin", "admin", []),
  role("project_manager", "Project Manager", "project_manager", ["audit.read", "content.write", "project.team.manage"]),
  role("editor", "Editor", "editor", ["comment.address", "comment.create", "content.write", "merges.create"]),
  role("reviewer", "Reviewer", "reviewer", ["comment.close", "comment.create"]),
  role("approver", "Approver", "approver", ["comment.close", "comment.create"]),
];
const senior = role("role_senior", "Senior Reviewer", "reviewer", ["comment.close", "comment.create"], {
  user_count: 0,
  member_count: 1,
});

async function mockApi(page: Page, handlers: Record<string, Handler> = {}, me: typeof admin = admin) {
  const calls: Call[] = [];
  const defaults: Record<string, Handler> = {
    "GET /auth/me": () => me,
    "GET /auth/providers": () => ({ password: true, microsoft: { enabled: false } }),
    "GET /roles": () => [...builtIns(), senior],
    "GET /projects": () => [],
    "GET /document-merges": () => [],
    "GET /companies": () => [],
    "GET /locations": () => [],
  };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api\/v1/, "");
    const raw = request.postData();
    const call = { method: request.method(), path, body: raw ? JSON.parse(raw) : undefined };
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

test("the Admin changes a built-in role's permissions and resets them", async ({ page }) => {
  const calls = await mockApi(page, {
    "PATCH /roles/editor": ({ body }) => {
      const changes = body as { permissions?: string[]; reset?: boolean };
      return changes.reset
        ? builtIns()[2]
        : { ...builtIns()[2], permissions: changes.permissions, customized: true };
    },
  });
  await page.goto("/admin/roles");
  await expect(page.getByRole("navigation", { name: "Admin setup" }).getByRole("link", { name: "Roles and permissions" }))
    .toHaveAttribute("aria-current", "page");
  await page.getByRole("navigation", { name: "Roles" }).getByRole("button", { name: /^Editor/ }).click();
  const grid = page.getByRole("table", { name: "Permissions for Editor" });

  // Viewing comes with the role; workflow steps follow the workflow role.
  await expect(grid.getByLabel("Documents: View")).toBeChecked();
  await expect(grid.getByLabel("Documents: View")).toBeDisabled();
  await expect(grid.getByLabel("Workflow: Create")).toBeChecked();
  await expect(grid.getByLabel("Workflow: Create")).toBeDisabled();
  await expect(grid.getByLabel("Users and roles: Edit")).not.toBeChecked();
  await expect(grid.getByLabel("Users and roles: Edit")).toBeDisabled();

  const save = page.getByRole("button", { name: "Save permissions" });
  await expect(save).toBeDisabled();
  await grid.getByLabel("Documents: Edit").uncheck();
  await grid.getByLabel("Audit trail: View").check();
  await save.click();
  await expect(page.getByRole("status")).toContainText("Permissions for Editor were saved");
  expect(sent(calls, "PATCH", "/roles/editor")).toEqual([
    { permissions: ["audit.read", "comment.address", "comment.create", "merges.create"] },
  ]);
  await expect(page.getByRole("navigation", { name: "Roles" }).getByRole("button", { name: /^Editor/ }))
    .toContainText("Changed");

  await page.getByRole("button", { name: "Reset to default" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Reset to default" }).click();
  await expect(page.getByRole("status")).toContainText("default permissions again");
  expect(sent(calls, "PATCH", "/roles/editor").at(-1)).toEqual({ reset: true });
  await expect(grid.getByLabel("Documents: Edit")).toBeChecked();
});

test("Admin's permissions cannot be changed", async ({ page }) => {
  await mockApi(page);
  await page.goto("/admin/roles");
  await page.getByRole("navigation", { name: "Roles" }).getByRole("button", { name: /^Admin/ }).click();
  const grid = page.getByRole("table", { name: "Permissions for Admin" });
  await expect(grid.getByLabel("Users and roles: Edit")).toBeChecked();
  for (const box of await grid.getByRole("checkbox").all()) await expect(box).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save permissions" })).toHaveCount(0);
  await expect(page.getByText("Admin always has every permission")).toBeVisible();
});

test("the Admin creates, renames and tries to deactivate a custom role", async ({ page }) => {
  const created = role("role_new", "Document Controller", "editor", ["comment.create", "content.write"], {
    user_count: 0,
    member_count: 0,
  });
  const calls = await mockApi(page, {
    "POST /roles": () => created,
    "PATCH /roles/role_new": ({ body }) => {
      const changes = body as { name?: string; is_active?: boolean };
      if (changes.is_active === false) {
        return new Reply(409, {
          detail: { code: "conflict", message: "1 person holds this role. Move them to another role before deactivating it." },
        });
      }
      return { ...created, name: changes.name ?? created.name };
    },
  });
  await page.goto("/admin/roles");
  await page.getByRole("button", { name: "＋ New role" }).click();
  const dialog = page.getByRole("dialog", { name: "New role" });
  await dialog.getByLabel("Role name").fill("Document Controller");
  await dialog.getByLabel("Based on").selectOption("editor");
  await expect(dialog).toContainText("take the Editor's place in the document workflow");
  await dialog.getByRole("button", { name: "Create role" }).click();
  expect(sent(calls, "POST", "/roles")).toEqual([{ name: "Document Controller", base_role: "editor" }]);
  await expect(page.getByRole("heading", { name: "Document Controller" })).toBeVisible();
  await expect(page.getByText("Based on Editor.")).toBeVisible();

  await page.getByRole("button", { name: "Rename" }).click();
  await page.getByRole("dialog").getByLabel("Role name").fill("Doc Controller");
  await page.getByRole("dialog").getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("heading", { name: "Doc Controller" })).toBeVisible();

  await page.getByRole("button", { name: "Deactivate" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Deactivate" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Move them to another role");
});

test("only Admins see the roles page", async ({ page }) => {
  await mockApi(page, {}, { ...admin, role: "editor", permissions: ["merges.create"] });
  await page.goto("/admin/roles");
  await expect(page.locator("p[role=alert]")).toHaveText("Only Admins can manage roles.");
  await expect(page.getByRole("table")).toHaveCount(0);
});

test("the Admin adds, renames and deactivates companies and locations", async ({ page }) => {
  const companies = [{ id: "c1", name: "Yokogawa India", is_active: true, user_count: 3 }];
  const calls = await mockApi(page, {
    "GET /companies": () => companies,
    "POST /companies": ({ body }) => ({ id: "c2", name: (body as { name: string }).name, is_active: true, user_count: 0 }),
    "PATCH /companies/c1": ({ body }) => ({ ...companies[0], ...(body as object) }),
    "POST /locations": ({ body }) => ({ id: "l1", name: (body as { name: string }).name, is_active: true, user_count: 0 }),
  });
  await page.goto("/admin/lists");
  const companyTable = page.getByRole("table", { name: "Companies" });
  await expect(companyTable).toContainText("Yokogawa India");

  await page.getByLabel("New company").fill("Acme Engineering");
  await page.getByRole("region", { name: "Companies" }).getByRole("button", { name: "Add" }).click();
  await expect(companyTable).toContainText("Acme Engineering");

  await page.getByRole("button", { name: "Rename Yokogawa India" }).click();
  await page.getByLabel("New name for Yokogawa India").fill("Yokogawa India Ltd");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(companyTable).toContainText("Yokogawa India Ltd");
  await page.getByRole("button", { name: "Deactivate Yokogawa India Ltd" }).click();
  await expect(page.getByRole("status")).toContainText("People who have it keep it");

  await page.getByLabel("New location").fill("Bengaluru");
  await page.getByRole("region", { name: "Locations" }).getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("table", { name: "Locations" })).toContainText("Bengaluru");

  expect(sent(calls, "PATCH", "/companies/c1")).toEqual([{ name: "Yokogawa India Ltd" }, { is_active: false }]);
});

test("the Users page shows custom roles and sets company, location and projects", async ({ page }) => {
  const rahul = {
    id: "u-rahul",
    name: "Rahul Reviewer",
    email: "rahul@example.test",
    role: "role_senior",
    status: "active",
    last_login_at: null,
    created_at: "2026-12-01T00:00:00Z",
    company_id: null,
    location_id: null,
  };
  const calls = await mockApi(page, {
    "GET /users": () => [rahul],
    "GET /companies": () => [
      { id: "c1", name: "Yokogawa India", is_active: true, user_count: 0 },
      { id: "c2", name: "Old Co", is_active: false, user_count: 0 },
    ],
    "GET /locations": () => [{ id: "l1", name: "Bengaluru", is_active: true, user_count: 0 }],
    "GET /users/u-rahul/projects": () => [
      { project_id: "p1", project_name: "Plant A", role: "role_senior" },
      { project_id: "p2", project_name: "Plant B", role: null },
    ],
    "PATCH /users/u-rahul": ({ body }) => ({ ...rahul, ...(body as object) }),
    "PUT /users/u-rahul/projects": () => [],
  });
  await page.goto("/admin/users");
  const table = page.getByRole("table", { name: "Users" });
  await expect(table.getByRole("cell", { name: "Senior Reviewer" })).toBeVisible();
  await expect(page.getByLabel("Filter by main role").locator("option", { hasText: "Senior Reviewer" })).toHaveCount(1);

  await page.getByRole("button", { name: "Actions for Rahul Reviewer" }).click();
  await page.getByRole("menuitem", { name: "Edit user" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit Rahul Reviewer" });
  await expect(dialog.getByLabel("Main role")).toHaveValue("role_senior");
  await expect(dialog.getByLabel("Company").locator("option")).toHaveText(["Not set", "Yokogawa India"]);
  await dialog.getByLabel("Company").selectOption("c1");
  await dialog.getByLabel("Location").selectOption("l1");
  await expect(dialog.getByLabel("Plant A")).toHaveValue("role_senior");
  await dialog.getByLabel("Plant A").selectOption("");
  await dialog.getByLabel("Plant B").selectOption("editor");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status")).toHaveText("Rahul Reviewer was updated.");

  expect(sent(calls, "PATCH", "/users/u-rahul")).toEqual([
    { name: "Rahul Reviewer", company_id: "c1", location_id: "l1" },
  ]);
  expect(sent(calls, "PUT", "/users/u-rahul/projects")).toEqual([
    { projects: [{ project_id: "p1", role: null }, { project_id: "p2", role: "editor" }] },
  ]);
  await expect(table.getByRole("cell", { name: "Yokogawa India" })).toBeVisible();
});

test("the Team page offers custom roles and shows their names", async ({ page }) => {
  const project = {
    id: "p1",
    name: "Plant A",
    description: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    document_count: 0,
    my_role: null,
    permissions: ["project.read", "content.read", "project.team.manage"],
  };
  const calls = await mockApi(page, {
    "GET /projects/p1": () => project,
    "GET /projects/p1/members": () => [
      {
        user: { id: "u-rahul", name: "Rahul Reviewer", email: "rahul@example.test" },
        role: "reviewer",
        base_role: "reviewer",
        added_at: "2026-12-01T00:00:00Z",
      },
    ],
    "PUT /projects/p1/members/u-rahul": () => ({
      user: { id: "u-rahul", name: "Rahul Reviewer", email: "rahul@example.test" },
      role: "role_senior",
      base_role: "reviewer",
      added_at: "2026-12-01T00:00:00Z",
    }),
  });
  await page.goto("/projects/p1/team");
  const select = page.getByLabel("Project role for Rahul Reviewer");
  await expect(select.locator("option")).toHaveText([
    "Project Manager",
    "Editor",
    "Reviewer",
    "Approver",
    "Senior Reviewer",
  ]);
  await select.selectOption("role_senior");
  await expect(page.getByRole("status")).toHaveText("Rahul Reviewer is now Senior Reviewer.");
  expect(sent(calls, "PUT", "/projects/p1/members/u-rahul")).toEqual([{ role: "role_senior" }]);
});
