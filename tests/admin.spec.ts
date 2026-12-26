import { expect, test, type Page } from "@playwright/test";
import { meFor } from "./support/users";

type Call = { method: string; path: string; body: unknown };
const now = "2026-12-24T10:00:00+00:00";
const role = (id: string, name: string, workflow_role: string) => ({
  id, name, workflow_role, is_system: true, is_active: true, user_count: 1, permissions: {}, created_at: now, updated_at: now,
});
const person = (id: string, name: string, over = {}) => ({
  id, name, email: `${id}@example.com`, role_id: "r-editor", role_name: "Editor", workflow_role: "editor", company_id: null, location_id: null,
  is_active: true, sso_linked: true, last_login_at: now, created_at: now, updated_at: now, ...over,
});

/** The Users and Settings pages (FRS 3.3) against a stand-in API. */
async function mockApi(page: Page) {
  const calls: Call[] = [];
  const users = [person("bala", "Bala"), person("asha", "Asha", { sso_linked: false, last_login_at: null })];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api\/v1/, "");
    const method = request.method();
    const type = request.headers()["content-type"] ?? "";
    calls.push({ method, path, body: type.includes("json") ? request.postDataJSON() : null });
    const json = (value: unknown, status = 200) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(value) });
    if (path === "/auth/me") return json(meFor("admin"));
    if (path === "/users") return json(users);
    if (path === "/users/import") return json({ created: 1, updated: 0, errors: [{ row: 3, error: "Unknown or deactivated role." }] });
    if (path === "/users/bala") return json({ ...users[0], projects: [{ project_id: "p1", project_name: "Habshan", role_id: "r-editor", role_name: "Editor" }, { project_id: "p3", project_name: "Old plant", role_id: "r-editor", role_name: "Editor" }] });
    if (path === "/users/bala/projects") return json({ ...users[0], projects: request.postDataJSON() });
    if (path === "/roles") return json({ modules: [], roles: [role("r-admin", "Admin", "admin"), role("r-editor", "Editor", "editor"), role("r-reviewer", "Reviewer", "reviewer")] });
    if (path === "/projects") return json([{ id: "p1", name: "Habshan", status: "active" }, { id: "p2", name: "Ruwais", status: "active" }, { id: "p3", name: "Old plant", status: "completed" }]);
    if (path === "/settings/email-templates") return json({ placeholders: ["{message}"], templates: [{ event: "comment", subject: "New comment", body: "{message}", updated_at: now }] });
    if (path === "/settings/email-templates/comment") return json({ detail: "IDMS cannot fill in {doc}. Use only {message}." }, 422);
    if (path === "/settings/file-type-limits") return json([{ extension: "docx", max_size_bytes: 26214400 }]);
    if (path === "/settings/stage-limits") return json([{ stage: "review", allowed_days: 5, warn_days_before: 1 }]);
    if (path === "/settings/stage-limits/review") return json({ stage: "review", ...request.postDataJSON() });
    if (method === "DELETE") return route.fulfill({ status: 204 });
    return json([]);
  });
  return calls;
}

test("the users list sorts, and the export follows the search and status", async ({ page }) => {
  await mockApi(page);
  await page.goto("/admin/users");
  const rows = page.getByRole("table", { name: "Users" }).getByRole("row");
  await expect(rows.nth(1)).toContainText("Bala");
  await page.getByRole("button", { name: /^Name/ }).click();
  await expect(rows.nth(1)).toContainText("Asha");
  await page.getByRole("button", { name: /Not signed in yet/ }).click();
  await expect(rows).toHaveCount(2);
  await page.getByLabel("Search users").fill("asha");
  await expect(page.getByRole("link", { name: "Export to Excel" })).toHaveAttribute("href", "/api/v1/users/export?status=never&q=asha");
});

test("importing users shows which rows were refused", async ({ page }) => {
  await mockApi(page);
  await page.goto("/admin/users");
  await expect(page.getByRole("button", { name: "Import from Excel" })).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({ name: "users.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("x") });
  await expect(page.getByRole("status")).toContainText("1 added, 0 updated, 1 not imported");
  await expect(page.getByRole("status")).toContainText("Row 3: Unknown or deactivated role.");
});

test("an Admin sets a person's projects and roles", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/admin/users");
  await page.getByRole("row", { name: /Bala/ }).getByRole("button", { name: "Projects" }).click();
  const dialog = page.getByRole("dialog", { name: "Projects of Bala" });
  await expect(dialog.getByLabel("Role in Old plant")).toBeDisabled();
  await expect(dialog.getByLabel("Role in Habshan").getByRole("option", { name: "Admin" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Remove from Habshan" }).click();
  await dialog.getByLabel("Add to a project").selectOption({ label: "Ruwais" });
  await dialog.getByLabel("Role in Ruwais").selectOption({ label: "Reviewer" });
  await dialog.getByRole("button", { name: "Save projects" }).click();
  await expect(page.getByText("Bala is on 2 projects now.")).toBeVisible();
  expect(calls.find((call) => call.method === "PUT")?.body).toEqual([
    { project_id: "p3", role_id: "r-editor" },
    { project_id: "p2", role_id: "r-reviewer" },
  ]);
});

test("settings show errors in the window, ask before removing and save only changes", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/admin/settings");
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Subject").fill("{doc}");
  await page.getByRole("button", { name: "Save template" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("IDMS cannot fill in {doc}");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("tab", { name: "File types" }).click();
  await page.getByRole("button", { name: "Remove" }).click();
  expect(calls.some((call) => call.method === "DELETE")).toBe(false);
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText(".docx files can no longer be uploaded.")).toBeVisible();
  await page.getByRole("tab", { name: "Stage limits" }).click();
  const review = page.getByRole("row", { name: /Review/ });
  await expect(review.getByRole("button", { name: "Save" })).toBeDisabled();
  await page.getByLabel("Review: allowed days").fill("7");
  await review.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Review limit saved.")).toBeVisible();
  await expect(review.getByRole("button", { name: "Save" })).toBeDisabled();
});
