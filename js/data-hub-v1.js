/* Shared data layer: dataset registry, menu-usage ordering for background warming
 * and per-dataset counters. Reload persistence of public data stays with the existing
 * IndexedDB day cache (final-public-series-idb); account data stays memory-only.
 * No network calls or data storage of its own: loaders are supplied by the host. */
(function(root){
'use strict';
// menus: pages that show the dataset. ttl: reuse window.
const DATASETS=Object.freeze({
 'themes.day':Object.freeze({menus:Object.freeze(['home','sectors','stocks','strategy']),ttl:600000}),
 'news.feed':Object.freeze({menus:Object.freeze(['news','home','strategy']),ttl:180000}),
 'calendar.near':Object.freeze({menus:Object.freeze(['home','news','strategy']),ttl:900000}),
 'flow.kr':Object.freeze({menus:Object.freeze(['home','market']),ttl:60000}),
 // 개발 중계 KRX 저장본(전 영업일 확정치·일봉 통계): 하루 단위 자료라 30분 재사용.
 'krx.top':Object.freeze({menus:Object.freeze(['leaders']),ttl:1800000}),
 'krx.leaders':Object.freeze({menus:Object.freeze(['leaders','home','stocks']),ttl:1800000}),
 // 지수·금리 1년 일봉 추세(Yahoo 공개 일봉, 종목당 10분 보관).
 'trend.market':Object.freeze({menus:Object.freeze(['market','home']),ttl:600000})
});
const USAGE_KEY='myinvest_v2_dev:menu_usage_v1',MAX_COUNT=100000;
function create({local,now=Date.now,pages=[]}={}){
 const stats=new Map();
 const stat=id=>{if(!stats.has(id))stats.set(id,{requests:0,reused:0,failed:0,lastAt:null});return stats.get(id)};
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
 // Loaders are defined by the host; need() shares one in-flight read per dataset.
 // A success is reused for the dataset TTL; a failed, partial or unavailable read is not
 // retried by any menu for RETRY_MS, so revisiting a menu never repeats a failing read.
 const loaders=new Map(),inflight=new Map(),settled=new Map(),RETRY_MS=120000;
 function define(id,loader){if(Object.hasOwn(DATASETS,id)&&typeof loader==='function')loaders.set(id,loader)}
 function need(id,options={}){
  const loader=loaders.get(id);if(!loader)return Promise.resolve('skipped');
  if(inflight.has(id)){count(id,'reused');return inflight.get(id)}
  const last=settled.get(id),t=now();
  if(!options.force&&last&&t>=last.at&&t-last.at<(last.result===true?DATASETS[id].ttl:RETRY_MS)){count(id,'reused');return Promise.resolve(last.result)}
  const job=Promise.resolve().then(()=>loader({...options,count:kind=>count(id,kind)})).catch(()=>{count(id,'failed');return false})
   .then(result=>{if(inflight.get(id)===job&&result!=='skipped')settled.set(id,{result,at:now()});return result})
   .finally(()=>{if(inflight.get(id)===job)inflight.delete(id)});
  inflight.set(id,job);return job;
 }
 function clear(){stats.clear();inflight.clear();settled.clear()}
 const status=()=>Object.fromEntries(Object.keys(DATASETS).map(id=>{const last=settled.get(id);return [id,{...stat(id),ttl:DATASETS[id].ttl,settledAt:last?last.at:null,ok:last?last.result===true:null,loading:inflight.has(id),defined:loaders.has(id)}]}));
 return Object.freeze({datasets:DATASETS,recordVisit,order,count,define,need,clear,status,usage});
}
const api=Object.freeze({create,DATASETS});
if(typeof module==='object'&&module.exports)module.exports=api;
else{
 root.MYInvestDataHubV1=api;
 let local=null;try{local=root.localStorage}catch{/* storage disabled: hub keeps counters only */}
 root.MYInvestDataHub=create({local,pages:root.AppRouter?.routes??[]});
}
})(globalThis);
