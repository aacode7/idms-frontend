import { test, expect } from "@playwright/test";

test("a late field plugin never turns a ready document into a retry error", async ({ page }) => {
  await page.route("**/api/v1/**", async route => {
    const url = route.request().url();
    if (url.endsWith("/editable-sections")) {
      await route.fulfill({ json: [] });
    } else if (url.endsWith("/editor-session")) {
      await route.fulfill({ json: {
        session_id: "slow-session", documentServerUrl: "/onlyoffice", edit_policy: "placeholders",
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
    body: "window.DocsAPI={DocEditor:function(id,config){setTimeout(function(){config.events.onDocumentReady()},10);this.destroyEditor=function(){}}};",
  }));
  await page.clock.install();
  await page.goto("/documents/doc/versions/version/edit?mode=edit");
  await expect(page.getByText("Preparing editor tools…")).toBeVisible();

  await page.clock.fastForward(65_000);
  await expect(page.getByText("Preparing editor tools…")).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);

  await page.evaluate(() => window.postMessage({ type: "idms-fields-ready", sessionId: "slow-session", editable: true }, location.origin));
  await expect(page.locator(".editor-loading")).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Go to field" })).toBeEnabled();
});
