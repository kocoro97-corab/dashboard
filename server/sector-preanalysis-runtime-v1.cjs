'use strict';
// Scheduled, saved-history-only sector analysis. Trusted host supplies a
// verified daily-history reader and expected finalized trading date. No network
// capability, current quote substitution, universe expansion or new formula.
const {createHash}=require('node:crypto');
const {createDurableRecalculator}=require('./durable-preanalysis-v1.cjs');
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:^=-]{1,128}$/.test(x);
const day=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString().slice(0,10)===x;
const time=x=>Number.isSafeInteger(x)&&x>0;
const ok=(v,m)=>{if(!v)throw Error(m);};
function scope(x){ok(x&&['KR','US'].includes(x.market)&&[x.source,x.basis,x.methodVersion,x.universe].every(token)&&x.session==='regular'&&(x.market==='KR'?['KRX','NXT','CONSOLIDATED']:['US_VENUE','CONSOLIDATED']).includes(x.venue),'SECTOR_SCOPE');return {market:x.market,source:x.source,basis:x.basis,methodVersion:x.methodVersion,session:x.session,venue:x.venue,universe:x.universe};}
const partial=r=>!r.groups.length||r.groups.some(g=>g.status==='incomplete'||Object.values(g.metrics.windows).some(w=>w===null));
function cache(storage,s,signal,fence){
 const prefix='sector-preanalysis-v1:'+createHash('sha256').update(JSON.stringify(s)).digest('hex')+':';
 const check=()=>ok(!signal?.aborted,'SECTOR_CANCELLED');
 return createDurableRecalculator({transaction:fn=>storage.transaction(async tx=>{
  check();const prior=await tx.get(prefix+'fence');
  if(prior)ok(day(prior.expectedDay)&&time(prior.cutoff)&&typeof prior.partial==='boolean','SECTOR_FENCE');
  if(fence)ok(!prior||prior.expectedDay<fence.expectedDay||prior.expectedDay===fence.expectedDay&&prior.cutoff<=fence.cutoff,'SECTOR_OLDER_CUTOFF');
  const result=await fn({get:k=>{check();return tx.get(prefix+k);},put:async(k,v)=>{check();await tx.put(prefix+k,v);check();}});check();
  if(!fence)return result&&prior?{...result,expectedDay:prior.expectedDay,cutoff:prior.cutoff,partial:prior.partial,membership:prior.membership??null}:null;
  const incomplete=partial(result);if(prior&&!prior.partial&&incomplete&&prior.expectedDay===fence.expectedDay)throw Error('SECTOR_PARTIAL_HOLD');
  const next={...fence,partial:incomplete};if(JSON.stringify(prior)!==JSON.stringify(next))await tx.put(prefix+'fence',next);check();return result;
 })});
}
function lastDay(r){const t=r?.times?.at(-1);return time(t)&&t<8640000000000?new Date(t*1000).toISOString().slice(0,10):null;}
function createSectorPreanalysis(storage,{loadSavedHistory,now=Date.now}={}){
 ok(typeof storage?.transaction==='function'&&typeof loadSavedHistory==='function'&&typeof now==='function','SECTOR_CONFIG');
 async function tick(input,{signal}={}){
  const s=scope(input),expectedDay=input.expectedDay,cutoff=input.cutoff,startedAt=now();ok(day(expectedDay)&&time(cutoff)&&time(startedAt)&&cutoff<=startedAt,'SECTOR_CUTOFF');if(signal?.aborted)return {status:'cancelled'};
  const saved=structuredClone(await loadSavedHistory({...s,expectedDay,cutoff},{signal}));if(signal?.aborted)return {status:'cancelled'};
  if(saved===null)return {status:'history-hold'};
  ok(saved?.verified===true&&saved.expectedDay===expectedDay&&saved.cutoff===cutoff&&Array.isArray(saved.series)&&Array.isArray(saved.groups)&&saved.series.length<=500&&saved.groups.length>0&&saved.groups.length<=100,'SECTOR_HISTORY');
  const identity=r=>r?.verified===true&&r.market===s.market&&r.venue===s.venue&&r.source===s.source&&r.basis===s.basis&&r.session===s.session&&r.lane==='REGULAR';
  const current=r=>lastDay(r)===expectedDay&&r.times.at(-1)*1000<=cutoff;
  if(!identity(saved.benchmark)||saved.benchmark.symbol!==(s.market==='KR'?'^KS11':'SPY')||!current(saved.benchmark))return {status:'benchmark-hold'};
  const seen=new Set(),series=[],missing=[];for(const r of saved.series){ok(identity(r)&&typeof r.symbol==='string'&&!seen.has(r.symbol),'SECTOR_SERIES');seen.add(r.symbol);if(current(r))series.push(r);else missing.push(r.symbol);}
  let result;try{result=await cache(storage,s,signal,{expectedDay,cutoff,membership:saved.groups.map(g=>({id:g.id,members:[...g.members].sort()})).sort((a,b)=>a.id.localeCompare(b.id))}).run({...s,now:startedAt,benchmark:saved.benchmark,series,groups:saved.groups});}catch(e){if(e.message==='SECTOR_PARTIAL_HOLD')return {status:'partial-hold',expectedDay,missing};throw e;}
  return {...result,status:partial(result)?'partial':'prepared',expectedDay,missing};
 }
 async function readSaved(input){const s=scope(input),at=now();ok(time(at),'SECTOR_CLOCK');return cache(storage,s).readSaved({...s,now:at});}
 return Object.freeze({tick,readSaved});
}
module.exports=Object.freeze({createSectorPreanalysis});
