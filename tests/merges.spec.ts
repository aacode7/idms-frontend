import { expect, test, type Page } from "@playwright/test";
import { meFor } from "./support/users";

type Call = { method: string; path: string; body: unknown };
const now = "2026-12-26T10:00:00+00:00";
const version = (id: string, template_id: string, version_label: string) => ({ id, template_id, version_label, effective_date: "2026-11-01", change_note: null, size_bytes: 120000, section_count: 4, uploaded_by: "Asha", uploaded_at: now });
const template = (id: string, source: string, name: string, latest: ReturnType<typeof version>) => ({ id, source, name, is_active: true, version_count: 1, latest_version: latest, created_at: now });
const v1 = version("v1", "t1", "R6");
const v2 = version("v2", "t2", "R2");
const sources = [
  { version_id: "v1", template_id: "t1", source: "GES", template: "FDS", version_label: "R6" },
  { version_id: "v2", template_id: "t2", source: "YMA", template: "Loop Check", version_label: "R2" },
];
const part = (id: string, version_id: string, title: string) => ({ id, version_id, number: null, title, excerpt: `How ${title} starts in ${version_id}.`, pictures: 0 });
const compared = [
  { key: "Front matter", parent_key: null, title: "Front matter", level: 0, is_front_matter: true, same_content: true, sections: [part("a0", "v1", "Front matter"), part("b0", "v2", "Front matter")] },
  { key: "Introduction", parent_key: null, title: "Introduction", level: 1, is_front_matter: false, same_content: false, sections: [part("a1", "v1", "Introduction"), part("b1", "v2", "Introduction")] },
  { key: "Introduction › Purpose", parent_key: "Introduction", title: "Purpose", level: 2, is_front_matter: false, same_content: false, sections: [part("a2", "v1", "Purpose"), part("b2", "v2", "Purpose")] },
  { key: "Testing", parent_key: null, title: "Testing", level: 1, is_front_matter: false, same_content: null, sections: [part("b3", "v2", "Testing")] },
];
const draft = {
  id: "m1", name: "FDS + Loop Check", status: "draft", is_built: true, sources, result: null, created_by: "Asha", created_at: now, saved_at: null,
  choices: [{ key: "Introduction", choice: "keep_one", chosen_section_id: "b1", chosen_version_id: "v2" }],
  sections: [
    { id: "a0", version_id: "v1", title: "Front matter", level: 0, number: null, is_front_matter: true, is_mandatory: false },
    { id: "b1", version_id: "v2", title: "Introduction", level: 1, number: "1", is_front_matter: false, is_mandatory: true },
  ],
};
const saved = { ...draft, name: "Joined", status: "saved", saved_at: now, result: { version_id: "v9", template_id: "t9", source: "GES", template: "Joined", version_label: "1.0" } };

async function mockApi(page: Page, role: "admin" | "editor" = "admin") {
  const calls: Call[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api\/v1/, "");
    const method = request.method();
    const body = request.postData() ? JSON.parse(request.postData()!) : null;
    calls.push({ method, path, body });
    const json = (value: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(value) });
    if (path === "/auth/me") return json(meFor(role));
    if (path === "/templates") return json([template("t1", "GES", "FDS", v1), template("t2", "YMA", "Loop Check", v2)]);
    if (path === "/templates/t1/versions") return json([v1]);
    if (path === "/templates/t2/versions") return json([v2]);
    if (path === "/template-merges/compare") return json({ sources, sections: compared });
    if (path === "/template-merges" && method === "GET") return json([draft, { ...saved, id: "m2" }]);
    if (path === "/template-merges" && method === "POST") return json(draft, 201);
    if (path === "/template-merges/m1/save") return json({ ...saved, warnings: [] });
    if (path === "/template-merges/m1" && method === "DELETE") return route.fulfill({ status: 204 });
    if (path.startsWith("/template-merges/m1")) return json(draft);
    return json([]);
  });
  return calls;
}

async function toStepTwo(page: Page) {
  await page.goto("/admin/merges/new");
  await page.getByLabel("Template 1", { exact: true }).selectOption("t1");
  await page.getByLabel("Template 2", { exact: true }).selectOption("t2");
  await page.getByRole("button", { name: "Next", exact: true }).click();
}

test("Document merge is in the menu, and its history shows what became of each merge", async ({ page }) => {
  await mockApi(page);
  await page.goto("/admin/merges");
  await expect(page.getByRole("link", { name: "Document merge", exact: true })).toHaveAttribute("aria-current", "page");
  const rows = page.getByRole("table", { name: "Merge history" }).getByRole("row");
  await expect(rows).toHaveCount(3);
  await expect(rows.filter({ hasText: "Joined" })).toContainText("GES FDS R6");
  await expect(rows.filter({ hasText: "Joined" }).getByRole("button", { name: "Delete" })).toHaveCount(0);
  await rows.filter({ hasText: "Draft" }).getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete draft" }).click();
  await expect(rows).toHaveCount(2);
});

