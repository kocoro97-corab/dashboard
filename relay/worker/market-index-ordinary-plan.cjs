'use strict';
// Optional host link for the existing ordinary scheduler. No raw D1 fallback.
const {createDevIndexProjection}=require('./market-index-dev-projection.cjs');
const instant=n=>Number.isSafeInteger(n)&&n>0;
// Capability absence is not a global provider preference or permission change.
const nhSpotComposites=new Set(['KRX:KOSPI','KRX:KOSDAQ','^KS11','^KQ11']);
const unsupportedNhSpot=(name,r)=>typeof name==='string'&&/^nh(?:$|[-_])/i.test(name)&&r.operation==='publicQuote'&&
 r.market==='KR'&&r.venue==='KRX'&&r.currency==='KRW'&&/^regular$/i.test(r.session)&&
 typeof r.basis==='string'&&r.basis.startsWith('INDEX:')&&nhSpotComposites.has(r.listing);
function createIndexOrdinaryPlan({mode,selectApprovedInput,makePorts,now=Date.now}={}){
 if(mode!=='bounded-existing-dev')return async()=>[];
 if(![selectApprovedInput,makePorts,now].every(f=>typeof f==='function'))throw Error('INDEX_ORDINARY_PORTS');
 return async({now:plannedAt,scheduledAt=plannedAt,db:meteredDb}={})=>{
  if(typeof meteredDb?.prepare!=='function'||!instant(scheduledAt)||scheduledAt>now())return [];
  const plan=await selectApprovedInput({scheduledAt});
  if(!plan||!['KR','US'].includes(plan.market)||plan.group!=='index'||plan.foreground===true||
     !Array.isArray(plan.targets)||plan.targets.length!==1||plan.targets[0]?.market!==plan.market||
     plan.targets[0]?.kind!=='index'||plan.targets[0]?.verified!==true)return [];
  const input=structuredClone({market:plan.market,group:'index',targets:plan.targets});
  const authorized=plan.authorized===true,operating=plan.operating===true,needsUpdate=plan.needsUpdate===true;
  const t=input.targets[0],cadenceScope=JSON.stringify([t.market,t.venue,t.listing,t.currency,t.basis,t.sessionId,t.tradingDay]);
  const priority=Number.isInteger(plan.priority)&&plan.priority>=0&&plan.priority<=6?plan.priority:1;
  return [{key:input.market+'-index',priority,authorized,operating,needsUpdate,cadenceScope,
   authoritativeChange:plan.hasAuthoritativeDelta===true,
   async run({db,usage,usageBasis,validUntil,signal}={}){
    if(!signal||typeof signal.addEventListener!=='function'||signal.aborted||db!==meteredDb||usageBasis!=='account-headroom'||!usage||!instant(validUntil)||validUntil<=now()||
       !authorized||!operating||!needsUpdate)return {status:'held',reason:'INVOCATION_HEADROOM'};
    const ports=await makePorts({db,usage,validUntil,input,scheduledAt,signal});
    if(!ports||![ports.authorize,ports.reserveExistingWrite,ports.readCommitted,ports.recordReceipt].every(x=>typeof x==='function')||
       signal.aborted||validUntil<=now())return {status:'held',reason:'NO_AUTOMATION_OR_RETENTION_GRANT'};
    const projection=createDevIndexProjection({env:{MYINVEST_SAVED_INDEX_WRITE:'true',MARKET_D1:db},
     storage:{transaction:fn=>fn({get:key=>ports.readCommitted(key)})},authorize:async(scope,context)=>{
      if(signal.aborted||validUntil<=now())return null;
      const grant=await ports.authorize(scope,context);
      return grant&&instant(grant.validUntil)&&!signal.aborted&&validUntil>now()?{...grant,validUntil:Math.min(grant.validUntil,validUntil)}:null;
     },
     reserveExistingWrite:(scope,ctx)=>!signal.aborted&&validUntil>now()?ports.reserveExistingWrite(scope,ctx):false,now});
    let receipt,providerCalls=null;
    if(plan.reconcileOnly===true){
     receipt=await projection.reconcile(input,{runId:ports.runId,signal});providerCalls=0;
    }else{
     if(![ports.collectOnce,ports.admitExistingProviderRequest,ports.verifyExistingProviderAuthority].every(f=>typeof f==='function'))
      return {status:'held',reason:'PROVIDER_UNAVAILABLE'};
     const live=(time,sourceSignal)=>!signal.aborted&&sourceSignal&&!sourceSignal.aborted&&time<validUntil&&
      [t.scheduleObservedAt,t.validUntil,t.start,t.end].every(instant)&&
      t.scheduleObservedAt<=time&&time<t.validUntil&&t.start<=time&&time<t.end;
     if(!live(now(),signal))return {status:'held',reason:'SCHEDULE_OR_INVOCATION_EXPIRED'};
     const beforePhysical=async(provider,requests,{signal:sourceSignal}={})=>{
      const r=requests?.[0];
      if(!live(now(),sourceSignal)||!Array.isArray(requests)||requests.length!==1||r?.operation!=='publicQuote'||
         !['market','venue','listing','currency','session','basis'].every(k=>r[k]===t[k]))return false;
      if(unsupportedNhSpot(provider,r))return false;
      // Admission may wait on an existing budget/circuit gate. Recheck the
      // current provider grant afterward; admission is not authority evidence.
      const scope={provider,target:t,request:r,usage,validUntil};
      try{
       const admitted=await ports.admitExistingProviderRequest(scope,{signal:sourceSignal});
       if(admitted!==true||!live(now(),sourceSignal))return false;
       const allowed=await ports.verifyExistingProviderAuthority(scope,{signal:sourceSignal});
       return allowed===true&&live(now(),sourceSignal);
      }catch{return false;}
     };
     const result=await ports.collectOnce(input,{signal,beforePhysical});
     if(signal.aborted)return {status:'held',reason:'INVOCATION_HEADROOM'};
     receipt=await projection.afterCollection(input,{runId:ports.runId,sourceResult:result?.collection,signal});
     if(result?.providerMeterVerified===true&&Number.isSafeInteger(result.physicalProviderCalls)&&result.physicalProviderCalls>=0)
      providerCalls=result.physicalProviderCalls;
    }
    let receiptRecorded=false;
    if(!signal.aborted)try{receiptRecorded=await ports.recordReceipt({...receipt,scheduledAt,physicalProviderCalls:providerCalls})===true;}catch{}
    const item=receipt.items[0],verified=item?.writeEvidence;
    const physicalProviderCalls=signal.aborted?null:providerCalls;
    if(!signal.aborted&&item?.storeState==='published'&&item.confirmedWrites===1&&verified?.kind==='index-conditional-write'&&
       verified.sha256===item.sha256&&verified.storedAt>=receipt.startedAt&&verified.storedAt<=receipt.finishedAt){
     // A confirmed write and an acknowledged execution receipt are separate.
     // Do not promote this write into the cadence evidence chain if the
     // invocation receipt failed to persist. Do not repeat the provider call.
     if(!receiptRecorded)return {status:'partial',reason:'RECEIPT_UNVERIFIED',receiptRecorded:false,writeConfirmed:true,physicalProviderCalls};
     return {status:'saved',receiptRecorded,physicalProviderCalls,evidence:{...verified,receiptVerified:true,storageVerified:true,
      tradingDay:item.tradingDay,cadenceScope,runId:receipt.runId,scheduledAt,sourceCollected:receipt.mode==='after-collection'&&item.collectionState==='published'}};
    }
    // A duplicate or an exact readback after a lost acknowledgment cannot
    // invent a new last-normal-write timestamp.
    const status=receipt.items.some(r=>['published','stored-readback','unchanged'].includes(r.storeState))?'partial':'held';
    return {status,reason:'RECEIPT_UNVERIFIED',receiptRecorded,physicalProviderCalls};
   }}];
 };
}
module.exports=Object.freeze({createIndexOrdinaryPlan});
