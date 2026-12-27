import { expect, test, type Page } from "@playwright/test";
import { meFor } from "./support/users";
import { detail, documentRow, mockOffice, now, preview } from "./support/v2-fixtures";

type Call = { method: string; path: string; body: unknown };

const section = (id: string, level: number, number: string | null, title: string, extra: Record<string, unknown> = {}) => ({
  id, parent_id: null, position: 0, level, number, title, is_front_matter: level === 0, edit_count: 0,
  source_section_id: null, updated_by: null, updated_at: now, locked_by_id: null, locked_by: null, lock_expires_at: null, ...extra,
});

async function mockApi(page: Page, options: { canEdit?: boolean; lock?: { status: number; detail: string }; savedAfter?: number } = {}) {
  const calls: Call[] = [];
  let sections: (Omit<ReturnType<typeof section>, "locked_by_id" | "locked_by"> & { locked_by_id: string | null; locked_by: string | null })[] = [
    section("f", 0, null, "Front matter"),
    section("a", 1, "1", "Introduction", { edit_count: 3, updated_by: "Ravi Kumar" }),
    section("b", 1, "2", "Scope of Supply", { locked_by_id: "u-other", locked_by: "Mia Chen", lock_expires_at: now }),
    section("c", 2, "2.1", "2.1\tHardware"),
  ];
  let previews = 0;
  await mockOffice(page);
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
    if (path === "/documents/d1/preview") {
      previews += 1;
      return json(preview(`pv-${previews}`, { fields: [{ name: "Project Name", value: "Habshan Upgrade", in: ["document"] }, { name: "Approved By", value: "", in: ["cover"] }], unknown: ["YOK_DOC_NO"] }));
    }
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
    if (path === "/revisions/d1-r1/search") return json({ total: 2, sections: [{ section_id: "c", title: "Hardware", total: 2, matches: [{ text: "cabinet", before: "two ", after: " rows" }] }] });
    if (path === "/revisions/d1-r1/replace") return json({ replaced: 1, skipped: [{ section_id: "b", title: "Scope of Supply", reason: "Someone has this section open." }] });
    if (path === "/sections/a/lock" && method === "POST") {
      if (options.lock) return json({ detail: options.lock.detail }, options.lock.status);
      sections = sections.map((row) => (row.id === "a" ? { ...row, locked_by_id: "u-ed", locked_by: "Ravi Kumar" } : row));
      setTimeout(() => (sections = sections.map((row) => (row.id === "a" ? { ...row, locked_by_id: null, locked_by: null } : row))), options.savedAfter ?? 0);
      return json({ section_id: "a", locked_by_id: "u-ed", expires_at: "2026-12-24T10:30:00+00:00" });
    }
    if (/\/lock$/.test(path) && method === "DELETE") return route.fulfill({ status: 204 });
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

const outline = (page: Page) => page.getByRole("navigation", { name: "Sections" });
const more = async (page: Page, title: string, action: string) => {
  await outline(page).getByRole("button", { name: `More for ${title}` }).click();
  return outline(page).getByRole("group", { name: `More for ${title}` }).getByRole("button", { name: action });
};

test("the page opens the whole document with its sections beside it", async ({ page }) => {
  await mockApi(page);
  await page.goto("/documents/d1");
  await expect(page.getByText("ONLYOFFICE view: Final output.docx")).toBeVisible();
  await expect(outline(page).getByRole("button", { name: "Whole document" })).toHaveAttribute("aria-current", "true");
  await expect(outline(page).getByRole("listitem").filter({ hasText: "Scope of Supply" })).toContainText("Mia Chen is editing");
  // A heading that brings its own number shows it once.
  await expect(outline(page).getByRole("button", { name: "2.1 Hardware", exact: true })).toBeVisible();
  await expect(await more(page, "Front matter", "Move up")).toBeDisabled();
  await page.keyboard.press("Escape");
  await outline(page).getByRole("button", { name: "1 Introduction", exact: true }).click();
  await expect(page).toHaveURL(/section=a/);
  await expect(page.getByText(/ONLYOFFICE (view|edit): Introduction.docx/)).toBeVisible();
});

test("a chapter moves together with its sections", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/documents/d1");
  await (await more(page, "Introduction", "Move down")).click();
  await expect.poll(() => calls.find((call) => call.path.endsWith("/sections/order"))?.body).toEqual({ section_ids: ["f", "b", "c", "a"] });
  await expect(await more(page, "Hardware", "Move up")).toBeDisabled(); // the only section of its chapter
});

