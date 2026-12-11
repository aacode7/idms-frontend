import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Run the real section plugin against a same-origin ribbon and SDK fixture.
const plugin = readFileSync(
  resolve(process.cwd(), "../idms-backend/app/assets/field-plugin/main.js"),
  "utf8",
);

for (const sectionEditing of [true, false]) {
  test(`${sectionEditing ? "selected-section" : "field-only"} editing exposes the appropriate native toolbar`, async ({
    page,
  }) => {
    await page.route("**/toolbar-fixture", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><html><head><style>
        .panel:not(.active) { display: none; }
      </style></head><body>
        <div id="toolbar">
          <ul role="tablist">
            <li class="active"><a role="tab" data-tab="home">Home</a></li>
            <li><a role="tab" data-tab="ins">Insert</a></li>
            <li><a role="tab" data-tab="layout">Layout</a></li>
          </ul>
          <section class="panel active" data-tab="home">
            <label for="font">Font</label><select id="font"><option>Arial</option><option>Calibri</option></select>
            <label for="font-size">Font size</label><input id="font-size" type="number" value="12">
            <button>Bold</button>
          </section>
          <section class="panel" data-tab="ins"><button>Image</button></section>
          <section class="panel" data-tab="layout">Page layout</section>
        </div>
        <aside id="right-menu"><button>Paragraph settings</button></aside>
        <script>
          window.sectionInside = true;
          window.restrictions = [];
          document.querySelectorAll('[role="tab"]').forEach(tab => tab.onclick = () => {
            document.querySelectorAll('#toolbar li').forEach(li => li.classList.remove('active'));
            document.querySelectorAll('.panel').forEach(panel => panel.classList.toggle('active', panel.dataset.tab === tab.dataset.tab));
            tab.closest('li').classList.add('active');
          });
        </script>
        <iframe src="/toolbar-plugin-fixture"></iframe>
      </body></html>`,
      }),
    );
    await page.route("**/toolbar-plugin-fixture", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><html><body data-field-editable="true" data-merged-insert-only="true"
        data-section-tag="${sectionEditing ? "idms_master_edit:session" : ""}">
        <script>
          const content = {GetElementsCount: () => 1, GetElement: () => paragraph};
          const section = {GetTag: () => 'idms_master_edit:session', GetContent: () => content};
          const paragraph = {GetClassType: () => 'paragraph', GetOutlineLvl: () => 1,
            GetText: () => '1 Section', GetInternalId: () => 'heading',
            GetParentContentControl: () => parent.sectionInside ? section : null};
          window.Api = {GetDocument: () => ({
            GetAllContentControls: () => [section], GetCurrentParagraph: () => paragraph,
            GetSelectedDrawings: () => [], GetRangeBySelect: () => null
          })};
          window.Asc = {scope: {}, plugin: {
            callCommand: (fn, close, recalc, done) => done(fn()),
            executeMethod: (name, args, done) => { if (name === 'SetEditingRestrictions') parent.restrictions.push(args[0]); if (done) done(); },
            attachEditorEvent() {}, detachEditorEvent() {}
          }};
        </script>
        <script src="/toolbar-plugin.js"></script>
        <script>Asc.plugin.init();</script>
      </body></html>`,
      }),
    );
    await page.route("**/toolbar-plugin.js", (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: plugin,
      }),
    );
    await page.goto("/toolbar-fixture");
    const home = page.getByRole("tab", { name: "Home", exact: true });
    const insert = page.getByRole("tab", { name: "Insert", exact: true });
    await expect(insert).toBeVisible();
    await expect(page.getByRole("tab", { name: "Layout" })).toBeHidden();
    if (!sectionEditing) {
      await expect(home).toBeHidden();
      await expect(
        page.getByRole("button", { name: "Image", exact: true }),
      ).toBeVisible();
      return;
    }
    await expect(home).toBeVisible();
    await expect(page.getByLabel("Font", { exact: true })).toBeVisible();
    await page.getByLabel("Font", { exact: true }).selectOption("Calibri");
    await page.getByLabel("Font size", { exact: true }).fill("16");
    await page.getByRole("button", { name: "Bold", exact: true }).click();
    await insert.click();
    await expect(
      page.getByRole("button", { name: "Image", exact: true }),
    ).toBeVisible();
    await home.click();
    await expect(page.getByLabel("Font size", { exact: true })).toBeVisible();
    await page.evaluate(() => {
      (window as any).sectionInside = false;
    });
    await expect(page.locator('[data-tab="home"].panel')).toHaveAttribute(
      "inert",
      "",
    );
    await expect
      .poll(() => page.evaluate(() => (window as any).restrictions.at(-1)))
      .toBe("readOnly");
    await page.evaluate(() => {
      (window as any).sectionInside = true;
    });
    await expect(page.locator('[data-tab="home"].panel')).not.toHaveAttribute(
      "inert",
      "",
    );
    await expect
      .poll(() => page.evaluate(() => (window as any).restrictions.at(-1)))
      .toBe("none");
  });
}
