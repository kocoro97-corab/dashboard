'use strict';
// Offline integration candidate: no binding discovery, SQL, route, or scheduler.
// An approved host must supply the existing, bounded, atomic storage port.
const {createHash}=require('node:crypto');
const {readSaved,snapshotKey}=require('./routed-macro-collection-v1.cjs');
const dimensions=['kind','market','venue','listing','currency','session','basis','sessionId'];
const grantFields=[...dimensions,'tradingDay','provider','purpose'];
const price=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const instant=v=>Number.isSafeInteger(v)&&v>0;
const name=v=>typeof v==='string'&&/^[A-Za-z0-9._:-]{1,96}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const indexGrantMatches=(grant,scope,at)=>grant?.storageAllowed===true&&grant.displayAllowed===true&&
 instant(at)&&instant(grant.validUntil)&&grant.validUntil>at&&!!grant.identity&&grantFields.every(k=>grant.identity[k]===scope[k]);
const hash=v=>createHash('sha256').update(v).digest('hex');
async function handoffIndexSnapshot(target,{storage,project,authorize,now=Date.now,signal}={}){
 if(![storage?.transaction,project?.transaction,authorize,now].every(x=>typeof x==='function'))throw Error('INDEX_HANDOFF_PORT');
 if(signal?.aborted)return {status:'cancelled'};
 if(target?.kind!=='index'||target.verified!==true||!day(target.tradingDay)||target.session!=='regular'||
    !['KR','US'].includes(target.market)||target.currency!==(target.market==='KR'?'KRW':'USD')||
    !dimensions.every(k=>name(target[k]))||!instant(target.scheduleObservedAt)||target.scheduleObservedAt>now()||!instant(target.validUntil)||target.validUntil<=now())return {status:'scope-hold'};
 const t=structuredClone(target),key=snapshotKey(t);
 const allowed=async(record)=>{
  if(signal?.aborted||t.validUntil<=now())return false;
  const scope=Object.freeze({...Object.fromEntries(dimensions.map(k=>[k,t[k]])),tradingDay:t.tradingDay,
   provider:record.provider,purpose:'public-index-saved-reference'});
  const grant=await authorize(scope,{signal});
  const at=now();
  return !signal?.aborted&&t.scheduleObservedAt<=at&&t.validUntil>at&&indexGrantMatches(grant,scope,at);
 };
 // Read from the collector's committed store, never from an in-flight result.
 const exact=await readSaved(storage,t,{now,foreground:false});
 if(signal?.aborted)return {status:'cancelled'};
 if(!exact||!instant(exact.storedAt)||exact.tradingDay!==t.tradingDay||!name(exact.provider)||/^nh(?:$|[-_])/i.test(exact.provider))return {status:'source-not-verified'};
 const body={...Object.fromEntries(dimensions.map(k=>[k,exact[k]])),tradingDay:exact.tradingDay,
  provider:exact.provider,verified:true,price:exact.price,observedAt:exact.observedAt,
  receivedAt:exact.receivedAt,storedAt:exact.storedAt};
 if(exact.previousCloseVerified===true&&price(exact.previousClose))
  Object.assign(body,{previousClose:exact.previousClose,previousCloseAt:exact.previousCloseAt,previousCloseVerified:true});
 if(!await allowed(body))return {status:signal?.aborted?'cancelled':'rights-hold'};
 const payload=JSON.stringify(body),sha256=hash(payload);
 return project.transaction(async tx=>{
  const old=await tx.get(key);
  if(old!=null){
   let before;
   try{if(typeof old.payload!=='string'||old.payload.length>4096||hash(old.payload)!==old.sha256)throw Error();before=JSON.parse(old.payload);}catch{return {status:'integrity-hold'};}
   if(!dimensions.slice(0,-1).every(k=>before?.[k]===body[k])||!day(before.tradingDay)||!instant(before.observedAt)||
      !instant(before.receivedAt)||!instant(before.storedAt)||before.observedAt>before.receivedAt||before.receivedAt>before.storedAt)return {status:'integrity-hold'};
   if(old.sha256===sha256)return {status:'unchanged'};
   if(before.tradingDay>body.tradingDay||before.observedAt>body.observedAt)return {status:'older-observation'};
   // Without a verified revision field an equal observation with different
   // bytes is ambiguous, not permission to replace a good record.
   if(before.observedAt===body.observedAt)return {status:'revision-hold'};
  }
  if(!await allowed(body))return {status:signal?.aborted?'cancelled':'rights-hold'};
  await tx.put(key,{payload,sha256},Object.freeze({scheduleObservedAt:t.scheduleObservedAt,validUntil:t.validUntil}));
  return {status:'published',key,sha256};
 });
}
module.exports=Object.freeze({handoffIndexSnapshot,indexGrantMatches});
