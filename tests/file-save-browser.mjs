// Real download events and downloaded bytes; the OS save dialog itself is
// intentionally not simulated as a real permission grant. Handle contract uses
// disposable disk files through an explicit test-only browser binding.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {chromium,firefox,webkit} from 'playwright';
const source=await readFile(new URL('../src/file-save.js',import.meta.url));
const root=await mkdtemp(path.join(tmpdir(),'jwoo-file-save-browser-'));
const html='<!doctype html><meta charset="utf-8"><button id="save">Save</button><script type="module">import {createFileSaver} from "/file-save.js";window.makeSaver=()=>createFileSaver(window);window.saver=window.makeSaver();window.ready=true;</script>';
const server=createServer((req,res)=>{if(req.url==='/file-save.js'){res.setHeader('content-type','application/javascript');res.end(source);}else{res.setHeader('content-type','text/html');res.end(html);}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port;
try{
 for(const [name,engine] of Object.entries({chromium,firefox,webkit})){
  const browser=await engine.launch({headless:true,...(name==='chromium'?{args:['--no-sandbox']}: {})});
  try{
   const page=await browser.newPage({acceptDownloads:true});
   await page.goto(url);await page.waitForFunction(()=>window.ready);
   const fixtures={wav:['.wav',[82,73,70,70]],midi:['.mid',[77,84,104,100]],zip:['.zip',[80,75,3,4]],ustx:['.ustx',[112,97,114,116]],json:['.json',[123,125]],musicxml:['.musicxml',[60,97,47,62]]};
   for(const [kind,[ext,bytes]] of Object.entries(fixtures)){
    await page.evaluate(({kind,bytes})=>{window.result=null;document.querySelector('#save').onclick=async()=>{window.result=await saver.save({title:'연습곡.musicxml',kind,suffix:'export',produce:async()=>{await new Promise(r=>setTimeout(r,100));return new Uint8Array(bytes);}});};},{kind,bytes});
    const event=page.waitForEvent('download');await page.click('#save');const d=await event;
    assert.equal(d.suggestedFilename(),'연습곡-export'+ext);assert.equal(await d.failure(),null);
    assert.deepEqual(await readFile(await d.path()),Buffer.from(bytes));await page.waitForFunction(()=>window.result?.state==='download-requested');
   }
   // Two intentional saves with the same suggested name must be separate
   // browser downloads; the app does not overwrite a filesystem path.
   await page.evaluate(()=>{document.querySelector('#save').onclick=async()=>{window.result=await saver.save({title:'same',kind:'json',produce:()=>String(++window.serial)});};window.serial=0;});
   const copies=[];for(let i=0;i<2;i++){const event=page.waitForEvent('download');await page.click('#save');const d=await event;copies.push(await d.path());assert.equal(d.suggestedFilename(),'same.json');}
   assert.notEqual(copies[0],copies[1]);assert.equal(await readFile(copies[0],'utf8'),'1');assert.equal(await readFile(copies[1],'utf8'),'2');
   const dest=path.join(root,name+'-chosen.json');
   await page.exposeFunction('fixtureWrite',async a=>writeFile(dest,Buffer.from(a)));
   await page.exposeFunction('fixtureRead',async()=>Array.from(await readFile(dest)));
   await page.evaluate(()=>{Object.defineProperty(window,'showSaveFilePicker',{configurable:true,value:async()=>{window.order.push('picker');return {name:'chosen.json',createWritable:async()=>({write:async blob=>window.fixtureWrite(Array.from(new Uint8Array(await blob.arrayBuffer()))),close:async()=>{},abort:async()=>{}}),getFile:async()=>new Blob([new Uint8Array(await window.fixtureRead())])};}});window.order=[];window.result=null;document.querySelector('#save').onclick=async()=>{window.result=await saver.save({title:'chosen',kind:'json',mode:'choose',produce:async()=>{window.order.push('produce');return '{"ok":true}';}});};});
   await page.click('#save');await page.waitForFunction(()=>window.result?.state==='saved');assert.deepEqual(await page.evaluate(()=>window.order),['picker','produce']);assert.equal(await readFile(dest,'utf8'),'{"ok":true}');
   console.log('PASS_FILE_SAVE_BROWSER '+name+' formats=6 actualDownloadBytes=true duplicateIsolation=true simulatedPickerDiskReadback=true realOSDialog=false');
  }finally{await browser.close();}
 }
}finally{await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});}
