import { test, expect } from "@playwright/test";

for (const outcome of ["confirm", "skip", "conflict", "empty", "body"] as const) {
  test(`Save reviews possible subsections: ${outcome}`, async ({ page }) => {
    let saveCalls = 0;
    await page.route("**/api/v1/**", route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/editable-sections")) return route.fulfill({ json: [
        { key: "heading-1", title: "1.2 Parent", level: 2, block_index: 0 },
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
    await page.route("**/onlyoffice/web-apps/apps/api/documents/api.js", route => route.fulfill({
      contentType: "application/javascript", body: `
        window.DocsAPI={DocEditor:function(id,c){
          var iframe=document.createElement('iframe');iframe.id='heading-plugin';
          iframe.srcdoc='<script>window.requests=[];window.addEventListener("message",function(e){var d=e.data;if(!["idms-section-headings-scan","idms-section-headings-apply"].includes(d.type))return;window.requests.push(d);var r={type:"idms-section-headings-result",sessionId:"section-test",requestId:d.requestId,ok:true};if(d.type==="idms-section-headings-scan")r.items=${outcome === "empty" ? "[]" : JSON.stringify([{ paragraphId: "new-heading", text: "9.9 Pasted title", level: 2 }])};if(d.type==="idms-section-headings-apply"&&${outcome === "conflict"}){r.ok=false;r.reason="conflict";}window.top.postMessage(r,parent.location.origin);});setTimeout(function(){window.top.postMessage({type:"idms-fields-ready",sessionId:"section-test",subsections:true,editable:true},parent.location.origin)},100);<\\/script>';
          document.getElementById(id).appendChild(iframe);setTimeout(()=>c.events.onDocumentReady(),20);this.destroyEditor=function(){iframe.remove()};
        }};`,
    }));
    await page.goto("/documents/doc/versions/v1/edit?mode=edit&editSection=heading-1");
    const save = page.getByRole("button", { name: "Save", exact: true });
    await expect(save).toBeEnabled();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await save.click();
    if (outcome === "empty") {
      await expect(page.getByText(/Test reached save endpoint/)).toBeVisible();
      expect(saveCalls).toBe(1);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      return;
    }
    const dialog = page.getByRole("dialog", { name: "Review possible subsections" });
    await expect(dialog).toBeVisible();
    await expect(save).toBeDisabled();
    expect(saveCalls).toBe(0);
    const requests = () => page.frameLocator("#heading-plugin").locator("body").evaluate(() => (window as any).requests);
    expect((await requests()).filter((r: any) => r.type.endsWith("-apply"))).toHaveLength(0);
    if (outcome === "skip") {
      await dialog.getByRole("button", { name: "Skip suggestions and save" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByText(/Test reached save endpoint/)).toBeVisible();
      expect(saveCalls).toBe(1);
      expect((await requests()).filter((r: any) => r.type.endsWith("-apply"))).toHaveLength(0);
      return;
    }
    await expect(dialog.getByRole("combobox")).toHaveValue("3");
    if (outcome === "body") await dialog.getByRole("checkbox").uncheck();
    await dialog.getByRole("button", { name: "Apply suggestions and save" }).click();
    const applied = (await requests()).find((r: any) => r.type.endsWith("-apply"));
    expect(applied.items).toEqual([{ paragraphId: "new-heading", expectedText: "9.9 Pasted title", level: outcome === "body" ? null : 3 }]);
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
