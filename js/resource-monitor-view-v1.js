/* Bounded public shape shared by the admin-only read route and browser panel. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestResourceMonitorViewV1=api;})(typeof window==='object'?window:globalThis,function(){
'use strict';
const integer=v=>Number.isSafeInteger(v)&&v>=0?v:null, signed=v=>Number.isSafeInteger(v)?v:null;
const number=v=>Number.isFinite(v)&&v>=0?v:null;
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,48}$/.test(v);
const pick=(v,keys,fn=integer)=>Object.fromEntries(keys.map(k=>[k,fn(v?.[k])]));
const average=v=>({sampleDays:integer(v?.sampleDays),averageUsed:number(v?.averageUsed)});
const forecast=v=>({sampleDays:integer(v?.sampleDays),remainingPhysicalStarts:integer(v?.remainingPhysicalStarts)});
function project(v){
 if(integer(v?.at)===null||!Array.isArray(v.providers)||v.providers.length>64||new Set(v.providers.map(p=>p?.provider)).size!==v.providers.length)throw Error('RESOURCE_VIEW');
 return {at:v.at,system:v.system?{...pick(v.system,['sampledAt','rssBytes','heapUsedBytes','cpuUserUs','cpuSystemUs','uptimeSeconds']),stale:v.system.stale!==false}:null,providers:v.providers.map(p=>{
  if(!id(p?.provider)||!Array.isArray(p.quotas)||p.quotas.length>16)throw Error('RESOURCE_VIEW');
  const status=['ready','stale','unknown'].includes(p.status)?p.status:'unknown';
  return {provider:p.provider,status,refreshing:p.refreshing===true,sampledAt:integer(p.sampledAt),load:p.load?pick(p.load,['active','queued','limit','maxQueue']):null,health:p.health?{...pick(p.health,['failures','until']),probe:p.health.probe===true}:null,physical:p.physical?{...pick(p.physical,['today','settled','failed','peak','sampleDays7','sampleDays30']),average7:number(p.physical.average7),average30:number(p.physical.average30),forecast7:forecast(p.physical.forecast7),forecast30:forecast(p.physical.forecast30)}:null,quotas:p.quotas.map(q=>{
   if(!id(q?.label)||!['requests','credits','milliseconds','other'].includes(q.unit))throw Error('RESOURCE_VIEW');
   const base={label:q.label,unit:q.unit};if(q.status==='expired'||(integer(q.end)!==null&&q.end<=v.at))return {...base,status:'expired'};
   if(q.basis!=='LOCAL_RESERVED_UNITS'||!['start','end','limit','used','remaining','ordinaryRemaining','closeReserve'].every(k=>integer(q[k])!==null)||q.start>v.at||q.end<=v.at||q.used>q.limit||q.remaining!==q.limit-q.used||q.closeReserve>q.limit||q.ordinaryRemaining!==Math.max(0,q.limit-q.closeReserve-q.used))return {...base,status:'unknown'};
   return {...base,status:'ready',basis:q.basis,...pick(q,['start','end','limit','used','remaining','ordinaryRemaining','closeReserve','requiredRemaining']),headroom:signed(q.headroom),last7:average(q.last7),last30:average(q.last30)};
  })};
 })};
}
return Object.freeze({project});
});
