import { test, expect, type Page } from "@playwright/test";

async function editor(
  page: Page,
  {
    conflict = false,
    initialMerge = false,
    selectedSection = true,
    manyMatches = false,
    readOnlyMatches = false,
    subsection = false,
    delayedSave = false,
    changeCheck = "",
    checkDelay = 0,
    reopenDocumentDelay = 20,
    reopenToolsDelay = 100,
    historical = false,
    replaceFailure = "",
    saveFailure = "",
    resumeSession = "",
  } = {},
) {
  const replacements: any[] = [];
  const replacementSources: string[] = [];
  const saveSessions: string[] = [];
  const downloads: string[] = [];
  const metadata: any[] = [];
  const searches: { version: string; scope: string }[] = [];
  let saves = 0;
  let savePolls = 0;
  let editorStarts = 0;
  let latestVersionId = historical ? "latest-v4" : "v1";
  let latestVersionNumber = historical ? 4 : 1;
  let hasConflicted = false;
  let reopenFailed = false;
  const editorSections: string[] = [];
  const resumedSessions: (string | undefined)[] = [];
  const replaced = new Set<string>();
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const version = path.split("/versions/")[1]?.split("/")[0];
    if (path.endsWith("/editable-sections")) {
      if (replaceFailure === "reopen" && version === "v2" && !reopenFailed) {
        reopenFailed = true;
        return route.fulfill({ status: 503, json: { detail: "Reopen failed" } });
      }
      if (delayedSave && version === "saved-edits")
        await new Promise((resolve) => setTimeout(resolve, 400));
      return route.fulfill({
        json: [
          {
            key: "heading-1",
            title: subsection ? "1.2.2 Engineering Documents" : "Parent",
            level: subsection ? 3 : 1,
            block_index: 0,
          },
          { key: "heading-4", title: "Other", level: 1, block_index: 3 },
        ],
      });
    }
    if (path.endsWith("/editor-session")) {
      editorStarts++;
      resumedSessions.push(route.request().postDataJSON().resume_session_id);
      const section = route.request().postDataJSON().editable_section_key;
      editorSections.push(section);
      return route.fulfill({
        json: {
          session_id: `session-${version}`,
          documentServerUrl: "/onlyoffice",
          text_search_replace: true,
          initial_merge: initialMerge,
          edit_policy: "sections_and_placeholders",
          master_edit_regions: section && section !== "__none__" ? 1 : 0,
          document: { title: "Merged.docx" },
          editorConfig: {
            mode: "edit",
            plugins: { autostart: ["test-plugin"] },
          },
          placeholder_fields: 0,
          placeholder_items: [],
          placeholders_skipped: [],
        },
      });
    }
    if (path.endsWith("/initial-merge-details")) {
      metadata.push(route.request().postDataJSON());
      return route.fulfill({ json: {} });
    }
    if (path.endsWith("/save")) {
      saveSessions.push(path.split('/editor-sessions/')[1].split('/')[0]);
      saves++;
      if (path.includes('/editor-sessions/session-v2/'))
        return route.fulfill({json:{status:'unchanged'}});
      if (saveFailure === 'rejected' && saves === 1)
        return route.fulfill({json: {status: 'rejected', message: 'A protected paragraph changed'}});
      if (saveFailure === 'snapshot' && saves === 1)
        return route.fulfill({json: {status: 'snapshot_required', message: 'Earlier rejected save'}});
      if (saveFailure === 'snapshot' && saves === 2)
        expect(route.request().postDataJSON().snapshot_url).toContain('session-v1_123/output.docx');
      latestVersionId = "saved-edits";
      latestVersionNumber = 2;
      return route.fulfill({
        json: delayedSave
          ? { status: "saving" }
          : { status: "saved", saved_version_id: "saved-edits" },
      });
    }
    if (delayedSave && saves && path.endsWith("/editor-sessions/session-v1")) {
      savePolls++;
      return route.fulfill({
        json:
          savePolls < 4
            ? { status: "active" }
            : { status: "saved", saved_version_id: "saved-edits" },
      });
    }
    if (path.endsWith("/text-search")) {
      const request = route.request().postDataJSON();
      searches.push({ version, scope: request.scope });
      const alreadyReplaced = (id: string) => version !== "v1" && replaced.has(id);
      const matches =
        manyMatches && request.query.toLowerCase() === "needle"
          ? Array.from({ length: 29 }, (_, index) => ({
              id: (index + 1).toString(16).padStart(64, "0"),
              before: "Example ",
              text: "needle",
              after: " in a long list of search results.",
              location: `Section ${index + 1}`,
              can_replace: true,
              reason: null,
            })).filter((match) => !alreadyReplaced(match.id))
          : request.query.toLowerCase() !== "needle"
            ? []
            : [
                ...(!alreadyReplaced("a".repeat(64))
                  ? [
                      {
                        id: "a".repeat(64),
                        before: "First ",
                        text: "needle",
                        after: " in parent.",
                        location: "Parent",
                        can_replace: true,
                        reason: null,
                      },
                    ]
                  : []),
                ...(request.scope === "document" &&
                !alreadyReplaced("b".repeat(64))
                  ? [
                      {
                        id: "b".repeat(64),
                        before: "Other ",
                        text: "needle",
                        after: " in another section.",
                        location: "Other",
                        can_replace: true,
                        reason: null,
                      },
                    ]
                  : []),
              ];
      const listedMatches = readOnlyMatches
        ? matches.map((match) => ({
            ...match,
            can_replace: false,
            reason: "Revision history is maintained automatically.",
          }))
        : matches;
      return route.fulfill({
        json: {
          version_id: version,
          version_number: version === "v1" ? 1 : latestVersionNumber,
          latest_version_id: latestVersionId,
          latest_version_number: latestVersionNumber,
          matches: listedMatches,
          total: matches.length,
          next_offset: null,
          replaceable_counts: listedMatches.reduce(
            (counts, match) => {
              if (match.can_replace)
                counts[match.text] = (counts[match.text] || 0) + 1;
              return counts;
            },
            {} as Record<string, number>,
          ),
        },
      });
    }
    if (path.endsWith("/text-replace") || path.endsWith("/text-replace-all")) {
      replacementSources.push(version);
      if (replaceFailure === "validation") {
        replacements.push(route.request().postDataJSON());
        return route.fulfill({ status: 422, json: { detail: "The selected text is read-only." } });
      }
      if (replaceFailure === "network") {
        replacements.push(route.request().postDataJSON());
        return route.abort();
      }
      if (conflict && !hasConflicted) {
        hasConflicted = true;
        latestVersionId = "concurrent-v3";
        latestVersionNumber = 3;
        replacements.push(route.request().postDataJSON());
        return route.fulfill({ status: 409, json: { detail: {
          code: "version_conflict", message: "A newer version was saved while you were editing.",
          latest_version_id: latestVersionId, latest_version_number: latestVersionNumber,
        } } });
      }
      latestVersionId = "v2";
      latestVersionNumber++;
    }
    if (path.endsWith("/text-replace-all")) {
      const request = route.request().postDataJSON();
      replacements.push(request);
      if (request.scope === "document") replaced.add("b".repeat(64));
      replaced.add("a".repeat(64));
      return route.fulfill({
        json: {
          saved_version_id: "v2",
          saved_version_number: latestVersionNumber,
          replaced: request.expected_count,
          skipped: 0,
        },
      });
    }
    if (path.endsWith("/text-replace")) {
      replacements.push(route.request().postDataJSON());
      replaced.add(route.request().postDataJSON().match_id);
      return route.fulfill({ json: { saved_version_id: "v2", saved_version_number: latestVersionNumber, replaced: 1 } });
    }
    if (path.endsWith('/download-clean')) {
      downloads.push(version);
      return route.fulfill({body:'test-docx', contentType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        headers:{'content-disposition':'attachment; filename="Merged.docx"'}});
    }
    return route.fulfill({ json: { status: "active" } });
  });
  const pluginScript = `
    window.headingItems = ${subsection ? 'window.session === "session-v1" ? [{paragraphId:"new-heading",text:"1.2.2.2 Reference Documents",level:4}] : []' : "[]"};
    window.addEventListener("message", function(event) {
      var data = event.data;
      if (data.type === "idms-editor-input-resume") {
        window.restoreId=data.requestId;
        window.top.postMessage({type:"idms-editor-focus-request",sessionId:window.session},parent.location.origin);
      }
      if (data.type === "idms-editor-focus-allowed" && window.restoreId) {
        window.top.postMessage({type:"idms-editor-input-restored",sessionId:window.session,requestId:window.restoreId,ok:true},parent.location.origin);
        window.restoreId=null;
      }
      if (data.type === "idms-editor-changes-check") {
        window.top.postMessage({type:"test-change-check"}, parent.location.origin);
        if (${JSON.stringify(changeCheck)} !== "timeout") setTimeout(function() {
          window.top.postMessage({type:"idms-editor-changes-result", sessionId:window.session,
            requestId:data.requestId, changed:${changeCheck === "clean" ? "false" : changeCheck === "dirty" ? "true" : "null"}}, parent.location.origin);
        }, ${checkDelay});
      }
      if (data.type === 'idms-editor-export-request')
        window.top.postMessage({type:'idms-editor-export-result',sessionId:window.session,
          requestId:data.requestId,ok:true,url:'http://onlyoffice.test/cache/files/data/session-v1_123/output.docx'},parent.location.origin);
      if (data.type === "idms-section-headings-scan") {
        window.top.headingScans = (window.top.headingScans || 0) + 1;
        window.top.postMessage({type: "idms-section-headings-result", sessionId: window.session,
          requestId: data.requestId, ok: true, items: window.headingItems}, parent.location.origin);
      }
      if (data.type === "idms-section-headings-apply") {
        window.headingItems = [];
        window.top.postMessage({type: "idms-section-headings-result", sessionId: window.session,
          requestId: data.requestId, ok: true}, parent.location.origin);
      }
      if (data.type === "idms-fields-read")
        window.top.postMessage({type: "idms-fields-result", sessionId: window.session,
          requestId: data.requestId, values: {}}, parent.location.origin);
    });
    setTimeout(function() {window.top.postMessage({type: "idms-fields-ready", sectionReady: true, sessionId: window.session,
      editable: true, subsections: window.sectionEditing, changeCheck:${Boolean(changeCheck)}}, parent.location.origin)}, window.session === "session-v1" ? 100 : ${reopenToolsDelay});`;
  await page.addInitScript(() => {
    window.addEventListener("message", event => {
      if (event.data?.type === "test-change-check") (window as any).changeChecks = ((window as any).changeChecks || 0) + 1;
    });
  });
  await page.route(
    "**/onlyoffice/web-apps/apps/api/documents/api.js",
    (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `window.DocsAPI={DocEditor:function(id,c){
          window.editorConfig=c;
          var frame=document.createElement("iframe");
          frame.srcdoc="<script>window.session=" + JSON.stringify(c.session_id) + ";window.sectionEditing=" + Boolean(c.master_edit_regions) + ";" + ${JSON.stringify(pluginScript)} + "</script>";
          document.getElementById(id).appendChild(frame);
          setTimeout(()=>c.events.onDocumentReady(),c.session_id === "session-v1" ? 20 : ${reopenDocumentDelay});
          this.destroyEditor=function(){frame.remove()};
        }}`,
      }),
  );
  await page.goto(
    `/documents/doc/versions/v1/edit?mode=edit${selectedSection ? "&editSection=heading-1" : ""}${initialMerge ? "&initialMerge=1" : ""}${resumeSession ? "&resumeSession=" + resumeSession : ""}`,
  );
  await expect(
    page.getByRole("button", { name: "Search and replace", exact: true }),
  ).toBeEnabled();
  return {
    replacements,
    replacementSources,
    searches,
    metadata,
    editorSections,
    resumedSessions,
    saveSessions,
    downloads,
    saves: () => saves,
    editorStarts: () => editorStarts,
  };
}

