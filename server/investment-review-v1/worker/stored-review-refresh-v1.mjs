// Trusted Node collection host adapter. Use the existing personalCoach lane;
// no autonomous timer, provider access, new storage, or browser entrypoint.
import {equalFlatRecord as eq,validScope} from '../http/review-web-primitives.mjs';
const fail=()=>({status:'unavailable'});
const time=x=>Number.isSafeInteger(x)&&x>0;
export function createStoredReviewRefresh({enabled=false,createCoachRefresh,ledger,loadWork,resolveScope,authorize,sync,readPublicationState,readSnapshot,publish,now=Date.now}={}){
 if(enabled!==true||typeof ledger?.readForAnalysis!=='function'||![createCoachRefresh,loadWork,resolveScope,authorize,sync,readPublicationState,readSnapshot,publish,now].every(f=>typeof f==='function'))throw Error('STORED_REVIEW_REFRESH_CONFIG');
 let active=null;
 const live=s=>validScope(s)&&['owner','account','generation'].every(k=>typeof s[k]==='string'&&s[k].length>0&&s[k].length<=256)&&time(now())&&(!Object.hasOwn(s,'expiresAt')||now()<s.expiresAt);
 async function allowed(session,s,signal){return !signal?.aborted&&live(s)&&eq(await resolveScope(session),s)&&await authorize(s.owner,s.account,session)===true&&!signal?.aborted&&live(s)&&eq(await resolveScope(session),s)&&!signal?.aborted&&live(s);}
 // The host must distinguish confirmed missing/stale from unavailable, and
 // attest the entire input revision (account, market scopes, policies, expiry).
 async function state(session,s,signal){if(!await allowed(session,s,signal))return 'unavailable';const r=await readPublicationState(session,{scope:structuredClone(s),signal});return ['current','missing','stale'].includes(r?.status)&&await allowed(session,s,signal)?r.status:'unavailable';}
 async function verified(session,s,signal){if(!await allowed(session,s,signal))return fail();const r=await readSnapshot(session,{signal});// Historical-only reference may remain visible, but is never proof of current production.
  if(r?.source!=='actual'||r.mode!==undefined||!time(r.expiresAt)||now()>=r.expiresAt||!await allowed(session,s,signal)||now()>=r.expiresAt)return fail();return {status:'ready',expiresAt:Math.min(r.expiresAt,s.expiresAt??Infinity)};}
 const runtime=createCoachRefresh({ledger,now,resolveScope,authorize,
  loadWork:async({signal}={})=>{const w=await loadWork({signal});if(w===null)return null;if(!w||!active)throw Error('WORK_UNAVAILABLE');const scope=structuredClone(w.scope),session=w.session,requiredEnd=w.requiredEnd,syncDue=w.syncDue;if(!await allowed(session,scope,signal))throw Error('WORK_UNAVAILABLE');active.scope=scope;active.session=session;return {session,scope:structuredClone(scope),requiredEnd,syncDue};},
  sync:async w=>{if(!await allowed(w.session,w.scope,w.signal))return fail();return sync(w);},
  publish:async session=>{const signal=active?.signal;try{const s=active?.scope;if(!active||session!==active.session||!await allowed(session,s,signal))return fail();const status=await state(session,s,signal);
   if(status==='current')return verified(session,s,signal);
   if(!['missing','stale'].includes(status))return fail();
   // The existing durable personalCoach lane must be the sole production path.
   // The publisher still atomically compares all pins with commitIfCurrent.
   if(!await allowed(session,s,signal))return fail();const r=await publish(session,{signal});
   if(!['stored','unchanged'].includes(r?.status)||!await allowed(session,s,signal)||await state(session,s,signal)!=='current')return fail();
   return verified(session,s,signal);
  }catch{return fail();}}
 });
 // Do not expose runtime.read(): its ledger-only validation is insufficient
 // for a result whose market/policy inputs may have changed independently.
 return Object.freeze({tick:async({signal}={})=>{if(active)return {status:'busy'};if(signal?.aborted)return fail();const ctrl=new AbortController(),abort=()=>ctrl.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();const job={signal:ctrl.signal};active=job;try{return await runtime.tick({signal:job.signal});}finally{signal?.removeEventListener('abort',abort);active=null;}}});
}
