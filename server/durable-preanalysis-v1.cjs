'use strict';
// Private derived-cache adapter; not an authoritative historical publication.
// Caller supplies independently verified regular series and a transactional store.
const {createHash}=require('node:crypto');
const {createRecalculator}=require('./analysis-collection-bridge-v1.cjs');
const prefix='preanalysis-cache-v1:';
const sha=x=>createHash('sha256').update(x).digest('hex');
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:^=-]{1,128}$/.test(x);
const hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const time=x=>Number.isSafeInteger(x)&&x>0;
const exact=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const finite=x=>Number.isFinite(x);
const nullable=x=>x===null||finite(x);
const cap=1024*1024;
const rotations=['자료 부족','상대강도 확대','상대강도 둔화','단기 회복 관찰','상대 약세'];
function metric(x){return exact(x,['windows','volumeChange','rotation'])&&nullable(x.volumeChange)&&rotations.includes(x.rotation)&&exact(x.windows,['1','5','20','60'])&&Object.values(x.windows).every(w=>w===null||exact(w,['change','relative','asof'])&&finite(w.change)&&finite(w.relative)&&time(w.asof));}
function group(x){return exact(x,['status','metrics'])&&x.status==='ready'&&metric(x.metrics)||exact(x,['status','missing'])&&x.status==='incomplete'&&Array.isArray(x.missing)&&x.missing.length>0&&x.missing.length<=128&&x.missing.every(token)&&new Set(x.missing).size===x.missing.length;}
function entries(x,max,valid){return Array.isArray(x)&&x.length<=max&&x.every(e=>Array.isArray(e)&&e.length===2&&token(e[0])&&exact(e[1],['sig','value'])&&hex(e[1].sig)&&valid(e[1].value))&&new Set(x.map(e=>e[0])).size===x.length;}
function validSnapshot(s){return exact(s,['stocks','groups'])&&entries(s.stocks,500,metric)&&entries(s.groups,100,group);}
function scope(input){const a=[input?.market,input?.source,input?.basis,input?.session,input?.methodVersion];if(!['KR','US'].includes(a[0])||!a.slice(1).every(token)||!time(input?.now))throw Error('CACHE_SCOPE');return a;}
function decode(record,key){if(!exact(record,['digest','text'])||!hex(record.digest)||typeof record.text!=='string'||Buffer.byteLength(record.text)>cap||sha(record.text)!==record.digest)return null;try{const v=JSON.parse(record.text);return exact(v,['key','at','snapshot'])&&v.key===key&&time(v.at)&&validSnapshot(v.snapshot)?v:null;}catch{return null;}}
function createDurableRecalculator(storage){if(typeof storage?.transaction!=='function')throw Error('TRANSACTION_REQUIRED');return Object.freeze({
 // Saved-first reference only. No current source verification or freshness claim.
 async readSaved(input){input=structuredClone(input);const key=prefix+sha(JSON.stringify(scope(input)));return storage.transaction(async tx=>{const v=decode(await tx.get(key),key);if(!v||v.at>input.now)return null;return {status:'saved-reference',checkedAt:v.at,stocks:v.snapshot.stocks.map(([symbol,x])=>({symbol,metrics:x.value})),groups:v.snapshot.groups.map(([id,x])=>({id,...x.value}))};});},
 async run(input){input=structuredClone(input);const key=prefix+sha(JSON.stringify(scope(input)));return storage.transaction(async tx=>{
  const raw=await tx.get(key),prior=decode(raw,key);
  if(prior&&prior.at>input.now)throw Error('STALE_ANALYSIS_RUN');
  const r=createRecalculator(prior?.snapshot),result=r.run(input),snapshot=r.snapshot();
  if(!validSnapshot(snapshot))throw Error('INVALID_DERIVED_RESULT');
  const same=prior&&JSON.stringify(prior.snapshot)===JSON.stringify(snapshot);
  // Advance execution watermark even on a cache hit; no raw data stored.
  const text=JSON.stringify({key,at:input.now,snapshot});if(Buffer.byteLength(text)>cap)throw Error('CACHE_SIZE');
  if(!same||prior.at!==input.now)await tx.put(key,{digest:sha(text),text});
  return {...result,cacheState:prior?'reused':raw===undefined?'new':'rebuilt',cacheChanged:!same};
 });}
});}
module.exports=Object.freeze({createDurableRecalculator});
