// The 24 Dec 2026 backend changes: revision label descriptions, required
// Project Managers, team warnings, read-only projects and job errors.
import { expect, test, type Page } from "@playwright/test";
import { meFor } from "./support/users";
import { detail, documentRow, members, now, project } from "./support/v2-fixtures";

type Call = { method: string; path: string; body: unknown };

const pattern = {
  id: "rp1", name: "Letters then numbers", is_active: true, created_at: now, updated_at: now,
  labels: [
    { position: 1, label: "A", description: "Issued for Review" },
    { position: 2, label: "B", description: "Re-issued for Review" },
  ],
};
const manager = { user_id: "u-pm", name: "Priya Nair", email: "priya@example.test", is_active: true, role_id: "r-pm", role_name: "Project Manager", workflow_role: "project_manager", added_at: now };

async function mockApi(page: Page, options: { projectExtra?: Record<string, unknown>; role?: Parameters<typeof meFor>[0]; userId?: string } = {}) {
  const calls: Call[] = [];
  let current = structuredClone(pattern);
  const theProject = { ...project, team_warnings: [] as string[], ...options.projectExtra };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api\/v1/, "");
    const method = request.method();
    let body: unknown = null;
    try { body = request.postData() ? JSON.parse(request.postData()!) : null; } catch { body = "multipart"; }
    calls.push({ method, path, body });
    const json = (value: unknown, status = 200) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(value) });
    const b = body as Record<string, string>;
    const me = meFor(options.role ?? "admin", options.userId ? { id: options.userId } : {});
    if (path === "/auth/me") return json(me);
    if (path === "/master-data/revision-patterns" && method === "GET") return json([current]);
    if (path === "/master-data/revision-patterns" && method === "POST")
      return json({ ...pattern, id: "rp2", name: b.name, labels: (body as { labels: { label: string; description: string }[] }).labels.map((item, index) => ({ position: index + 1, ...item })) }, 201);
    if (path === "/master-data/revision-patterns/rp1/labels/2" && method === "PUT") {
      if (b.label === "A") return json({ detail: "The label A is already in this pattern." }, 422);
      current = { ...current, labels: current.labels.map((item) => (item.position === 2 ? { position: 2, label: b.label, description: b.description } : item)) };
      return json(current);
    }
    if (path === "/master-data/revision-patterns/rp1/labels" && method === "POST") {
      current = { ...current, labels: [...current.labels, { position: current.labels.length + 1, label: b.label, description: b.description }] };
      return json(current, 201);
    }
    if (path === "/projects/p1") return json(theProject);
    if (path === "/projects/p1/documents") return json([documentRow("d1", "Instrument Datasheet")]);
    if (path === "/projects/p1/members") return json([manager, ...members]);
    if (path === "/roles") return json({ modules: [], roles: [{ id: "r-pm", name: "Project Manager", workflow_role: "project_manager", is_active: true }, { id: "r-ed", name: "Editor", workflow_role: "editor", is_active: true }] });
    if (path === "/documents/d1") return json(detail(documentRow("d1", "Instrument Datasheet", { needs_numbers: false }), { can_edit_content: false }));
    if (path === "/documents/d2")
      return json(detail(documentRow("d2", "Control Narrative", { status: "finalized", workflow_stage: "finalized" })));
    if (path === "/documents/d2/export-pdf") return json({ id: "j1", kind: "export_pdf", status: "queued", url: null, stuck: false, revision: "A", error: null, created_at: now }, 202);
    if (path === "/jobs/j1") return json({ id: "j1", kind: "export_pdf", status: "failed", url: null, stuck: false, revision: "A", error: "LibreOffice is not available.", created_at: now, finished_at: now });
    if (path === "/documents/d3")
      return json(detail(documentRow("d3", "Loop Diagrams", { workflow_stage: "editing", assigned_to_id: "u-ed", assigned_to: "Ravi Kumar", allowed_actions: ["send_for_review"] })));
    return json([]);
  });
  return calls;
}

