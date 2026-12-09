// Optional, development-only composition. No new schedule, request endpoint or grant.
// A host binds existing verified usage evidence and the existing provider-budgeted runtime.
import {createSharedState} from './shared-state.mjs';
import {FREE_DAILY_LIMITS,makeCfFreeUsageSnapshot} from './cf-free-usage-snapshot.mjs';
import {meterQueries} from './query-meter.mjs';
import {quoteTtl} from './collection-cadence-v1.mjs';
const DAY=86400000, TICK=300000;
const int=n=>Number.isSafeInteger(n)&&n>=0;
const laneKeys=new Set(['KR-index','US-index','KR-quotes','KR-nh-daily','US-quotes','FX','FUTURES','NEWS']);
const pilotKey='ordinary-cron-cadence-v1:unmeasured-nh';
const stamp=k=>'ordinary-cron-cadence-v1:'+k;
const utc=(t)=>Math.floor(t/DAY)*DAY;
const held=reason=>({status:'held',reason});
const attemptAt=row=>row?.attemptedAt??row?.at;
const knownReasons=new Set(['PROVIDER_UNAVAILABLE','NH_PROVIDER_COOLDOWN','GAS_SERVICE_UNVERIFIED','NO_AUTOMATION_OR_RETENTION_GRANT',
 'NOT_DUE','SHARED_QUOTA_UNKNOWN','GAS_OR_PUBLISH_UNAVAILABLE','PUBLISH_NOT_AUTHORIZED','RECEIPT_UNVERIFIED','STORED_INTEGRITY_UNVERIFIED','CADENCE_OR_USAGE_EXPIRED','INVOCATION_HEADROOM']);