test("every same section needs a choice before the document is made", async ({ page }) => {
  const calls = await mockApi(page);
  await toStepTwo(page);
  const make = page.getByRole("button", { name: "Make merged document" });
  await expect(page.getByRole("heading", { name: "2 sections need your choice" })).toBeVisible();
  await expect(page.getByText("0 of 2 chosen")).toBeVisible();
  await expect(page.getByText("How Introduction starts in v2.")).toBeVisible();
  await expect(page.getByText("1 section is exactly the same")).toBeVisible();
  await expect(make).toBeDisabled();
  await page.getByRole("radiogroup", { name: "Keep for Introduction" }).getByRole("radio", { name: "Keep Loop Check" }).check();
  await expect(page.getByText("1 of 2 chosen")).toBeVisible();
  await page.getByRole("radiogroup", { name: "Keep for Purpose" }).getByRole("radio", { name: "Keep FDS" }).check();
  await expect(page.getByText("All done. You can make the document.")).toBeVisible();
  await make.click();
  await page.waitForURL("**/admin/merges/m1");
  const sent = calls.find((call) => call.path === "/template-merges" && call.method === "POST")?.body;
  expect(sent).toEqual({
    version_ids: ["v1", "v2"],
    choices: [
      { key: "Front matter", choice: "keep_one", chosen_section_id: "a0" },
      { key: "Introduction", choice: "keep_one", chosen_section_id: "b1" },
      { key: "Introduction › Purpose", choice: "keep_one", chosen_section_id: "a2" },
    ],
  });
  expect(calls.some((call) => call.path === "/template-merges/m1/build")).toBe(true);
});

test("one click answers everything that is left", async ({ page }) => {
  await mockApi(page);
  await toStepTwo(page);
  await page.getByRole("button", { name: "Keep Loop Check for the rest" }).click();
  await expect(page.getByRole("radiogroup", { name: "Keep for Purpose" }).getByRole("radio", { name: "Keep Loop Check" })).toBeChecked();
  await expect(page.getByRole("button", { name: "Make merged document" })).toBeEnabled();
});

test("keeping both of a chapter settles the sections inside it", async ({ page }) => {
  const calls = await mockApi(page);
  await toStepTwo(page);
  await page.getByRole("radiogroup", { name: "Keep for Introduction" }).getByLabel("Keep both").check();
  await expect(page.getByRole("radiogroup", { name: "Keep for Purpose" })).toHaveCount(0);
  await page.getByRole("button", { name: /Whole document/ }).click();
  await expect(page.getByRole("list", { name: "Whole document" }).getByRole("listitem")).toHaveCount(4);
  await page.getByRole("button", { name: "Make merged document" }).click();
  await page.waitForURL("**/admin/merges/m1");
  const sent = calls.find((call) => call.path === "/template-merges" && call.method === "POST")?.body as { choices: { key: string }[] };
  expect(sent.choices.map((row) => row.key)).toEqual(["Front matter", "Introduction"]);
});

test("a draft is saved as a new template", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/admin/merges/m1");
  await expect(page.getByRole("button", { name: "Open preview" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Merged document" })).toContainText("IntroductionMandatoryLoop Check");
  await page.getByLabel("Template name").fill("Joined");
  await page.getByRole("button", { name: "Save template" }).click();
  await expect(page.getByText("Joined is now in Source templates")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open the template" })).toHaveAttribute("href", "/admin/templates/t9");
  expect(calls.find((call) => call.path === "/template-merges/m1/save")?.body).toMatchObject({
    source: "GES", name: "Joined", version_label: "1.0", change_note: "Merged from GES FDS R6 and YMA Loop Check R2.",
  });
});

test("a refused name is explained beside the form", async ({ page }) => {
  await mockApi(page);
  await page.route("**/api/v1/template-merges/m1/save", (route) =>
    route.fulfill({ status: 409, json: { detail: "This source already has a template with this name." } }));
  await page.goto("/admin/merges/m1");
  await page.getByLabel("Template name").fill("FDS");
  await page.getByRole("button", { name: "Save template" }).click();
  await expect(page.getByRole("region", { name: "Then save it as a new template" }).getByRole("alert")).toContainText("already has a template");
});

test("an Editor sees the history but cannot merge", async ({ page }) => {
  await mockApi(page, "editor");
  await page.goto("/admin/merges");
  await expect(page.getByRole("table", { name: "Merge history" })).toBeVisible();
  await expect(page.getByRole("link", { name: "＋ New merge" })).toHaveCount(0);
  await page.goto("/admin/merges/new");
  await expect(page.getByText("Your role cannot merge templates.")).toBeVisible();
});
