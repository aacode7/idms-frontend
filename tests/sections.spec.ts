import { expect, test, type Page } from "@playwright/test";
import { meFor } from "./support/users";
import { detail, documentRow, now } from "./support/v2-fixtures";

type Call = { method: string; path: string; body: unknown };

const section = (id: string, level: number, number: string | null, title: string, extra: Record<string, unknown> = {}) => ({
  id, parent_id: null, position: 0, level, number, title, is_front_matter: level === 0, edit_count: 0,
  source_section_id: null, updated_by: null, updated_at: now, locked_by_id: null, locked_by: null, lock_expires_at: null, ...extra,
});

async function mockApi(page: Page, options: { canEdit?: boolean; lock?: { status: number; detail: string } } = {}) {
  const calls: Call[] = [];
  let sections = [
    section("f", 0, null, "Front matter"),
    section("a", 1, "1", "Introduction", { edit_count: 3, updated_by: "Ravi Kumar" }),
    section("b", 1, "2", "Scope of Supply", { locked_by_id: "u-other", locked_by: "Mia Chen", lock_expires_at: now }),
    section("c", 2, "2.1", "2.1\tHardware"),
  ];
  await page.route("**/onlyoffice/web-apps/apps/api/documents/api.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.DocsAPI = { DocEditor: function (id, config) {
        window.__editorConfig = config;
        document.getElementById(id).textContent = "ONLYOFFICE " + config.editorConfig.mode + ": " + config.document.title;
        setTimeout(function () { config.events.onDocumentReady(); }, 10);
        this.destroyEditor = function () { window.__destroyed = true; };
      } };`,
    }),
  );
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api\/v1/, "");
    const method = request.method();
    let body: unknown = null;
    try { body = request.postData() ? JSON.parse(request.postData()!) : null; } catch { body = "multipart"; }
    calls.push({ method, path, body });
    const json = (value: unknown, status = 200) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(value) });
    const b = body as Record<string, unknown>;
    if (path === "/auth/me") return json(meFor("editor", { id: "u-ed" }));
    if (path === "/documents/d1") return json(detail(documentRow("d1", "Instrument Datasheet"), { can_edit_content: options.canEdit ?? true }));
    if (path === "/projects/p1") return json({ id: "p1", name: "Habshan Upgrade" });
    if (path === "/revisions/d1-r1/sections" && method === "GET") return json(sections);
    if (path === "/revisions/d1-r1/sections" && method === "POST") {
      sections = [...sections, section("n", b.level as number, "3", b.title as string)];
      return json(sections, 201);
    }
    if (path === "/revisions/d1-r1/sections/order") {
      const ids = b.section_ids as string[];
      sections = ids.map((id) => sections.find((row) => row.id === id)!);
      return json(sections);
    }
    if (path === "/sections/b" && method === "DELETE") return json({ detail: "Someone is editing this section." }, 409);
    if (path === "/sections/a" && method === "DELETE") return json({ detail: "Remove or move this section's sub-sections first." }, 422);
    if (path === "/revisions/d1-r1/import") return json([section("x", 1, "1", "Imported")]);
    if (path === "/revisions/d1-r1/search") return json({ total: 2, sections: [{ section_id: "c", title: "Hardware", total: 2, matches: [{ text: "cabinet", context: "two cabinet rows" }] }] });
    if (path === "/revisions/d1-r1/replace") return json({ replaced: 1, skipped: [{ section_id: "b", title: "Scope of Supply", reason: "Someone has this section open." }] });
    if (path === "/sections/a/lock" && method === "POST") {
      if (options.lock) return json({ detail: options.lock.detail }, options.lock.status);
      return json({ section_id: "a", locked_by_id: "u-ed", expires_at: "2026-12-24T10:30:00+00:00" });
    }
    if (path === "/sections/a/lock" && method === "DELETE") return route.fulfill({ status: 204 });
    if (path === "/sections/a/editor") {
      const editing = !options.lock && (options.canEdit ?? true);
      return json({
        config: { document: { title: "Introduction.docx", key: "a-3" }, documentType: "word", editorConfig: { mode: editing ? "edit" : "view" }, token: "signed" },
        document_server_url: "/onlyoffice", editing, lock_expires_at: editing ? "2026-12-24T10:30:00+00:00" : null,
      });
    }
    if (path === "/sections/c/file") return json({ url: "/files/hardware.docx" });
    return json([]);
  });
  return calls;
}

test("sections show as an outline with who is editing", async ({ page }) => {
  await mockApi(page);
  await page.goto("/documents/d1");
  const tree = page.getByRole("list", { name: "Sections" });
  await expect(tree).toContainText("Front matter");
  await expect(tree.getByRole("listitem").filter({ hasText: "Scope of Supply" })).toContainText("Mia Chen is editing");
  await expect(tree.getByRole("listitem").filter({ hasText: "Introduction" })).toContainText("Edited 3 times, last by Ravi Kumar");
  await expect(page.getByRole("button", { name: "Move Front matter up" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Move Introduction up" })).toBeDisabled();
});

test("the Editor reorders, adds and is told why a delete is refused", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/documents/d1");
  await page.getByRole("button", { name: "Move Hardware up" }).click();
  await expect.poll(() => calls.find((call) => call.path.endsWith("/sections/order"))?.body).toEqual({ section_ids: ["f", "a", "c", "b"] });
  await page.getByRole("button", { name: "＋ Add section" }).click();
  await page.getByLabel("Heading").fill("Testing");
  await page.getByRole("button", { name: "Add section", exact: true }).click();
  await expect(page.getByText("“Testing” was added.")).toBeVisible();
  expect(calls.find((call) => call.method === "POST" && call.path === "/revisions/d1-r1/sections")?.body).toEqual({
    title: "Testing", level: 1, after_section_id: "b",
  });
  await page.getByRole("button", { name: "Delete Introduction" }).click();
  await page.getByRole("button", { name: "Delete section" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("sub-sections first");
});

test("importing a Word file asks first, then replaces the sections", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/documents/d1");
  await page.getByLabel("Word file to import").setInputFiles({ name: "datasheet.docx", mimeType: "application/octet-stream", buffer: Buffer.from("PK") });
  await expect(page.getByRole("dialog")).toContainText("datasheet.docx");
  await page.getByRole("button", { name: "Import and replace" }).click();
  await expect(page.getByText("datasheet.docx was split into 1 sections.")).toBeVisible();
  expect(calls.some((call) => call.path === "/revisions/d1-r1/import")).toBe(true);
});

test("find and replace reports the sections it skipped", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/documents/d1");
  await page.getByRole("button", { name: "Find and replace" }).click();
  await page.getByLabel("Find", { exact: true }).fill("cabinet");
  await page.getByRole("button", { name: "Find", exact: true }).click();
  await expect(page.getByText("2 matches in 1 section")).toBeVisible();
  await page.getByLabel("Replace with").fill("panel");
  await page.getByRole("button", { name: "Replace all" }).click();
  await expect(page.getByText(/1 match was replaced. Skipped because they are open: Scope of Supply/)).toBeVisible();
  expect(calls.find((call) => call.path === "/revisions/d1-r1/replace")?.body).toEqual({
    query: "cabinet", match_case: false, whole_word: false, replacement: "panel",
  });
});

test("the editor locks the section, renews the lock and unlocks on Done", async ({ page }) => {
  await page.clock.install();
  const calls = await mockApi(page);
  await page.goto("/documents/d1/sections/a");
  await expect(page.getByText("ONLYOFFICE edit: Introduction.docx")).toBeVisible();
  await expect(page.getByText(/Editing · saved automatically/)).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __editorConfig: { token: string } }).__editorConfig.token)).toBe("signed");
  const locksBefore = calls.filter((call) => call.method === "POST" && call.path === "/sections/a/lock").length;
  await page.clock.fastForward("10:05");
  await expect.poll(() => calls.filter((call) => call.method === "POST" && call.path === "/sections/a/lock").length).toBeGreaterThan(locksBefore);
  await page.getByRole("button", { name: "← Done" }).click();
  await expect(page).toHaveURL(/\/documents\/d1$/);
  expect(calls.some((call) => call.method === "DELETE" && call.path === "/sections/a/lock")).toBe(true);
});

test("a section someone else is editing opens read-only with the reason", async ({ page }) => {
  await mockApi(page, { lock: { status: 409, detail: "Mia Chen is editing this section." } });
  await page.goto("/documents/d1/sections/a");
  await expect(page.getByText("Mia Chen is editing this section.")).toBeVisible();
  await expect(page.getByText("ONLYOFFICE view: Introduction.docx")).toBeVisible();
  await expect(page.getByText("Read only")).toBeVisible();
});

test("a reader opens sections read-only without trying to lock", async ({ page }) => {
  const calls = await mockApi(page, { canEdit: false });
  await page.goto("/documents/d1/sections/a");
  await expect(page.getByText("ONLYOFFICE view: Introduction.docx")).toBeVisible();
  expect(calls.some((call) => call.path === "/sections/a/lock")).toBe(false);
});

test("a heading with its own number shows the number once", async ({ page }) => {
  await mockApi(page);
  await page.goto("/documents/d1");
  await expect(page.locator(".sec-title").last()).toHaveText("2.1Hardware");
});
