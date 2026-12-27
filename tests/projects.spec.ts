import { expect, test, type Page } from "@playwright/test";
import { meFor } from "./support/users";

type Call = { method: string; path: string; query: string; body: unknown };
const now = "2026-12-24T10:00:00+00:00";

const project = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, name, project_number: `P-${id}`, customer_name: "ADNOC", customer_type_id: "ct1",
  customer_type: "EPC", revision_pattern_id: "rp1", revision_pattern: "Letters",
  end_user_name: "ADNOC Onshore", end_user_location_id: "l1", end_user_location: "Abu Dhabi",
  company_id: "c1", affiliate: "Yokogawa Middle East", affiliate_location: "Bahrain",
  po_number: "PO-7", remarks: null, status: "active", archived_at: null, cloned_from_id: null,
  cover_sheet_mode: "generic", cover_sheet_id: null, section_replacement: true,
  placeholder_replacement: true, member_count: 3, created_at: now, updated_at: now, ...extra,
});

async function mockApi(page: Page, role: Parameters<typeof meFor>[0] = "admin") {
  const calls: Call[] = [];
  let projects = [project("p1", "Habshan Upgrade"), project("p2", "Ruwais Expansion", { status: "on_hold" })];
  const members = [
    { user_id: "u2", name: "Ravi Kumar", email: "ravi@example.test", is_active: true, role_id: "r-ed", role_name: "Editor", workflow_role: "editor", added_at: now },
    { user_id: "u3", name: "Mia Chen", email: "mia@example.test", is_active: true, role_id: "r-rv", role_name: "Reviewer", workflow_role: "reviewer", added_at: now },
  ];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api\/v1/, "");
    const method = request.method();
    let body: unknown = null;
    try { body = request.postData() ? JSON.parse(request.postData()!) : null; } catch { body = "multipart"; }
    calls.push({ method, path, query: url.search, body });
    const json = (value: unknown, status = 200) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(value) });
    if (path === "/auth/me") return json(meFor(role));
    if (path === "/projects" && method === "GET") {
      const q = url.searchParams.get("q")?.toLowerCase();
      return json(projects.filter((row) => !q || row.name.toLowerCase().includes(q)));
    }
    if (path === "/projects" && method === "POST") {
      const row = project("p9", (body as { name: string }).name, body as Record<string, unknown>);
      projects = [row, ...projects];
      return json(row, 201);
    }
    if (path === "/projects/p1" && method === "GET") return json(projects[0]);
    if (path === "/projects/p1/archive") return json({ ...projects[0], archived_at: now });
    if (path === "/projects/p1/status")
      return json({ ...projects[0], status: (body as { status: string }).status });
    if (path === "/projects/p1/status-history")
      return json(calls.some((call) => call.path === "/projects/p1/status")
        ? [{ from_status: "active", to_status: "on_hold", reason: "Waiting for client", changed_by: "Temporary Admin", changed_at: now }]
        : []);
    if (path === "/projects/p1/clone") return json(project("p5", (body as { name: string }).name), 201);
    if (path === "/projects/p1/section-replacements" && method === "GET") return json([]);
    if (path === "/projects/p1/section-replacements" && method === "POST")
      return json({ id: "sr1", project_id: "p1", document_id: null, section_title: "Scope of Supply", url: "/files/sr1", created_at: now, updated_at: now }, 201);
    if (path === "/projects/p1/members") return json(members);
    if (path === "/master-data/customer-types") return json([{ id: "ct1", name: "EPC", is_active: true }]);
    if (path === "/master-data/locations") return json([{ id: "l1", name: "Abu Dhabi", is_active: true }]);
    if (path === "/master-data/companies") return json([{ id: "c1", code: "YME", affiliate: "Yokogawa Middle East", location_id: null, address: null, is_active: true }]);
    if (path === "/master-data/revision-patterns") return json([{ id: "rp1", name: "Letters", labels: [{ position: 1, label: "A", description: "Issued for Review" }, { position: 2, label: "B", description: "Re-issued for Review" }, { position: 3, label: "C", description: "Issued for Approval" }], is_active: true }]);
    if (path === "/master-data/scopes") return json([{ id: "s1", name: "Instrumentation", is_active: true }]);
    if (path === "/cover-sheets") return json([]);
    if (path === "/roles") return json({ modules: [], roles: [] });
    if (path === "/users/directory")
      return json([
        { id: "u-pm", name: "Priya Nair", email: "priya@example.test", workflow_role: "project_manager" },
        { id: "u2", name: "Ravi Kumar", email: "ravi@example.test", workflow_role: "editor" },
      ]);
    return json([]);
  });
  return calls;
}

test("the project list shows v2 rows and filters by search", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/dashboard");
  const row = page.getByRole("row", { name: /Habshan Upgrade/ });
  await expect(row).toContainText("Yokogawa Middle East");
  await expect(row).toContainText("Active");
  await expect(page.getByRole("row", { name: /Ruwais/ })).toContainText("On hold");
  await page.getByPlaceholder("Search by name or number…").fill("ruw");
  await expect(page.getByRole("row", { name: /Habshan/ })).toHaveCount(0);
  expect(calls.some((call) => call.path === "/projects" && call.query.includes("q=ruw"))).toBe(true);
});

