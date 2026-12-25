// Template merge (FRS 3.4), against the contract in TEMPLATE_MERGE_API.md.
import { expect, test, type Page } from "@playwright/test";
import { meFor } from "./support/users";

const now = "2026-12-25T10:00:00+00:00";
const version = (id: string, label: string, templateId: string) => ({
  id, template_id: templateId, version_label: label, effective_date: "2026-12-01", change_note: null,
  size_bytes: 40000, section_count: 4, uploaded_by: "Temporary Admin", uploaded_at: now,
});
const templates = [
  { id: "t-ges", source: "GES", name: "Instrument spec", is_active: true, version_count: 2, latest_version: version("v-ges4", "Rev 4", "t-ges"), created_at: now },
  { id: "t-yma", source: "YMA", name: "Regional addendum", is_active: true, version_count: 1, latest_version: version("v-yma1", "Rev 1", "t-yma"), created_at: now },
];
const sources = [
  { template_version_id: "v-ges4", template_id: "t-ges", template: "Instrument spec", source: "GES", version_label: "Rev 4", position: 1 },
  { template_version_id: "v-yma1", template_id: "t-yma", template: "Regional addendum", source: "YMA", version_label: "Rev 1", position: 2 },
];
const options = [
  { section_id: "s-ges-2", template_version_id: "v-ges4", source: "GES", template: "Instrument spec", version_label: "Rev 4", number: "2" },
  { section_id: "s-yma-1", template_version_id: "v-yma1", source: "YMA", template: "Regional addendum", version_label: "Rev 1", number: "1" },
];
const section = (key: string, number: string, title: string, source = "GES", kept_both = false) => ({
  key, level: 1, number, title, source, version_label: source === "GES" ? "Rev 4" : "Rev 1", kept_both,
});

function detail(choice: null | { choice: string; chosen_section_id: string | null }, status = "draft") {
  const both = choice?.choice === "both" || !choice;
  return {
    id: "mg1", name: "Spec with addendum", status, sources, conflict_count: 1, open_conflicts: choice ? 0 : 1,
    created_by: "Temporary Admin", created_at: now, saved_at: status === "saved" ? now : null,
    url: status === "saved" ? "/files/mg1" : null, error: null,
    conflicts: [{ section_title: "Scope of Supply", options, choice: choice?.choice ?? null, chosen_section_id: choice?.chosen_section_id ?? null,
      decided_by: choice ? "Temporary Admin" : null, decided_at: choice ? now : null }],
    sections: [
      section("a", "1", "Introduction"),
      ...(both
        ? [section("b", "2", "Scope of Supply", "GES", true), section("c", "3", "Scope of Supply", "YMA", true)]
        : [section("b", "2", "Scope of Supply", choice!.chosen_section_id === "s-yma-1" ? "YMA" : "GES")]),
      section("d", both ? "4" : "3", "Regional Requirements", "YMA"),
    ],
  };
}

async function mockApi(page: Page, start: ReturnType<typeof detail> = detail(null)) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  let current = start;
  let jobPolls = 0;
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api\/v1/, "");
    const method = request.method();
    const body = request.postData() ? JSON.parse(request.postData()!) : null;
    calls.push({ method, path, body });
    const json = (value: unknown, status = 200) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(value) });
    if (path === "/auth/me") return json(meFor("admin"));
    if (path === "/templates") return json(templates);
    if (path === "/templates/t-ges/versions") return json([version("v-ges4", "Rev 4", "t-ges"), version("v-ges3", "Rev 3", "t-ges")]);
    if (path === "/templates/t-yma/versions") return json([version("v-yma1", "Rev 1", "t-yma")]);
    if (path === "/template-merges" && method === "GET") {
      const { conflicts: _c, sections: _s, ...row } = current;
      return json([row, { ...row, id: "mg0", name: "Older merge", status: "saved", open_conflicts: 0, saved_at: now, url: "/files/mg0" }]);
    }
    if (path === "/template-merges" && method === "POST") return json(current, 201);
    if (path === "/template-merges/mg1" && method === "GET") return json(current);
    if (path === "/template-merges/mg1/choices") {
      const [first] = body as { choice: string; chosen_section_id: string | null }[];
      current = detail(first);
      return json(current);
    }
    if (path === "/template-merges/mg1/save")
      return json({ id: "j9", kind: "template_merge", status: "queued", url: null, stuck: false, error: null, created_at: now }, 202);
    if (path === "/jobs/j9") {
      jobPolls += 1;
      if (jobPolls < 2) return json({ id: "j9", kind: "template_merge", status: "running", url: null, stuck: false, error: null, created_at: now });
      current = { ...current, status: "saved", saved_at: now, url: "/files/mg1" };
      return json({ id: "j9", kind: "template_merge", status: "succeeded", url: "/files/mg1", stuck: false, error: null, created_at: now, finished_at: now });
    }
    return json([]);
  });
  return calls;
}

