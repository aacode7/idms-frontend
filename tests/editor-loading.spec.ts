import { test, expect } from "@playwright/test";

test("a late field plugin never turns a ready document into a retry error", async ({ page }) => {
  let sectionRequests = 0;
  let sessionRequests = 0;
  await page.route("**/api/v1/**", async route => {
    const url = route.request().url();
    if (url.endsWith("/editable-sections")) {
      sectionRequests++;
      await route.fulfill({ json: [] });
    } else if (url.endsWith("/editor-session")) {
      sessionRequests++;
      await route.fulfill({ json: {
        session_id: "slow-session", documentServerUrl: "/onlyoffice", edit_policy: "placeholders", initial_merge: true,
        document: { title: "Merged document.docx" },
        editorConfig: { mode: "edit", plugins: { autostart: ["idms-fields"] } },
        placeholder_fields: 1, placeholders_skipped: [],
        placeholder_items: [{ index: 0, tag: "idms-ph-0", part: "body", label: "Client", value: "Client", changed: false }],
      } });
    } else {
      await route.fulfill({ json: { status: "active" } });
    }
  });
  await page.route("**/onlyoffice/web-apps/apps/api/documents/api.js", route => route.fulfill({
    contentType: "application/javascript",
    body: "window.editorConstructions=0;window.DocsAPI={DocEditor:function(id,config){window.editorConstructions++;setTimeout(function(){config.events.onDocumentReady()},10);this.destroyEditor=function(){}}};",
  }));
  await page.clock.install();
  await page.goto("/documents/doc/versions/version/edit?mode=edit&initialMerge=1");
  await expect(page.getByText("Loading editor tools…", {exact: true})).toBeVisible();

  await page.clock.fastForward(65_000);
  await expect(page.getByText("Loading editor tools…", {exact: true})).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);

  await page.evaluate(() => window.postMessage({ type: "idms-fields-ready", sessionId: "slow-session", editable: true }, location.origin));
  await expect(page.locator(".editor-loading")).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Go to field" })).toBeEnabled();
  // Polling, slow-load updates and form edits must not recreate this document.
  await page.getByRole("textbox", { name: "Merged document name" }).fill("Updated name");
  await page.getByRole("textbox", { name: "Change summary" }).fill("Updated fields");
  await page.clock.fastForward(15_000);
  expect(sectionRequests).toBe(1);
  expect(sessionRequests).toBe(1);
  expect(await page.evaluate(() => (window as Window & { editorConstructions?: number }).editorConstructions)).toBe(1);
});
