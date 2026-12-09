'use strict';
// Host seam only. No Cron export, binding discovery, provider reader, or browser session.
const {handoffIndexSnapshot}=require('./market-index-snapshot-handoff-v1.cjs');
const paired=(result,target)=>result?.kind==='index'&&result.listing===target.listing;
const usable=new Set(['published','reuse']);
function createIndexProjection({storage,createProject,authorize,now=Date.now}={}){
 if(![storage?.transaction,createProject,authorize,now].every(x=>typeof x==='function'))throw Error('INDEX_PROJECTION_PORT');
 async function execute(input,{signal,runId,sourceResult,reconcileOnly=false}={}){
  if(!['KR','US'].includes(input?.market)||input.group!=='index'||input.foreground===true||
     !Array.isArray(input.targets)||input.targets.length>12||input.targets.some(t=>t?.market!==input.market||t.kind!=='index')||
     !/^[0-9a-zA-Z._:-]{1,96}$/.test(runId??''))throw Error('INDEX_PROJECTION_SCOPE');
  if(!reconcileOnly&&(!Array.isArray(sourceResult?.results)||sourceResult.results.length!==input.targets.length||
     !input.targets.every((t,i)=>paired(sourceResult.results[i],t))))throw Error('INDEX_PROJECTION_RECEIPT');
  const startedAt=now(),items=[];
  for(const [i,t] of input.targets.entries()){
   let result={status:signal?.aborted?'cancelled':'source-not-ready'};
   if(!signal?.aborted&&(reconcileOnly||usable.has(sourceResult.results[i].status))){
    try{result=await handoffIndexSnapshot(t,{storage,project:createProject({signal}),authorize,now,signal});}
    catch{result={status:'connection-unverified',writeAttempts:null,confirmedWrites:null};}
   }
   items.push({listing:t.listing,tradingDay:t.tradingDay,collectionState:reconcileOnly?'not-invoked':sourceResult.results[i].status,
     storeState:result.status,storageReadback:result.readback??'NOT_RUN',sha256:result.sha256??null,writeAttempts:result.writeAttempts===null?null:result.writeAttempts??0,
     confirmedWrites:result.confirmedWrites===null?null:result.confirmedWrites??0,
     ...(result.writeEvidence?{writeEvidence:result.writeEvidence}:{})});
  }
  return {runId,market:input.market,startedAt,finishedAt:now(),mode:reconcileOnly?'storage-only':'after-collection',
   physicalProviderCalls:reconcileOnly?0:null,authenticatedReadback:'NOT_RUN',items};
 }
 return Object.freeze({afterCollection:(input,opts)=>execute(input,opts),
  reconcile:(input,opts)=>execute(input,{...opts,reconcileOnly:true})});
}
module.exports=Object.freeze({createIndexProjection});
