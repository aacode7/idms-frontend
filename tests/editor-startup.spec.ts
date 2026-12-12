import {test, expect, type Page} from '@playwright/test';

async function startup(page: Page, {hold = false, toolsReady = true, section = false} = {}) {
  let sessionRequests = 0, outlineRequests = 0, sdkRequests = 0;
  let release!: () => void;
  const held = new Promise<void>(resolve => {release = resolve;});
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/onlyoffice/startup')) return route.fulfill({json:{documentServerUrl:'/onlyoffice'}});
    if (path.endsWith('/editable-sections')) {outlineRequests++; return route.fulfill({json:[]});}
    if (path.endsWith('/editor-session')) {
      sessionRequests++;
      if (hold) await held;
      return route.fulfill({json:{session_id:'startup-session', documentServerUrl:'/onlyoffice',
        document:{title:'Document.docx'}, editorConfig:{mode:'edit',plugins:{autostart:['fields']}},
        edit_policy:section ? 'sections_and_placeholders' : 'placeholders',
        master_edit_regions:section ? 1 : 0,
        editable_section_key:section ? 'heading-1' : '__none__',
        editable_sections:section ? [{key:'heading-1',title:'Selected section',level:1,block_index:0}] : [],
        placeholder_fields:1, placeholders_skipped:[],
        placeholder_items:[{index:0,tag:'idms-ph-0',part:'body',label:'Client',value:'Client',changed:false}],
      }});
    }
    if (path.endsWith('/editor-drafts')) return route.fulfill({json:[]});
    return route.fulfill({json:{status:'active'}});
  });
  await page.route('**/onlyoffice/web-apps/apps/api/documents/api.js', route => {
    sdkRequests++;
    return route.fulfill({contentType:'application/javascript',body:`
      window.editorConstructions=0;
      window.DocsAPI={DocEditor:function(id,config){
        window.editorConstructions++;
        var frame=document.createElement('iframe');
        frame.srcdoc='<script>window.protectionsReady=${toolsReady};window.addEventListener("message",function(event){if(event.data.type==="idms-tools-status-request" && window.protectionsReady)window.top.postMessage({type:"idms-fields-ready",sessionId:"startup-session",editable:true},parent.location.origin)});<\/script>';
        document.getElementById(id).appendChild(frame);
        setTimeout(function(){config.events.onDocumentReady()},10);
        this.destroyEditor=function(){frame.remove()};
      }};
    `});
  });
  await page.clock.install();
  await page.goto('/documents/doc/versions/version/edit?mode=edit');
  return {release, sessions:()=>sessionRequests, outlines:()=>outlineRequests, sdk:()=>sdkRequests};
}

test('SDK preloading overlaps session preparation and never constructs an unvalidated editor', async ({page}) => {
  const state = await startup(page,{hold:true});
  await expect.poll(state.sessions).toBe(1);
  await expect.poll(state.sdk).toBe(1);
  expect(await page.evaluate(() => window.DocsAPI)).toBeUndefined();
  expect(state.outlines()).toBe(0);
  state.release();
  await expect(page.getByRole('combobox',{name:'Go to field'})).toBeEnabled();
  expect(state.sessions()).toBe(1); expect(state.outlines()).toBe(0);
  expect(await page.evaluate(() => (window as any).editorConstructions)).toBe(1);
});

test('a missed tools signal reconnects the same document and never unlocks before protections are ready', async ({page}) => {
  const state = await startup(page,{toolsReady:false});
  await expect(page.getByText('Loading editor tools…',{exact:true})).toBeVisible();
  await page.clock.fastForward(16000);
  await expect(page.getByRole('button',{name:'Reconnect editor tools'})).toHaveCount(0);
  await expect(page.getByText('Loading editor tools…',{exact:true})).toBeVisible();
  await expect(page.locator('.editor-frame > div').first()).toHaveAttribute('inert','');
  await expect(page.getByRole('button',{name:'Save',exact:true})).toBeDisabled();
  await page.clock.fastForward(2000);
  await expect(page.getByRole('button',{name:'Save',exact:true})).toBeDisabled();
  await page.frames().find(frame => frame.parentFrame())!.evaluate(() => {(window as any).protectionsReady=true;});
  await page.clock.fastForward(2000);
  await expect(page.locator('.editor-loading')).toHaveCount(0);
  await expect(page.getByRole('combobox',{name:'Go to field'})).toBeEnabled();
  await expect(page.getByRole('button',{name:'Save',exact:true})).toBeEnabled();
  expect(state.sessions()).toBe(1); expect(state.outlines()).toBe(0);
  expect(await page.evaluate(() => (window as any).editorConstructions)).toBe(1);
});

