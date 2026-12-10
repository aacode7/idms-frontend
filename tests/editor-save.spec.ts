import { test, expect } from "@playwright/test";

async function editor(
  page: import("@playwright/test").Page,
  options: {
    download?: boolean;
    reject?: boolean;
    alreadySaved?: boolean;
    pendingConfirmation?: boolean;
    statusDelayMs?: number;
  } = {},
) {
  let saved = false;
  let metadata = 0;
  const downloads: string[] = [];
  let statusRequests = 0;
  let activeStatusRequests = 0;
  let maxActiveStatusRequests = 0;
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/editor-session")) {
      expect(
        route.request().postDataJSON().expected_latest_version_id,
      ).toBeUndefined();
      await route.fulfill({
        json: {
          session_id: "session",
          documentServerUrl: "/onlyoffice",
          edit_policy: "placeholders",
          document: { title: "Historical v2.docx" },
          editorConfig: { mode: "edit" },
          initial_merge: false,
          return_to: "/projects/project/merge",
          placeholder_fields: 1,
          placeholder_items: [],
          placeholders_skipped: [],
        },
      });
    } else if (path.endsWith("/initial-merge-details")) {
      metadata++;
      await route.fulfill({ status: 422, json: { detail: "Only v1" } });
    } else if (path.endsWith("/save")) {
      saved = !options.reject && !options.pendingConfirmation;
      if (options.pendingConfirmation) setTimeout(() => { saved = true; }, 1500);
      await route.fulfill({
        json: options.reject
          ? { status: "rejected", message: "Test rejection" }
          : options.pendingConfirmation
            ? { status: "pending_confirmation" }
          : options.alreadySaved
            ? { status: "saved", saved_version_id: "v5" }
            : { status: "saving" },
      });
    } else if (path.endsWith("/download-clean")) {
      downloads.push(path);
      await route.fulfill({
        body: "Saved bytes",
        headers: { "Content-Disposition": 'attachment; filename="clean.docx"' },
      });
    } else {
      const isStatus = path.endsWith("/editor-sessions/session");
      if (isStatus) {
        statusRequests++;
        activeStatusRequests++;
        maxActiveStatusRequests = Math.max(maxActiveStatusRequests, activeStatusRequests);
        if (options.statusDelayMs) await new Promise(resolve => setTimeout(resolve, options.statusDelayMs));
      }
      await route.fulfill({
        json: {
          status: saved ? "saved" : "active",
          saved_version_id: saved ? "v5" : null,
        },
      });
      if (isStatus) activeStatusRequests--;
    }
  });
  await page.route(
    "**/onlyoffice/web-apps/apps/api/documents/api.js",
    (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `window.DocsAPI={DocEditor:function(id,config){window.idmsTestConfig=config;setTimeout(()=>config.events.onDocumentReady(),20);this.destroyEditor=function(){}}}`,
      }),
  );
  await page.route("**/projects/project/merge", (route) =>
    route.fulfill({
      body: "<p>Returned to merge workspace</p>",
      contentType: "text/html",
    }),
  );
  await page.goto(
    "/documents/doc/versions/v2/edit?mode=edit&expected=v2&initialMerge=1",
  );
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
  return { metadata: () => metadata, downloads,
    statusRequests: () => statusRequests, maxActiveStatusRequests: () => maxActiveStatusRequests };
}

test("Save on a historical merge bypasses initial metadata and returns after persistence", async ({
  page,
}) => {
  const state = await editor(page);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(/\/projects\/project\/merge$/);
  expect(state.metadata()).toBe(0);
});

test("a timed out command keeps checking until the version is saved", async ({ page }) => {
  await editor(page, { pendingConfirmation: true });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/Save is still processing/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Saving…", exact: true })).toBeDisabled();
  await expect(page).toHaveURL(/\/projects\/project\/merge$/);
});

test("an already persisted save returns immediately too", async ({ page }) => {
  await editor(page, { alreadySaved: true });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(/\/projects\/project\/merge$/);
});

test("clean download waits for save and downloads the resulting v5 instead of opened v2", async ({
  page,
}) => {
  const state = await editor(page, { download: true });
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download clean DOCX", exact: true })
    .click();
  await download;
  expect(state.downloads).toEqual([
    "/api/v1/documents/doc/versions/v5/download-clean",
  ]);
  await expect(
    page.getByRole("link", { name: "Continue editing" }),
  ).toHaveAttribute("href", /versions\/v5\/edit/);
});

test("a rejected save leaves the editor open with the reason", async ({
  page,
}) => {
  await editor(page, { reject: true });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/Test rejection/)).toBeVisible();
  await expect(page).toHaveURL(/versions\/v2\/edit/);
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
});

test("Save waits for pending editor changes before requesting a snapshot", async ({
  page,
}) => {
  await editor(page);
  await page.evaluate(() =>
    (
      window as unknown as {
        idmsTestConfig: {
          events: { onDocumentStateChange: (event: { data: boolean }) => void };
        };
      }
    ).idmsTestConfig.events.onDocumentStateChange({ data: true }),
  );
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText("Saving document… Waiting for editor changes to sync."),
  ).toBeVisible();
  await expect(page).toHaveURL(/versions\/v2\/edit/);
  await page.evaluate(() =>
    (
      window as unknown as {
        idmsTestConfig: {
          events: { onDocumentStateChange: (event: { data: boolean }) => void };
        };
      }
    ).idmsTestConfig.events.onDocumentStateChange({ data: false }),
  );
  await expect(page).toHaveURL(/\/projects\/project\/merge$/);
});


test("idle session polling slows down and Save wakes it immediately", async ({ page }) => {
  const state = await editor(page);
  await expect.poll(state.statusRequests).toBe(1);
  await page.waitForTimeout(1600);
  expect(state.statusRequests()).toBe(1);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(/\/projects\/project\/merge$/, { timeout: 3000 });
});

test("slow status requests never overlap while saving", async ({ page }) => {
  const state = await editor(page, { statusDelayMs: 1200, pendingConfirmation: true });
  await expect.poll(state.statusRequests).toBe(1);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(/\/projects\/project\/merge$/);
  expect(state.maxActiveStatusRequests()).toBe(1);
});