test("the Editor adds a section and is told why a delete is refused", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/documents/d1");
  await outline(page).getByRole("button", { name: "Add to the document" }).click();
  await page.getByRole("button", { name: "New section" }).click();
  await page.getByLabel("Heading").fill("Testing");
  await page.getByRole("button", { name: "Add section", exact: true }).click();
  await expect(page.getByText("“Testing” was added.")).toBeVisible();
  expect(calls.find((call) => call.method === "POST" && call.path === "/revisions/d1-r1/sections")?.body).toEqual({
    title: "Testing", level: 1, after_section_id: "c",
  });
  await (await more(page, "Introduction", "Delete")).click();
  await page.getByRole("button", { name: "Delete section" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("sub-sections first");
});

test("a Word file's sections are added after one, or replace them all", async ({ page }) => {
  const calls = await mockApi(page);
  const queries: string[] = [];
  page.on("request", (request) => request.url().includes("/import") && queries.push(new URL(request.url()).search));
  await page.goto("/documents/d1");
  const word = { name: "datasheet.docx", mimeType: "application/octet-stream", buffer: Buffer.from("PK") };
  const chooser = page.waitForEvent("filechooser");
  await (await more(page, "Introduction", "Add a Word file after it")).click();
  await (await chooser).setFiles(word);
  await expect(page.getByRole("dialog")).toContainText("after “1 Introduction”");
  await page.getByRole("button", { name: "Add sections" }).click();
  await expect(page.getByText("1 section came from datasheet.docx.")).toBeVisible();
  await outline(page).getByRole("button", { name: "Add to the document" }).click();
  const again = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Replace all with a Word file" }).click();
  await (await again).setFiles(word);
  await expect(page.getByRole("dialog")).toContainText("This cannot be undone");
  await page.getByRole("button", { name: "Replace all", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(queries).toEqual(["?after_section_id=a", ""]);
  expect(calls.filter((call) => call.path === "/revisions/d1-r1/import")).toHaveLength(2);
});

test("find and replace shows the words around a match and the sections it skipped", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/documents/d1");
  await page.getByRole("button", { name: "Find and replace" }).click();
  const panel = page.getByRole("complementary", { name: "Find and replace" });
  await panel.getByLabel("Find", { exact: true }).fill("cabinet");
  await panel.getByRole("button", { name: "Find", exact: true }).click();
  await expect(panel.getByText("2 matches in 1 section")).toBeVisible();
  await expect(panel.getByText("two cabinet rows")).toBeVisible();
  await panel.getByLabel("Replace with").fill("panel");
  await panel.getByRole("button", { name: "Replace all" }).click();
  await expect(panel.getByText(/1 match was replaced. Skipped because they are open: Scope of Supply/)).toBeVisible();
  expect(calls.find((call) => call.path === "/revisions/d1-r1/replace")?.body).toEqual({
    query: "cabinet", match_case: false, whole_word: false, replacement: "panel",
  });
});

test("the filled values show what is there, what is missing and what stays", async ({ page }) => {
  await mockApi(page);
  await page.goto("/documents/d1");
  await page.getByRole("button", { name: "Filled values" }).click();
  const panel = page.getByRole("complementary", { name: "Filled values" });
  await expect(panel).toContainText("1 of 2 values are still empty.");
  await expect(panel.getByRole("listitem").filter({ hasText: "Project Name, in the text" })).toContainText("Habshan Upgrade");
  await expect(panel.getByRole("listitem").filter({ hasText: "Approved By, on the cover sheet" })).toContainText("Still empty");
  await panel.getByText("Left as written (1)").click();
  await expect(panel.getByText("YOK_DOC_NO")).toBeVisible();
});

test("Edit document locks a section, renews the lock and gives it back when nothing changed", async ({ page }) => {
  await page.clock.install();
  const calls = await mockApi(page);
  const locks = (method: string) => calls.filter((call) => call.method === method && call.path === "/sections/a/lock").length;
  await page.goto("/documents/d1");
  await page.getByRole("button", { name: "Edit document" }).click();
  await expect(page.getByText("ONLYOFFICE edit: Introduction.docx")).toBeVisible();
  await expect(page.getByText("Editing, saved by itself")).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __editorConfig: { token: string } }).__editorConfig.token)).toBe("signed");
  const before = locks("POST");
  await page.clock.fastForward("10:05");
  await expect.poll(() => locks("POST")).toBeGreaterThan(before);
  await page.getByRole("button", { name: "Done editing" }).click();
  await expect(page.getByText("ONLYOFFICE view: Final output.docx")).toBeVisible();
  expect(locks("DELETE")).toBeGreaterThan(0);
});

