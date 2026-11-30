'use strict';
// Host-only coordinator. Does not own credentials, endpoints, actual market calendar or UI transport.
const {createHash}=require('node:crypto');
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const same=(a,b)=>!!a&&!!b&&a.owner===b.owner&&a.account===b.account&&a.generation===b.generation;
const valid=s=>s&&['owner','account','generation'].every(k=>typeof s[k]==='string'&&s[k].length>0&&s[k].length<=256);
const unavailable=()=>({schemaVersion:1,status:'unavailable'});
function createCoachRefresh({ledger,loadWork,resolveScope,authorize,sync,publish,now=Date.now}={}){
 if(typeof ledger?.readForAnalysis!=='function'||![loadWork,resolveScope,authorize,sync,publish,now].every(f=>typeof f==='function'))throw Error('COACH_REFRESH_CONFIG');
 let current=null,active=null;
 const allowed=async(session,scope,signal)=>!signal?.aborted&&same(scope,await resolveScope(session))&&await authorize(scope.owner,scope.account,session)===true&&!signal?.aborted;
 function invalidate(){current=null;active?.abort();}
 async function tick({signal:parentSignal}={}){
  if(active)return {status:'busy'};
  if(parentSignal?.aborted)return {status:'unavailable'};
  const ctrl=new AbortController(),signal=ctrl.signal;active=ctrl;current=null;
  const relay=()=>ctrl.abort();parentSignal?.addEventListener('abort',relay,{once:true});
  try{
   const work=await loadWork({signal});if(signal.aborted)return {status:'unavailable'};if(work===null)return {status:'idle'};
   const {session,requiredEnd,syncDue}=work||{},scope=Object.freeze(structuredClone(work?.scope));
   if(session==null||!valid(scope)||!Number.isSafeInteger(requiredEnd)||requiredEnd<1||requiredEnd>now()||typeof syncDue!=='boolean'||!await allowed(session,scope,signal))return {status:'unavailable'};
   const isCurrent=()=>allowed(session,scope,signal);
   if(syncDue){const r=await sync({session,scope:structuredClone(scope),requiredEnd,signal});if(r?.status!=='ready'||!await isCurrent())return {status:'unavailable'};}
   const history=await ledger.readForAnalysis(scope.owner,scope.account);if(history.status!=='available'||history.end<requiredEnd||!await isCurrent())return {status:'unavailable'};
   const revision=digest(history);
   // Pass this pin directly to the private bridge, including in host wrappers.
   const snapshot=structuredClone(await publish(session,Object.freeze({scope,revision,isCurrent})));
   if(snapshot?.status!=='ready'||!Number.isSafeInteger(snapshot.expiresAt)||snapshot.expiresAt<=now()||!await isCurrent()||digest(await ledger.readForAnalysis(scope.owner,scope.account))!==revision||!await isCurrent()||snapshot.expiresAt<=now())return {status:'unavailable'};
   current={session,scope,revision,snapshot};return {status:'ready'};
  }catch{return {status:'unavailable'};}finally{parentSignal?.removeEventListener('abort',relay);active=null;}
 }
 async function read(session){const entry=current;if(!entry||session!==entry.session)return unavailable();try{if(entry.snapshot.expiresAt<=now()||!await allowed(session,entry.scope)||digest(await ledger.readForAnalysis(entry.scope.owner,entry.scope.account))!==entry.revision||!await allowed(session,entry.scope)||current!==entry||entry.snapshot.expiresAt<=now())return unavailable();return structuredClone(entry.snapshot);}catch{return unavailable();}}
 return Object.freeze({tick,read,invalidate});
}
module.exports=Object.freeze({createCoachRefresh});