const receiptTime=(t,from,to)=>int(t)&&t>0&&t>=from&&t<=to;
const validDay=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function ordinaryOutcome(value,began,ended){
 const status=value?.status;
 const simple=['held','failed','skipped','partial'];
 const timing={attemptedAt:began,collectedAt:null,storedAt:null,tradingDay:null,revision:null};
 if(simple.includes(status)){
  return {status,reason:knownReasons.has(value.reason)?value.reason:null,...timing};
 }
 const r=value?.evidence;
 if(status==='saved'&&r?.kind==='index-conditional-write'&&r.receiptVerified===true&&r.storageVerified===true&&
    /^[a-f0-9]{64}$/.test(r.sha256??'')&&/^[a-f0-9]{64}$/.test(r.sourceContentHash??'')&&r.revision===r.sha256&&validDay(r.tradingDay)&&
    typeof r.cadenceScope==='string'&&r.cadenceScope.length<=768&&r.cadenceScope.length>2&&
    /^[A-Za-z0-9._:-]{1,96}$/.test(r.runId??'')&&receiptTime(r.scheduledAt,1,began)&&began-r.scheduledAt<TICK&&
    receiptTime(r.receivedAt,1,ended)&&receiptTime(r.storedAt,Math.max(began,r.receivedAt),ended)){
  return {status,...timing,collectedAt:r.sourceCollected===true&&r.receivedAt>=began?r.receivedAt:null,
   storedAt:r.storedAt,tradingDay:r.tradingDay,revision:r.revision,sha256:r.sha256,sourceContentHash:r.sourceContentHash,cadenceScope:r.cadenceScope,
   runId:r.runId,scheduledAt:r.scheduledAt};
 }
 if(status==='collected'&&r?.receiptVerified===true&&receiptTime(r.receivedAt,began,ended)){
  return {status,...timing,collectedAt:r.receivedAt};
 }
 if(['saved','reused'].includes(status)&&r?.receiptVerified===true&&r?.storageVerified===true&&validDay(r.tradingDay)&&
    int(r.revision)&&r.revision>0&&receiptTime(r.receivedAt,status==='saved'?began:1,ended)&&receiptTime(r.storedAt,r.receivedAt,ended)){
  return {status,...timing,collectedAt:status==='saved'?r.receivedAt:null,storedAt:r.storedAt,tradingDay:r.tradingDay,revision:r.revision};
 }
 return {status:'unknown',reason:'OUTCOME_UNVERIFIED',...timing};
}
// Necessary, not sufficient, capacity: a blocked tick consumes one of the existing 5-minute slots.
export function ordinaryCadenceCapacity(lanes,{tight=false,heldTicksPerHour=0}={}){
 if(!Array.isArray(lanes)||lanes.some(l=>!int(l?.priority)||l.priority>6)||!int(heldTicksPerHour)||heldTicksPerHour>12)throw Error('CADENCE_PLAN');
 const fast=lanes.filter(l=>!tight&&quoteTtl(l.priority)===30*60000).length,slow=lanes.length-fast;
 const demandPerHour=2*fast+slow,availablePerHour=12-heldTicksPerHour;
 return {fast,slow,demandPerHour,availablePerHour,deficitPerHour:Math.max(0,demandPerHour-availablePerHour),
  minimumSweepMs:lanes.length*TICK,remainingMarginPerHour:Math.max(0,availablePerHour-demandPerHour)};
}
// Read-only projector for the existing authenticated resource diagnostics.
// This helper does not register a route and never starts a collection.
export async function readOrdinaryCadenceEvidence({db,authorize,now=Date.now}={}){
 if(typeof authorize!=='function'||await authorize()!==true)return null;
 const t=now(),keys=[...laneKeys];
 if(!int(t))return null;
 try{
  const meter=meterQueries(db,{limit:1,tailReserve:1});
  const values=await createSharedState(meter.db,{attempts:1}).transaction(tx=>tx.getMany(keys.map(stamp)));
  if(await authorize()!==true)return null;
  const safe=(v,max)=>receiptTime(v,1,max)?v:null;
  return {source:'existing-d1-cadence-register',rows:keys.map((lane,i)=>{
   const v=values[i],attemptedAt=safe(attemptAt(v),t),completedAt=safe(v?.completedAt,t);
   const projectedStatus=['collected','saved','reused','skipped','partial','held','failed','unknown'].includes(v?.status)?v.status:'unknown';
   const wr=v?.lastWriterReceipt;
   const stored=safe(wr?.storedAt,t);
   const writer=stored!==null&&stored===v.lastStoredAt&&/^[a-f0-9]{64}$/.test(wr.sha256??'')&&wr.revision===wr.sha256&&/^[a-f0-9]{64}$/.test(wr.sourceContentHash??'')&&
    validDay(wr.tradingDay)&&/^[A-Za-z0-9._:-]{1,96}$/.test(wr.runId??'')&&safe(wr.scheduledAt,stored)!==null?
    {runId:wr.runId,scheduledAt:wr.scheduledAt,sha256:wr.sha256,sourceContentHash:wr.sourceContentHash,revision:wr.revision,tradingDay:wr.tradingDay,storedAt:stored}:null;
   return {lane,attemptedAt,completedAt:completedAt>=attemptedAt?completedAt:null,
    status:attemptedAt!==null?projectedStatus:'unknown',
    targetIntervalMs:[30*60000,60*60000].includes(v?.targetIntervalMs)?v.targetIntervalMs:null,
    queuedDelayMs:int(v?.queuedDelayMs)&&v.queuedDelayMs<DAY?v.queuedDelayMs:null,
    nextEligibleAt:attemptedAt!==null&&[30*60000,60*60000].includes(v?.targetIntervalMs)?
     Math.max(attemptedAt,safe(v?.lastStoredAt,t)??0)+v.targetIntervalMs:null,
    lastCollectedAt:safe(v?.lastCollectedAt,t),
    lastStoredAt:safe(v?.lastStoredAt,t),...(writer?{lastWriterReceipt:writer}:{})};
  })};
 }catch{return null;}
}
export function attachMarketResourceCron(original,{loadUsage,planOrdinary,now=Date.now,allowUnmeasuredPilot=false,allowMeteredWrites=false}={}){
 if(typeof original?.fetch!=='function'||typeof original?.scheduled!=='function'||
    (![loadUsage,planOrdinary,now].every(x=>typeof x==='function')||typeof allowUnmeasuredPilot!=='boolean'||typeof allowMeteredWrites!=='boolean'))throw TypeError('MARKET_CRON_CONFIG');
 async function runOrdinary(event,env,close,outerSignal){
  if(outerSignal?.aborted)return held('ORDINARY_CANCELLED');
  if(env?.MYINVEST_MARKET_CRON_MODE!=='bounded-existing-dev'||event?.cron!=='*/5 * * * *'||
     !int(event.scheduledTime)||!int(now())||event.scheduledTime>now()||now()-event.scheduledTime>=TICK||
     typeof env.MARKET_D1?.prepare!=='function')return held('CRON_OR_BINDING_UNVERIFIED');
  // Do not compete with a close that ran, failed or has unknown per-invocation cost.
  const old=close?.queryBudget;
  if(close?.status!=='finished'||!Array.isArray(close.markets)||!close.markets.length||
     close.markets.some(m=>!['idle','denied'].includes(m?.status))||
     !int(old?.used)||old.used>50||old.blocked!==0||old.admitted!==0)return held('CLOSE_PRIORITY');
  const remainingQueries=50-old.used;
  if(remainingQueries<6)return held('INVOCATION_HEADROOM');
  const meter=meterQueries(env.MARKET_D1,{limit:remainingQueries,tailReserve:Math.min(4,remainingQueries),observeRows:true,allowRun:allowMeteredWrites});
  const observedAt=now();let evidence;
  try{evidence=await loadUsage({now:observedAt});}catch{evidence=null;}
  const current=makeCfFreeUsageSnapshot({nowMs:now(),sample:evidence?.sample,policy:evidence?.policy});
  // Never erase a known ceiling merely because the rest of a sample is missing
  // or stale. Only a genuine measurement or complete bound can prove headroom.
  const sample=evidence?.sample;
  const sameUtcAccount=sample?.plan==='workers-free'&&sample?.scope==='account'&&
   sample?.periodStart===utc(now())&&sample?.evidence==='complete-or-bounded-upper-tally';
  const knownCeiling=sameUtcAccount&&Array.isArray(sample.metrics)&&sample.metrics.slice(0,16).some(m=>
   Object.hasOwn(FREE_DAILY_LIMITS,m?.name)&&int(m.used)&&
   m.used+(int(m.concurrentUpper)?m.concurrentUpper:0)>=FREE_DAILY_LIMITS[m.name]);
  const measured=current.status==='ready'&&!knownCeiling;
  const unmeasured=allowUnmeasuredPilot&&!measured&&!knownCeiling&&current.reason!=='INSUFFICIENT_HEADROOM';
  if(!measured&&!unmeasured)return held(knownCeiling?'INSUFFICIENT_HEADROOM':current.reason);
  const validUntil=measured?Math.min(current.validUntil,event.scheduledTime+TICK):Math.min(event.scheduledTime+TICK,utc(observedAt)+DAY);
  const usageBasis=measured?'account-headroom':'internal-pilot-cap';
  const lanes=await planOrdinary({now:now(),scheduledAt:event.scheduledTime,db:meter.db});
  if(!Array.isArray(lanes)||lanes.length>laneKeys.size)return held('INVALID_LANE_PLAN');
  const scoped=lanes.every(l=>laneKeys.has(l?.key)&&Number.isInteger(l.priority)&&l.priority>=0&&l.priority<=6&&typeof l.run==='function');
  if(!scoped||new Set(lanes.map(l=>l.key)).size!==lanes.length)return held('INVALID_LANE_PLAN');
  const due=lanes.filter(l=>l.authorized===true&&l.operating===true&&l.needsUpdate===true&&
   (measured||l.key==='KR-nh-daily'&&l.boundedExistingProvider===true));
  if(!due.length)return {status:'idle',usageBasis,d1:meter.view()};
  const tight=unmeasured||current.usage.resources.some(r=>r.remaining-r.requiredRemaining<2*r.perJobUpper);
  const capacity=ordinaryCadenceCapacity(due,{tight});
  const state=createSharedState(meter.db,{attempts:2});
  const elected=await state.transaction(async tx=>{
   const t=now();if(t>=validUntil||utc(t)!==utc(observedAt))return null;
   const values=await tx.getMany([...due.map(l=>stamp(l.key)),...(unmeasured?[pilotKey]:[])]);
   const pilot=unmeasured?values.pop():null,day=utc(t);
   if(pilot&&(!int(pilot.day)||pilot.day>day||!int(pilot.attempts)))throw Error('CADENCE_CORRUPT');
   const pilotAttempts=pilot?.day===day?pilot.attempts:0;
   if(unmeasured&&pilotAttempts>=2)return {blocked:'UNMEASURED_PILOT_CAP'};
   const last=values;
   if(last.some(v=>v!==undefined&&(!int(attemptAt(v))||attemptAt(v)>t)))throw Error('CADENCE_CORRUPT');
   // A lane that has never run must have a stable initial deadline. Recomputing
   // t+gap every tick lets a periodic KRX hold starve the same ordinary lane.
   const firstWindow=Math.max(utc(t),Math.min(t,...last.map(v=>{
    const first=v?.firstAttemptAt??attemptAt(v);return receiptTime(first,1,t)?first:t;
   })));
   const eligible=due.map((l,i)=>{
    const previous=last[i],attempt=attemptAt(previous)??0,gap=tight?quoteTtl(2):quoteTtl(l.priority);
    const same=typeof l.cadenceScope==='string'&&l.cadenceScope===previous?.storedScope;
    const changed=!!l.cadenceScope&&!!previous?.storedScope&&!same;
    const authoritative=l.authoritativeChange===true;
    const at=same&&!authoritative?Math.max(attempt,previous.lastStoredAt??0):attempt;
    const effectiveGap=changed||authoritative?TICK:gap;
    return {l,at,gap,effectiveGap,deadline:(at||firstWindow)+effectiveGap};
   }).filter(({at,effectiveGap})=>t-at>=effectiveGap)
    .sort((a,b)=>(capacity.deficitPerHour>0?a.at-b.at:a.deadline-b.deadline)||
      a.at-b.at||a.l.priority-b.l.priority||a.l.key.localeCompare(b.l.key));
   if(!eligible.length)return null;
   const selected=eligible[0],key=selected.l.key,previous=last[due.findIndex(l=>l.key===key)];
   const targetIntervalMs=selected.gap,queuedDelayMs=Math.max(0,t-selected.deadline);
   await tx.put(stamp(key),{firstAttemptAt:receiptTime(previous?.firstAttemptAt,1,t)?previous.firstAttemptAt:t,attemptedAt:t,status:'unknown',completedAt:null,targetIntervalMs,queuedDelayMs,
    lastCollectedAt:receiptTime(previous?.lastCollectedAt,1,t)?previous.lastCollectedAt:null,
    lastStoredAt:receiptTime(previous?.lastStoredAt,1,t)?previous.lastStoredAt:null,
    storedScope:previous?.storedScope??null,lastWriterReceipt:previous?.lastWriterReceipt??null});
   if(unmeasured)await tx.put(pilotKey,{day,attempts:pilotAttempts+1});
   return {key,at:t,targetIntervalMs,queuedDelayMs,cadenceScope:selected.l.cadenceScope??null};
  });
  if(!elected||elected.blocked)return {...held(elected?.blocked??'CADENCE_OR_USAGE_EXPIRED'),capacity,usageBasis};
  const {key,at,targetIntervalMs,queuedDelayMs}=elected;let result;
  if(now()>=validUntil||!meter.admitPhysical())result={status:'held',reason:'INVOCATION_HEADROOM'};
  else {
   const controller=new AbortController(),cancel=()=>controller.abort();
   outerSignal?.addEventListener?.('abort',cancel,{once:true});
   const timeout=setTimeout(cancel,Math.max(0,validUntil-now()));
   try{
    if(outerSignal?.aborted||now()>=validUntil)cancel();
    result=controller.signal.aborted?{status:'held',reason:'INVOCATION_HEADROOM'}:
      await due.find(l=>l.key===key).run({db:meter.db,usage:measured?current.usage:null,usageBasis,validUntil,signal:controller.signal});
   }catch{result=controller.signal.aborted?{status:'held'}:{status:'failed'};}
   finally{clearTimeout(timeout);outerSignal?.removeEventListener?.('abort',cancel);}
  }
  const ended=now(),outcome=ordinaryOutcome(result,at,ended);
  const projected=outcome.cadenceScope&&outcome.cadenceScope!==elected.cadenceScope?
   ordinaryOutcome(null,at,ended):outcome;
  // A stale completion cannot overwrite a later attempt. Keep persistence of
  // diagnostic timestamps distinct from persistence of actual market data.
  let evidencePersisted=false;
  if(meter.view().used+4<=meter.view().limit)try{
   evidencePersisted=await state.transaction(async tx=>{
    const last=await tx.get(stamp(key));if(attemptAt(last)!==at)return false;
    await tx.put(stamp(key),{firstAttemptAt:last.firstAttemptAt,attemptedAt:at,completedAt:ended,status:projected.status,targetIntervalMs,queuedDelayMs,
     lastCollectedAt:projected.collectedAt??last.lastCollectedAt??null,
     lastStoredAt:Math.max(projected.storedAt??0,last.lastStoredAt??0)||null,
     storedScope:projected.cadenceScope??last.storedScope??null,
     lastWriterReceipt:projected.cadenceScope?{runId:projected.runId,scheduledAt:projected.scheduledAt,
      sha256:projected.sha256,sourceContentHash:projected.sourceContentHash,revision:projected.revision,tradingDay:projected.tradingDay,storedAt:projected.storedAt}:last.lastWriterReceipt??null});
    return true;
   });
  }catch{}
  return {...projected,lane:key,targetIntervalMs,queuedDelayMs,nextEligibleAt:Math.max(at,projected.storedAt??0)+targetIntervalMs,gapMode:tight?'conserve':'normal',utcDay:utc(observedAt),capacity,
   usageBasis,...(['saved','reused'].includes(projected.status)?{collection:projected.status}:{}),
   evidencePersisted,writerReceiptRecorded:typeof result?.receiptRecorded==='boolean'?result.receiptRecorded:null,
   physicalProviderCalls:int(result?.physicalProviderCalls)?result.physicalProviderCalls:null,d1:meter.view()};
 }
 // Preserve other entrypoints even when the host declares them non-enumerable.
 const descriptors=Object.getOwnPropertyDescriptors(original);
 const scheduled=async (event,env,ctx)=>{
  const close=await original.scheduled(event,env,ctx);
  let ordinary;
  try{ordinary=await runOrdinary(event,env,close,ctx?.signal)}catch{ordinary=held('ORDINARY_UNAVAILABLE')}
  return {close,ordinary};
 };
 return Object.freeze(Object.create(Object.getPrototypeOf(original),{
  ...descriptors,scheduled:{value:scheduled,enumerable:descriptors.scheduled?.enumerable??true}
 }));

}

