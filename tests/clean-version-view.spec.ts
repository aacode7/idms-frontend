import { test, expect } from "@playwright/test";

const versions = [2, 1].map((number) => ({
  id: `v${number}`,
  version_number: number,
  is_latest: number === 2,
  created_at: "2026-12-09T00:00:00Z",
  created_by: "Tester",
  description: `Saved version ${number}`,
}));

test("project version rows offer View alongside Open in editor", async ({
  page,
}) => {
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({
      json: path.endsWith("/versions")
        ? versions
        : path.endsWith("/documents")
          ? [
              {
                id: "doc",
                project_id: "project",
                filename: "Merged.docx",
                role: "generated",
                status: "completed",
                version_id: "v2",
                size_bytes: 123,
              },
            ]
          : { id: "project", name: "Project", document_count: 1 },
    });
  });
  await page.goto("/projects/project");
  for (const version of versions) {
    const row = page
      .locator(".generated-document li")
      .filter({ hasText: `Version ${version.version_number}` });
    await expect(
      row.getByRole("link", { name: "View", exact: true }),
    ).toHaveAttribute("href", `/documents/doc/versions/${version.id}/view`);
    await expect(
      row.getByRole("link", { name: "Open in editor →" }),
    ).toBeVisible();
  }
});

test("version history opens the selected historical version in the clean viewer", async ({
  page,
}) => {
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ json: versions }),
  );
  await page.goto("/documents/doc/versions");
  await page.getByText("Document version 1", { exact: true }).click();
  await page.getByRole("button", { name: "View", exact: true }).click();
  await expect(page).toHaveURL(/\/documents\/doc\/versions\/v1\/view$/);
});

test("clean viewer loads a view session without editing tools", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route("**/api/v1/**", (route) => {
    // The sign-in check is answered as by a server without sign-in.
    if (new URL(route.request().url()).pathname.startsWith("/api/v1/auth/"))
      return route.fulfill({ status: 404, json: { detail: "Not Found" } });
    requests.push(new URL(route.request().url()).pathname);
    return route.fulfill({
      json: {
        session_id: "view-v1",
        version_number: 1,
        documentServerUrl: "/onlyoffice",
        document: {
          title: "Merged.docx",
          permissions: { edit: false, fillForms: false },
        },
        editorConfig: { mode: "view" },
      },
    });
  });
  await page.route(
    "**/onlyoffice/web-apps/apps/api/documents/api.js",
    (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `window.DocsAPI={DocEditor:function(id,config){
      window.viewerConfig=config;
      document.getElementById(id).textContent='Rendered clean document';
      setTimeout(function(){config.events.onDocumentReady()},10);
      this.destroyEditor=function(){};
    }};`,
      }),
  );
  await page.goto("/documents/doc/versions/v1/view");
  await expect(page.getByText("Rendered clean document")).toBeVisible();
  await expect(page.getByText("Loading clean document…")).toHaveCount(0);
  await expect(page.getByText("Read-only · Clean document")).toBeVisible();
  await expect(page.getByText("Version 1 · Merged.docx")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Download clean DOCX" }),
  ).toHaveAttribute("href", "/api/v1/documents/doc/versions/v1/download-clean");
  await expect(
    page.getByRole("button", { name: /save|replace|edit/i }),
  ).toHaveCount(0);
  await expect(page.getByRole("combobox")).toHaveCount(0);
  expect(requests).toEqual(["/api/v1/versions/v1/viewer-session"]);
  expect(
    await page.evaluate(
      () =>
        (
          window as unknown as {
            viewerConfig: { editorConfig: { mode: string } };
          }
        ).viewerConfig.editorConfig.mode,
    ),
  ).toBe("view");
});

test("clean viewer can retry a failed session request", async ({ page }) => {
  let requests = 0;
  await page.route("**/api/v1/**", (route) => {
    // The sign-in check is answered as by a server without sign-in.
    if (new URL(route.request().url()).pathname.startsWith("/api/v1/auth/"))
      return route.fulfill({ status: 404, json: { detail: "Not Found" } });
    requests++;
    return requests === 1
      ? route.fulfill({ status: 503, json: { detail: "Unavailable" } })
      : route.fulfill({
          json: {
            session_id: "view-v1",
            version_number: 1,
            documentServerUrl: "/onlyoffice",
            document: { title: "Merged.docx" },
            editorConfig: { mode: "view" },
          },
        });
  });
  await page.route(
    "**/onlyoffice/web-apps/apps/api/documents/api.js",
    (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: "window.DocsAPI={DocEditor:function(id,c){setTimeout(function(){c.events.onDocumentReady()},10);this.destroyEditor=function(){}}};",
      }),
  );
  await page.goto("/documents/doc/versions/v1/view");
  await expect(page.locator('.feedback[role="alert"]')).toContainText(
    "Could not open this document version",
  );
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("Loading clean document…")).toHaveCount(0);
  await expect(page.locator('.feedback[role="alert"]')).toHaveCount(0);
  expect(requests).toBe(2);
});
