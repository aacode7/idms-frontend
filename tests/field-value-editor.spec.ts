import { test, expect } from "@playwright/test";

for (const conflict of [false, true]) {
  test(`field value editor ${conflict ? "protects newer document edits" : "updates the selected form before saving"} on HTTP`, async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(crypto, "randomUUID", { value: undefined }));
    await page.route("**/api/v1/**", route => route.fulfill({ json:
      route.request().url().endsWith("/editor-session") ? {
        session_id: "field-edit", documentServerUrl: "/onlyoffice", edit_policy: "placeholders",
        document: { title: "Fields.docx" }, editorConfig: { mode: "edit" },
        placeholder_fields: 1, placeholders_skipped: [],
        placeholder_items: [{ index: 27, tag: "idms-ph-27", label: "HIS with biggest station number", value: "HIS with biggest station number", original_value: "HIS with biggest station number", changed: false }],
      } : { status: "active" },
    }));
    await page.route("**/onlyoffice/web-apps/apps/api/documents/api.js", route => route.fulfill({
      contentType: "application/javascript", body: `
        window.DocsAPI={DocEditor:function(id,config){
          var iframe=document.createElement('iframe');iframe.id='fake-value-plugin';
          iframe.srcdoc='<script>var current="Current live value";window.updates=[];window.addEventListener("message",function(e){var d=e.data;if(d.type==="idms-fields-read"){window.top.postMessage({type:"idms-fields-result",sessionId:"field-edit",requestId:d.requestId,values:{"idms-ph-27":current}},parent.location.origin);return;}if(!["idms-field-select","idms-field-read","idms-field-update"].includes(d.type))return;var ok=true,reason;if(d.type==="idms-field-update"){window.updates.push(d);if(${conflict}){ok=false;reason="conflict";current="Newer edit";}else current=d.value;}window.top.postMessage({type:"idms-field-result",sessionId:"field-edit",requestId:d.requestId,tag:d.tag,ok:ok,value:current,reason:reason},parent.location.origin)});setTimeout(function(){window.top.postMessage({type:"idms-fields-ready",sessionId:"field-edit",editable:true},parent.location.origin)},100);<\\/script>';
          document.getElementById(id).appendChild(iframe);
          setTimeout(function(){config.events.onDocumentReady()},20);
          this.destroyEditor=function(){iframe.remove()};
        }};`,
    }));
    await page.goto("/documents/doc/versions/v1/edit?mode=edit");
    const save = page.getByRole("button", { name: "Save", exact: true });
    const selector = page.getByRole("combobox", { name: "Go to field" });
    await expect(selector).toBeEnabled();
    await selector.selectOption("idms-ph-27");
    const input = page.getByRole("textbox", { name: "Field value", exact: true });
    await expect(input).toHaveValue("Current live value");
    await expect(page.getByText("Changed from original (1)")).toBeVisible();
    await expect(selector.locator('option[value="idms-ph-27"]')).toContainText("— changed");
    if (!conflict) {
      await page.frameLocator("#fake-value-plugin").locator("body").evaluate(() => {
        (window as Window & { current?: string }).current = "HIS with biggest station number";
        window.top?.postMessage({ type: "idms-editor-input", sessionId: "field-edit" }, window.parent.location.origin);
      });
      await expect(page.getByText("Changed from original (0)")).toBeVisible({ timeout: 2500 });
      await expect(input).toHaveValue("HIS with biggest station number");
    }
    await input.fill("<bad value>");
    const apply = page.getByRole("button", { name: "Apply value", exact: true });
    await expect(apply).toBeDisabled();
    await expect(save).toBeDisabled();
    await input.fill("Station 42");
    await expect(apply).toBeEnabled();
    await page.frameLocator("#fake-value-plugin").locator("body").evaluate(() => {
      window.top?.postMessage({ type: "idms-editor-input", sessionId: "field-edit" }, window.parent.location.origin);
    });
    await page.waitForTimeout(700);
    await expect(input).toHaveValue("Station 42");
    await page.getByRole("button", { name: "Version history" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "Save and leave" })).toBeDisabled();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await apply.click();
    const plugin = page.frameLocator("#fake-value-plugin");
    const update = await plugin.locator("body").evaluate(() => (window as Window & { updates?: unknown[] }).updates?.[0]);
    expect(update).toMatchObject({ type: "idms-field-update", sessionId: "field-edit", tag: "idms-ph-27", value: "Station 42", expectedValue: conflict ? "Current live value" : "HIS with biggest station number" });
    if (conflict) {
      await expect(page.getByText("This field changed inside the document", { exact: false })).toBeVisible();
      await expect(save).toBeDisabled();
      await page.getByRole("button", { name: "Reload value" }).click();
      await expect(input).toHaveValue("Newer edit");
    } else {
      await expect(page.getByText("Value applied to the document", { exact: false })).toBeVisible();
      await input.fill("HIS with biggest station number");
      await apply.click();
      await expect(page.getByText("Changed from original (0)")).toBeVisible();
    }
    await expect(save).toBeEnabled();
  });
}
