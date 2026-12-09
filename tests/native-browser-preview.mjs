// Native hosted checks use the actual Vite build from this checkout.
// Bind an OS-assigned loopback port and own the listener lifecycle; on Windows
// a lingering/stale child Vite process must not satisfy our server check.
import assert from 'node:assert/strict';
import {preview} from 'vite';

export async function startNativeBrowserPreview(){
 const server=await preview({preview:{host:'127.0.0.1',port:0,strictPort:true},logLevel:'silent'});
 const close=()=>server.close();
 try{
  const bound=server.httpServer.address();
  assert.ok(bound&&typeof bound==='object'&&bound.address==='127.0.0.1'&&bound.port>0);
  const site='http://127.0.0.1:'+bound.port;
  const response=await fetch(site,{signal:AbortSignal.timeout(10000)});
  assert.ok(response.ok,'Current Vite preview did not serve the candidate');
  assert.match(await response.text(),/<div id="app"><\/div>/);
  return {site,close};
 }catch(error){await close();throw error;}
}

export async function bootNativeBrowser(page,site){
 // Wait for our concrete app entry, not the global DOMContentLoaded event.
 // The full score, audio, export and restore assertions still follow.
 try{
  const result=await page.goto(site,{waitUntil:'commit',timeout:45000});
  assert.ok(result?.ok(),'Candidate navigation did not return HTTP success');
  await page.locator('#file-input').waitFor({state:'attached',timeout:45000});
 }catch(error){
  console.error('JWOO_NATIVE_BROWSER_STARTUP '+JSON.stringify({site,url:page.url(),message:String(error)}));
  throw error;
 }
}