test("the project list sorts, keeps the chosen columns and exports what is filtered", async ({ page }) => {
  await mockApi(page);
  await page.goto("/dashboard");
  const table = page.getByRole("table", { name: "Projects" });
  const names = table.locator(".projects-name");
  await expect(names).toHaveText([/^Habshan Upgrade/, /^Ruwais Expansion/]);
  // The row buttons are on screen without scrolling the table sideways.
  await expect(page.getByRole("button", { name: "More actions for Habshan Upgrade" })).toBeInViewport({ ratio: 1 });
  await table.getByRole("button", { name: "Project" }).click();
  await table.getByRole("button", { name: "Project" }).click();
  await expect(names).toHaveText([/^Ruwais Expansion/, /^Habshan Upgrade/]);
  await expect(table.getByRole("columnheader", { name: "PO number" })).toHaveCount(0);
  await page.getByRole("button", { name: "Columns" }).click();
  // Every column the FRS (3.5) lists can be shown.
  for (const label of ["Number", "Customer", "Customer type", "Revision pattern", "End user", "End user location", "Yokogawa affiliate", "Affiliate location", "PO number", "Remarks", "Status", "Members", "Created"])
    await expect(page.getByRole("group", { name: "Columns to show" }).getByLabel(label, { exact: true })).toBeVisible();
  await page.getByLabel("PO number", { exact: true }).check();
  await page.reload();
  await expect(table.getByRole("columnheader", { name: "PO number" })).toBeVisible();
  await expect(names).toHaveText([/^Ruwais Expansion/, /^Habshan Upgrade/]);
  await page.getByPlaceholder("Search by name or number…").fill("ruw");
  await page.getByLabel("Customer type", { exact: true }).selectOption("ct1");
  await expect(page.getByRole("link", { name: "Export to Excel" })).toHaveAttribute("href", /customer_type_id=ct1.*q=ruw|q=ruw.*customer_type_id=ct1/);
});

test("the project form refuses blank text and explains empty lists", async ({ page }) => {
  const calls = await mockApi(page);
  await page.route("**/api/v1/master-data/revision-patterns*", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "＋ New project" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("note")).toContainText("No revision pattern exists yet.");
  await expect(dialog.getByRole("link", { name: "Add one in Master data" })).toHaveAttribute("href", "/master-data/revision-patterns");
  await page.unroute("**/api/v1/master-data/revision-patterns*");
  await page.reload();
  await page.getByRole("button", { name: "＋ New project" }).click();
  await expect(dialog.getByRole("note")).toHaveCount(0);
  await dialog.getByLabel("Project name", { exact: true }).fill("   ");
  for (const label of ["Project number", "PO number", "Customer name", "End user name"]) await dialog.getByLabel(label).fill("x");
  await dialog.getByLabel("Yokogawa affiliate").selectOption("c1");
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Project name cannot be blank.");
  expect(calls.some((call) => call.method === "POST" && call.path === "/projects")).toBe(false);
});

test("a new project is created with every required field", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "＋ New project" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Project name", { exact: true }).fill("Das Island");
  await dialog.getByLabel("Project number").fill("P-100");
  await dialog.getByLabel("PO number").fill("PO-1");
  await dialog.getByLabel("Customer name").fill("ADNOC");
  await dialog.getByLabel("End user name").fill("ADNOC Offshore");
  await dialog.getByLabel("Yokogawa affiliate").selectOption("c1");
  // An Admin must choose a Project Manager; only Project Managers are offered.
  const managers = dialog.getByRole("group", { name: "Project Managers" });
  await expect(managers.getByRole("checkbox")).toHaveCount(1);
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Choose at least one Project Manager for the project.");
  await managers.getByRole("checkbox", { name: /Priya Nair/ }).check();
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(page).toHaveURL(/\/projects\/p9$/);
  const sent = calls.find((call) => call.method === "POST" && call.path === "/projects")?.body;
  expect(sent).toMatchObject({
    name: "Das Island", project_number: "P-100", po_number: "PO-1", company_id: "c1",
    revision_pattern_id: "rp1", cover_sheet_mode: "generic", cover_sheet_id: null,
    section_replacement: true, placeholder_replacement: true, remarks: null,
    project_manager_ids: ["u-pm"],
  });
});

test("a status change needs a reason and appears in the history", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/projects/p1");
  await expect(page.getByRole("heading", { name: "Habshan Upgrade" })).toBeVisible();
  await page.getByRole("button", { name: "More for this project" }).click();
  await page.getByRole("button", { name: "Change status" }).click();
  await page.getByLabel("New status").selectOption("on_hold");
  await page.getByLabel("Reason").fill("Waiting for client");
  await page.getByRole("button", { name: "Change status" }).last().click();
  await page.getByRole("tab", { name: "Details" }).click();
  await expect(page.getByRole("list", { name: "Status history" })).toContainText("Waiting for client");
  expect(calls.find((call) => call.path === "/projects/p1/status")?.body).toEqual({
    status: "on_hold", reason: "Waiting for client",
  });
});