test("empty inputs and a scope with no matches cannot trigger replacement", async ({page}) => {
  const state = await editor(page);
  await page.getByRole('button', {name:'Search and replace',exact:true}).click();
  const dialog = page.getByRole('dialog', {name:'Search and replace'});
  const find = dialog.getByLabel('Find', {exact:true});
  const replacement = dialog.getByLabel('Replace with', {exact:true});
  const replace = dialog.getByRole('button', {name:/^Replace all/});
  await expect(replace).toBeDisabled();
  await expect(dialog.getByText('Enter replacement text.', {exact:true})).toBeVisible();
  await find.fill('needle');
  await expect(dialog.getByRole('status', {name:'Search status'})).toHaveText('2 occurrences found.');
  await expect(replace).toBeDisabled();
  await replacement.fill('   ');
  await expect(replace).toBeDisabled();
  await replacement.fill('updated');
  await expect(replace).toBeEnabled();
  await replace.click();
  const confirm = dialog.getByRole('button', {name:'Confirm replacement',exact:true});
  await expect(confirm).toBeEnabled();
  await find.fill('   ');
  await expect(confirm).toHaveCount(0);
  await expect(replace).toBeDisabled();
  await find.fill('no-such-text');
  await dialog.getByRole('radio', {name:/Editable section chosen in editor/}).check();
  await expect(dialog.getByRole('status', {name:'Search status'})).toHaveText('0 occurrences found.');
  await expect(replace).toBeDisabled();
  expect(state.replacements).toHaveLength(0);
});

