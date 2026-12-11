/* Shared data layer: dataset registry, menu-usage ordering for background warming,
 * per-dataset counters and session-scoped persistence of PUBLIC datasets only.
 * Private account data is never persisted here (memory-only policy).
 * No network calls of its own: loaders are supplied by the host. */
(function(root){
'use strict';
// menus: pages that show the dataset. ttl: reuse window. persist: public snapshot kept for reloads.
const DATASETS=Object.freeze({
 'themes.day':Object.freeze({menus:Object.freeze(['home','sectors','stocks','strategy']),ttl:600000,persist:true}),
 'news.feed':Object.freeze({menus:Object.freeze(['news','home','strategy']),ttl:180000,persist:false})
});
const USAGE_KEY='myinvest_v2_dev:menu_usage_v1',SNAP_PREFIX='myinvest_v2_dev:ds_v1:',MAX_COUNT=100000,MAX_SNAPSHOT=1048576;
// Session binding without storing the token again: a short non-reversible fingerprint.
function fingerprint(text){let h=0x811c9dc5;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0}return h.toString(36)+':'+text.length}
function create({local,session,now=Date.now,scope=()=>null,pages=[]}={}){
 const stats=new Map();
 const stat=id=>{if(!stats.has(id))stats.set(id,{requests:0,reused:0,failed:0,restored:0,lastAt:null});return stats.get(id)};
 function usage(){try{const v=JSON.parse(local?.getItem(USAGE_KEY)??'{}');return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch{return {}}}
 function recordVisit(page){
  if(typeof page!=='string'||(pages.length&&!pages.includes(page)))return;
  const u=usage(),next={};for(const [k,v] of Object.entries(u))if((!pages.length||pages.includes(k))&&Number.isSafeInteger(v)&&v>0)next[k]=Math.min(v,MAX_COUNT);
  next[page]=Math.min((next[page]||0)+1,MAX_COUNT);
  try{local?.setItem(USAGE_KEY,JSON.stringify(next))}catch{/* usage order is optional */}
 }
 // Most used first: sum of visits of the menus that show the dataset; ties keep registry order.
 function order(current){
  const u=usage(),ids=Object.keys(DATASETS);
  const score=id=>DATASETS[id].menus.reduce((s,m)=>s+(Number.isSafeInteger(u[m])?u[m]:0)+(m===current?0.5:0),0);
  return ids.map((id,i)=>({id,i,s:score(id)})).sort((a,b)=>b.s-a.s||a.i-b.i).map(x=>x.id);
 }
 function count(id,kind){const s=stat(id);s[kind]++;if(kind!=='failed')s.lastAt=now()}
 const bound=()=>{const s=scope();return typeof s==='string'&&s?fingerprint(s):null};
 function save(id,value,observedAt){
  const def=DATASETS[id],owner=bound();if(!def?.persist||!owner||!session)return false;
  try{const text=JSON.stringify({owner,at:observedAt,value});if(text.length>MAX_SNAPSHOT)return false;session.setItem(SNAP_PREFIX+id,text);return true}
  catch{return false}
 }
 // Returns {value,at} only for the same login session within the dataset TTL.
 function restore(id){
  const def=DATASETS[id],owner=bound();if(!def?.persist||!owner||!session)return null;
  let rec=null;try{rec=JSON.parse(session.getItem(SNAP_PREFIX+id)??'null')}catch{rec=null}
  const t=now();
  if(!rec||rec.owner!==owner||!Number.isSafeInteger(rec.at)||rec.at>t||t-rec.at>=def.ttl){try{session.removeItem(SNAP_PREFIX+id)}catch{}return null}
  count(id,'restored');return {value:rec.value,at:rec.at};
 }
 function clear(){
  stats.clear();if(!session)return;
  try{for(const id of Object.keys(DATASETS))session.removeItem(SNAP_PREFIX+id)}catch{/* storage may be unavailable */}
 }
 const status=()=>Object.fromEntries(Object.keys(DATASETS).map(id=>[id,{...stat(id),ttl:DATASETS[id].ttl}]));
 return Object.freeze({datasets:DATASETS,recordVisit,order,count,save,restore,clear,status,usage});
}
const api=Object.freeze({create,DATASETS,fingerprint});
if(typeof module==='object'&&module.exports)module.exports=api;
else{
 root.MYInvestDataHubV1=api;
 const token=()=>{try{return typeof LS==='function'?LS('invest_session_token'):null}catch{return null}};
 let local=null,session=null;try{local=root.localStorage;session=root.sessionStorage}catch{/* storage disabled: hub keeps counters only */}
 root.MYInvestDataHub=create({local,session,scope:token,pages:root.AppRouter?.routes??[]});
}
})(globalThis);
