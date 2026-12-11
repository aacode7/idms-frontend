import { test, expect } from "@playwright/test";

const sectionEditor = `window.DocsAPI={DocEditor:function(id,c){
  window.idmsTestConfig=c;
  var frame=document.createElement("iframe");
  frame.srcdoc='<script>var session='+JSON.stringify(c.session_id)+';'+
    'window.addEventListener("message",function(e){var d=e.data;if(d.type==="idms-section-headings-scan")'+
    'window.top.postMessage({type:"idms-section-headings-result",sessionId:session,requestId:d.requestId,ok:true,items:[]},parent.location.origin)});'+
    'setTimeout(function(){window.top.postMessage({type:"idms-fields-ready",sectionReady:true,sessionId:session,subsections:true},parent.location.origin)},50);<\\/script>';
  document.getElementById(id).appendChild(frame);
  setTimeout(()=>c.events.onDocumentReady(),20);
  this.destroyEditor=function(){frame.remove()};
}}`;

test("master outline stays an insertion map with no edit selections", async ({
  page,
}) => {
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({
      json: path.endsWith("/documents")
        ? [
            {
              id: "master",
              role: "master",
              filename: "Master.docx",
              version_id: "v1",
            },
          ]
        : path.endsWith("/master/outline")
          ? [
              {
                node_key: "heading-1",
                title: "Chapter",
                level: 1,
                block_index: 0,
                end_block_index: 2,
                parent_node_key: null,
              },
            ]
          : [],
    });
  });
  await page.goto("/projects/project/merge");
  await expect(
    page.getByText("Chapter", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Edit master/ })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("region", { name: "Master section editing" }),
  ).toHaveCount(0);
});

test("switching sections saves before reopening the saved version", async ({
  page,
}) => {
  let saved = false,
    saveCalls = 0;
  const oldSections = [
    { key: "heading-1", title: "Chapter", level: 1, block_index: 0 },
    { key: "heading-3", title: "Child", level: 2, block_index: 2 },
  ];
  const newSections = [
    oldSections[0],
    { ...oldSections[1], key: "heading-7", block_index: 6 },
  ];
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/editable-sections"))
      return route.fulfill({
        json: path.includes("/v2/") ? newSections : oldSections,
      });
    if (path.endsWith("/editor-session"))
      return route.fulfill({
        json: {
          session_id: path.includes("/v2/") ? "session-v2" : "session",
          documentServerUrl: "/onlyoffice",
          edit_policy: "sections_and_placeholders",
          master_edit_regions: 1,
          document: { title: "Test.docx" },
          editorConfig: { mode: "edit", plugins: { autostart: ["test-plugin"] } },
          initial_merge: false,
          return_to: "/projects/project/merge",
          placeholder_fields: 0,
          placeholder_items: [],
          placeholders_skipped: [],
        },
      });
    if (path.endsWith("/save")) {
      await new Promise(resolve => setTimeout(resolve, 700));
      saveCalls++;
      saved = true;
      return route.fulfill({
        json: { status: "saved", saved_version_id: "v2" },
      });
    }
    if (path.includes("/session-v2")) return route.fulfill({ json: { status: "active" } });
    return route.fulfill({
      json: {
        status: saved ? "saved" : "active",
        saved_version_id: saved ? "v2" : null,
      },
    });
  });
  await page.route(
    "**/onlyoffice/web-apps/apps/api/documents/api.js",
    (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: sectionEditor,
      }),
  );
  await page.goto(
    "/documents/doc/versions/v1/edit?mode=edit&editSection=heading-1",
  );
  const selector = page.getByRole("combobox", { name: "Editable section" });
  await expect(selector).toBeEnabled();
  await page.evaluate(() => { (window as any).__editorPageMarker = "kept"; });
  await page.evaluate(() => {
    const config = (window as any).idmsTestConfig;
    config.events.onDocumentStateChange({ data: true });
    config.events.onDocumentStateChange({ data: false });
  });
  await selector.selectOption("heading-3");
  await expect(page.getByRole("status").filter({ hasText: "Opening “Child”… Saving current changes first." })).toBeVisible();
  await expect(page).toHaveURL(/versions\/v2\/edit\?.*editSection=heading-7/);
  await expect(selector).toHaveValue("heading-7");
  await expect(selector).toBeEnabled();
  expect(await page.evaluate(() => (window as any).__editorPageMarker)).toBe("kept");
  expect(saveCalls).toBe(1);
});

