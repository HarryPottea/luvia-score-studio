// Bundled review website only, no directory listing, user files or model data.
import http from 'node:http';
import path from 'node:path';
import {realpath,stat} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
export const REVIEW_ORIGIN='http://127.0.0.1:19474';
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.jpg':'image/jpeg','.woff2':'font/woff2','.woff':'font/woff','.wasm':'application/wasm','.xml':'application/xml','.musicxml':'application/xml','.txt':'text/plain; charset=utf-8'};
export async function startReviewSite(directory){
 const root=await realpath(directory);
 const index=await stat(path.join(root,'index.html'));if(!index.isFile())throw Error('Review site missing');
 const server=http.createServer(async(req,res)=>{
  const reject=code=>{res.writeHead(code,{'Cache-Control':'no-store'});res.end();};
  if(req.headers.host!=='127.0.0.1:19474'||!['GET','HEAD'].includes(req.method))return reject(403);
  if(req.headers['sec-fetch-site']==='cross-site'&&req.headers['sec-fetch-mode']!=='navigate')return reject(403);
  try{
   const raw=req.url.split('?')[0],name=decodeURIComponent(raw);
   if(!name.startsWith('/')||name.includes('\\')||name.includes('\0')||name.split('/').some(v=>v==='..'||v==='.'))return reject(404);
   const file=await realpath(path.resolve(root,'.'+(name==='/'?'/index.html':name)));
   const rel=path.relative(root,file);if(!rel||rel.startsWith('..')||path.isAbsolute(rel))return reject(404);
   const s=await stat(file);if(!s.isFile()||s.size>64*1024*1024)return reject(404);
   res.writeHead(200,{'Content-Type':types[path.extname(file).toLowerCase()]||'application/octet-stream','Content-Length':s.size,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Cross-Origin-Resource-Policy':'same-origin'});
   if(req.method==='HEAD')res.end();else {const stream=createReadStream(file);stream.on('error',()=>res.destroy());stream.pipe(res);}
  }catch{if(!res.headersSent)reject(404);else res.destroy();}
 });
 server.requestTimeout=10000;server.headersTimeout=5000;
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(19474,'127.0.0.1',()=>{server.removeListener('error',reject);resolve();});});
 return {close:()=>new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()))};
}
