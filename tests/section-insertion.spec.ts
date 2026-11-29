import { test, expect, type Page } from "@playwright/test";

async function editor(page: Page, options: { fields?: boolean; reject?: boolean; saved?: boolean } = {}) {
  const insertions: Record<string, unknown>[] = [];
  const calls: string[] = [];
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/editor-session")) {
      return route.fulfill({ json: {
        session_id: "section-session", documentServerUrl: "/onlyoffice",
        document: { title: "Merged.docx" }, editorConfig: { mode: options.fields ? "edit" : "view" },
        edit_policy: "placeholders", placeholder_fields: options.fields ? 1 : 0,
        section_insertions: true,
      } });
    }
    if (path.endsWith("/insertion-locations")) {
      const changed = path.includes("/field-save/");
      return route.fulfill({ json: { sections: [
        { key: "0-heading", title: "Requirements", level: 1, positions: [
          { key: "0-heading", label: "After section heading" },
          { key: changed ? "1-saved" : "1-original", label: "After paragraph: Existing requirement" },
        ] },
        { key: "2-heading", title: "Deployment", level: 1, positions: [
          { key: "2-heading", label: "After section heading" },
          { key: "3-paragraph", label: "After paragraph: Deploy here" },
        ] },
      ] } });
    }
    if (path.endsWith("/save")) {
      calls.push("save");
      return route.fulfill({ json: options.saved ? { status: "saved", saved_version_id: "field-save" } : { status: "unchanged" } });
    }
    if (path.endsWith("/insert-content")) {
      calls.push(path);
      insertions.push(route.request().postDataJSON());
      return route.fulfill(options.reject
        ? { status: 422, json: { detail: "Choose a valid position within the selected section." } }
        : { json: { saved_version_id: "inserted-version" } });
    }
    return route.fulfill({ json: { status: "active" } });
  });
  await page.route("**/onlyoffice/web-apps/apps/api/documents/api.js", route => route.fulfill({
    contentType: "application/javascript",
    body: `window.DocsAPI={DocEditor:function(id,config){setTimeout(function(){config.events.onDocumentReady()},10);this.destroyEditor=function(){}}};`,
  }));
  await page.goto("/documents/doc/versions/version/edit?mode=edit&returnTo=%2Fprojects%2Fproject%2Fmerge");
  await page.getByText("Insert into a selected section", { exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Insertion section", exact: true })).toBeEnabled();
  return { insertions, calls };
}

test("insertion requires explicit section and position; changing section clears the position", async ({ page }) => {
  const { insertions } = await editor(page);
  const insert = page.getByRole("button", { name: "Insert paragraph", exact: true });
  await page.getByRole("textbox", { name: "Paragraph text" }).fill("New requirement");
  await expect(insert).toBeDisabled();
  await page.getByRole("combobox", { name: "Insertion section", exact: true }).selectOption("0-heading");
  await expect(insert).toBeDisabled();
  await page.getByRole("combobox", { name: "Insertion position", exact: true }).selectOption("1-original");
  await expect(insert).toBeEnabled();
  await page.locator("#onlyoffice-editor").hover();
  await expect(page.getByRole("combobox", { name: "Insertion position", exact: true })).toHaveValue("1-original");
  await page.getByRole("combobox", { name: "Insertion section", exact: true }).selectOption("2-heading");
  await expect(insert).toBeDisabled();
  await page.getByRole("combobox", { name: "Insertion position", exact: true }).selectOption("3-paragraph");
  await insert.click();
  await expect(page).toHaveURL(/versions\/inserted-version\/edit/);
  expect(insertions[0]).toMatchObject({ section: "2-heading", position: "3-paragraph", kind: "paragraph", text: "New requirement" });
});

test("field edits save before inserting and the same block is resolved in the saved version", async ({ page }) => {
  const { insertions, calls } = await editor(page, { fields: true, saved: true });
  await page.getByRole("combobox", { name: "Insertion section", exact: true }).selectOption("0-heading");
  await page.getByRole("combobox", { name: "Insertion position", exact: true }).selectOption("1-original");
  await page.getByRole("textbox", { name: "Paragraph text" }).fill("New requirement");
  await page.getByRole("button", { name: "Insert paragraph", exact: true }).click();
  await expect(page).toHaveURL(/versions\/inserted-version\/edit/);
  expect(calls).toEqual(["save", "/api/v1/versions/field-save/insert-content"]);
  expect(insertions[0].position).toBe("1-saved");
});

test("table content is submitted to the chosen position and rejected insertion remains retryable", async ({ page }) => {
  const { insertions } = await editor(page, { reject: true });
  await page.getByRole("combobox", { name: "Insertion section", exact: true }).selectOption("0-heading");
  await page.getByRole("combobox", { name: "Insertion position", exact: true }).selectOption("1-original");
  await page.getByRole("combobox", { name: "Content type" }).selectOption("table");
  await page.getByRole("textbox", { name: "Row 1, column 1" }).fill("Requirement");
  await page.getByRole("button", { name: "Insert table", exact: true }).click();
  await expect(page.getByText("Choose a valid position within the selected section.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Insert table", exact: true })).toBeEnabled();
  expect(insertions[0]).toMatchObject({ kind: "table", cells: [["Requirement", ""], ["", ""]] });
});

test("picture upload sends the image to the explicit section position", async ({ page }) => {
  const { insertions } = await editor(page);
  await page.getByRole("combobox", { name: "Insertion section", exact: true }).selectOption("0-heading");
  await page.getByRole("combobox", { name: "Insertion position", exact: true }).selectOption("1-original");
  await page.getByRole("combobox", { name: "Content type" }).selectOption("picture");
  const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5XcAAAAASUVORK5CYII=", "base64");
  await page.getByLabel("Picture (PNG or JPEG, up to 10 MB)").setInputFiles({ name: "picture.png", mimeType: "image/png", buffer: bytes });
  await page.getByRole("button", { name: "Insert picture", exact: true }).click();
  await expect(page).toHaveURL(/versions\/inserted-version\/edit/);
  expect(insertions[0]).toMatchObject({ kind: "picture", position: "1-original", image_base64: bytes.toString("base64") });
});
