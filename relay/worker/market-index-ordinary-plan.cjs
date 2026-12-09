'use strict';
// Optional host link for the existing ordinary scheduler. No raw D1 fallback.
const {createDevIndexProjection}=require('./market-index-dev-projection.cjs');
const instant=n=>Number.isSafeInteger(n)&&n>0;
function createIndexOrdinaryPlan({mode,selectApprovedInput,makePorts,now=Date.now}={}){
 if(mode!=='bounded-existing-dev')return async()=>[];
 if(![selectApprovedInput,makePorts,now].every(f=>typeof f==='function'))throw Error('INDEX_ORDINARY_PORTS');
 return async({now:scheduledAt,db:meteredDb}={})=>{
  if(typeof meteredDb?.prepare!=='function'||!instant(scheduledAt)||scheduledAt>now())return [];
  const plan=await selectApprovedInput({scheduledAt});
  if(!plan||!['KR','US'].includes(plan.market)||plan.group!=='index'||plan.foreground===true||
     !Array.isArray(plan.targets)||plan.targets.length!==1||plan.targets[0]?.market!==plan.market||
     plan.targets[0]?.kind!=='index'||plan.targets[0]?.verified!==true)return [];
  const input=structuredClone({market:plan.market,group:'index',targets:plan.targets});
  const authorized=plan.authorized===true,operating=plan.operating===true,needsUpdate=plan.needsUpdate===true;
  return [{key:input.market+'-index',priority:1,authorized,operating,needsUpdate,
   async run({db,usage,usageBasis,validUntil}={}){
    if(db!==meteredDb||usageBasis!=='account-headroom'||!usage||!instant(validUntil)||validUntil<=now()||
       !authorized||!operating||!needsUpdate)return {status:'held',reason:'INVOCATION_HEADROOM'};
    const ports=await makePorts({db,usage,validUntil,input,scheduledAt});
    if(!ports||![ports.authorize,ports.reserveExistingWrite,ports.readCommitted,ports.recordReceipt].every(x=>typeof x==='function')||
       validUntil<=now())return {status:'held',reason:'NO_AUTOMATION_OR_RETENTION_GRANT'};
    const projection=createDevIndexProjection({env:{MYINVEST_SAVED_INDEX_WRITE:'true',MARKET_D1:db},
     storage:{transaction:fn=>fn({get:key=>ports.readCommitted(key)})},authorize:async(scope,context)=>{
      if(validUntil<=now())return null;
      const grant=await ports.authorize(scope,context);
      return grant&&instant(grant.validUntil)&&validUntil>now()?{...grant,validUntil:Math.min(grant.validUntil,validUntil)}:null;
     },
     reserveExistingWrite:(scope,ctx)=>validUntil>now()?ports.reserveExistingWrite(scope,ctx):false,now});
    let receipt,providerCalls=null;
    if(plan.reconcileOnly===true){
     receipt=await projection.reconcile(input,{runId:ports.runId});providerCalls=0;
    }else{
     if(typeof ports.collectOnce!=='function')return {status:'held',reason:'PROVIDER_UNAVAILABLE'};
     const result=await ports.collectOnce(input);
     receipt=await projection.afterCollection(input,{runId:ports.runId,sourceResult:result?.collection});
     if(result?.providerMeterVerified===true&&Number.isSafeInteger(result.physicalProviderCalls)&&result.physicalProviderCalls>=0)
      providerCalls=result.physicalProviderCalls;
    }
    let receiptRecorded=false;
    try{receiptRecorded=await ports.recordReceipt({...receipt,scheduledAt,physicalProviderCalls:providerCalls})===true;}catch{}
    // The scheduler requires verified readback and an authoritative ledger revision.
    const status=receipt.items.some(r=>['published','stored-readback','unchanged'].includes(r.storeState))?'partial':'held';
    return {status,reason:'RECEIPT_UNVERIFIED',receiptRecorded};
   }}];
 };
}
module.exports=Object.freeze({createIndexOrdinaryPlan});
