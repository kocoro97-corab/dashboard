'use strict';
// Trusted offline composition over the existing shared-state CAS transaction.
// No schema change, network access, provider quota, or permission grant.
const {createHash,randomUUID}=require('node:crypto');
const PERIOD=300000, MAX_TARGETS=200, BATCH=32, MAX_BACKOFF=21600000;
const statuses=new Set(['complete','partial','failure','held']);
const keys=['schemaVersion','targetId','calendarVersion','status','lastAttemptAt','lastSuccessAt','lastStoredAt','nextEligibleAt','leaseUntil','consecutiveNoProgress','intervalMs','claimToken'];
const token=v=>typeof v==='string'&&/^[A-Za-z0-9._:=|-]{1,128}$/.test(v);
const uuid=v=>typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v);
const stamp=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER-MAX_BACKOFF;
const interval=v=>Number.isSafeInteger(v)&&v>=PERIOD&&v<=86400000;
const id=x=>x&&typeof x==='object'&&Object.keys(x).length===2&&token(x.targetId)&&token(x.calendarVersion);
const identity=x=>({targetId:x.targetId,calendarVersion:x.calendarVersion});
const key=x=>'unified-daily-cadence-v1:'+createHash('sha256').update(JSON.stringify([x.targetId])).digest('hex');
const publicState=x=>{if(!x)return null;const {schemaVersion,claimToken,intervalMs,...value}=x;return value;};
function valid(r,i){
 return r&&typeof r==='object'&&Object.keys(r).length===keys.length&&keys.every(k=>Object.hasOwn(r,k))&&
  r.schemaVersion===1&&r.targetId===i.targetId&&token(r.calendarVersion)&&
  (r.status==='running'||statuses.has(r.status))&&['lastAttemptAt','lastSuccessAt','lastStoredAt','nextEligibleAt','leaseUntil'].every(k=>stamp(r[k]))&&
  r.lastAttemptAt>0&&r.nextEligibleAt>=r.lastAttemptAt&&
  Number.isSafeInteger(r.consecutiveNoProgress)&&r.consecutiveNoProgress>=0&&r.consecutiveNoProgress<=32&&interval(r.intervalMs)&&
  (r.status==='running'?uuid(r.claimToken)&&r.leaseUntil>r.lastAttemptAt:r.claimToken===null&&r.leaseUntil===0);
}
function createDailyCadenceStore(storage,{now=Date.now,authorize,verifyStored=()=>false,leaseMs=240000}={}){
 if(typeof storage?.transaction!=='function'||![now,authorize,verifyStored].every(f=>typeof f==='function')||
  !Number.isSafeInteger(leaseMs)||leaseMs<1||leaseMs>=PERIOD)throw new TypeError('DAILY_CADENCE_CONFIG');
 const run=async(op,ids,signal,f)=>{
  if(signal?.aborted)return {status:'aborted'};
  const rollback=Symbol('cadence-rollback');
  const stop=status=>{throw {rollback,status};};
  try{return await storage.transaction(async tx=>{
   if(typeof tx?.getMany!=='function'||op!=='read'&&typeof tx?.put!=='function')stop('unavailable');
   const ro=Object.freeze({getMany:k=>tx.getMany(k),...(typeof tx.get==='function'?{get:k=>tx.get(k)}:{})});
   const clock=()=>{const t=now();if(!stamp(t)||t===0)stop('unavailable');return t;};
   const check=async()=>{
    if(signal?.aborted)stop('aborted');
    if(await authorize(ro,op,ids.map(identity),clock())!==true)stop('denied');
    if(signal?.aborted)stop('aborted');
    return clock();
   };
   await check();
   const rows=[];
   for(let i=0;i<ids.length;i+=BATCH){
    const pack=ids.slice(i,i+BATCH), got=await tx.getMany(pack.map(key));
    if(!Array.isArray(got)||got.length!==pack.length||pack.some((_,j)=>!Object.hasOwn(got,j)))stop('unavailable');
    got.forEach((r,j)=>{if(r!==undefined&&!valid(r,pack[j]))stop('corrupt');rows.push(r??null);});
   }
   const t=await check();
   if(rows.some(r=>r&&(r.lastAttemptAt>t||r.lastSuccessAt>t||r.lastStoredAt>t)))stop('unavailable');
   return f({tx,ro,rows,t,check,stop});
  });}catch(e){return {status:e?.rollback===rollback?e.status:'unavailable'};}
 };
 return Object.freeze({
  async read(ids,{signal}={}){
   if(!Array.isArray(ids)||ids.length>MAX_TARGETS||!Array.from(ids).every(id))throw new TypeError('DAILY_CADENCE_SCOPE');
   ids=ids.map(identity);
   if(new Set(ids.map(key)).size!==ids.length)throw new TypeError('DAILY_CADENCE_SCOPE');
   return run('read',ids,signal,({rows,t})=>({status:'ready',states:rows.map((row,i)=>{
    if(!row||row.calendarVersion===ids[i].calendarVersion)return publicState(row);
    // New verified calendar invalidates completion/backoff, not an active
    // lease. History stays in one bounded record per approved target.
    return {...publicState(row),calendarVersion:ids[i].calendarVersion,status:'pending',
      nextEligibleAt:0,leaseUntil:row.leaseUntil>t?row.leaseUntil:0,consecutiveNoProgress:0};
   })}));
  },
  async claim(i,{intervalMs,signal}={}){
   if(!id(i)||!interval(intervalMs))throw new TypeError('DAILY_CADENCE_CLAIM');
   i=identity(i);const claimToken=randomUUID();
   return run('claim',[i],signal,async({tx,rows:[old],t,check,stop})=>{
    if(old&&(old.leaseUntil>t||old.calendarVersion===i.calendarVersion&&old.nextEligibleAt>t))return {status:'held',state:publicState(old)};
    const next={schemaVersion:1,...i,status:'running',lastAttemptAt:t,lastSuccessAt:old?.lastSuccessAt??0,
     lastStoredAt:old?.lastStoredAt??0,nextEligibleAt:t+PERIOD,leaseUntil:t+leaseMs,
     consecutiveNoProgress:old?.calendarVersion===i.calendarVersion?old.consecutiveNoProgress:0,intervalMs,claimToken};
    await tx.put(key(i),next);if(await check()>=next.leaseUntil)stop('stale');
    return {status:'claimed',token:claimToken,leaseUntil:next.leaseUntil,state:publicState(next)};
   });
  },
  async finish(i,claimToken,{status,proof,recheckAt,signal}={}){
   if(!id(i)||!uuid(claimToken)||!statuses.has(status)||(recheckAt!==undefined&&!stamp(recheckAt)))throw new TypeError('DAILY_CADENCE_FINISH');
   i=identity(i);
   return run('finish',[i],signal,async({tx,ro,rows:[old],t,check,stop})=>{
    if(!old||old.calendarVersion!==i.calendarVersion||old.claimToken!==claimToken||old.leaseUntil<=t||old.status!=='running')return {status:'stale'};
    const evidence=proof!==undefined&&['complete','partial'].includes(status)&&
     await verifyStored(ro,identity(i),proof,t,publicState(old));
    const at=await check();
    const storedAt=evidence===true?at:
     stamp(evidence?.storedAt)&&evidence.storedAt>=old.lastAttemptAt&&evidence.storedAt<=at?evidence.storedAt:0;
    const verifiedStorage=storedAt>0;
    if(old.leaseUntil<=at)return {status:'stale'};
    const progressing=status==='complete'||status==='partial'&&verifiedStorage;
    const count=progressing?0:Math.min(32,old.consecutiveNoProgress+1);
    // Give unfinished targets a bounded opportunity in later Cron slots but
    // move denied/failing targets back progressively without claiming a save.
    const delay=status==='complete'?Math.min(old.intervalMs,recheckAt===undefined?Infinity:Math.max(PERIOD,recheckAt-at)):
     progressing?PERIOD:Math.min(MAX_BACKOFF,PERIOD*2**Math.min(6,count-1));
    const next={...old,status,leaseUntil:0,claimToken:null,nextEligibleAt:at+delay,consecutiveNoProgress:count,
     lastSuccessAt:status==='complete'&&verifiedStorage?at:old.lastSuccessAt,lastStoredAt:verifiedStorage?Math.max(storedAt,old.lastStoredAt):old.lastStoredAt};
    await tx.put(key(i),next);if(await check()>=old.leaseUntil)stop('stale');
    return {status:'finished',state:publicState(next)};
   });
  }
 });
}
module.exports=Object.freeze({createDailyCadenceStore});
