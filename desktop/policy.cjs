'use strict';
// The privileged process only trusts its own window and exact loopback endpoints.
const SITE='http://127.0.0.1:19474',ENGINE='http://127.0.0.1:19470';
const ROUTES=new Map([
 ['/health',['GET']],['/voices',['GET']],['/session',['GET']],
 ['/catalog',['GET']],['/install/status',['GET']],['/install',['POST']],['/install/cancel',['POST']],['/install/remove',['POST']],['/install/retry',['POST']],
 ['/render',['POST']],['/analyze',['POST']],['/tune',['POST']],['/timing',['POST']],['/preview/open',['POST']],['/preview/step',['POST']],['/preview/close',['POST']]
]);
function isStudioNavigation(value){
 try{const u=new URL(value);return u.origin===SITE&&u.pathname==='/'&&u.searchParams.get('studio')==='desktop'&&!u.username&&!u.password;}catch{return false;}
}
function isEngineRequest(value,method,prepared=false){
 try{const u=new URL(value);const allowed=prepared&&u.pathname==='/preview/prepare'?['POST']:ROUTES.get(u.pathname);return u.origin===ENGINE&&!u.username&&!u.password&&!!allowed&&(allowed.includes(method)||method==='OPTIONS');}catch{return false;}
}
function requestPolicy({url,method,resourceType,webContentsId},owner,prepared=false){
 if(owner==null||webContentsId!==owner)return false;
 try{
  const u=new URL(url);
  if(resourceType==='mainFrame')return isStudioNavigation(url);
  if(resourceType==='subFrame'||resourceType==='webSocket')return false;
  if(u.protocol==='http:'&&u.origin===SITE)return method==='GET'||method==='HEAD';
  if(u.protocol==='http:'&&u.origin===ENGINE)return isEngineRequest(url,method,prepared)&&resourceType==='xhr';
  // Local media/download blobs only; never execute a blob/data script.
  if(u.protocol==='blob:')return u.origin===SITE&&['GET','HEAD'].includes(method)&&['image','media','other','font'].includes(resourceType);
  if(u.protocol==='data:')return ['image','font'].includes(resourceType);
  return false;
 }catch{return false;}
}
function authorizeHeaders(details,owner,key,prepared=false){
 if(!requestPolicy(details,owner,prepared)||!isEngineRequest(details.url,details.method,prepared)||details.method==='OPTIONS')return null;
 if(!/^[a-f0-9]{64}$/.test(key))throw Error('Engine key unavailable');
 const headers={...details.requestHeaders};
 for(const k of Object.keys(headers))if(k.toLowerCase()==='authorization')delete headers[k];
 headers.Authorization='Bearer '+key;
 return headers;
}
module.exports={SITE,ENGINE,isStudioNavigation,isEngineRequest,requestPolicy,authorizeHeaders};