test("the selected editor stays covered until native section readiness is confirmed", async ({ page }) => {
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/editable-sections")) return route.fulfill({ json: [
      { key: "heading-1", title: "Chapter", level: 1, block_index: 0 },
    ] });
    if (path.endsWith("/editor-session")) return route.fulfill({ json: {
      session_id: "session", documentServerUrl: "/onlyoffice",
      edit_policy: "sections_and_placeholders", master_edit_regions: 1,
      document: { title: "Test.docx" },
      editorConfig: { mode: "edit", plugins: { autostart: ["plugin"] } },
      placeholder_fields: 0, placeholder_items: [], placeholders_skipped: [],
    } });
    return route.fulfill({ json: { status: "active" } });
  });
  await page.route("**/onlyoffice/web-apps/apps/api/documents/api.js", (route) => route.fulfill({
    contentType: "application/javascript",
    body: "window.DocsAPI={DocEditor:function(id,c){setTimeout(()=>c.events.onDocumentReady(),20);this.destroyEditor=function(){}}}",
  }));
  await page.goto("/documents/doc/versions/v1/edit?mode=edit&editSection=heading-1");
  await expect(page.getByText("Preparing the selected section for editing…").first()).toBeVisible();
  await expect(page.getByText("Document ready. The selected section and marked fields can be changed.")).toHaveCount(0);
  // Loading the plugin alone does not confirm an acknowledged editing mode.
  await page.evaluate(() => window.postMessage({ type: "idms-fields-ready", sessionId: "session" }, window.location.origin));
  await expect(page.locator('.editor-frame > div').first()).toHaveAttribute('inert', '');
  await page.evaluate(() => window.postMessage({ type: "idms-fields-ready", sectionReady: true, sessionId: "session" }, window.location.origin));
  await expect(page.locator('.editor-loading')).toHaveCount(0);
  await expect(page.getByText("Document ready. The selected section and marked fields can be changed.")).toBeVisible();
});

test("failed save leaves the user in the current section", async ({ page }) => {
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/editable-sections"))
      return route.fulfill({
        json: [
          { key: "heading-1", title: "First", level: 1, block_index: 0 },
          { key: "heading-3", title: "Second", level: 1, block_index: 2 },
        ],
      });
    if (path.endsWith("/editor-session"))
      return route.fulfill({
        json: {
          session_id: "session",
          documentServerUrl: "/onlyoffice",
          edit_policy: "sections_and_placeholders",
          master_edit_regions: 1,
          document: { title: "Test.docx" },
          editorConfig: { mode: "edit", plugins: { autostart: ["test-plugin"] } },
          placeholder_fields: 0,
          placeholder_items: [],
          placeholders_skipped: [],
        },
      });
    if (path.endsWith("/save"))
      return route.fulfill({
        json: { status: "rejected", message: "Save failed" },
      });
    return route.fulfill({ json: { status: "active" } });
  });
  await page.route(
    "**/onlyoffice/web-apps/apps/api/documents/api.js",
    (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: sectionEditor,
      }),
  );
  await page.goto(
    "/documents/doc/versions/v1/edit?mode=edit&editSection=heading-1",
  );
  const selector = page.getByRole("combobox", { name: "Editable section" });
  await expect(selector).toBeEnabled();
  await page.evaluate(() => {
    const config = (window as unknown as { idmsTestConfig: { events: { onDocumentStateChange: (event: { data: boolean }) => void } } }).idmsTestConfig;
    config.events.onDocumentStateChange({ data: true });
    config.events.onDocumentStateChange({ data: false });
  });
  await selector.selectOption("heading-3");
  await expect(page.getByText(/Save failed/)).toBeVisible();
  await expect(page).toHaveURL(/versions\/v1\/edit/);
  await expect(selector).toHaveValue("heading-1");
  await page.getByRole("button", { name: "Discard session edits and open section" }).click();
  await expect(page.getByRole("dialog")).toContainText("existing saved document version will remain unchanged");
  await page.getByRole("button", { name: "Discard edits and open section" }).click();
  await expect(page).toHaveURL(/versions\/v1\/edit\?.*editSection=heading-3/);
});
