import { expect, test, type Page } from "@playwright/test";
import { meFor } from "./support/users";

type Call = { method: string; path: string; body: unknown };

const now = "2026-12-24T10:00:00+00:00";
const location = (id: string, name: string, is_active = true) => ({
  id,
  name,
  is_active,
  created_at: now,
  updated_at: now,
});

async function mockApi(
  page: Page,
  role: Parameters<typeof meFor>[0] = "admin",
) {
  const calls: Call[] = [];
  let locations = [location("l1", "Abu Dhabi"), location("l2", "Qatar", false)];
  const roles = [
    {
      id: "r-admin",
      name: "Admin",
      workflow_role: "admin",
      is_system: true,
      is_active: true,
      user_count: 1,
      permissions: meFor("admin").permissions,
      created_at: now,
      updated_at: now,
    },
    {
      id: "r-editor",
      name: "Editor",
      workflow_role: "editor",
      is_system: true,
      is_active: true,
      user_count: 3,
      permissions: meFor("editor").permissions,
      created_at: now,
      updated_at: now,
    },
  ];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api\/v1/, "");
    const method = request.method();
    const isFile = request.headers()["content-type"]?.startsWith("multipart/");
    const body = !isFile && request.postData() ? JSON.parse(request.postData()!) : null;
    calls.push({ method, path, body });
    const json = (value: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(value),
      });
    if (path === "/auth/me") return json(meFor(role));
    if (path === "/master-data/locations" && method === "GET")
      return json(locations);
    if (path === "/master-data/locations" && method === "POST") {
      const row = location("l3", body.name, body.is_active);
      locations = [...locations, row];
      return json(row, 201);
    }
    if (path === "/master-data/locations/import") {
      locations = [...locations, location("l9", "Chennai")];
      return json({ created: 1, updated: 0, unchanged: 2, errors: [{ row: 4, error: "Status must be Active or Inactive, not Actve." }] });
    }
    if (path === "/master-data/locations/l1" && method === "DELETE")
      return json({ detail: "This is still in use by a project, so it cannot be deleted. Mark it inactive instead." }, 409);
    if (path === "/master-data/locations/l1" && method === "PUT")
      return json({ ...locations[0], ...body });
    if (path === "/master-data/companies")
      return json([
        {
          id: "c1",
          code: "YIL",
          affiliate: "Yokogawa India",
          location_id: "l1",
          address: "Bengaluru",
          is_active: true,
          created_at: now,
          updated_at: now,
        },
      ]);
    if (path === "/roles" && method === "GET")
      return json({ modules: [], roles });
    if (path === "/roles" && method === "POST")
      return json(
        {
          ...body,
          id: "r-new",
          is_system: false,
          user_count: 0,
          created_at: now,
          updated_at: now,
        },
        201,
      );
    if (path === "/settings/email-templates")
      return json({
        placeholders: ["{user_name}", "{link}"],
        templates: [
          { event: "assigned", subject: "", body: "", updated_at: null },
        ],
      });
    if (path === "/settings/file-type-limits" && method === "GET")
      return json([{ extension: "docx", max_size_bytes: 25 * 1024 * 1024 }]);
    if (path.startsWith("/settings/file-type-limits/") && method === "PUT")
      return json({
        extension: path.split("/").pop(),
        max_size_bytes: body.max_size_mb * 1024 * 1024,
      });
    if (path === "/settings/stage-limits") return json([]);
    return json([]);
  });
  return calls;
}

