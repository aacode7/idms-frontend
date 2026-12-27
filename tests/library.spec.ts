import { expect, test, type Page } from "@playwright/test";
import { meFor } from "./support/users";

type Call = { method: string; path: string; query: string; body: unknown };
const now = "2026-12-24T10:00:00+00:00";

const version = { id: "v1", template_id: "t1", version_label: "Rev 4", effective_date: "2026-11-01", change_note: "New safety chapter", size_bytes: 120000, section_count: 4, uploaded_by: "Temporary Admin", uploaded_at: now };
const template = { id: "t1", source: "GES", name: "Instrument Datasheet", is_active: true, version_count: 1, latest_version: version, created_at: now };
const sections = [
  { id: "s0", parent_id: null, position: 1, level: 0, number: null, title: "Front matter", is_mandatory: false, is_front_matter: true, used_in_mappings: false },
  { id: "s1", parent_id: null, position: 2, level: 1, number: "1", title: "Introduction", is_mandatory: true, is_front_matter: false, used_in_mappings: true },
  { id: "s2", parent_id: "s1", position: 3, level: 2, number: "1.1", title: "Purpose", is_mandatory: false, is_front_matter: false, used_in_mappings: false },
  { id: "s3", parent_id: null, position: 4, level: 1, number: "2", title: "Safety", is_mandatory: true, is_front_matter: false, used_in_mappings: false },
];
const label = (s: (typeof sections)[number]) => ({ source_section_id: s.id, source_title: s.title, source_number: s.number, source_level: s.level, template_version_id: "v1", template: "Instrument Datasheet", template_source: "GES", version_label: "Rev 4" });

