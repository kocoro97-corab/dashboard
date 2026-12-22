/* 개발 게시본 전용: 바뀐 js·css만 다시 받기.
 * GitHub Pages는 10분이 지나면 모든 파일을 다시 확인하고, 게시할 때마다 주소의 dev= 값도 모두 바뀐다.
 * 이 파일은 게시 목록(asset-manifest.json)의 SHA-256을 이름표로 써서, 내용이 같은 파일은 폰에 있는 것을 쓴다.
 * - 화면(index.html), 자료(json), 중계 요청(다른 주소)은 절대 가로채지 않는다.
 * - 받은 파일은 SHA-256이 목록과 같을 때만 저장한다. 목록은 development-only.json의 해시와 커밋이 dev= 값과 맞을 때만 믿는다.
 * - 무엇이든 실패하면 평소처럼 네트워크로 받는다. */
(function(root){
'use strict';
const FILES='mi-assets-v1',MAPS='mi-asset-maps-v1',MAP_WAIT_MS=4000,REFRESH_MS=600000,WARM_PARALLEL=4,WARM_MAX=300;
const HEX=/^[0-9a-f]{64}$/,TAG=/^[0-9a-f]{12}$/,FILE=/^(?:js|css)\/[A-Za-z0-9._-]+\.(?:js|css)$/;
function create({scope,caches,fetcher,digest,now=()=>Date.now(),later=(f,ms)=>setTimeout(f,ms)}){
 const base=new URL(scope),maps=new Map();// tag -> {promise,at}
 const key=name=>new URL('__asset-cache__/'+name,base).href;
 function parse(url){
  let u;try{u=new URL(url)}catch{return null}
  if(u.origin!==base.origin||!u.pathname.startsWith(base.pathname))return null;
  const path=u.pathname.slice(base.pathname.length),tags=u.searchParams.getAll('dev');
  return FILE.test(path)&&tags.length===1&&TAG.test(tags[0])?{path,tag:tags[0]}:null;
 }
 async function download(tag){
  const get=async name=>{const r=await fetcher(new URL(name,base).href,{cache:'no-store',credentials:'same-origin'});if(!r.ok)throw Error('MAP_HTTP');return r.arrayBuffer()};
  const [rawList,rawMark]=await Promise.all([get('asset-manifest.json'),get('development-only.json')]);
  const text=b=>new TextDecoder().decode(b),list=JSON.parse(text(rawList)),mark=JSON.parse(text(rawMark));
  // 게시가 바뀌는 순간 두 파일이 엇갈리거나, 열린 화면이 이전 게시본이면 쓰지 않는다.
  if(typeof mark?.sourceCommit!=='string'||mark.sourceCommit.slice(0,12)!==tag||list?.['development-only.json']!==await digest(rawMark))throw Error('MAP_MISMATCH');
  const map={};for(const [path,sha] of Object.entries(list))if(FILE.test(path)&&HEX.test(sha))map[path]=sha;
  return map;
 }
 async function save(tag,map){
  const store=await caches.open(MAPS);await store.put(key('map/'+tag),new Response(JSON.stringify(map),{headers:{'Content-Type':'application/json'}}));
  for(const q of await store.keys())if(q.url!==key('map/'+tag))await store.delete(q);
  const keep=new Set(Object.values(map).map(sha=>key('file/'+sha))),files=await caches.open(FILES);
  for(const q of await files.keys())if(!keep.has(q.url))await files.delete(q);
 }
 async function resolve(tag){
  try{const hit=await (await caches.open(MAPS)).match(key('map/'+tag));if(hit){const map=await hit.json();if(map&&typeof map==='object')return {map,stored:true}}}catch{}
  const map=await download(tag);await save(tag,map).catch(()=>{});return {map,stored:false};
 }
 function mapFor(tag){
  const known=maps.get(tag);if(known)return known.promise;
  const entry={promise:null,at:-Infinity};maps.set(tag,entry);
  entry.promise=resolve(tag).then(r=>{if(!r.stored)entry.at=now();return r.map});
  entry.promise.catch(()=>{if(maps.get(tag)===entry)later(()=>{if(maps.get(tag)===entry)maps.delete(tag)},15000)});
  return entry.promise;
 }
 // 같은 커밋으로 다시 게시한 드문 경우에도 스스로 맞춰지게, 저장된 목록은 10분에 한 번 뒤에서 다시 확인한다.
 function refresh(tag){
  const entry=maps.get(tag);if(!entry||now()-entry.at<REFRESH_MS)return null;entry.at=now();
  return download(tag).then(async map=>{await save(tag,map);entry.promise=Promise.resolve(map)}).catch(()=>{});
 }
 const within=(p,ms)=>new Promise((ok,no)=>{later(()=>no(Error('MAP_SLOW')),ms);p.then(ok,no)});
 async function keepCopy(copy,sha){
  const body=await copy.arrayBuffer();if(await digest(body)!==sha)return false;
  const headers={'Content-Type':copy.headers.get('Content-Type')||'application/octet-stream'};
  await (await caches.open(FILES)).put(key('file/'+sha),new Response(body,{status:200,headers}));return true;
 }
 async function respond(request,file,wait=()=>{}){
  let sha=null;
  try{const map=await within(mapFor(file.tag),MAP_WAIT_MS);sha=map[file.path]||null;
   if(sha){const hit=await (await caches.open(FILES)).match(key('file/'+sha));if(hit){const again=refresh(file.tag);if(again)wait(again);return hit}}}catch{}
  const response=await fetcher(request);
  try{if(sha&&response.ok&&response.type!=='opaque')wait(keepCopy(response.clone(),sha).catch(()=>false))}catch{}
  return response;
 }
 // 처음 설치된 화면이 이미 받은 파일을 한 번만 채워 둔다(대부분 브라우저 저장본에서 바로 읽힌다).
 async function warm(urls){
  const list=[...new Set((Array.isArray(urls)?urls:[]).slice(0,WARM_MAX).map(String))].map(url=>({url,file:parse(url)})).filter(x=>x.file);let n=0;
  await Promise.all(Array.from({length:WARM_PARALLEL},async()=>{while(list.length){const {url,file}=list.shift();
   try{const sha=(await mapFor(file.tag))[file.path];if(!sha||await (await caches.open(FILES)).match(key('file/'+sha)))continue;
    const r=await fetcher(url);if(r.ok&&await keepCopy(r,sha))n++}catch{}}}));
  return n;
 }
 return {parse,respond,warm};
}
if(typeof module==='object'&&module.exports){module.exports={create};return}
const hex=async b=>[...new Uint8Array(await root.crypto.subtle.digest('SHA-256',b))].map(x=>x.toString(16).padStart(2,'0')).join('');
const svc=create({scope:root.registration.scope,caches:root.caches,fetcher:(...a)=>root.fetch(...a),digest:hex});
root.addEventListener('install',()=>root.skipWaiting());
root.addEventListener('activate',e=>e.waitUntil(root.clients.claim()));
root.addEventListener('fetch',e=>{const q=e.request;if(q.method!=='GET'||q.headers.has('range'))return;const file=svc.parse(q.url);if(file)e.respondWith(svc.respond(q,file,p=>e.waitUntil(p)))});
root.addEventListener('message',e=>{if(e.origin&&e.origin!==root.location.origin)return;if(e.data?.type==='myinvest-warm-assets')e.waitUntil(svc.warm(e.data.urls))});
})(typeof self!=='undefined'?self:globalThis);