test("archiving and cloning from the project page", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/projects/p1");
  await page.getByRole("button", { name: "More for this project" }).click();
  await page.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText(/It is hidden from the project list/)).toBeVisible();
  await page.getByRole("button", { name: "More for this project" }).click();
  await page.getByRole("button", { name: "Clone" }).click();
  await page.getByLabel("Project number").fill("P-200");
  await page.getByRole("button", { name: "Clone project" }).click();
  await expect(page).toHaveURL(/\/projects\/p5$/);
  expect(calls.find((call) => call.path === "/projects/p1/clone")?.body).toEqual({
    name: "Habshan Upgrade (copy)", project_number: "P-200",
  });
});

test("a section replacement is uploaded as a Word file", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/projects/p1");
  await page.getByRole("tab", { name: "Section replacements" }).click();
  await page.getByLabel("Section title").fill("Scope of Supply");
  await page.getByLabel("Word file (.docx)").setInputFiles({
    name: "scope.docx",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer: Buffer.from("PK"),
  });
  await page.getByRole("button", { name: "Upload replacement" }).click();
  await expect(page.getByRole("row", { name: /Scope of Supply/ })).toContainText("Every document");
  expect(calls.some((call) => call.method === "POST" && call.path === "/projects/p1/section-replacements")).toBe(true);
});

test("the Team page is about people only", async ({ page }) => {
  await mockApi(page);
  await page.goto("/projects/p1/team");
  await expect(page.getByRole("table")).toContainText("Mia Chen");
  await expect(page.getByText(/scope default/i)).toHaveCount(0);
});

test("the project opens on its documents and keeps the details on their own tab", async ({ page }) => {
  await mockApi(page);
  await page.goto("/projects/p1");
  await expect(page.getByRole("tab", { name: "Documents" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Details" }).click();
  await expect(page).toHaveURL(/tab=details/);
  const panel = page.getByRole("tabpanel", { name: "Details" });
  for (const heading of ["Project", "Customer", "Yokogawa", "Finished documents", "Status history"])
    await expect(panel.getByRole("heading", { name: heading, exact: true })).toBeVisible();
  await expect(panel).toContainText("Generic cover sheet");
  await page.reload();
  await expect(panel).toBeVisible();
});

test("people who only view projects see no project actions", async ({ page }) => {
  await mockApi(page, "editor");
  await page.goto("/dashboard");
  await expect(page.getByRole("row", { name: /Habshan/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "＋ New project" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Archive" })).toHaveCount(0);
});

test("a project row opens the project and keeps the other actions in a menu", async ({ page }) => {
  await mockApi(page);
  await page.goto("/dashboard");
  await expect(page.getByRole("link", { name: "Open Habshan Upgrade" })).toHaveAttribute("href", "/projects/p1");
  // A project on hold is read-only, so it has no Edit button.
  await expect(page.getByRole("row", { name: /Ruwais/ }).getByRole("button", { name: "Edit" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete…" })).toHaveCount(0);
  await page.getByRole("button", { name: "More actions for Ruwais Expansion" }).click();
  await expect(page.getByRole("button", { name: "Delete…" })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Delete…" })).toHaveCount(0);
  await page.getByRole("button", { name: "More actions for Ruwais Expansion" }).click();
  await page.getByRole("button", { name: "Clone" }).click();
  await expect(page.getByRole("dialog", { name: "Clone Ruwais Expansion" })).toBeVisible();
});

test("the project form lies over the top bar and keeps its buttons on screen", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  await mockApi(page);
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "＋ New project" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "New project" })).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole("button", { name: "Create project" })).toBeInViewport({ ratio: 1 });
  // Nothing of the window is behind the top bar.
  const box = (await dialog.boundingBox())!;
  expect(await dialog.evaluate((node, [x, y]) => node.contains(document.elementFromPoint(x, y)), [box.x + box.width / 2, box.y + 4])).toBe(true);
  await expect(dialog.getByRole("radio", { name: /Own cover sheet/ })).toBeDisabled();
  await expect(dialog.getByText("None uploaded yet.")).toBeAttached();
  await dialog.getByLabel("Yokogawa affiliate").selectOption("c1");
  await expect(dialog.getByLabel("Affiliate location")).toHaveValue("Not set in Master data");
});

test("a checkbox takes only clicks on itself and its words", async ({ page }) => {
  await mockApi(page);
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "＋ New project" }).click();
  const box = page.getByRole("checkbox", { name: "Replace sections" });
  await box.scrollIntoViewIfNeeded();
  await expect(box).toBeChecked();
  const label = (await page.locator("label", { hasText: "Replace sections" }).boundingBox())!;
  await page.mouse.click(label.x + label.width + 40, label.y + label.height / 2);
  await expect(box).toBeChecked();
  await page.getByText("Replace sections").click();
  await expect(box).not.toBeChecked();
  expect(await box.evaluate((node) => getComputedStyle(node).boxShadow)).toBe("none");
});
