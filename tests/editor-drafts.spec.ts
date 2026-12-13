import {test, expect, type Page} from '@playwright/test';

async function setup(page: Page, {reject = false, holdCheckpoint = false, fieldless = false, rejectPublication = false, failDownloadOnce = false, reviewHeadings = false, holdTransitionReady = false, captionMarkers = false, holdCaptionMarkers = false, loseRestoreFocusOnce = false} = {}) {
  let nextDraft = 0, starts = 0, checkpoints = 0, publications = 0, newVersions = 0, sectionLoads = 0;
  let pendingEdits = false, activeRequests = 0, peakRequests = 0, autosaves = 0, exports = 0;
  let release: (() => void) | undefined;
  const held = new Promise<void>(resolve => { release = resolve; });
  const drafts = new Map<string, any>();
  const opened: {draft: string; version: string; section: string}[] = [];
  const downloads: string[] = [];
  const sections = [
    {key:'heading-1', title:'First section', authored_title:'First section', level:1, block_index:0},
    {key:'heading-3', title:'Second section', authored_title:'Second section', level:1, block_index:2},
  ];
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const id = path.split('/editor-drafts/')[1]?.split('/')[0];
    if (path.endsWith('/editable-sections')) { sectionLoads++; return route.fulfill({json:sections}); }
    if (path.endsWith('/editor-session')) {
      const body = route.request().postDataJSON();
      body.editable_section_key ??= '__none__';
      expect(body.draft_mode).toBe(true);
      const version = path.split('/versions/')[1].split('/')[0];
      const draftId = body.draft_id || `draft-${++nextDraft}`;
      if (!drafts.has(draftId)) drafts.set(draftId, {draft_id:draftId, draft_revision:0,
        base_version_id:version, base_version_number:version === 'v1' ? 1 : 2,
        has_changes:false, status:'active'});
      opened.push({draft:draftId, version, section:body.editable_section_key});
      return route.fulfill({json:{...drafts.get(draftId),
        session_id:`session-${++starts}`, documentServerUrl:'/onlyoffice',
        document:{title:'Merged.docx'}, editorConfig:{mode:fieldless && body.editable_section_key==='__none__' ? 'view' : 'edit',plugins:{autostart:['fields']}},
        edit_policy:'sections_and_placeholders', master_edit_regions:body.editable_section_key==='__none__' ? 0 : 1,
        text_search_replace:true, placeholder_fields:1, placeholder_items:[], placeholders_skipped:[],
        editable_sections:sections, editable_section_key:body.editable_section_key,
      }});
    }
    if (path.endsWith('/draft-checkpoint') || path.endsWith('/draft-metadata') || path.endsWith('/draft-autosave')) {
      if (path.endsWith('/draft-autosave')) autosaves++;
      checkpoints++; activeRequests++; peakRequests=Math.max(peakRequests,activeRequests);
      if (holdCheckpoint && checkpoints === 1) await held;
      activeRequests--;
      if (reject) return route.fulfill({status:422,json:{detail:'A protected paragraph changed. Your draft is preserved.'}});
      const draft = drafts.get(opened.at(-1)!.draft);
      expect(route.request().postDataJSON().expected_revision).toBe(draft.draft_revision);
      if (pendingEdits) {draft.draft_revision++;draft.has_changes=true;pendingEdits=false;}
      return route.fulfill({json:{...draft}});
    }
    if (path.endsWith('/text-search')) return route.fulfill({json:{...drafts.get(id!),
      total:2, matches:[{id:'a'.repeat(64), before:'First ',text:'needle',after:' example',location:'First section',can_replace:true,reason:null}],
      replaceable_counts:{needle:2},next_offset:null,latest_version_id:'v1',version_number:1,
    }});
    if (path.endsWith('/text-replace-all')) {
      const draft=drafts.get(id!);draft.draft_revision++;draft.has_changes=true;
      return route.fulfill({json:{...draft,replaced:2,saved_to_draft:true}});
    }
    if (path.endsWith('/publish')) {
      publications++;
      if (rejectPublication) return route.fulfill({status:422,json:{detail:'The draft is preserved. Publication failed: The new document is missing its existing project revision-history table.'}});
      const draft=drafts.get(id!);
      expect(route.request().postDataJSON().expected_revision).toBe(draft.draft_revision);
      if (!draft.has_changes) return route.fulfill({json:{...draft,status:'unchanged',saved_version_id:draft.base_version_id}});
      newVersions++;draft.status='published';
      return route.fulfill({json:{...draft,status:'saved',saved_version_id:'v2',saved_version_number:2}});
    }
    if (path.endsWith('/download-clean')) {
      downloads.push(path.split('/versions/')[1].split('/')[0]);
      if (failDownloadOnce && downloads.length === 1) return route.fulfill({status:503,body:'Temporary download failure'});
      return route.fulfill({body:'docx', contentType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
    }
    if (path.endsWith('/editor-drafts')) return route.fulfill({json:[]});
    if (id && drafts.has(id)) return route.fulfill({json:{...drafts.get(id)}});
    return route.fulfill({json:{status:'active',session_status:'active'}});
  });
  await page.route('**/onlyoffice/web-apps/apps/api/documents/api.js', route => route.fulfill({
    contentType:'application/javascript', body:`window.DocsAPI={DocEditor:function(id,c){
      window.editorConfig=c;var frame=document.createElement('iframe');
      frame.srcdoc='<script>var session='+JSON.stringify(c.session_id)+';var restoring=null;var initial=true;'+${JSON.stringify(`
        window.addEventListener('message',function(e){var d=e.data;
          if(d.type==='idms-editor-input-resume') {
            restoring=d.requestId;
            window.top.postMessage({type:'idms-editor-focus-request',sessionId:session},parent.location.origin);
          }
          if(d.type==='idms-editor-focus-allowed') {
            if(restoring && ${loseRestoreFocusOnce} && !window.lostRestoreFocus) {
              window.lostRestoreFocus=true;
              window.top.document.body.tabIndex=-1;
              window.top.document.body.focus();
              return;
            }
            var frameFocusedBeforeInput=document.hasFocus();var input=document.querySelector('textarea');input.focus();
            window.top.postMessage({type:'test-native-focus',sessionId:session,phase:restoring?'restore':'startup',frameFocusedBeforeInput:frameFocusedBeforeInput,
              inert:window.top.document.querySelector('.editor-frame > div').inert,
              focused:document.activeElement===input,
              covered:!!window.top.document.querySelector('.editor-loading')},parent.location.origin);
            if(initial) {initial=false;if(!${holdTransitionReady} || session==='session-1') window.top.postMessage({type:'idms-fields-ready',sectionReady:true,sessionId:session,editable:true,subsections:true,changeCheck:true,captionMarkers:${captionMarkers}},parent.location.origin)}
            else if(restoring && !window.holdRestore) {window.top.postMessage({type:'idms-editor-input-restored',sessionId:session,requestId:restoring,ok:true},parent.location.origin);restoring=null}
          }
          if(d.type==='idms-editor-export-request') window.top.postMessage({type:'idms-editor-export-result',sessionId:session,requestId:d.requestId,ok:true,url:'http://onlyoffice/cache/files/data/'+session+'_test/output.docx'},parent.location.origin);
          if(d.type==='idms-editor-caption-markers') {
            window.top.captionMarkerPreparations=(window.top.captionMarkerPreparations||0)+1;
            window.captionRequest=d;
            if(!${holdCaptionMarkers}) window.top.postMessage({type:'idms-editor-caption-markers-result',sessionId:session,requestId:d.requestId,ok:true},parent.location.origin);
          }
          if(d.type==='idms-section-headings-scan') window.top.postMessage({type:'idms-section-headings-result',sessionId:session,requestId:d.requestId,ok:true,items:${reviewHeadings ? "[{paragraphId:'new-heading',text:'9.9 Added child',level:2}]" : "[]"}},parent.location.origin);
          if(d.type==='idms-section-headings-apply') {
            window.top.postMessage({type:'idms-editor-input',sessionId:session},parent.location.origin);
            window.top.postMessage({type:'idms-section-headings-result',sessionId:session,requestId:d.requestId,ok:true},parent.location.origin);
          }
        });
        document.documentElement.appendChild(document.createElement('textarea'));
        setTimeout(function(){window.top.postMessage({type:'idms-editor-focus-request',sessionId:session},parent.location.origin)},20);
      `)}+'</script>';
      document.getElementById(id).appendChild(frame);setTimeout(function(){c.events.onDocumentReady()},10);
      this.destroyEditor=function(){frame.remove()};
    }};`,
  }));
  await page.exposeFunction('recordDraftExport', () => { exports++; });
  await page.addInitScript(() => window.addEventListener('message', e => {
    if(e.data?.type==='test-native-focus') ((window.top as any).nativeFocusResults ||= []).push(e.data);
    if (e.data?.type === 'idms-editor-export-request') (window.top as any).recordDraftExport();
  }));
  await page.clock.install();
  await page.goto('/documents/doc/versions/v1/edit?mode=edit'+(fieldless ? '' : '&editSection=heading-1'));
  await expect(page.getByRole('button',{name:'Save new version',exact:true})).toBeEnabled();
  return {opened,downloads, starts:()=>starts, checkpoints:()=>checkpoints,
    sectionLoads:()=>sectionLoads, autosaves:()=>autosaves, exports:()=>exports,
    publications:()=>publications,newVersions:()=>newVersions,peakRequests:()=>peakRequests,release:()=>release!(),
    edit:async()=>{
      pendingEdits=true;
      await page.evaluate(()=>{
        (window as any).editorConfig.events.onDocumentStateChange({data:true});
        (window as any).editorConfig.events.onDocumentStateChange({data:false});
      });
    },
  };
}