test("the Location list adds an entry and exports to Excel", async ({
  page,
}) => {
  const calls = await mockApi(page);
  await page.goto("/master-data/locations");
  await expect(page.getByRole("heading", { name: "Location" })).toBeVisible();
  await expect(
    page.getByRole("switch", { name: "Qatar is inactive" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Export to Excel" }),
  ).toHaveAttribute("href", "/api/v1/master-data/locations/export");
  await page.getByRole("button", { name: /Add Location/ }).click();
  const field = page.getByRole("dialog").getByLabel("Location");
  await field.fill("   ");
  await page.getByRole("dialog").getByRole("button", { name: "Add Location" }).click();
  await expect(page.getByRole("alert").getByText("Enter the location.")).toBeVisible();
  await field.fill("abu  dhabi");
  await page.getByRole("dialog").getByRole("button", { name: "Add Location" }).click();
  await expect(page.getByText("abu dhabi is already in the list.")).toBeVisible();
  await field.fill(" Pune ");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add Location" })
    .click();
  await expect(page.getByText("Pune", { exact: true })).toBeVisible();
  await expect(page.getByText("Pune was added.")).toBeVisible();
  expect(calls).toContainEqual({
    method: "POST",
    path: "/master-data/locations",
    body: { name: "Pune", is_active: true },
  });
});

test("a value still in use is offered for deactivation instead", async ({
  page,
}) => {
  const calls = await mockApi(page);
  await page.goto("/master-data/locations");
  await page.getByRole("button", { name: "Delete Abu Dhabi" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Abu Dhabi is still in use" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Make it inactive" }).click();
  await expect(
    page.getByRole("switch", { name: "Abu Dhabi is inactive" }),
  ).toBeVisible();
  expect(calls.find((call) => call.method === "PUT")?.body).toEqual({
    name: "Abu Dhabi",
    is_active: false,
  });
});

test("importing says which columns are needed and what happened to each row", async ({ page }) => {
  await mockApi(page);
  await page.goto("/master-data/locations");
  await page.getByRole("button", { name: "Import from Excel" }).click();
  const dialog = page.getByRole("dialog", { name: "Import Location from Excel" });
  await expect(dialog.getByRole("listitem")).toHaveText([/^Location/, /^Status/]);
  await expect(dialog.getByRole("button", { name: "Import" })).toBeDisabled();
  await dialog.getByLabel("Excel file (.xlsx)").setInputFiles({ name: "places.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("x") });
  await dialog.getByRole("button", { name: "Import" }).click();
  await expect(dialog.getByRole("list", { name: "Import result" })).toContainText("1 added0 updated2 already the same1 not imported");
  await expect(dialog.getByRole("list", { name: "Rows not imported" })).toContainText("Row 4 Status must be Active or Inactive");
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("Chennai", { exact: true })).toBeVisible();
});

test("the list can show only active or inactive entries", async ({ page }) => {
  await mockApi(page);
  await page.goto("/master-data/locations");
  await page.getByRole("button", { name: /^Inactive/ }).click();
  await expect(page.getByRole("row")).toHaveCount(2);
  await expect(page.getByText("Qatar", { exact: true })).toBeVisible();
  await expect(page.getByText("Abu Dhabi", { exact: true })).toHaveCount(0);
});

test("the menu shows the page you are on, also when the menu is longer than the screen", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 700 });
  await mockApi(page);
  await page.goto("/master-data/revision-patterns");
  await expect(page.getByRole("link", { name: "Revision Pattern" })).toBeInViewport({ ratio: 1 });
});

test("the old /locations address opens the Location master", async ({
  page,
}) => {
  await mockApi(page);
  await page.goto("/locations");
  await expect(page).toHaveURL(/\/master-data\/locations$/);
});

test("companies show code, affiliate and location", async ({ page }) => {
  await mockApi(page);
  await page.goto("/master-data/companies");
  await expect(
    page.getByRole("heading", { name: "Yokogawa Affiliate" }),
  ).toBeVisible();
  const row = page.getByRole("row", { name: /YIL/ });
  await expect(row).toContainText("Yokogawa India");
  await expect(row).toContainText("Bengaluru");
  await page.getByLabel("Search Yokogawa Affiliate").fill("bengal");
  await expect(row).toBeVisible();
  // one affiliate may have a second office with its own code; a code is used once
  await page.getByRole("button", { name: "Add Yokogawa Affiliate" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Company Code").fill("yil");
  await dialog.getByLabel("Yokogawa Affiliate", { exact: true }).fill("Yokogawa India");
  await dialog.getByRole("button", { name: "Add Yokogawa Affiliate" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("The company code YIL already belongs to Yokogawa India.");
});

test("a new role is saved with its permissions per module", async ({
  page,
}) => {
  const calls = await mockApi(page);
  await page.goto("/admin/roles");
  await page.getByRole("button", { name: "＋ Add role" }).click();
  await page.getByLabel("Name").fill("Senior Editor");
  await page.getByLabel("Comments: Create").check();
  await page.getByLabel("Comments scope").selectOption("all");
  await page.getByRole("button", { name: "Save role" }).click();
  const saved = calls.find(
    (call) => call.method === "POST" && call.path === "/roles",
  )?.body as {
    name: string;
    workflow_role: string;
    permissions: Record<string, { scope: string; create: boolean }>;
  };
  expect(saved.name).toBe("Senior Editor");
  expect(saved.workflow_role).toBe("editor");
  expect(saved.permissions.comments).toMatchObject({
    scope: "all",
    create: true,
    view: true,
  });
  expect(Object.keys(saved.permissions)).toHaveLength(12);
});

test("settings allow a new upload type with its size", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/admin/settings");
  await page.getByRole("tab", { name: "File types" }).click();
  await expect(page.getByText(".docx")).toBeVisible();
  await page.getByLabel("Extension").fill(".PDF");
  await page.getByLabel("Max size (MB)").fill("10");
  await page.getByRole("button", { name: "Add file type" }).click();
  await expect(page.getByText(".pdf", { exact: true })).toBeVisible();
  expect(calls).toContainEqual({
    method: "PUT",
    path: "/settings/file-type-limits/pdf",
    body: { max_size_mb: 10 },
  });
});

test("people who may only view master data cannot change it", async ({ page }) => {
  await mockApi(page, "editor");
  await page.goto("/master-data/locations");
  await expect(page.getByRole("switch", { name: "Abu Dhabi is active" })).toBeDisabled();
  await expect(page.getByRole("button", { name: /Add Location/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Import from Excel" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete Abu Dhabi" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit Abu Dhabi" })).toHaveCount(0);
});