test("the merge history lists merges with their sources and status", async ({ page }) => {
  await mockApi(page);
  await page.goto("/admin/template-merges");
  const draft = page.getByRole("row", { name: /Spec with addendum/ });
  await expect(draft).toContainText("GES · Instrument spec · Rev 4");
  await expect(draft).toContainText("YMA · Regional addendum · Rev 1");
  await expect(draft).toContainText("0 of 1 decided");
  await expect(draft).toContainText("Draft");
  await expect(draft.getByRole("button", { name: "Delete" })).toBeVisible();
  const saved = page.getByRole("row", { name: /Older merge/ });
  await expect(saved).toContainText("Saved");
  await expect(saved.getByRole("link", { name: "Download" })).toBeVisible();
  await expect(saved.getByRole("button", { name: "Delete" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Template merge" })).toBeVisible();
});

test("a new merge takes two or more versions in order", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/admin/template-merges");
  await page.getByRole("button", { name: "＋ New merge" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill("Spec with addendum");
  await dialog.getByRole("checkbox", { name: /Regional addendum/ }).check();
  await dialog.getByRole("button", { name: "Start merge" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Choose at least two templates to merge.");
  await dialog.getByRole("checkbox", { name: /Instrument spec/ }).check();
  await dialog.getByLabel("Version of Instrument spec").selectOption("v-ges3");
  await dialog.getByRole("button", { name: "Move Instrument spec up" }).click();
  await dialog.getByRole("button", { name: "Start merge" }).click();
  await expect(page).toHaveURL(/\/admin\/template-merges\/mg1$/);
  expect(calls.find((call) => call.method === "POST" && call.path === "/template-merges")?.body).toEqual({
    name: "Spec with addendum", template_version_ids: ["v-ges3", "v-yma1"],
  });
});

test("the Admin picks one or keeps both, sees the preview, then saves", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/admin/template-merges/mg1");
  const preview = page.getByRole("list", { name: "Merged sections" });
  await expect(preview.getByRole("listitem")).toHaveCount(4);
  const save = page.getByRole("button", { name: "Save merge" });
  await expect(save).toBeDisabled();
  await expect(page.getByText("Choose for 1 more section first.")).toBeVisible();

  const conflict = page.getByRole("group", { name: "Scope of Supply" });
  await conflict.getByRole("radio", { name: /Keep YMA · Rev 1/ }).check();
  await expect(page.getByText("Save your choices to update the preview first.")).toBeVisible();
  await page.getByRole("button", { name: "Save choices" }).click();
  await expect(page.getByText("Your choices were saved.")).toBeVisible();
  await expect(preview.getByRole("listitem")).toHaveCount(3);
  await expect(preview).toContainText("YMA · Rev 1");
  expect(calls.find((call) => call.path === "/template-merges/mg1/choices")?.body).toEqual([
    { section_title: "Scope of Supply", choice: "pick", chosen_section_id: "s-yma-1" },
  ]);

  await conflict.getByRole("radio", { name: "Keep both" }).check();
  await page.getByRole("button", { name: "Save choices" }).click();
  await expect(preview.getByRole("listitem")).toHaveCount(4);
  await expect(preview.getByText("Kept both")).toHaveCount(2);

  await save.click();
  await expect(page.getByRole("button", { name: "Merging…" })).toBeVisible();
  await expect(page.getByText("Spec with addendum was saved.")).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole("link", { name: "Download" })).toBeVisible();
  await expect(conflict.getByRole("radio", { name: "Keep both" })).toBeDisabled();
});

test("a saved merge shows who decided each section", async ({ page }) => {
  await mockApi(page, detail({ choice: "pick", chosen_section_id: "s-ges-2" }, "saved"));
  await page.goto("/admin/template-merges/mg1");
  await expect(page.getByRole("group", { name: "Scope of Supply" })).toContainText("Decided by Temporary Admin");
  await expect(page.getByRole("button", { name: "Save merge" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "View merged file" })).toBeVisible();
});
