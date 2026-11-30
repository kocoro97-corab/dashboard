'use strict';
// Local-only contract rehearsal. Never included by the Pages asset allowlist.
// No HTTP routes, storage, credentials, broker calls, scheduler or production wiring.
const {createSessionSource}=require('../../js/strategy-performance-v1.js');
const {create:createCoachSource}=require('../../js/invest-coach-session-v1.js');
const unavailable=()=>({schemaVersion:1,status:'unavailable'});
const kinds=['performance','coach'];
const marker=x=>typeof x==='string'&&x.length>0&&x.length<=128;
const stamp=x=>Number.isSafeInteger(x)&&x>0;
const scoped=(x,now)=>x&&marker(x.owner)&&marker(x.account)&&marker(x.generation)&&stamp(x.expiresAt)&&x.expiresAt>now;
const same=(x,y)=>x.owner===y.owner&&x.account===y.account&&x.generation===y.generation&&x.expiresAt===y.expiresAt;
const take=(x,keys)=>Object.fromEntries(Object.keys(x).filter(key=>keys.includes(key)).map(key=>{
 const v=x[key];if(v!==null&&!['string','number','boolean'].includes(typeof v))throw Error('FIXTURE_FIELD');return [key,v];
}));
const iso=x=>new Date(x).toISOString();
function lease(kind,value,now,until){
 if(value?.schemaVersion!==1||value.status!=='ready')return unavailable();
 const asOf=kind==='coach'?value.asOf:Date.parse(value.asOf);
 const expires=kind==='coach'?value.expiresAt:Date.parse(value.expiresAt);
 if(!stamp(asOf)||asOf>now||!stamp(expires)||expires<=now||expires<=asOf)return unavailable();
 const end=Math.min(expires,until,asOf+30000);
 if(end<=now)return unavailable();
 if(kind==='coach'){
  if(value.source!=='synthetic')return unavailable();
  // Reuse the existing explicit field projection before the host returns.
  const projection=createCoachSource({currentSession:()=> 'fixture-projection',now:()=>now});
  return projection.accept(projection.begin(),{schemaVersion:1,status:'ready',source:'synthetic',asOf,expiresAt:end,report:value.report})?
   projection.getSnapshot():unavailable();
 }
 if(value.source!=='backtest'||!Array.isArray(value.records)||value.records.length>10000)return unavailable();
 return {schemaVersion:1,status:'ready',source:'backtest',asOf:iso(asOf),expiresAt:iso(end),
  records:value.records.map(r=>take(r,'id tradeDate strategy style market industry symbol scope signalAt entryAt exitAt netReturn capitalBasisVerified capitalBasisId capitalReturn comparisonKey regime theme role status failureReason'.split(' '))),
  reviewPolicy:take(value.reviewPolicy,'schemaVersion minClosed minDays minSymbols model manifestDigest'.split(' ')),resultRevision:value.resultRevision};
}
// resolve and authorize are injected, authoritative host functions. Scope fields
// are never accepted from the browser. Only the opaque generation is echoed.
function createLocalHost({resolve,authorize,readers,now=Date.now}={}){
 if([resolve,authorize,now,...kinds.map(k=>readers?.[k])].some(fn=>typeof fn!=='function'))throw Error('FIXTURE_HOST_CONFIG');
 return async function read(kind,{session,generation,signal}={}){
  if(!kinds.includes(kind)||!marker(generation)||session==null||signal?.aborted)return unavailable();
  try{
   const snapshot=async()=>{
    const s=await resolve(session);return scoped(s,now())&&s.generation===generation?take(s,['owner','account','generation','expiresAt']):null;
   };
   const allowed=async s=>!signal?.aborted&&await authorize(kind,{...s},session)===true&&!signal?.aborted;
   const before=await snapshot();
   if(!before||!await allowed(before))return unavailable();
   const dispatch=await snapshot();
   if(!dispatch||!same(before,dispatch)||signal?.aborted)return unavailable();
   // Performance uses the existing publisher. Coach uses existing refresh.read;
   // a view opening must never invoke refresh.tick or a collection.
   const value=structuredClone(await readers[kind](session));
   const after=await snapshot();
   if(!after||!same(before,after)||!await allowed(after))return unavailable();
   const final=await snapshot();
   if(!final||!same(before,final)||signal?.aborted)return unavailable();
   return lease(kind,value,now(),final.expiresAt);
  }catch{return unavailable();}
 };
}

function createLocalView({currentGeneration,read,now=Date.now}={}){
 if([currentGeneration,read,now].some(fn=>typeof fn!=='function'))throw Error('FIXTURE_VIEW_CONFIG');
 let generation=null,epoch=0,closed=true;
 const active=new Map();
 function current(){
  if(closed)return null;
  try{return generation===currentGeneration()?generation:null}catch{return null;}
 }
 const options={currentSession:current,now};
 const stores={performance:createSessionSource(options),coach:createCoachSource(options)};
 function close(){
  epoch++;closed=true;generation=null;
  const jobs=[...active.values()];active.clear();
  for(const job of jobs)job.abort.abort();
  for(const store of Object.values(stores))store.clear();
 }
 function open(){
  close();
  try{const next=currentGeneration();if(marker(next)){generation=next;closed=false;return true}}catch{}
  return false;
 }
 function refresh(kind){
  if(!kinds.includes(kind)||!current()){if(!current())close();return Promise.resolve('unavailable');}
  if(active.has(kind))return active.get(kind).promise;
  const token=epoch,gen=generation,abort=new AbortController();
  const job={abort,promise:null};
  const owns=()=>token===epoch&&current()===gen&&!abort.signal.aborted;
  job.promise=Promise.resolve().then(async()=>{
   if(!owns())return 'unavailable';
   const ticket=stores[kind].begin();
   if(ticket==null||!owns())return 'unavailable';
   const value=await read(kind,{generation:gen,signal:abort.signal});
   if(!owns()||kind==='coach'&&value?.source!=='synthetic')return 'unavailable';
   const accepted=stores[kind].accept(ticket,value);
   // Accept notifies synchronously; a subscriber may revoke or close the view.
   return accepted&&owns()?'ready':'unavailable';
  }).catch(()=>{
   if(owns())stores[kind].clear();
   return 'unavailable';
  }).finally(()=>{if(active.get(kind)===job)active.delete(kind)});
  active.set(kind,job);
  return job.promise;
 }
 const source=k=>Object.freeze({
  getSnapshot(){if(!current()){if(!closed)close();return null}return stores[k].getSnapshot()},
  subscribe:stores[k].subscribe,
  clear:close
 });
 const globals=Object.freeze({MYInvestStrategyPerformanceSourceV1:source('performance'),MYInvestCoachSourceV1:source('coach')});
 return Object.freeze({open,close,refresh,globals});
}
module.exports=Object.freeze({createLocalHost,createLocalView});
