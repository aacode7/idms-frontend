import { test, expect } from '@playwright/test';

for (const mode of ['view', 'edit']) {
  test(`two-document result stays view-only when opened in ${mode} mode`, async ({ page }) => {
    await page.route('**/api/v1/**', route => route.fulfill({ json:
      route.request().url().endsWith('/editable-sections') ? [{ key: 'heading-1', title: 'Heading', level: 1 }] :
      route.request().url().endsWith('/editor-session') ? {
        session_id: 'whole-view', documentServerUrl: '/onlyoffice', whole_document_view: true,
        edit_policy: 'placeholders', document: { title: 'Merged.docx' },
        editorConfig: { mode: 'view' }, placeholder_fields: 1, placeholders_skipped: [],
        placeholder_items: [{ index: 0, tag: 'idms-ph-0', label: 'Client', value: 'Client', changed: false }],
      } : { status: 'active' },
    }));
    await page.route('**/onlyoffice/web-apps/apps/api/documents/api.js', route => route.fulfill({
      contentType: 'application/javascript',
      body: 'window.DocsAPI={DocEditor:function(id,config){setTimeout(function(){config.events.onDocumentReady()},10);this.destroyEditor=function(){}}};',
    }));
    await page.goto(`/documents/doc/versions/version/edit?mode=${mode}`);
    await expect(page.getByText('Document ready. View only.')).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Go to field' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Edit fields' })).toHaveCount(0);
    await expect(page.getByRole('combobox', { name: 'Editable section' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Download clean DOCX' })).toBeVisible();
  });
}
