/* Menu-only scripts, fetched when their menu first opens.
 * Active only when the build placed a verified list (#myinvestRouteAssets, a non-executed
 * JSON block) in index.html. Without it every script is already in the page and this
 * module answers "ready" for every menu, so source/production behaviour is unchanged.
 * Each file is same-origin, carries its SHA-256 subresource integrity and is executed
 * once, in the original index order. A file that changed since the page opened (a newer
 * publication) fails its integrity check instead of mixing two versions. */
(function(root){
'use strict';
const SRC=/^js\/[A-Za-z0-9._-]+\.js\?v=[A-Za-z0-9._-]+$/,SRI=/^sha256-[A-Za-z0-9+/]{43}=$/,NAME=/^[a-z][a-z0-9-]{0,31}$/;
const ATTRS=new Set(['data-review-integrity']),TIMEOUT_MS=30000,MAX_FILES=200;
function parse(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||value.v!==1)return null;
 const groups=new Map(),routes=new Map(),seen=new Set();
 if(!value.groups||typeof value.groups!=='object'||!value.routes||typeof value.routes!=='object')return null;
 for(const [name,files] of Object.entries(value.groups)){
  if(!NAME.test(name)||!Array.isArray(files)||!files.length)return null;
  const list=[];
  for(const f of files){
   if(!f||typeof f!=='object'||!SRC.test(f.src)||!SRI.test(f.integrity))return null;
   const path=f.src.slice(0,f.src.indexOf('?'));if(seen.has(path))return null;seen.add(path);
   const attrs={};
   if(f.attrs!==undefined){if(!f.attrs||typeof f.attrs!=='object'||Array.isArray(f.attrs))return null;
    for(const [k,v] of Object.entries(f.attrs)){if(!ATTRS.has(k)||!SRI.test(v))return null;attrs[k]=v}}
   if(!Number.isSafeInteger(f.i)||f.i<0)return null;
   list.push(Object.freeze({path,src:f.src,integrity:f.integrity,attrs:Object.freeze(attrs),i:f.i}));
  }
  groups.set(name,Object.freeze(list));
 }
 if(seen.size>MAX_FILES)return null;
 for(const [page,names] of Object.entries(value.routes)){
  if(!NAME.test(page)||!Array.isArray(names)||names.some(n=>!groups.has(n))||new Set(names).size!==names.length)return null;
  routes.set(page,Object.freeze([...names]));
 }
 return {groups,routes};
}
function create({doc=root.document,base=null,dev=null,manifest=null,timeoutMs=TIMEOUT_MS,later=(fn,ms)=>root.setTimeout(fn,ms),cancel=id=>root.clearTimeout(id)}={}){
 const files=new Map();// path -> {state:'loading'|'ready'|'failed',promise}
 const origin=(()=>{try{return new URL(base).origin}catch{return null}})();
 function url(file){
  try{const u=new URL(file.src+(dev?'&dev='+dev:''),base);return u.origin===origin?u.href:null}catch{return null}
 }
 // A slow file keeps its element: the browser may still run it later, so a retry waits on the
 // same element instead of inserting a second copy (no double execution, order kept).
 // Only a file that reported an error (never executed) is removed and inserted again.
 function wait(record){
  record.state='loading';
  record.promise=new Promise(resolve=>{
   let timer=null;
   record.settle=ok=>{if(timer!==null)cancel(timer);record.settle=null;resolve(ok)};
   timer=later(()=>{if(record.settle&&record.state==='loading'){record.settle=null;record.state='stalled';resolve(false)}},timeoutMs);
  });
  return record.promise;
 }
 function loadFile(file){
  const known=files.get(file.path);
  if(known&&(known.state==='loading'||known.state==='ready'))return known.promise;
  if(known&&known.state==='stalled')return wait(known);
  const record={state:'loading',promise:null,settle:null};files.set(file.path,record);
  const href=url(file);
  if(!href||!doc?.createElement){record.state='failed';record.promise=Promise.resolve(false);return record.promise}
  const script=doc.createElement('script');
  // Dynamic scripts default to async; async=false keeps execution in insertion order.
  script.async=false;script.src=href;script.integrity=file.integrity;script.crossOrigin='anonymous';
  for(const [k,v] of Object.entries(file.attrs))script.setAttribute(k,v);
  const promise=wait(record);
  script.onload=()=>{script.onload=null;script.onerror=null;record.state='ready';record.settle?.(true)};
  script.onerror=()=>{script.onload=null;script.onerror=null;record.state='failed';script.remove?.();record.settle?.(false)};
  try{(doc.head||doc.documentElement).appendChild(script)}catch{script.onerror()}
  return promise;
 }
 function groupFiles(page){
  if(!manifest)return [];
  const names=manifest.routes.get(page)||[];
  // Original index.html order, across groups, so load-time dependencies keep their order.
  return names.flatMap(n=>manifest.groups.get(n)||[]).sort((a,b)=>a.i-b.i);
 }
 function missing(page){return groupFiles(page).filter(f=>files.get(f.path)?.state!=='ready')}
 // Insert every file of the menu at once (parallel download, ordered execution).
 function ensure(page){
  const need=missing(page);
  if(!need.length)return Promise.resolve(true);
  return Promise.all(need.map(loadFile)).then(r=>r.every(Boolean),()=>false);
 }
 // null when the menu can open right away (keeps the synchronous shell path).
 function pending(page){return missing(page).length?ensure(page):null}
 function status(){
  const groups={};
  if(manifest)for(const [name,list] of manifest.groups){
   const states=list.map(f=>files.get(f.path)?.state||'idle');
   groups[name]=states.every(s=>s==='ready')?'ready':states.some(x=>x==='failed'||x==='stalled')?'failed':states.includes('loading')?'loading':'idle';
  }
  return {enabled:!!manifest,files:manifest?[...manifest.groups.values()].reduce((n,l)=>n+l.length,0):0,groups};
 }
 return Object.freeze({enabled:!!manifest,ensure,pending,status,routes:()=>manifest?[...manifest.routes.keys()]:[]});
}
function fromDocument(doc){
 let manifest=null,dev=null,base=null;
 try{
  const block=doc?.getElementById?.('myinvestRouteAssets');
  if(block&&block.tagName==='SCRIPT'&&block.type==='application/json')manifest=parse(JSON.parse(block.textContent));
 }catch{manifest=null}
 try{const own=doc?.currentScript?.src;base=doc?.baseURI;const d=own?new URL(own).searchParams.get('dev'):null;dev=/^[0-9a-f]{12}$/.test(d||'')?d:null}catch{dev=null}
 if(!base)try{base=root.location.href}catch{base=null}
 return create({doc,base,dev,manifest});
}
const api={parse,create};
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestRouteAssetsV1=Object.freeze({...fromDocument(root.document),parse});
})(globalThis);