test('autosave, section changes and replacements accumulate in one draft until explicit publication',async({page})=>{
  const state=await setup(page);
  expect(state.sectionLoads()).toBe(0);
  await state.edit();await page.clock.fastForward(16000);
  await expect.poll(()=>state.checkpoints()).toBe(1);
  await expect(page.getByRole('status',{name:'Draft status'})).toContainText('Draft saved');
  expect(state.starts()).toBe(1);expect(state.newVersions()).toBe(0);
  expect(state.autosaves()).toBe(1);expect(state.exports()).toBe(0);
  const outlinesBeforeSwitch = state.sectionLoads();
  await page.getByRole('combobox',{name:'Editable section'}).selectOption('heading-3');
  await expect.poll(()=>state.starts()).toBe(2);
  await expect(page.getByRole('button',{name:'Save new version',exact:true})).toBeEnabled();
  expect(state.opened.map(item=>item.draft)).toEqual(['draft-1','draft-1']);
  expect(state.sectionLoads()).toBe(outlinesBeforeSwitch);
  expect(state.newVersions()).toBe(0);
  await page.getByRole('button',{name:'Search and replace',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Search and replace'});
  await dialog.getByLabel('Find',{exact:true}).fill('needle');
  await page.clock.fastForward(500);
  await dialog.getByLabel('Replace with',{exact:true}).fill('updated');
  await dialog.getByRole('button',{name:'Replace all 2 occurrences',exact:true}).click();
  await dialog.getByRole('button',{name:'Confirm replacement',exact:true}).click();
  await expect(dialog.getByRole('status',{name:'Replacement status'})).toContainText('No new version was created');
  expect(state.newVersions()).toBe(0);
  await dialog.getByRole('button',{name:'Done',exact:true}).click();
  await expect(page.getByRole('button',{name:'Save new version',exact:true})).toBeEnabled();
  expect(state.starts()).toBe(3);
  const replacementFocus = await page.evaluate(() => (window as any).nativeFocusResults);
  expect(replacementFocus.filter((result: any) => result.sessionId === 'session-3').map((result: any) => result.phase))
    .toEqual(['startup', 'restore']);
  await page.getByRole('button',{name:'Save new version',exact:true}).click();
  await expect(page).toHaveURL(/versions\/v2\/edit/);
  await expect(page.getByRole('button',{name:'Save new version',exact:true})).toBeEnabled();
  await expect(page.getByRole('status',{name:'Draft status'})).toContainText('based on v2');
  expect(state.newVersions()).toBe(1);expect(state.starts()).toBe(4);
});

test('downloading the last saved version leaves pending draft edits intact',async({page})=>{
  const state=await setup(page);await state.edit();
  await page.getByRole('button',{name:'Download clean DOCX',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Download clean DOCX'});
  await dialog.getByRole('button',{name:'Download last saved version',exact:true}).click();
  await expect.poll(()=>state.downloads).toEqual(['v1']);
  expect(state.publications()).toBe(0);expect(state.starts()).toBe(1);
  await expect(page.getByRole('status',{name:'Draft status'})).toContainText('Unsaved draft changes');
});

test('save and download publishes once, exports that version and continues from its new draft',async({page})=>{
  const state=await setup(page);await state.edit();
  await page.getByRole('button',{name:'Download clean DOCX',exact:true}).click();
  await page.getByRole('dialog',{name:'Download clean DOCX'}).getByRole('button',{name:'Save new version & download',exact:true}).click();
  await expect.poll(()=>state.downloads).toEqual(['v2']);
  await expect(page).toHaveURL(/versions\/v2\/edit/);
  await expect(page.getByRole('button',{name:'Save new version',exact:true})).toBeEnabled();
  expect(state.newVersions()).toBe(1);expect(state.starts()).toBe(2);
});

for (const outcome of ['apply','skip','cancel','publication-failure','download-failure'] as const) {
  test(`save and download hands the dialog to subsection review: ${outcome}`,async({page})=>{
    const state=await setup(page,{reviewHeadings:true,rejectPublication:outcome==='publication-failure',failDownloadOnce:outcome==='download-failure'});
    await state.edit();
    await page.getByRole('button',{name:'Download clean DOCX',exact:true}).click();
    const downloadDialog=page.getByRole('dialog',{name:'Download clean DOCX'});
    await downloadDialog.getByRole('button',{name:'Save new version & download',exact:true}).click();
    const review=page.getByRole('dialog',{name:'Review possible subsections'});
    await expect(review).toBeVisible();
    await expect(downloadDialog).toBeHidden();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await review.getByRole('checkbox').uncheck();
    await review.getByRole('checkbox').check();
    expect(state.publications()).toBe(0);
    if(outcome==='cancel') {
      await review.getByRole('button',{name:'Keep editing',exact:true}).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByRole('button',{name:'Save new version',exact:true})).toBeEnabled();
      expect(state.publications()).toBe(0);expect(state.downloads).toEqual([]);
      return;
    }
    const downloaded=outcome==='apply'||outcome==='skip' ? page.waitForEvent('download') : null;
    await review.getByRole('button',{name:outcome==='skip'?'Skip suggestions and save':'Apply suggestions and save',exact:true}).click();
    if(outcome==='publication-failure') {
      await expect(downloadDialog.getByRole('alert')).toContainText('The new version was not saved');
      expect(state.newVersions()).toBe(0);expect(state.downloads).toEqual([]);
    } else if(outcome==='download-failure') {
      await expect(downloadDialog.getByRole('alert')).toContainText('Version v2 was saved, but its download failed');
      await expect(downloadDialog.getByRole('button',{name:'Retry download v2',exact:true})).toBeEnabled();
      expect(state.newVersions()).toBe(1);
    } else {
      expect((await downloaded!).suggestedFilename()).toBe('document.docx');
      await expect(page).toHaveURL(/versions\/v2\/edit/);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(state.downloads).toEqual(['v2']);expect(state.newVersions()).toBe(1);
    }
    expect(state.publications()).toBe(1);
  });
}

test('no-change save creates no version and keeps the editor mounted',async({page})=>{
  const state=await setup(page);
  await page.getByRole('button',{name:'Save new version',exact:true}).click();
  await expect(page.getByText('Already saved. No document changes were found; no new version was created.')).toBeVisible();
  expect(state.newVersions()).toBe(0);expect(state.starts()).toBe(1);
});

test('the native Save command checkpoints the draft and only explicit publication creates a version', async ({page}) => {
  const state = await setup(page);
  await state.edit();
  await page.frames().find(frame => frame.parentFrame())!.evaluate(() => {
    window.top!.postMessage({type: 'idms-save-request', sessionId: (window as any).session}, window.parent.location.origin);
  });
  await expect(page.getByText('Draft saved. Use Save new version to publish your changes.', {exact:true})).toBeVisible();
  expect(state.checkpoints()).toBe(1);
  expect(state.publications()).toBe(0);
  expect(state.starts()).toBe(1);
  await page.getByRole('button', {name:'Save new version', exact:true}).click();
  await expect(page).toHaveURL(/versions\/v2\/edit/);
  expect(state.newVersions()).toBe(1);
});

test('a rejected checkpoint keeps the draft open and never publishes',async({page})=>{
  const state=await setup(page,{reject:true});await state.edit();
  await page.getByRole('button',{name:'Save new version',exact:true}).click();
  await expect(page.getByText('A protected paragraph changed. Your draft is preserved.').first()).toBeVisible();
  expect(state.publications()).toBe(0);expect(state.starts()).toBe(1);
});

test('explicit save waits for a background checkpoint and exports the latest edits without overlap',async({page})=>{
  const state=await setup(page,{holdCheckpoint:true});await state.edit();
  await page.clock.fastForward(16000);await expect.poll(()=>state.checkpoints()).toBe(1);
  await state.edit();
  await page.getByRole('button',{name:'Save new version',exact:true}).click();
  expect(state.publications()).toBe(0);
  state.release();
  await expect(page).toHaveURL(/versions\/v2\/edit/);
  expect(state.checkpoints()).toBe(2);expect(state.peakRequests()).toBe(1);expect(state.newVersions()).toBe(1);
});

test('publication reuses a completed autosave when no newer edits exist', async ({page}) => {
  const state = await setup(page);
  await state.edit();
  await page.clock.fastForward(16000);
  await expect(page.getByRole('status', {name:'Draft status'})).toContainText('Draft saved');
  expect(state.autosaves()).toBe(1);
  await page.getByRole('button', {name:'Save new version', exact:true}).click();
  await expect(page).toHaveURL(/versions\/v2\/edit/);
  expect(state.checkpoints()).toBe(1);
  expect(state.exports()).toBe(0);
  expect(state.newVersions()).toBe(1);
});

test('publication waits for an in-flight autosave without exporting the same content again', async ({page}) => {
  const state = await setup(page, {holdCheckpoint:true});
  await state.edit();
  await page.clock.fastForward(16000);
  await expect.poll(() => state.autosaves()).toBe(1);
  await page.getByRole('button', {name:'Save new version', exact:true}).click();
  expect(state.publications()).toBe(0);
  state.release();
  await expect(page).toHaveURL(/versions\/v2\/edit/);
  expect(state.checkpoints()).toBe(1);
  expect(state.exports()).toBe(0);
  expect(state.newVersions()).toBe(1);
});

test('applying heading suggestions after autosave exports the corrected document before publishing', async ({page}) => {
  const state = await setup(page, {reviewHeadings:true});
  await state.edit();
  await page.clock.fastForward(16000);
  await expect(page.getByRole('status', {name:'Draft status'})).toContainText('Draft saved');
  await page.getByRole('button', {name:'Save new version', exact:true}).click();
  await page.getByRole('dialog', {name:'Review possible subsections'})
    .getByRole('button', {name:'Apply suggestions and save', exact:true}).click();
  await expect(page).toHaveURL(/versions\/v2\/edit/);
  expect(state.checkpoints()).toBe(2);
  expect(state.exports()).toBe(1);
  expect(state.newVersions()).toBe(1);
});

test('explicit metadata-only save avoids document export and section validation', async ({page}) => {
  const state = await setup(page);
  await page.getByRole('textbox', {name:'Change summary'}).fill('Updated summary');
  await page.getByRole('button', {name:'Save new version', exact:true}).click();
  await expect(page.getByText('Already saved. No document changes were found; no new version was created.')).toBeVisible();
  expect(state.checkpoints()).toBe(1);
  expect(state.autosaves()).toBe(0);
  expect(state.exports()).toBe(0);
});

test('a fieldless view can switch to an editable section without an unavailable snapshot plugin',async({page})=>{
  const state=await setup(page,{fieldless:true});
  await page.getByRole('combobox',{name:'Editable section'}).selectOption('heading-1');
  await expect(page.getByRole('button',{name:'Save new version',exact:true})).toBeEnabled();
  await expect.poll(()=>state.starts()).toBe(2);
  await state.edit();await page.getByRole('button',{name:'Save new version',exact:true}).click();
  await expect(page).toHaveURL(/versions\/v2\/edit/);
  expect(state.newVersions()).toBe(1);
});

 test('metadata changes save without requesting any document conversion', async ({page}) => {
  const state = await setup(page);
  await page.getByRole('textbox', {name:'Change summary'}).fill('A new summary');
  await page.clock.fastForward(16000);
  await expect.poll(() => state.checkpoints()).toBe(1);
  expect(state.autosaves()).toBe(0);expect(state.exports()).toBe(0);
  expect(state.starts()).toBe(1);expect(state.newVersions()).toBe(0);
});


test('publication failure stays in the download dialog and never pretends a version was saved', async ({page}) => {
  const state = await setup(page, {rejectPublication:true});await state.edit();
  await page.getByRole('button',{name:'Download clean DOCX',exact:true}).click();
  const dialog = page.getByRole('dialog',{name:'Download clean DOCX'});
  await dialog.getByRole('button',{name:'Save new version & download',exact:true}).click();
  await expect(dialog.getByRole('alert')).toContainText('The new version was not saved, so no download started.');
  await expect(dialog.getByRole('alert')).toContainText('revision-history table');
  await expect(dialog.getByRole('button',{name:'Save new version & download',exact:true})).toBeEnabled();
  expect(state.downloads).toEqual([]);expect(state.newVersions()).toBe(0);expect(state.starts()).toBe(1);
});

test('a saved version with a failed download retries that exact version without publishing again', async ({page}) => {
  const state = await setup(page, {failDownloadOnce:true});await state.edit();
  await page.getByRole('button',{name:'Download clean DOCX',exact:true}).click();
  const dialog = page.getByRole('dialog',{name:'Download clean DOCX'});
  await dialog.getByRole('button',{name:'Save new version & download',exact:true}).click();
  await expect(page).toHaveURL(/versions\/v2\/edit/);
  await expect(dialog.getByRole('alert')).toContainText('Version v2 was saved, but its download failed.');
  await expect(dialog.getByRole('button',{name:'Retry download v2',exact:true})).toBeEnabled();
  const downloaded = page.waitForEvent('download');
  await dialog.getByRole('button',{name:'Retry download v2',exact:true}).click();
  expect((await downloaded).suggestedFilename()).toBe('document.docx');
  await expect(dialog).toBeHidden();
  expect(state.downloads).toEqual(['v2','v2']);expect(state.publications()).toBe(1);expect(state.newVersions()).toBe(1);
});


test('section switches and search returns hand focus to a non-inert editor under its cover', async ({page}) => {
  const state = await setup(page);
  const mount = page.locator('.editor-frame > div').first();
  for (const section of ['heading-3', 'heading-1', 'heading-3']) {
    await page.getByRole('combobox', {name:'Editable section'}).selectOption(section);
    await expect(page.getByRole('button', {name:'Save new version', exact:true})).toBeEnabled();
    await expect(page.locator('.editor-loading')).toHaveCount(0);
    await expect(mount).not.toHaveAttribute('inert', '');
  }
  const sessions = state.starts();
  for (let i=0; i<2; i++) {
    await page.getByRole('button', {name:'Search and replace', exact:true}).click();
    await page.getByRole('dialog', {name:'Search and replace'})
      .getByRole('button', {name:'Close search and replace', exact:true}).click();
    await expect(page.locator('.editor-loading')).toHaveCount(0);
    await expect(page.getByRole('button', {name:'Save new version', exact:true})).toBeEnabled();
    const frame = page.frames().find(frame => frame.parentFrame())!;
    expect(await frame.evaluate(() => document.activeElement?.tagName)).toBe('TEXTAREA');
  }
  expect(state.starts()).toBe(sessions);
  const results = await page.evaluate(() => (window as any).nativeFocusResults);
  expect(results.length).toBeGreaterThanOrEqual(9);
  for (const session of ['session-2','session-3','session-4']) {
    expect(results.filter((result: any) => result.sessionId === session).slice(0,2).map((result: any) => result.phase))
      .toEqual(['startup','restore']);
  }
  for (const result of results) expect(result).toMatchObject({inert:false, focused:true, covered:true, frameFocusedBeforeInput:true});
});


test('a section handoff recovers when the browser loses its first focus attempt', async ({page}) => {
  const state = await setup(page, {loseRestoreFocusOnce:true});
  await page.getByRole('combobox', {name:'Editable section'}).selectOption('heading-3');
  await expect.poll(() => state.starts()).toBe(2);
  await expect(page.locator('.editor-loading')).toHaveCount(0);
  const frame = page.frames().find(frame => frame.parentFrame())!;
  expect(await frame.evaluate(() => (window as any).lostRestoreFocus)).toBe(true);
  expect(await frame.evaluate(() => document.activeElement?.tagName)).toBe('TEXTAREA');
  expect(state.starts()).toBe(2);
  expect(state.publications()).toBe(0);
});

test('a stalled search return stays covered and retries the existing editor', async ({page}) => {
  const state = await setup(page);
  const frame = page.frames().find(frame => frame.parentFrame())!;
  await frame.evaluate(() => {(window as any).holdRestore=true;});
  await page.getByRole('button',{name:'Search and replace',exact:true}).click();
  await page.getByRole('dialog',{name:'Search and replace'})
    .getByRole('button',{name:'Close search and replace',exact:true}).click();
  await expect(page.getByText('Loading editor tools…',{exact:true})).toBeVisible();
  await frame.evaluate(() => window.top!.postMessage({type:'idms-editor-input-restored',
    sessionId:(window as any).session,requestId:'old-request',ok:true},parent.location.origin));
  await expect(page.locator('.editor-loading')).toBeVisible();
  await page.clock.fastForward(61000);
  await expect(page.getByRole('button',{name:'Retry restoring editor'})).toBeVisible();
  await expect(page.locator('.editor-frame > div').first()).toHaveAttribute('inert','');
  await frame.evaluate(() => {(window as any).holdRestore=false;});
  await page.getByRole('button',{name:'Retry restoring editor'}).click();
  await expect(page.locator('.editor-loading')).toHaveCount(0);
  expect(state.starts()).toBe(1);
  expect(await frame.evaluate(() => document.activeElement?.tagName)).toBe('TEXTAREA');
});

test('returning from the background recovers a timed-out handoff without losing edits', async ({page}) => {
  const state = await setup(page);
  const frame = page.frames().find(frame => frame.parentFrame())!;
  await frame.evaluate(() => {
    (window as any).holdRestore=true;
    const input=document.querySelector('textarea')!;
    input.value='preserved edit';input.setSelectionRange(3,3);
  });
  await page.getByRole('button',{name:'Search and replace',exact:true}).click();
  await page.getByRole('dialog',{name:'Search and replace'})
    .getByRole('button',{name:'Close search and replace',exact:true}).click();
  await expect(page.locator('.editor-loading')).toBeVisible();
  await expect.poll(() => frame.evaluate(() => (window as any).restoring)).not.toBeNull();
  await page.clock.fastForward(61000);
  await expect(page.getByRole('button',{name:'Retry restoring editor'})).toBeVisible();
  // Headless Chromium keeps every page focused, even after bringToFront on
  // another tab. Supply the OS focus state with the corresponding events.
  await page.evaluate(() => {
    (window as any).foreground=false;
    const hasFocus=document.hasFocus.bind(document);
    Object.defineProperty(document,'hasFocus',{value:() => (window as any).foreground && hasFocus(),configurable:true});
    window.dispatchEvent(new Event('blur'));
  });
  await frame.evaluate(() => {(window as any).holdRestore=false;});
  await page.evaluate(() => {
    (window as any).foreground=true;
    window.dispatchEvent(new Event('focus'));
  });
  await expect(page.locator('.editor-loading')).toHaveCount(0);
  expect(state.starts()).toBe(1);
  expect(state.publications()).toBe(0);
  expect(await frame.evaluate(() => {
    const input=document.querySelector('textarea')!;
    return {value:input.value,start:input.selectionStart,end:input.selectionEnd,focused:document.activeElement===input};
  })).toEqual({value:'preserved edit',start:3,end:3,focused:true});
});

test('a slow section transition keeps waiting past 90 seconds and recovers after its timeout', async ({page}) => {
  const state=await setup(page,{holdTransitionReady:true});
  await page.getByRole('combobox',{name:'Editable section',exact:true}).selectOption('heading-3');
  await expect.poll(()=>state.starts()).toBe(2);
  await expect.poll(()=>page.evaluate(()=>(window as any).nativeFocusResults.some((r:any)=>r.sessionId==='session-2'))).toBe(true);
  await page.clock.fastForward(95_000);
  await expect(page.getByRole('button',{name:'Retry opening editor'})).toHaveCount(0);
  await expect(page.locator('.editor-loading')).toBeVisible();
  await page.clock.fastForward(210_000);
  await expect(page.getByRole('button',{name:'Retry opening editor'})).toBeVisible();
  // The timeout cover must allow native focus to finish; it cannot make the
  // iframe inert and permanently prevent the late tools-ready signal.
  await expect(page.locator('.editor-frame > div').first()).not.toHaveAttribute('inert','');
  const frame=page.frames().find(frame=>frame.parentFrame())!;
  await frame.evaluate(()=>window.top!.postMessage({type:'idms-fields-ready',sessionId:'old-session',sectionReady:true},parent.location.origin));
  await expect(page.getByRole('button',{name:'Retry opening editor'})).toBeVisible();
  await frame.evaluate(()=>window.top!.postMessage({type:'idms-fields-ready',sessionId:(window as any).session,sectionReady:false},parent.location.origin));
  await expect(page.getByRole('button',{name:'Retry opening editor'})).toBeVisible();
  await frame.evaluate(()=>window.top!.postMessage({type:'idms-fields-ready',sessionId:(window as any).session,sectionReady:true,editable:true,subsections:true},parent.location.origin));
  await expect(page.locator('.editor-loading')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Save new version',exact:true})).toBeEnabled();
  expect(state.starts()).toBe(2);
  expect(state.publications()).toBe(0);
  expect(await frame.evaluate(()=>document.activeElement?.tagName)).toBe('TEXTAREA');
});

test('retrying a section readiness timeout reconnects to the current editor', async ({page}) => {
  const state=await setup(page,{holdTransitionReady:true});
  await page.getByRole('combobox',{name:'Editable section',exact:true}).selectOption('heading-3');
  await expect.poll(()=>state.starts()).toBe(2);
  await page.clock.fastForward(305_000);
  await page.getByRole('button',{name:'Retry opening editor'}).click();
  await expect(page.getByRole('button',{name:'Retry opening editor'})).toHaveCount(0);
  const frame=page.frames().find(frame=>frame.parentFrame())!;
  await frame.evaluate(()=>window.top!.postMessage({type:'idms-fields-ready',sessionId:(window as any).session,sectionReady:true,editable:true,subsections:true},parent.location.origin));
  await expect(page.locator('.editor-loading')).toHaveCount(0);
  expect(state.starts()).toBe(2);
  expect(state.publications()).toBe(0);
});

test('late tools after publication recover the saved version without publishing again', async ({page}) => {
  const state=await setup(page,{holdTransitionReady:true});
  await state.edit();
  await page.getByRole('button',{name:'Save new version',exact:true}).click();
  await expect(page).toHaveURL(/versions\/v2\/edit/);
  await expect.poll(()=>state.starts()).toBe(2);
  await expect.poll(()=>page.evaluate(()=>(window as any).nativeFocusResults.some((r:any)=>r.sessionId==='session-2'))).toBe(true);
  await page.clock.fastForward(305_000);
  await expect(page.getByRole('button',{name:'Retry opening editor'})).toBeVisible();
  const frame=page.frames().find(frame=>frame.parentFrame())!;
  await frame.evaluate(()=>window.top!.postMessage({type:'idms-fields-ready',sessionId:(window as any).session,sectionReady:true,editable:true,subsections:true},parent.location.origin));
  await expect(page.locator('.editor-loading')).toHaveCount(0);
  await expect(page.getByRole('status',{name:'Draft status'})).toContainText('based on v2');
  expect(state.starts()).toBe(2);
  expect(state.publications()).toBe(1);
  expect(state.newVersions()).toBe(1);
});

for (const retry of [false,true]) test(`a saved replacement recovers its late editor tools${retry ? ' after retry' : ' automatically'}`, async ({page}) => {
  const state=await setup(page,{holdTransitionReady:true});
  await page.getByRole('button',{name:'Search and replace',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Search and replace'});
  await dialog.getByLabel('Find',{exact:true}).fill('needle');
  await page.clock.fastForward(500);
  await dialog.getByLabel('Replace with',{exact:true}).fill('updated');
  await dialog.getByRole('button',{name:'Replace all 2 occurrences',exact:true}).click();
  await dialog.getByRole('button',{name:'Confirm replacement',exact:true}).click();
  await dialog.getByRole('button',{name:'Done',exact:true}).click();
  await expect.poll(()=>state.starts()).toBe(2);
  await expect.poll(()=>page.evaluate(()=>(window as any).nativeFocusResults.some((r:any)=>r.sessionId==='session-2'))).toBe(true);
  await page.clock.fastForward(305_000);
  await expect(page.getByRole('button',{name:'Retry opening saved version'})).toBeVisible();
  if(retry) await page.getByRole('button',{name:'Retry opening saved version'}).click();
  const frame=page.frames().find(frame=>frame.parentFrame())!;
  await frame.evaluate(()=>window.top!.postMessage({type:'idms-fields-ready',sessionId:(window as any).session,sectionReady:true,editable:true,subsections:true},parent.location.origin));
  await expect(page.locator('.editor-loading')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Save new version',exact:true})).toBeEnabled();
  expect(state.starts()).toBe(2);
  expect(state.publications()).toBe(0);
});

test('indexed-document autosave waits for caption markers without exporting or covering the editor',async({page})=>{
  const state=await setup(page,{captionMarkers:true,holdCaptionMarkers:true});
  await state.edit();
  await page.clock.fastForward(15_000);
  await expect.poll(()=>page.evaluate(()=>(window as any).captionMarkerPreparations)).toBe(1);
  expect(state.autosaves()).toBe(0);
  await expect(page.locator('.editor-loading')).toHaveCount(0);
  const frame=page.frames().find(frame=>frame.parentFrame())!;
  await frame.evaluate(()=>window.top!.postMessage({type:'idms-editor-caption-markers-result',sessionId:'old-session',requestId:(window as any).captionRequest.requestId,ok:true},parent.location.origin));
  expect(state.autosaves()).toBe(0);
  await frame.evaluate(()=>window.top!.postMessage({type:'idms-editor-caption-markers-result',sessionId:(window as any).session,requestId:(window as any).captionRequest.requestId,ok:true},parent.location.origin));
  await expect.poll(()=>state.autosaves()).toBe(1);
  await expect(page.getByRole('status',{name:'Draft status'})).toContainText('Draft saved');
  expect(state.exports()).toBe(0);
  await page.getByRole('button',{name:'Save new version',exact:true}).click();
  await expect.poll(()=>state.publications()).toBe(1);
  expect(state.exports()).toBe(0);
});
