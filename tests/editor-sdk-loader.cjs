const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
const path=require('node:path');

function loader() {
  const scripts=[];
  const document={scripts,head:{appendChild(script){scripts.push(script);}},
    createElement(){const script={dataset:{},getAttribute:()=>script.src,remove(){scripts.splice(scripts.indexOf(script),1);}};return script;}};
  const context={exports:{},document,window:{}};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'../components/editor/loading.ts'),'utf8'),
    {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,context);
  return {load:context.exports.loadEditorApi,scripts,window:context.window};
}

test('failed SDK requests can retry; successful and in-flight requests stay deduplicated',async()=>{
 const sdk=loader();
 const first=sdk.load('/onlyoffice');
 assert.strictEqual(sdk.load('/onlyoffice'),first);
 const rejected=assert.rejects(first,/could not be loaded/);
 sdk.scripts[0].onerror();await rejected;
 assert.equal(sdk.scripts.length,0);
 const retry=sdk.load('/onlyoffice');
 sdk.window.DocsAPI={DocEditor:function(){}};
 sdk.scripts[0].onload();await retry;
 assert.strictEqual(sdk.load('/onlyoffice'),retry);
 assert.equal(sdk.scripts.length,1);
});

test('an HTTP success without a usable SDK reports failure and permits recovery',async()=>{
 const sdk=loader();const pending=sdk.load('/onlyoffice');
 const rejected=assert.rejects(pending,/could not be loaded/);
 sdk.scripts[0].onload();await rejected;
 const retry=sdk.load('/onlyoffice');
 sdk.window.DocsAPI={DocEditor:function(){}};
 sdk.scripts[0].onload();await retry;
 assert.equal(sdk.scripts.length,1);
});