test("a new revision pattern needs a description for every label", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/master-data/revision-patterns");
  await expect(page.getByRole("row", { name: /Letters then numbers/ }).getByText("A", { exact: true })).toHaveAttribute("title", "Issued for Review");
  await page.getByRole("button", { name: "Add Revision Pattern" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Pattern Name").fill("Numbers");
  await dialog.getByLabel("Revision name 1").fill("0");
  await dialog.getByRole("button", { name: "Add Revision Pattern" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Every revision needs a name and a description.");
  await dialog.getByLabel("Revision description 1").fill("Issued for Construction");
  await dialog.getByLabel("Revision description 1").press("Enter");
  await dialog.getByLabel("Revision name 2").fill("1");
  await dialog.getByLabel("Revision description 2").fill("As Built");
  await dialog.getByRole("button", { name: "Move revision 2 up" }).click();
  await expect(dialog.getByLabel("Revision name 1")).toHaveValue("1");
  await dialog.getByRole("button", { name: "Move revision 1 down" }).click();
  await dialog.getByRole("button", { name: "Add Revision Pattern" }).click();
  await expect(page.getByText("Numbers was added.")).toBeVisible();
  expect(calls.find((call) => call.method === "POST" && call.path === "/master-data/revision-patterns")?.body).toEqual({
    name: "Numbers", is_active: true,
    labels: [{ label: "0", description: "Issued for Construction" }, { label: "1", description: "As Built" }],
  });
});

test("an existing pattern edits one label at a time and adds only at the end", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/master-data/revision-patterns");
  await page.getByRole("button", { name: "Edit Letters then numbers" }).click();
  const dialog = page.getByRole("dialog");
  const labels = dialog.getByRole("list", { name: "Revisions" });
  await expect(labels.getByRole("listitem")).toHaveText([/1\s*A\s*Issued for Review/, /2\s*B\s*Re-issued for Review/]);
  await expect(dialog.getByRole("button", { name: /Remove/ })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Edit revision B" }).click();
  await dialog.getByLabel("Revision name").fill("A");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Save or cancel the revision you are editing first.");
  await dialog.getByRole("button", { name: "Save revision" }).click();
  await expect(dialog.getByRole("alert")).toContainText("already in this pattern");
  await dialog.getByLabel("Revision name").fill("B1");
  await dialog.getByLabel("Revision name").press("Enter");
  await expect(labels).toContainText("B1");
  await dialog.getByRole("button", { name: "＋ Add revision at the end" }).click();
  await dialog.getByLabel("Revision name").fill("0");
  await dialog.getByLabel("Revision description").fill("Issued for Construction");
  await dialog.getByRole("button", { name: "Save revision" }).click();
  await expect(labels.getByRole("listitem")).toHaveCount(3);
  await dialog.getByRole("button", { name: "Save" , exact: true }).click();
  expect(calls.find((call) => call.method === "PUT" && call.path === "/master-data/revision-patterns/rp1")?.body).toEqual({
    name: "Letters then numbers", is_active: true,
  });
  expect(calls.find((call) => call.method === "POST" && call.path === "/master-data/revision-patterns/rp1/labels")?.body).toEqual({
    label: "0", description: "Issued for Construction",
  });
});

test("team warnings show on the project and team pages", async ({ page }) => {
  await mockApi(page, { projectExtra: { team_warnings: ["No one on this project has the Approver role. A Project Manager can do this work, but you may want to add someone."] } });
  await page.goto("/projects/p1");
  await expect(page.getByRole("note", { name: "Team notes" })).toContainText("No one on this project has the Approver role");
  await page.goto("/projects/p1/team");
  await expect(page.getByRole("note", { name: "Team notes" })).toContainText("Approver role");
});

test("an on-hold project can only be viewed", async ({ page }) => {
  await mockApi(page, { projectExtra: { status: "on_hold" } });
  await page.goto("/projects/p1");
  await expect(page.getByText("This project is on hold. It can only be viewed and exported until it is active again.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit project" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "＋ Add documents" })).toHaveCount(0);
  await page.getByRole("button", { name: "More for this project" }).click();
  await expect(page.getByRole("button", { name: "Change status" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Section replacements" }).click();
  await expect(page.getByRole("button", { name: "Upload replacement" })).toHaveCount(0);
  await page.goto("/projects/p1/team");
  await expect(page.getByRole("heading", { name: "Add a member" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove" })).toHaveCount(0);
});

test("a document in an archived project hides every change", async ({ page }) => {
  await mockApi(page, { projectExtra: { archived_at: now }, role: "editor", userId: "u-ed" });
  await page.goto("/documents/d3");
  await expect(page.getByText("This project is archived. It can only be viewed and exported until it is active again.")).toBeVisible();
  await expect(page.locator(".admin-head-actions").getByRole("button", { name: "Send for review" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Numbers/ })).toHaveCount(0);
  await page.getByRole("button", { name: /^Comments/ }).click();
  await expect(page.getByLabel("New comment")).toHaveCount(0);
});

test("the last active Project Manager cannot be removed, even by an Admin", async ({ page }) => {
  await mockApi(page);
  await page.goto("/projects/p1/team");
  const row = page.getByRole("row", { name: /Priya Nair/ });
  await expect(row.getByRole("button", { name: "Remove" })).toBeDisabled();
  await expect(row.getByRole("combobox")).toBeDisabled();
  await expect(page.getByRole("row", { name: /Ravi Kumar/ }).getByRole("button", { name: "Remove" })).toBeEnabled();
});

test("Project Managers are offered for review work", async ({ page }) => {
  await mockApi(page, { role: "editor", userId: "u-ed" });
  // The fixture's editor holds d3 in editing, so it can send for review.
  await page.addInitScript(() => undefined);
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(meFor("editor", {
        id: "u-ed",
        project_roles: [{ project_id: "p1", role_id: "r-ed", role_name: "Editor", workflow_role: "editor", permissions: { workflow: { scope: "own", view: true, create: true, edit: true, delete: false, approve: true } } }],
      })),
    }),
  );
  await page.goto("/documents/d3");
  await page.locator(".admin-head-actions").getByRole("button", { name: "Send for review" }).click();
  await expect(page.getByRole("dialog").getByLabel("Reviewer", { exact: true }).locator("option")).toHaveText([
    "Choose a person", "Priya Nair (Project Manager)", "Mia Chen (Reviewer)",
  ]);
});

test("a failed PDF shows the worker's reason", async ({ page }) => {
  await mockApi(page);
  await page.goto("/documents/d2");
  await page.getByRole("button", { name: "Export PDF" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "PDF" })).toHaveText("The PDF could not be made: LibreOffice is not available.");
});
