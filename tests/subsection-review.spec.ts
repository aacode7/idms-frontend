import { test, expect } from "@playwright/test";

for (const action of ["Save", "Download clean DOCX", "native Save"] as const) {
for (const outcome of ["confirm", "skip", "conflict", "empty", "body", "deleted", "stale", "busy", "deleted-during-review", "no-live-suggestions", "soft-break", "not-ready", "typed-number", "nested", "depth-cap", "fourth-level-parent"] as const) {
  test(`${action} reviews possible subsections: ${outcome}`, async ({ page }) => {
    let saveCalls = 0;
    await page.route("**/api/v1/**", route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/editable-sections")) return route.fulfill({ json: [
        { key: "heading-1", title: outcome === "fourth-level-parent" ? "2.2.3.4 Parent" : "2.2 Parent", level: outcome === "fourth-level-parent" ? 4 : 2, block_index: 0 },
      ] });
      if (path.endsWith("/editor-session")) return route.fulfill({ json: {
        session_id: "section-test", documentServerUrl: "/onlyoffice", edit_policy: "sections_and_placeholders",
        master_edit_regions: 1, document: { title: "Test.docx" },
        editorConfig: { mode: "edit", plugins: { autostart: ["plugin"] } },
        placeholder_fields: 0, placeholder_items: [], placeholders_skipped: [],
      } });
      if (path.endsWith("/save")) {
        saveCalls++;
        return route.fulfill({ json: { status: "rejected", message: "Test reached save endpoint" } });
      }
      return route.fulfill({ json: { status: "active" } });
    });
    const typedText = outcome === "typed-number" ? "2.2.2 Pasted title" : "9.9 Pasted title";
    const initialItems = [{ paragraphId: "new-heading", text: typedText, level: 2,
      ...(outcome === "soft-break" ? {lineIndex: 2, expectedParagraphText: "Body before\r\r9.9 Pasted title\rBody after\r\n"} : {}),
    }];
    if (outcome === "fourth-level-parent") initialItems[0].level = 5;
    if (outcome === "nested" || outcome === "depth-cap") initialItems.push(
      {paragraphId: "nested", text: "9.9 Nested", level: outcome === "depth-cap" ? 5 : 4},
      {paragraphId: "sibling", text: "9.9 Sibling", level: 3},
    );
    const pluginScript = `window.requests=[];window.items=${JSON.stringify(initialItems)};
      window.addEventListener("message",function(e){
        var d=e.data;if(d.type==="idms-fields-read"){window.top.postMessage({type:"idms-fields-result",sessionId:"section-test",requestId:d.requestId,values:{}},parent.location.origin);return;}if(!["idms-section-headings-scan","idms-section-headings-apply"].includes(d.type))return;
        window.requests.push(d);var r={type:"idms-section-headings-result",sessionId:"section-test",requestId:d.requestId,ok:true};
        if(d.type==="idms-section-headings-scan")r.items=${outcome === "empty" ? "[]" : "window.items"};
        if(d.type==="idms-section-headings-apply"&&${outcome === "conflict"}){r.ok=false;r.reason="conflict";}
        if(d.type==="idms-section-headings-scan"&&${outcome === "stale"}&&!window.staled){window.staled=true;window.items=[];window.top.postMessage({type:"idms-editor-input",sessionId:"section-test"},parent.location.origin);setTimeout(function(){window.top.postMessage(r,parent.location.origin)},100);return;}
        if(d.type==="idms-section-headings-scan"&&${outcome === "busy"}&&!window.wasBusy){window.wasBusy=true;r.ok=false;r.reason="busy";}
        window.top.postMessage(r,parent.location.origin);
      });
      setTimeout(function(){window.top.postMessage({type:"idms-fields-ready",sectionReady:true,sessionId:"section-test",subsections:${outcome !== "not-ready"},editable:true},parent.location.origin)},100);`;
    await page.route("**/onlyoffice/web-apps/apps/api/documents/api.js", route => route.fulfill({
      contentType: "application/javascript", body: `
        window.DocsAPI={DocEditor:function(id,c){
          var iframe=document.createElement('iframe');iframe.id='heading-plugin';
          iframe.srcdoc=${JSON.stringify("<script>" + pluginScript + "</script>")};
          document.getElementById(id).appendChild(iframe);setTimeout(()=>c.events.onDocumentReady(),20);this.destroyEditor=function(){iframe.remove()};
        }};`,
    }));
    await page.goto("/documents/doc/versions/v1/edit?mode=edit&editSection=heading-1");
    const save = page.getByRole("button", { name: "Save", exact: true });
    await expect(save).toBeEnabled();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    if (outcome === "deleted") {
      await page.frameLocator("#heading-plugin").locator("body").evaluate(() => {
        (window as any).items = [];
        window.top!.postMessage({type: "idms-editor-input", sessionId: "section-test"}, parent.location.origin);
      });
      await expect(page.getByRole("button", { name: /Review 1 possible subsection/ })).toHaveCount(0);
    }
    if (outcome === "no-live-suggestions") {
      await page.frameLocator("#heading-plugin").locator("body").evaluate(() => {
        window.top!.postMessage({type: "idms-editor-input", sessionId: "section-test"}, parent.location.origin);
      });
      await page.waitForTimeout(500);
      expect(await page.frameLocator("#heading-plugin").locator("body").evaluate(() => (window as any).requests)).toEqual([]);
      await expect(page.getByRole("button", {name: /Review .*subsection/})).toHaveCount(0);
    }
    await expect(save).toBeEnabled();
    if (action === "native Save") await page.frameLocator("#heading-plugin").locator("body").evaluate(() => {
      window.top!.postMessage({type: "idms-save-request", sessionId: "section-test"}, parent.location.origin);
    });
    else await page.getByRole("button", { name: action, exact: true }).click();
    if (outcome === "not-ready") {
      await expect(page.getByText(/Subsection detection is not ready/)).toBeVisible();
      expect(saveCalls).toBe(0);
      return;
    }
    if (outcome === "empty" || outcome === "deleted" || outcome === "stale") {
      await expect(page.getByText(/Test reached save endpoint/)).toBeVisible();
      expect(saveCalls).toBe(1);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      return;
    }
    const dialog = page.getByRole("dialog", { name: "Review possible subsections" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(outcome === "fourth-level-parent" ? "2.2.3.5 Pasted title" : "2.2.1 Pasted title", {exact:true})).toBeVisible();
    await expect(dialog.locator('option[value="5"]')).toHaveCount(0);
    await expect(save).toBeDisabled();
    if (outcome === "fourth-level-parent") {
      await expect(dialog.getByRole("combobox")).toHaveValue("4");
      await expect(dialog.getByRole("combobox").locator("option")).toHaveCount(1);
      await dialog.getByRole("button", {name: "Apply suggestions and save"}).click();
      const applied = await page.frameLocator("#heading-plugin").locator("body").evaluate(() => (window as any).requests.find((r: any) => r.type.endsWith("-apply")));
      expect(applied.items[0].level).toBe(4);
      await expect(page.getByText(/Test reached save endpoint/)).toBeVisible();
      return;
    }
    if (outcome === "nested" || outcome === "depth-cap") {
      await expect(dialog.getByText("2.2.1.1 Nested", {exact: true})).toBeVisible();
      await expect(dialog.getByText("2.2.2 Sibling", {exact: true})).toBeVisible();
      await dialog.getByRole("combobox").nth(1).selectOption("3");
      await expect(dialog.getByText("2.2.2 Nested", {exact: true})).toBeVisible();
      await dialog.getByRole("checkbox").nth(0).uncheck();
      await expect(dialog.getByText("2.2.1 Nested", {exact: true})).toBeVisible();
      await expect(dialog.getByText("2.2.2 Sibling", {exact: true})).toBeVisible();
      await dialog.getByRole("button", {name: "Keep editing"}).click();
      expect(saveCalls).toBe(0);
      return;
    }
    if (outcome === "deleted-during-review") {
      await page.frameLocator("#heading-plugin").locator("body").evaluate(() => {
        (window as any).items = [];
        window.top!.postMessage({type: "idms-editor-input", sessionId: "section-test"}, parent.location.origin);
      });
      await expect(dialog).toHaveCount(0);
      expect(saveCalls).toBe(0);
      await page.getByRole("button", { name: action === "native Save" ? "Save" : action, exact: true }).click();
      await expect(page.getByText(/Test reached save endpoint/)).toBeVisible();
      expect(saveCalls).toBe(1);
      return;
    }
    expect(saveCalls).toBe(0);
    const requests = () => page.frameLocator("#heading-plugin").locator("body").evaluate(() => (window as any).requests);
    expect((await requests()).filter((r: any) => r.type.endsWith("-apply"))).toHaveLength(0);
    if (outcome === "skip") {
      await dialog.getByRole("button", { name: "Skip suggestions and save" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByText(/Test reached save endpoint/)).toBeVisible();
      expect(saveCalls).toBe(1);
      expect((await requests()).filter((r: any) => r.type.endsWith("-apply"))).toEqual([
        expect.objectContaining({items: [{paragraphId: "new-heading", expectedText: typedText, level: null}]}),
      ]);
      return;
    }
    await expect(dialog.getByRole("combobox")).toHaveValue("3");
    if (outcome === "body") await dialog.getByRole("checkbox").uncheck();
    await dialog.getByRole("button", { name: "Apply suggestions and save" }).click();
    const applied = (await requests()).find((r: any) => r.type.endsWith("-apply"));
    expect(applied.items).toEqual([{ paragraphId: "new-heading", expectedText: typedText, level: outcome === "body" ? null : 3, ...(outcome === "soft-break" ? {lineIndex:2, expectedParagraphText:"Body before\r\r9.9 Pasted title\rBody after\r\n"} : {}) }]);
    if (outcome === "conflict") {
      await expect(dialog.getByText(/paragraph changed during review/)).toBeVisible();
      expect(saveCalls).toBe(0);
    } else {
      await expect(dialog).toHaveCount(0);
      await expect(page.getByText(/Test reached save endpoint/)).toBeVisible();
      expect(saveCalls).toBe(1);
    }
  });
}

}