// Data contract for the existing resource UI, not a new endpoint.
// The caller supplies independently authenticated Cloudflare aggregates only.
export function describeWorkerUsage({nowMs,completeDays=[],sample,internalEstimates={}}={}){
 if(!int(nowMs))return null;
 const start=utc(nowMs);
 const names=['worker-requests','worker-cpu-ms','worker-subrequests','durable-object-requests','d1-reads','d1-writes','d1-storage-bytes'];
 const dataView=(v)=>Object.fromEntries(names.map(k=>[k,int(v?.[k])?v[k]:null]));
 const trusted=x=>x?.issuer==='cloudflare-account-analytics'&&x?.verified===true;
 const today=trusted(sample)&&sample.dayStart===start&&int(sample.through)&&sample.through>=start&&sample.through<=nowMs
   ?{basis:'cloudflare-account-analytics',through:sample.through,values:dataView(sample.metrics)}:null;
 const history=new Map(), conflicts=new Set();
 for(const row of Array.isArray(completeDays)?completeDays.slice(0,32):[]){
  if(!trusted(row)||!int(row.dayStart)||row.dayStart<start-30*DAY||row.dayStart!==utc(row.dayStart)||
     row.dayStart>=start||row.complete!==true)continue;
  const projected=dataView(row.metrics);
  if(history.has(row.dayStart)&&JSON.stringify(history.get(row.dayStart))!==JSON.stringify(projected))conflicts.add(row.dayStart);
  history.set(row.dayStart,projected);
 }
 for(const t of conflicts)history.delete(t);
 const mean=n=>Object.fromEntries(names.map(k=>{
  const values=[...history.entries()].filter(([d,m])=>d>=start-n*DAY&&m[k]!==null).map(([,m])=>m[k]);
  return [k,{days:values.length,value:values.length?values.reduce((a,b)=>a+b/values.length,0):null}];
 }));
 return {periodStartUtc:start,nextResetUtc:start+DAY,resetLocal:'09:00 KST',today,
  last7:mean(7),last30:mean(30),estimates:{basis:'internal-only',values:dataView(internalEstimates)}};
}