test("popup lists matches for the chosen scope and confirms only one replacement", async ({
  page,
}) => {
  const state = await editor(page);
  await page
    .getByRole("button", { name: "Search and replace", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Search and replace" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Find", { exact: true }).fill("needle");
  await expect(dialog.getByRole("status", { name: "Search status" })).toHaveText("2 occurrences found.");
  await expect(
    dialog.getByRole("list", { name: "Search results" }).getByRole("button"),
  ).toHaveCount(2);
  await dialog
    .getByRole("radio", { name: /Editable section chosen in editor/ })
    .check();
  await expect(dialog.getByRole("status", { name: "Search status" })).toHaveText("1 occurrence found.");
  await dialog.getByLabel("Replace with", { exact: true }).fill("updated");
  await dialog.getByRole("button", { name: /First needle in parent/ }).click();
  expect(state.replacements).toHaveLength(0);
  await dialog
    .getByRole("button", { name: "Replace clicked occurrence", exact: true })
    .click();
  expect(state.replacements).toHaveLength(0);
  await dialog
    .getByRole("button", { name: "Confirm replacement", exact: true })
    .click();
  await expect(page).toHaveURL(/versions\/v1\/edit/);
  await expect(dialog.getByRole("status", { name: "Replacement status" })).toContainText("1 occurrence replaced. Saved as version 2.");
  expect(state.replacements).toEqual([
    expect.objectContaining({
      scope: "section",
      section_key: "heading-1",
      query: "needle",
      replacement: "updated",
      match_id: "a".repeat(64),
      expected_latest_version_id: "v1",
    }),
  ]);
  await dialog
    .getByRole("button", { name: "Close search and replace", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
});

test("pending editor edits are saved before searching the new snapshot", async ({
  page,
}) => {
  const state = await editor(page);
  await page.evaluate(() => {
    (window as any).editorConfig.events.onDocumentStateChange({ data: true });
    (window as any).editorConfig.events.onDocumentStateChange({ data: false });
  });
  await page
    .getByRole("button", { name: "Search and replace", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Search and replace" });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/versions\/saved-edits\/edit/);
  await dialog.getByLabel("Find", { exact: true }).fill("needle");
  await expect(dialog.getByRole("status", { name: "Search status" })).toHaveText("2 occurrences found.");
  expect(state.saves()).toBe(1);
  expect(
    state.searches.every((search) => search.version === "saved-edits"),
  ).toBe(true);
});

test('a rejected save explains why search did not open and keeps the draft available for retry', async ({page}) => {
  const state = await editor(page, {changeCheck: 'dirty', saveFailure: 'rejected'});
  await page.getByRole('button', {name: 'Search and replace', exact: true}).click();
  const alert = page.getByRole('main').getByRole('alert');
  await expect(alert).toContainText('Search and replace could not open because the document was not saved');
  await expect(alert).toContainText('A protected paragraph changed');
  await expect(page.getByRole('dialog', {name: 'Search and replace'})).toHaveCount(0);
  await expect(page).toHaveURL(/versions\/v1\/edit/);
  await alert.getByRole('button', {name: 'Retry save and open search'}).click();
  await expect(page.getByRole('dialog', {name: 'Search and replace'})).toBeVisible();
  expect(state.saves()).toBe(2);
});

test('an unchanged rejected force-save retries the current editor export before opening search', async ({page}) => {
  const state = await editor(page, {changeCheck: 'dirty', saveFailure: 'snapshot'});
  await page.getByRole('button', {name: 'Search and replace', exact: true}).click();
  const dialog = page.getByRole('dialog', {name: 'Search and replace'});
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/versions\/saved-edits\/edit/);
  expect(state.saves()).toBe(2);
  await dialog.getByLabel('Find', {exact: true}).fill('needle');
  await expect(dialog.getByRole('status', {name: 'Search status'})).toHaveText('2 occurrences found.');
  expect(state.searches.every(search => search.version === 'saved-edits')).toBe(true);
});

test('a resumed draft saves its existing cached edits before searching, even if its new plugin snapshot is clean', async ({page}) => {
  const state = await editor(page, {changeCheck: 'clean', resumeSession: 'session-v1', saveFailure: 'snapshot'});
  await page.getByRole('button', {name: 'Search and replace', exact: true}).click();
  await expect(page.getByRole('dialog', {name: 'Search and replace'})).toBeVisible();
  await expect(page).toHaveURL(/versions\/saved-edits\/edit/);
  expect(state.saves()).toBe(2);
  expect(state.resumedSessions).toEqual(['session-v1', undefined]);
  expect(new URL(page.url()).searchParams.has('resumeSession')).toBe(false);
});

test("unchanged content keeps the editor mounted despite earlier native change events", async ({ page }) => {
  const state = await editor(page, { changeCheck: "clean" });
  await page.evaluate(() => {
    (window as any).editorConfig.events.onDocumentStateChange({ data: true });
    (window as any).editorConfig.events.onDocumentStateChange({ data: false });
  });
  const frame = page.locator(".editor-frame iframe");
  const handle = await frame.elementHandle();
  for (let i = 0; i < 2; i++) {
    await page.getByRole("button", { name: "Search and replace", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Search and replace" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Find", { exact: true }).fill("needle");
    await expect(dialog.getByRole("status", { name: "Search status" })).toHaveText("2 occurrences found.");
    await dialog.getByRole("button", { name: "Close search and replace", exact: true }).click();
  }
  expect(state.saves()).toBe(0);
  expect(state.editorStarts()).toBe(1);
  expect(await handle!.evaluate(node => node.isConnected)).toBe(true);
  expect(await page.evaluate(() => (window as any).changeChecks)).toBe(2);
  expect(state.searches.every(search => search.version === "v1")).toBe(true);
});

test("an untouched initial merge opens search without saving or reloading", async ({ page }) => {
  const state = await editor(page, { initialMerge: true, changeCheck: "clean" });
  await page.getByRole("button", { name: "Search and replace", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Search and replace" })).toBeVisible();
  expect(state.saves()).toBe(0);
  expect(state.metadata).toHaveLength(0);
  expect(state.editorStarts()).toBe(1);
});

for (const check of ["dirty", "unknown", "timeout"]) {
  test(`real edits still save when the content check is ${check}`, async ({ page }) => {
    const state = await editor(page, { changeCheck: check });
    if (check !== "dirty") {
      await page.evaluate(() => {
        (window as any).editorConfig.events.onDocumentStateChange({ data: true });
        (window as any).editorConfig.events.onDocumentStateChange({ data: false });
      });
    }
    await page.getByRole("button", { name: "Search and replace", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Search and replace" })).toBeVisible();
    expect(state.saves()).toBe(1);
    await expect(page).toHaveURL(/versions\/saved-edits\/edit/);
  });
}

for (const delayed of ["document", "tools"]) {
  test(`search waits for the reopened editor's ${delayed} before showing its popup`, async ({ page }) => {
    const state = await editor(page, {
      changeCheck: "dirty",
      reopenDocumentDelay: delayed === "document" ? 1800 : 20,
      reopenToolsDelay: delayed === "tools" ? 1800 : 100,
    });
    await page.getByRole("button", { name: "Search and replace", exact: true }).click();
    await expect(page).toHaveURL(/versions\/saved-edits\/edit/);
    await expect(page.getByRole("dialog", { name: "Search and replace" })).toHaveCount(0);
    await expect(page.locator(".editor-frame")).toHaveAttribute("aria-busy", "true");
    await expect(page.getByRole("dialog", { name: "Search and replace" })).toBeVisible();
    await expect(page.locator(".editor-frame")).toHaveAttribute("aria-busy", "false");
    expect(state.saves()).toBe(1);
  });
}

test("a concurrent-version conflict reports failure and refreshes only the opened version", async ({
  page,
}) => {
  const state = await editor(page, { conflict: true });
  await page
    .getByRole("button", { name: "Search and replace", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Search and replace" });
  await dialog.getByLabel("Find", { exact: true }).fill("needle");
  await expect(dialog.getByRole("status", { name: "Search status" })).toHaveText("2 occurrences found.");
  await dialog.getByLabel("Replace with", { exact: true }).fill("updated");
  await dialog.getByRole("button", { name: /First needle in parent/ }).click();
  await dialog
    .getByRole("button", { name: "Replace clicked occurrence", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Confirm replacement", exact: true })
    .click();
  await expect(dialog.getByRole("alert", { name: "Replacement status" })).toContainText("Replacement not saved. No text was changed.");
  await expect(page).toHaveURL(/versions\/v1\/edit/);
  expect(state.replacements).toHaveLength(1);
  await expect(dialog.getByRole("button", { name: "Replace clicked occurrence", exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "Refresh matches for this version" }).click();
  await expect(dialog.getByRole("status", { name: "Search status" })).toHaveText("2 occurrences found.");
  expect(state.searches.every(search => search.version === "v1")).toBe(true);
  expect(state.editorStarts()).toBe(1);
  expect(state.replacements).toHaveLength(1);
  await dialog.getByRole("radio", { name: "Entire merged document", exact: true }).check();
  await dialog.getByRole("button", { name: "Replace all 2 occurrences", exact: true }).click();
  await dialog.getByRole("button", { name: "Confirm replacement", exact: true }).click();
  await expect(dialog.getByRole("status", { name: "Replacement status" })).toContainText("2 occurrences replaced. Saved as version 4.");
  expect(state.replacements[1].expected_latest_version_id).toBe("concurrent-v3");
  expect(state.replacementSources).toEqual(["v1", "v1"]);
});

test("entire-document scope can replace a match outside the selected section", async ({
  page,
}) => {
  const state = await editor(page);
  await page
    .getByRole("button", { name: "Search and replace", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Search and replace" });
  await dialog.getByLabel("Find", { exact: true }).fill("needle");
  await expect(dialog.getByRole("status", { name: "Search status" })).toHaveText("2 occurrences found.");
  await dialog.getByLabel("Replace with", { exact: true }).fill("updated");
  await dialog
    .getByRole("button", { name: /Other needle in another section/ })
    .click();
  await dialog
    .getByRole("button", { name: "Replace clicked occurrence", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Confirm replacement", exact: true })
    .click();
  await expect(dialog.getByRole("status", { name: "Replacement status" })).toContainText("1 occurrence replaced. Saved as version 2.");
  await expect(page).toHaveURL(/versions\/v1\/edit/);
  expect(state.replacements[0]).toMatchObject({
    scope: "document",
    match_id: "b".repeat(64),
  });
  expect(state.replacements[0].section_key).toBeUndefined();
});

test("historical search and replacement use only the opened version and retain the saved confirmation", async ({ page }) => {
  const state = await editor(page, { historical: true });
  await page.getByRole("button", { name: "Search and replace", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Search and replace" });
  await dialog.getByLabel("Find", { exact: true }).fill("needle");
  await dialog.getByLabel("Replace with", { exact: true }).fill("updated");
  await expect(dialog.getByText("Searching version 1.", { exact: false })).toBeVisible();
  await expect(dialog.getByRole("status", { name: "Search status" })).toHaveText("2 occurrences found.");
  expect(state.searches.every(search => search.version === "v1")).toBe(true);
  await dialog.getByRole("button", { name: "Replace all 2 occurrences", exact: true }).click();
  await dialog.getByRole("button", { name: "Confirm replacement", exact: true }).click();
  await expect(dialog.getByRole("status", { name: "Replacement status" })).toContainText("2 occurrences replaced. Saved as version 5.");
  await expect(dialog.getByRole("status", { name: "Replacement status" })).toContainText("2 occurrences replaced. Saved as version 5.");
  await expect(page).toHaveURL(/versions\/v1\/edit/);
  expect(state.replacementSources).toEqual(["v1"]);
  expect(state.replacements[0].expected_latest_version_id).toBe("latest-v4");
  expect(state.searches.every(search => search.version === "v1")).toBe(true);
});

test("replacement confirmation stays visible and Done opens its saved version once before clean download", async ({ page }) => {
  const state = await editor(page);
  const original = await page.locator(".editor-frame iframe").elementHandle();
  await page.getByRole("button", { name: "Search and replace", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Search and replace" });
  await dialog.getByLabel("Find", { exact: true }).fill("needle");
  await dialog.getByLabel("Replace with", { exact: true }).fill("updated");
  await expect(dialog.getByRole("status", { name: "Search status" })).toHaveText("2 occurrences found.");
  const searches = state.searches.length;
  await dialog.getByRole("button", { name: "Replace all 2 occurrences", exact: true }).click();
  await dialog.getByRole("button", { name: "Confirm replacement", exact: true }).click();
  await expect(dialog.getByRole("status", { name: "Replacement status" })).toContainText("2 occurrences replaced. Saved as version 2.");
  await expect(dialog.getByRole("button", { name: "Close search and replace" })).toBeEnabled();
  await expect(dialog.getByLabel("Find", { exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: /Replace all/ })).toHaveCount(0);
  await expect(page).toHaveURL(/versions\/v1\/edit/);
  expect(state.editorStarts()).toBe(1);
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/versions\/v2\/edit/);
  await expect(page.locator('.editor-frame')).toHaveAttribute('aria-busy','false');
  expect(state.replacements).toHaveLength(1);
  expect(state.editorStarts()).toBe(2);
  expect(state.searches).toHaveLength(searches);
  expect(await original!.evaluate(node => node.isConnected)).toBe(false);
  expect(state.editorSections).toEqual(['heading-1','heading-1']);
  await page.getByRole('button',{name:'Download clean DOCX',exact:true}).click();
  await expect.poll(()=>state.downloads).toEqual(['v2']);
  expect(state.saveSessions).toEqual(['session-v2']);
});

test('a failed replacement handoff blocks stale editing and retries opening without replacing again', async ({page}) => {
  const state=await editor(page,{replaceFailure:'reopen'});
  await page.getByRole('button',{name:'Search and replace',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Search and replace'});
  await dialog.getByLabel('Find',{exact:true}).fill('needle');
  await dialog.getByLabel('Replace with',{exact:true}).fill('updated');
  await dialog.getByRole('button',{name:'Replace all 2 occurrences',exact:true}).click();
  await dialog.getByRole('button',{name:'Confirm replacement',exact:true}).click();
  await expect(dialog.getByRole('status',{name:'Replacement status'})).toContainText('Saved as version 2.');
  await dialog.getByRole('button',{name:'Close search and replace',exact:true}).click();
  await expect(page.getByRole('button',{name:'Retry opening saved version'})).toBeVisible();
  await expect(page.locator('.editor-frame')).toHaveAttribute('aria-busy','true');
  await expect(page.getByRole('button',{name:'Download clean DOCX',exact:true})).toBeDisabled();
  await expect(page.locator('.editor-frame > div').first()).toHaveAttribute('inert','');
  expect(state.editorStarts()).toBe(1);
  await page.getByRole('button',{name:'Retry opening saved version'}).click();
  await expect(page).toHaveURL(/versions\/v2\/edit/);
  await expect(page.locator('.editor-frame')).toHaveAttribute('aria-busy','false');
  expect(state.editorStarts()).toBe(2);
  expect(state.replacements).toHaveLength(1);
  expect(state.saveSessions).toHaveLength(0);
});

for (const failure of ["validation", "network"]) {
  test(`replacement feedback distinguishes ${failure} failure from a saved change`, async ({ page }) => {
    const state = await editor(page, { replaceFailure: failure });
    await page.getByRole("button", { name: "Search and replace", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Search and replace" });
    await dialog.getByLabel("Find", { exact: true }).fill("needle");
    await dialog.getByLabel("Replace with", { exact: true }).fill("updated");
    await dialog.getByRole("button", { name: "Replace all 2 occurrences", exact: true }).click();
    await dialog.getByRole("button", { name: "Confirm replacement", exact: true }).click();
    const status = dialog.getByRole("alert", { name: "Replacement status" });
    await expect(status).toContainText(failure === "validation" ? "Replacement not saved. No text was changed." : "The replacement could not be confirmed.");
    await expect(dialog.getByRole("status", { name: "Search status" })).toHaveText("2 occurrences found.");
    await expect(status).toBeVisible();
    await expect(page).toHaveURL(/versions\/v1\/edit/);
    expect(state.replacements).toHaveLength(1);
    expect(state.editorStarts()).toBe(1);
    if (failure === "network") {
      await expect(dialog.getByRole("button", { name: /Replace all/ })).toBeDisabled();
      await expect(dialog.getByRole("link", { name: "Check version history" })).toHaveAttribute("href", "/documents/doc/versions");
    }
  });
}

test("first-merge name changes are saved before opening the popup", async ({
  page,
}) => {
  const state = await editor(page, { initialMerge: true });
  await page
    .getByLabel("Merged document name", { exact: true })
    .fill("Renamed merged document.docx");
  await page
    .getByRole("button", { name: "Search and replace", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Search and replace" }),
  ).toBeVisible();
  expect(state.metadata).toEqual([
    expect.objectContaining({ filename: "Renamed merged document.docx" }),
  ]);
  expect(state.saves()).toBe(0);
});

test("section scope without an editor section shows a clear message and never searches the entire document", async ({
  page,
}) => {
  const state = await editor(page, { selectedSection: false });
  await page
    .getByRole("button", { name: "Search and replace", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Search and replace" });
  await dialog.getByLabel("Find", { exact: true }).fill("needle");
  await expect(dialog.getByRole("status", { name: "Search status" })).toHaveText("2 occurrences found.");
  const before = state.searches.length;
  await dialog
    .getByRole("radio", { name: /Editable section chosen in editor/ })
    .check();
  await expect(dialog.getByRole("status", { name: "Search status" })).toHaveText(
    "No specific section selected. Close this dialog and choose a section in the editor first.",
  );
  await expect(
    dialog.getByRole("list", { name: "Search results" }).getByRole("button"),
  ).toHaveCount(0);
  await dialog.getByLabel("Find", { exact: true }).fill("another word");
  await page.waitForTimeout(500);
  expect(state.searches).toHaveLength(before);
  expect(state.replacements).toHaveLength(0);
  await dialog
    .getByRole("radio", { name: "Entire merged document", exact: true })
    .check();
  await dialog.getByLabel("Find", { exact: true }).fill("needle");
  await expect(dialog.getByRole("status", { name: "Search status" })).toHaveText("2 occurrences found.");
});

test("replacement actions remain visible with many results", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 720 });
  await editor(page, { manyMatches: true, selectedSection: false });
  await page
    .getByRole("button", { name: "Search and replace", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Search and replace" });
  const initial = dialog.getByRole("button", {
    name: "Replace all occurrences",
    exact: true,
  });
  await expect(initial).toBeVisible();
  await expect(initial).toBeDisabled();
  await dialog.getByLabel("Find", { exact: true }).fill("needle");
  await dialog.getByLabel("Replace with", { exact: true }).fill("updated");
  await expect(dialog.getByRole("status", { name: "Search status" })).toHaveText("29 occurrences found.");
  const list = dialog.getByRole("list", { name: "Search results" });
  await list.getByRole("button").last().click();
  const replace = dialog.getByRole("button", {
    name: "Replace clicked occurrence",
    exact: true,
  });
  await expect(replace).toBeEnabled();
  const assertVisibleAction = async (name: string) => {
    const button = await dialog
      .getByRole("button", { name, exact: true })
      .boundingBox();
    const bounds = await dialog.boundingBox();
    expect(button).not.toBeNull();
    expect(bounds).not.toBeNull();
    expect(button!.y).toBeGreaterThanOrEqual(bounds!.y);
    expect(button!.y + button!.height).toBeLessThanOrEqual(
      Math.min(720, bounds!.y + bounds!.height),
    );
  };
  await assertVisibleAction("Replace clicked occurrence");
  await replace.click();
  await assertVisibleAction("Confirm replacement");
});

for (const area of ["document", "section"] as const) {
  test(`bulk replacement confirms every match in ${area} as one save`, async ({
    page,
  }) => {
    const state = await editor(page);
    await page
      .getByRole("button", { name: "Search and replace", exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "Search and replace" });
    await dialog.getByLabel("Find", { exact: true }).fill("needle");
    await dialog.getByLabel("Replace with", { exact: true }).fill("updated");
    if (area === "section")
      await dialog
        .getByRole("radio", { name: /Editable section chosen in editor/ })
        .check();
    const count = area === "document" ? 2 : 1;
    await expect(dialog.getByRole("status", { name: "Search status" })).toHaveText(
      `${count} ${count === 1 ? "occurrence" : "occurrences"} found.`,
    );
    await expect(
      dialog.getByRole("radio", { name: /Only the clicked occurrence/ }),
    ).toHaveCount(0);
    await dialog
      .getByRole("button", {
        name: new RegExp(`^Replace all ${count} occurrence`),
      })
      .click();
    expect(state.replacements).toHaveLength(0);
    await dialog
      .getByRole("button", { name: "Confirm replacement", exact: true })
      .click();
    await expect(dialog.getByRole("status", { name: "Replacement status" })).toContainText(`${count} ${count === 1 ? "occurrence" : "occurrences"} replaced. Saved as version 2.`);
    expect(state.replacements).toEqual([
      expect.objectContaining({
        scope: area,
        expected_count: count,
        replacement: "updated",
        expected_latest_version_id: "v1",
        ...(area === "section" ? { section_key: "heading-1" } : {}),
      }),
    ]);
    expect(state.replacements[0].match_id).toBeUndefined();
  });
}

test("clicking a result creates the third target and changes only that occurrence", async ({
  page,
}) => {
  const state = await editor(page, { selectedSection: false });
  await page
    .getByRole("button", { name: "Search and replace", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Search and replace" });
  await dialog.getByLabel("Find", { exact: true }).fill("needle");
  await dialog.getByLabel("Replace with", { exact: true }).fill("updated");
  await expect(
    dialog.getByRole("button", {
      name: "Replace all 2 occurrences",
      exact: true,
    }),
  ).toBeEnabled();
  await dialog
    .getByRole("button", { name: /Other needle in another section/ })
    .click();
  await expect(
    dialog.getByRole("radio", {
      name: "Only the clicked occurrence (#2)",
      exact: true,
    }),
  ).toBeChecked();
  await expect(
    dialog.getByRole("radio", { name: "Entire merged document", exact: true }),
  ).not.toBeChecked();
  await dialog
    .getByRole("button", { name: "Replace clicked occurrence", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Confirm replacement", exact: true })
    .click();
  await expect(dialog.getByRole("status", { name: "Replacement status" })).toContainText("1 occurrence replaced. Saved as version 2.");
  expect(state.replacements).toEqual([
    expect.objectContaining({ match_id: "b".repeat(64), scope: "document" }),
  ]);
  expect(state.replacements[0].expected_count).toBeUndefined();
});

test("read-only history matches are distinguished from editable matches", async ({
  page,
}) => {
  await editor(page, { readOnlyMatches: true });
  await page
    .getByRole("button", { name: "Search and replace", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Search and replace" });
  await dialog.getByLabel("Find", { exact: true }).fill("needle");
  await dialog.getByLabel("Replace with", { exact: true }).fill("updated");
  await expect(dialog.getByRole("status", { name: "Search status" })).toHaveText(
    "0 editable occurrences found; 2 read-only matches.",
  );
  await expect(
    dialog.getByText(
      "2 read-only matches will stay unchanged. Each read-only result shows why it cannot be replaced.",
    ),
  ).toBeVisible();
  await expect(
    dialog.getByText(/already equal.*the replacement text/),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole("button", {
      name: "Replace all occurrences",
      exact: true,
    }),
  ).toBeDisabled();
});

test("identical replacements explain that matches already equal the replacement text", async ({
  page,
}) => {
  await editor(page);
  await page
    .getByRole("button", { name: "Search and replace", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Search and replace" });
  await dialog.getByLabel("Find", { exact: true }).fill("needle");
  await dialog.getByLabel("Replace with", { exact: true }).fill("needle");
  await expect(
    dialog.getByText(
      "2 matches already equal the replacement text and will stay unchanged.",
    ),
  ).toBeVisible();
  await expect(
    dialog.getByText(/read-only matches will stay unchanged/),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole("button", {
      name: "Replace all occurrences",
      exact: true,
    }),
  ).toBeDisabled();
});

test("changing the query never widens a clicked-occurrence target to the entire document", async ({
  page,
}) => {
  const state = await editor(page);
  await page
    .getByRole("button", { name: "Search and replace", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Search and replace" });
  await dialog.getByLabel("Find", { exact: true }).fill("needle");
  await dialog.getByRole("button", { name: /First needle in parent/ }).click();
  await dialog.getByLabel("Find", { exact: true }).fill("other");
  await expect(dialog.getByRole("status", { name: "Search status" })).toHaveText("0 occurrences found.");
  await expect(
    dialog.getByRole("radio", { name: /Only the clicked occurrence/ }),
  ).toBeChecked();
  await expect(
    dialog.getByRole("radio", { name: "Entire merged document", exact: true }),
  ).not.toBeChecked();
  await expect(
    dialog.getByRole("button", {
      name: "Replace clicked occurrence",
      exact: true,
    }),
  ).toBeDisabled();
  expect(state.replacements).toHaveLength(0);
});

for (const choice of ["apply", "skip"] as const) {
  test(`search reviews a typed subsection once and retains the section after a delayed save: ${choice}`, async ({
    page,
  }) => {
    const state = await editor(page, { subsection: true, delayedSave: true });
    await page.evaluate(() => {
      (window as any).editorConfig.events.onDocumentStateChange({ data: true });
      (window as any).editorConfig.events.onDocumentStateChange({
        data: false,
      });
    });
    const open = page.getByRole("button", {
      name: "Search and replace",
      exact: true,
    });
    await open.click();
    const review = page.getByRole("dialog", {
      name: "Review possible subsections",
    });
    await expect(review).toBeVisible();
    await expect(
      review.getByText("1.2.2.1 Reference Documents", { exact: true }),
    ).toBeVisible();
    await expect(
      review.getByText(/Search and replace needs a saved version/),
    ).toBeVisible();
    expect(state.saves()).toBe(0);
    await review
      .getByRole("button", {
        name:
          choice === "apply"
            ? "Apply, save and open search"
            : "Skip suggestions, save and open search",
        exact: true,
      })
      .click();
    await expect(review).toHaveCount(0);
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "before opening search and replace" }),
    ).toBeVisible();
    await expect(page.locator(".editor-frame > [inert]")).toHaveCount(1);
    const search = page.getByRole("dialog", { name: "Search and replace" });
    await expect(search).toBeVisible();
    expect(state.saves()).toBe(1);
    expect(state.editorSections).toEqual(["heading-1", "heading-1"]);
    await expect(
      search.getByRole("radio", {
        name: "Editable section chosen in editor — 1.2.2 Engineering Documents",
        exact: true,
      }),
    ).toBeVisible();
    await search
      .getByRole("button", { name: "Close search and replace", exact: true })
      .click();
    await expect(open).toBeEnabled();
    await open.click();
    await expect(search).toBeVisible();
    await expect(review).toHaveCount(0);
    expect(state.saves()).toBe(1);
    expect(await page.evaluate(() => (window as any).headingScans)).toBe(1);
  });
}