test('a failed native section activation keeps the editor covered and offers retry', async ({page}) => {
  await startup(page,{section:true});
  await expect(page.getByText('Loading editor tools…',{exact:true})).toBeVisible();
  await expect(page.locator('.editor-frame > div').first()).toHaveAttribute('inert','');
  await page.evaluate(() => window.postMessage({type:'idms-section-activation-error',sessionId:'startup-session'},location.origin));
  await expect(page.getByText(/The selected section could not be prepared for editing/)).toBeVisible();
  await expect(page.getByRole('button',{name:'Retry',exact:true})).toBeVisible();
  await expect(page.locator('.editor-frame > div').first()).toHaveAttribute('inert','');
});

test('native focus is handed off behind the loading cover before editing is released', async ({page}) => {
  await startup(page,{toolsReady:false});
  await expect(page.locator('.editor-loading')).toBeVisible();
  const mount = page.locator('.editor-frame > div').first();
  await expect(mount).toHaveAttribute('inert','');
  const plugin = page.frames().find(frame => frame.parentFrame())!;
  await plugin.evaluate(() => {
    (window as any).focusAllowed=false;
    window.addEventListener('message',event => {if(event.data.type==='idms-editor-focus-allowed')(window as any).focusAllowed=true;});
    window.top!.postMessage({type:'idms-editor-focus-request',sessionId:'wrong-session'},parent.location.origin);
  });
  await expect(mount).toHaveAttribute('inert','');
  await plugin.evaluate(() => window.top!.postMessage({type:'idms-editor-focus-request',sessionId:'startup-session'},parent.location.origin));
  await expect(mount).not.toHaveAttribute('inert','');
  await expect.poll(() => plugin.evaluate(() => (window as any).focusAllowed)).toBe(true);
  await expect(page.locator('.editor-loading')).toBeVisible();
  await expect(page.getByRole('button',{name:'Save',exact:true})).toBeDisabled();
  await plugin.evaluate(() => window.top!.postMessage({type:'idms-fields-ready',sessionId:'startup-session',editable:true},parent.location.origin));
  await expect(page.locator('.editor-loading')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Save',exact:true})).toBeEnabled();
});

for (const section of [false, true]) {
  test(`${section ? 'section' : 'field'} editing stays covered until input readiness and reports a stalled editor`, async ({page}) => {
    const state = await startup(page, {section, toolsReady:false});
    await expect(page.locator('.editor-loading')).toBeVisible();
    await expect(page.locator('.editor-frame > div').first()).toHaveAttribute('inert','');
    await expect(page.getByText('Document ready.', {exact:false})).toHaveCount(0);
    await page.clock.fastForward(12000);
    await expect(page.locator('.editor-frame > div').first()).toHaveAttribute('inert','');
    await expect(page.getByRole('button',{name:'Save',exact:true})).toBeDisabled();
    await page.evaluate(() => window.postMessage({type:'idms-editor-readiness-error',sessionId:'startup-session'},location.origin));
    await expect(page.getByText(/The document is still busy preparing editing/)).toBeVisible();
    await expect(page.getByRole('button',{name:'Retry',exact:true})).toBeVisible();
    await expect(page.locator('.editor-frame > div').first()).toHaveAttribute('inert','');
    expect(state.sessions()).toBe(1);
    expect(await page.evaluate(() => (window as any).editorConstructions)).toBe(1);
  });
}
