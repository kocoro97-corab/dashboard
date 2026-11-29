'use strict';
// Atomic job metadata + published immutable-artifact pointer. Inject private
// transactional storage; no new binding, data migration, or production config.
const keyOk=k=>typeof k==='string'&&/^(KR|US):\d{4}-\d\d-\d\d:(REGULAR_CLOSE|AFTER_CHECKPOINT|AFTER_CLOSE)$/.test(k);
const refOk=r=>typeof r==='string'&&/^[a-f0-9]{64}$/.test(r);
function ledger(storage,{now=Date.now,leaseMs=120000,retryMs=300000,maxAttempts=3}={}){
 if(!storage||typeof storage.transaction!=='function'||typeof now!=='function'||!Number.isSafeInteger(leaseMs)||leaseMs<1||!Number.isSafeInteger(retryMs)||retryMs<1||!Number.isInteger(maxAttempts)||maxAttempts<1||maxAttempts>10)throw Error('LEDGER_CONFIG_INVALID');
 const key=j=>{if(!keyOk(j?.key)||j.key!==`${j.market}:${j.day}:${j.phase}`||!Number.isSafeInteger(j.target)||!Number.isSafeInteger(j.eligibleAt)||j.eligibleAt<j.target||j.historyLane!==(j.phase==='REGULAR_CLOSE'?'regular-only':'read-only'))throw Error('JOB_INVALID');return 'market-close-v1:'+j.key;};
 const same=(r,j)=>r.target===j.target&&r.phase===j.phase;
 return Object.freeze({
  claim:j=>storage.transaction(async tx=>{
   const k=key(j),t=now(),r=await tx.get(k);
   if(t<j.eligibleAt)return {status:'not-due'};
   if(r&&!same(r,j))return {status:'schedule-conflict'};
   if(r?.status==='complete')return {status:'complete'};
   if(r?.status==='running'&&r.leaseUntil>t)return {status:'busy'};
   if(r?.nextAt>t)return {status:'retry-later'};
   const attempt=(r?.attempt??0)+1;
   if(attempt>maxAttempts)return {status:'exhausted'};
   const fence=(r?.fence??0)+1;
   await tx.put(k,{status:'running',target:j.target,phase:j.phase,attempt,fence,leaseUntil:t+leaseMs});
   return {status:'claimed',fence,attempt};
  }),
  finish:(j,fence,artifact)=>storage.transaction(async tx=>{
   const k=key(j),r=await tx.get(k),t=now();
   if(!r||!same(r,j)||r.status!=='running'||r.fence!==fence||r.leaseUntil<=t)return false;
   // Artifact is staged immutably and independently authenticated by the runner.
   if(!artifact||!refOk(artifact.ref)||artifact.cutoff!==j.target||artifact.key!==j.key||artifact.historyLane!==j.historyLane)return false;
   await tx.put(k,{...r,status:'complete',artifact:{ref:artifact.ref,cutoff:artifact.cutoff,historyLane:artifact.historyLane},completedAt:t});return true;
  }),
  fail:(j,fence)=>storage.transaction(async tx=>{
   const k=key(j),r=await tx.get(k),t=now();
   if(!r||!same(r,j)||r.status!=='running'||r.fence!==fence||r.leaseUntil<=t)return false;
   await tx.put(k,{...r,status:'failed',nextAt:t+retryMs});return true;
  })
 });
}
module.exports=Object.freeze({ledger});