test("after typing, the whole document waits until the text has arrived", async ({ page }) => {
  const calls = await mockApi(page, { savedAfter: 3500 });
  await page.goto("/documents/d1?section=a");
  await page.getByRole("button", { name: "Edit this section" }).click();
  await expect(page.getByText("ONLYOFFICE edit: Introduction.docx")).toBeVisible();
  const before = calls.filter((call) => call.path === "/documents/d1/preview").length;
  await page.evaluate(() => (window as unknown as { __type: () => void }).__type());
  await page.getByRole("button", { name: "Done editing" }).click();
  await expect(page.getByText("Saving your changes…")).toBeVisible();
  expect(calls.filter((call) => call.path === "/documents/d1/preview")).toHaveLength(before);
  // ONLYOFFICE is still saving, so the page must not give the lock back itself.
  expect(calls.some((call) => call.method === "DELETE" && call.path === "/sections/a/lock")).toBe(false);
  await expect(page.getByText("ONLYOFFICE view: Final output.docx")).toBeVisible({ timeout: 10_000 });
});

test("a section someone else is editing opens read-only with the reason", async ({ page }) => {
  await mockApi(page, { lock: { status: 409, detail: "Mia Chen is editing this section." } });
  await page.goto("/documents/d1?section=a");
  await page.getByRole("button", { name: "Edit this section" }).click();
  await expect(page.getByText("Read only. Mia Chen is editing this section.")).toBeVisible();
  await expect(page.getByText("ONLYOFFICE view: Introduction.docx")).toBeVisible();
});

test("a reader has no editing tools and never locks; an old section link still works", async ({ page }) => {
  const calls = await mockApi(page, { canEdit: false });
  await page.goto("/documents/d1/sections/a");
  await expect(page).toHaveURL(/\/documents\/d1\?section=a$/);
  await expect(page.getByText("ONLYOFFICE view: Introduction.docx")).toBeVisible();
  await expect(page.getByText(/Only Ravi Kumar can edit now/)).toBeVisible();
  for (const name of ["Edit document", "Edit this section", "Add to the document", "Find and replace"])
    await expect(page.getByRole("button", { name })).toHaveCount(0);
  expect(calls.some((call) => call.path === "/sections/a/lock")).toBe(false);
});

test("full screen covers the page and Escape leaves it", async ({ page }) => {
  await mockApi(page);
  await page.goto("/documents/d1");
  await page.getByRole("button", { name: "Full screen" }).click();
  await expect
    .poll(async () => {
      const box = (await page.locator(".ws").boundingBox())!;
      return [box.x, box.y, box.width];
    })
    .toEqual([0, 0, page.viewportSize()!.width]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Full screen" })).toBeVisible();
});
