// Host-only, disabled by default. Never mount this directly on a public endpoint.
import {createTradeLedger} from './trade-ledger.mjs';
import {evaluateFifo} from './fifo-performance.mjs';
import {createIncrementalFifoCache} from './incremental-fifo-cache.mjs';
export {prepareSharedRisk,allocateSharedRisk} from './shared-risk-budget.mjs';
// The caller must supply the existing private transactional capability. No new
// store, network client, order route, D1 migration or fallback is created here.
export function createPrivateV6Core({enabled=false,ledgerStorage,derivedStorage,authorize,authorizeAnalysis,attestWindow,attestCorrection,readRevision,now=Date.now}={}){
 if(enabled!==true)throw Error('V6_DISABLED');
 if(typeof ledgerStorage?.transaction!=='function'||typeof derivedStorage?.transaction!=='function'||ledgerStorage===derivedStorage||![authorize,authorizeAnalysis,attestWindow,readRevision,now].every(f=>typeof f==='function'))throw Error('V6_PRIVATE_HOST_REQUIRED');
 const ledger=createTradeLedger({storage:ledgerStorage,authorize,authorizeAnalysis,attestWindow,attestCorrection,now});
 const allowed=async(o,a)=>await authorize(o,a,'read')===true&&await authorizeAnalysis(o,a)===true;
 const cache=createIncrementalFifoCache({storage:derivedStorage,authorize:allowed});
 const unavailable=()=>({analysis:{status:'unavailable',reason:'PRIVATE_READ_DENIED'},computed:0,reused:0});
 // For a trusted host computation, not a browser response. Host revision must
 // advance for every authoritative ledger change, including conflicts. A derived
 // cache write is not publication; the existing coach publisher still verifies
 // the complete snapshot, account/session and other evidence versions.
 async function analyze(owner,account,{useCache=true,includeHistory=false}={}){
  try{
   if(!await allowed(owner,account))return unavailable();
   const revision=await readRevision(owner,account);
   if(typeof revision!=='string'||!/^([a-f0-9]{64})$/.test(revision)||!await allowed(owner,account))return unavailable();
   const history=await ledger.readForAnalysis(owner,account);
   if(!await allowed(owner,account))return unavailable();
   const result=useCache?await cache(owner,account,history):{analysis:evaluateFifo(history),computed:null,reused:0};
   if(!await allowed(owner,account)||await readRevision(owner,account)!==revision||!await allowed(owner,account))return unavailable();
   return includeHistory===true&&result.analysis?.status==='calculated'?{...result,history:structuredClone(history)}:result;
  }catch{return unavailable()}
 }
 return Object.freeze({ledger,analyze});
}