async function mockApi(page: Page) {
  const calls: Call[] = [];
  await page.route("**/onlyoffice/web-apps/apps/api/documents/api.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.DocsAPI = { DocEditor: function (id, config) {
        window.__viewerConfig = config;
        document.getElementById(id).textContent = "Viewer: " + config.document.title;
        setTimeout(function () { config.events.onDocumentReady(); }, 10);
        this.destroyEditor = function () {};
      } };`,
    }),
  );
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
    const viewer = (title: string) => json({ config: { document: { title, key: "k" }, documentType: "word", token: "signed" }, document_server_url: "/onlyoffice", download_url: "/files/x.docx" });
    if (path === "/auth/me") return json(meFor("admin"));
    if (path === "/templates") return json([template]);
    if (path === "/templates/t1/versions" && method === "GET") return json([version]);
    if (path === "/templates/t1/versions" && method === "POST")
      return json({ ...version, id: "v2", version_label: "Rev 5", warnings: ["No headings were found, so the whole file became one front-matter section."], sections: [sections[0]] }, 201);
    if (path === "/template-versions/v1") return json({ ...version, template, sections });
    if (path === "/template-versions/v1/preview") return viewer("Instrument Datasheet Rev 4.docx");
    if (path === "/template-sections/s3" && method === "PUT")
      return json(sections.map((s) => (s.id === "s3" ? { ...s, is_mandatory: (body as { is_mandatory: boolean }).is_mandatory } : s)));
    if (path === "/master-data/customer-types") return json([{ id: "ct1", name: "EPC", is_active: true }]);
    if (path === "/master-data/scopes") return json([{ id: "sc1", name: "Instrumentation", is_active: true }]);
    if (path === "/mappings/check") {
      const items = body as { source_section_id: string | null; title: string }[];
      const used = items.map((item) => item.source_section_id);
      return json({
        duplicates: [],
        unmapped: sections.filter((s) => s.level > 0 && !used.includes(s.id)).map(label),
        missing_mandatory: sections.filter((s) => s.is_mandatory && !used.includes(s.id)).map(label),
        new_sections: items.filter((item) => !item.source_section_id).map((item) => item.title),
        unknown_sections: [],
      });
    }
    if (path === "/mappings" && method === "POST") return json({ id: "m9", check: { duplicates: [], unmapped: [], missing_mandatory: [], new_sections: [], unknown_sections: [] } }, 201);
    if (path === "/mappings" && method === "GET")
      return json([{ id: "m1", document_name: "Instrument Datasheet", customer_type_id: "ct1", customer_type: "EPC", scopes: [{ id: "sc1", name: "Instrumentation" }], cloned_from_id: null, is_active: true, item_count: 3, created_by: null, created_at: now, updated_at: now, documents_using: 2 }]);
    if (path === "/mappings/m1" && method === "DELETE") return json({ detail: "In use." }, 409);
    if (path === "/cover-sheets" && method === "GET")
      return json([{ id: "c1", name: "ADNOC cover", kind: "project", customer_type_id: null, customer_type: null, placeholder_fields: ["Project Name", "Client Logo"], unknown_fields: ["Client Logo"], is_active: true, used_by_projects: ["Habshan Upgrade"], uploaded_by: "Temporary Admin", uploaded_at: now }]);
    if (path === "/cover-sheets/c1/preview") return viewer(url.searchParams.get("project_id") ? "ADNOC cover - Habshan Upgrade.docx" : "ADNOC cover.docx");
    if (path === "/cover-sheets/c1" && method === "DELETE") return json({ detail: "In use." }, 409);
    if (path === "/projects") return json([{ id: "p1", name: "Habshan Upgrade" }]);
    return json([]);
  });
  return calls;
}

test("a template shows its versions and section tree", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/admin/templates/t1");
  await expect(page.getByRole("heading", { name: "Instrument Datasheet" })).toBeVisible();
  const tree = page.getByRole("list", { name: "Sections" });
  await expect(tree).toContainText("Front matter");
  await expect(tree).toContainText("1.1Purpose");
  await page.getByLabel("Safety is mandatory").uncheck();
  expect(calls.find((call) => call.path === "/template-sections/s3")?.body).toEqual({ is_mandatory: false });
  await expect(page.getByLabel("Safety is mandatory")).not.toBeChecked();
});

test("the section tree searches, folds and shows each number once", async ({ page }) => {
  await mockApi(page);
  const numbered = [
    { ...sections[0], id: "n1", parent_id: null, level: 1, number: "1", title: "1\tIntroduction", is_mandatory: false },
    { ...sections[0], id: "n2", parent_id: "n1", level: 2, number: "1.1", title: "1.1\tPurpose", is_mandatory: true },
    { ...sections[0], id: "n3", parent_id: null, level: 1, number: "2", title: "2\tSafety", is_mandatory: false },
  ];
  await page.route("**/api/v1/template-versions/v1", (route) => route.fulfill({ json: { ...version, template, sections: numbered } }));
  await page.goto("/admin/templates/t1");
  const rows = page.getByRole("list", { name: "Sections" }).getByRole("listitem");
  await expect(rows).toHaveCount(3);
  await expect(rows.first().locator(".tpl-title")).toHaveText(/^1Introduction/);
  await page.getByRole("button", { name: "Close Introduction" }).click();
  await expect(rows).toHaveCount(2);
  await page.getByLabel("Search sections").fill("1.1 pur");
  await expect(rows).toHaveCount(1);
  await page.getByLabel("Search sections").fill("");
  await page.getByLabel("Only mandatory (1)").check();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Purpose");
});

test("a refused upload says why inside the window", async ({ page }) => {
  await mockApi(page);
  await page.route("**/api/v1/templates/t1/versions", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 409, json: { detail: "This template already has a version Rev 4. Give this one another label." } })
      : route.fallback(),
  );
  await page.goto("/admin/templates/t1");
  await page.getByRole("button", { name: "＋ Upload version" }).click();
  await page.getByLabel("Word file (.docx)").setInputFiles({ name: "a.docx", mimeType: "application/octet-stream", buffer: Buffer.from("PK") });
  await page.getByLabel("Version label").fill("rev 4");
  await page.getByRole("button", { name: "Upload version", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("already has a version Rev 4");
});

test("the template list filters by source and searches", async ({ page }) => {
  await mockApi(page);
  const later = { ...template, id: "t2", source: "YMA", name: "Loop Check", latest_version: { ...version, effective_date: "2099-01-01" } };
  await page.route("**/api/v1/templates", (route) => route.fulfill({ json: [template, later] }));
  await page.goto("/admin/templates");
  const rows = page.getByRole("table", { name: "Source templates" }).getByRole("row");
  await expect(rows).toHaveCount(3);
  await page.getByRole("button", { name: /^YMA/ }).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText("Not in effect yet");
  await page.getByRole("button", { name: /^All/ }).click();
  await page.getByLabel("Search templates").fill("datasheet");
  await expect(rows).toHaveCount(2);
});

test("uploading a version shows the engine's warnings", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/admin/templates/t1");
  await page.getByRole("button", { name: "＋ Upload version" }).click();
  await page.getByLabel("Word file (.docx)").setInputFiles({ name: "rev5.docx", mimeType: "application/octet-stream", buffer: Buffer.from("PK") });
  await page.getByLabel("Version label").fill("Rev 5");
  await page.getByRole("button", { name: "Upload version", exact: true }).click();
  await expect(page.getByText("No headings were found")).toBeVisible();
  await expect(page.getByText("Version Rev 5 was split into 1 section.")).toBeVisible();
  expect(calls.some((call) => call.method === "POST" && call.path === "/templates/t1/versions")).toBe(true);
});

test("a version opens in the read-only ONLYOFFICE viewer", async ({ page }) => {
  await mockApi(page);
  await page.goto("/admin/templates/t1");
  await page.getByRole("button", { name: "Preview", exact: true }).first().click();
  const viewer = page.getByRole("dialog", { name: /Preview of/ });
  await expect(viewer).toContainText("Viewer: Instrument Datasheet Rev 4.docx");
  await expect(viewer.getByRole("link", { name: "Download" })).toHaveAttribute("href", "/files/x.docx");
  expect(await page.evaluate(() => (window as unknown as { __viewerConfig: { token: string } }).__viewerConfig.token)).toBe("signed");
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
});

test("the mapping builder adds sections, checks and saves the outline", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/admin/mappings/new");
  await page.getByLabel("Document name").fill("Instrument Datasheet");
  await page.getByLabel("Customer type").selectOption("ct1");
  await page.getByLabel("Instrumentation").check();
  await page.getByRole("button", { name: "Add Introduction with subsections" }).click();
  const check = page.getByRole("complementary", { name: "Check" });
  await expect(check).toContainText("Missing mandatory (1)");
  await expect(check).toContainText("GES 2 Safety");
  await page.getByRole("button", { name: "Add Safety", exact: true }).click();
  await page.getByRole("button", { name: "＋ New empty section" }).click();
  await page.getByLabel("Section 4 title").fill("Vendor data");
  await page.getByRole("button", { name: "Indent Vendor data" }).click();
  await expect(page.getByRole("list", { name: "Outline" }).locator("b")).toHaveText(["1", "1.1", "2", "2.1"]);
  await expect(check).toContainText("No duplicates and no missing mandatory sections.");
  await expect(check).toContainText("New empty sections (1)");
  await page.getByRole("button", { name: "Save mapping" }).click();
  await expect(page).toHaveURL(/\/admin\/mappings\/m9$/);
  expect(calls.find((call) => call.method === "POST" && call.path === "/mappings")?.body).toEqual({
    document_name: "Instrument Datasheet",
    customer_type_id: "ct1",
    scope_ids: ["sc1"],
    is_active: true,
    items: [
      { title: "Introduction", level: 1, source_section_id: "s1" },
      { title: "Purpose", level: 2, source_section_id: "s2" },
      { title: "Safety", level: 1, source_section_id: "s3" },
      { title: "Vendor data", level: 2, source_section_id: null },
    ],
  });
});

test("an empty mapping page says what to add first, not that the check passed", async ({ page }) => {
  await mockApi(page);
  for (const path of ["templates", "mappings", "master-data/customer-types", "master-data/scopes"])
    await page.route(new RegExp(`/api/v1/${path}(\\?.*)?$`), (route) => route.fulfill({ json: [] }));
  await page.goto("/admin/mappings");
  await expect(page.getByLabel("Mappings", { exact: true })).toContainText("No mappings yet.");
  const add = page.getByRole("link", { name: "New mapping" });
  expect((await add.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  await page.getByPlaceholder("Search by document name…").fill("zzz");
  await expect(page.getByLabel("Mappings", { exact: true })).toContainText("No mapping matches.");
  await add.click();
  const check = page.getByRole("complementary", { name: "Check" });
  await expect(check).toContainText("Add sections to check the outline.");
  await expect(check).not.toContainText("No duplicates");
  const notes = page.getByRole("note");
  await expect(notes).toHaveText([/No customer type exists yet/, /No scope exists yet/, /No active template exists yet/]);
  await expect(notes.nth(2).getByRole("link")).toHaveAttribute("href", "/admin/templates");
});

test("a heading's own number is not shown twice", async ({ page }) => {
  await mockApi(page);
  const numbered = sections.map((s) => (s.number ? { ...s, title: `${s.number}\t${s.title}` } : s));
  await page.route("**/api/v1/template-versions/v1", (route) => route.fulfill({ json: { ...version, template, sections: numbered } }));
  await page.goto("/admin/mappings/new");
  await page.getByRole("button", { name: "Add Safety", exact: true }).click();
  await expect(page.getByLabel("Section 1 title")).toHaveValue("Safety");
  await expect(page.locator(".map-source .map-title").nth(2)).toHaveText(/^1\.1\s*Purpose\s*$/);
});

test("the outline shows long names in full and its buttons when pointed at", async ({ page }) => {
  await mockApi(page);
  await page.goto("/admin/mappings/new");
  await page.getByRole("button", { name: "Add Front matter", exact: true }).click();
  await page.getByRole("button", { name: "Add Safety", exact: true }).click();
  const outline = page.getByRole("list", { name: "Outline" });
  // Front matter has no number.
  await expect(outline.locator("b")).toHaveText(["1"]);
  const title = page.getByLabel("Section 2 title");
  await title.fill("Field control stations, human interface stations and input and output node assignment for every process area of the plant");
  expect(await title.evaluate((box) => box.scrollWidth <= box.clientWidth && box.scrollHeight <= box.clientHeight)).toBe(true);
  // It wraps to more lines and stays inside the box.
  const [box, list] = [(await title.boundingBox())!, (await outline.boundingBox())!];
  expect(box.x + box.width).toBeLessThanOrEqual(list.x + list.width);
  expect(box.height).toBeGreaterThan(40);
  await title.press("Enter");
  await expect(title).not.toHaveValue(/\n/);
  await page.getByLabel("Document name").click();
  await page.mouse.move(0, 0);
  const remove = page.getByRole("button", { name: /^Remove Field control/ });
  await expect(remove).toHaveCSS("opacity", "0");
  await title.hover();
  await expect(remove).toHaveCSS("opacity", "1");
});

test("outline levels never skip a level", async ({ page }) => {
  await mockApi(page);
  await page.goto("/admin/mappings/new");
  await page.getByRole("button", { name: "Add Purpose", exact: true }).click();
  // A level 2 section added first becomes level 1.
  await expect(page.getByRole("button", { name: "Outdent Purpose" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Indent Purpose" })).toBeDisabled();
});

test("deleting a mapping in use explains why", async ({ page }) => {
  await mockApi(page);
  await page.goto("/admin/mappings");
  await expect(page.getByRole("row", { name: /Instrument Datasheet/ })).toContainText("Instrumentation");
  await page.getByRole("button", { name: /^More for / }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete mapping" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Deactivate it instead");
});

test("cover sheets warn about placeholders IDMS cannot fill and preview with a project", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/admin/cover-sheets");
  await expect(page.getByRole("note")).toContainText("IDMS cannot fill: Client Logo");
  await expect(page.getByText("Placeholders IDMS fills")).toHaveCount(0);
  await page.getByRole("button", { name: "Preview" }).click();
  await page.getByLabel("Fill in the values of").selectOption("p1");
  await page.getByRole("button", { name: "Open preview" }).click();
  await expect(page.getByRole("dialog", { name: /Preview of/ })).toContainText("ADNOC cover - Habshan Upgrade.docx");
  expect(calls.find((call) => call.path === "/cover-sheets/c1/preview")?.query).toBe("?project_id=p1");
});
