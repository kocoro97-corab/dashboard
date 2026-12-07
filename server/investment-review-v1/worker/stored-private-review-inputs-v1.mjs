// Private host adapter. Reads existing normalized V6 ledger and attested stored metadata once.
// No new storage, collection, account API, strategy formula, publication or public route.
import {equalEvidence as eq} from '../analysis/evidence-equality.mjs';
const time=x=>Number.isSafeInteger(x)&&x>0;
const id=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const requireThat=x=>{if(!x)throw Error('PRIVATE_INPUT_UNAVAILABLE');};
const unavailable=()=>({status:'unavailable',performanceSnapshot:null,planning:null});
const identity=x=>x&&typeof x.listingId==='string'&&/^(KR|US):[A-Z0-9._-]{1,24}:[A-Z0-9.-]{1,24}$/.test(x.listingId)&&x.currency===(x.listingId.startsWith('KR:')?'KRW':'USD')&&Number.isSafeInteger(x.quantity)&&x.quantity>0;
const key=x=>JSON.stringify([x.listingId,x.currency]);
// Optional declared preferences are not actual performance evidence. Accept only
// exact, independently attested scoped declarations from the existing saved facts.
function validPreferences(rows){
 return Array.isArray(rows)&&rows.length<=30&&rows.every(p=>p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length===4&&['KRW','USD'].includes(p.currency)&&['DAY','SWING','LONG'].includes(p.horizon)&&id(p.strategy)&&p.strategy!=='UNKNOWN'&&id(p.marketRegime)&&p.marketRegime!=='UNKNOWN')&&new Set(rows.map(p=>JSON.stringify([p.currency,p.horizon,p.strategy,p.marketRegime]))).size===rows.length;
}
function sameInventory(open,holdings){
 if(!Array.isArray(open)||!Array.isArray(holdings)||open.length!==holdings.length||open.length>10000||!open.every(identity)||!holdings.every(identity))return false;
 const m=new Map(open.map(x=>[key(x),x.quantity]));
 return m.size===open.length&&new Set(holdings.map(key)).size===holdings.length&&holdings.every(x=>m.get(key(x))===x.quantity);
}
export function createStoredPrivateReviewInputs({enabled=false,core,resolveScope,authorize,readRevision,readSavedFacts,attestPerformance,attestHoldings,attestBudget,attestPreferences,prepareHabitReview,holdingMaxAgeMs,now=Date.now}={}){
 if(enabled!==true||![core?.analyze,resolveScope,authorize,readRevision,readSavedFacts,attestPerformance,attestHoldings,attestBudget,now].every(f=>typeof f==='function')||!Number.isSafeInteger(holdingMaxAgeMs)||holdingMaxAgeMs<=0)throw Error('PRIVATE_INPUT_HOST_REQUIRED');
 return async function read(session,{signal}={}){try{
  const t=now(),s=structuredClone(await resolveScope(session));
  requireThat(time(t)&&s&&typeof s.owner==='string'&&s.owner.length>0&&s.owner.length<=256&&id(s.account)&&id(s.generation));
  const allowed=async()=>!signal?.aborted&&eq(await resolveScope(session),s)&&await authorize(s.owner,s.account,session)===true&&!signal?.aborted;
  requireThat(await allowed());const pin=structuredClone(await readRevision(s.owner,s.account,{signal}));
  requireThat(pin&&hex(pin.revision)&&time(pin.validUntil)&&pin.validUntil>t);
  const current=async()=>await allowed()&&eq(await readRevision(s.owner,s.account,{signal}),pin)&&await allowed();
  const ctx={revision:pin.revision,asOf:t,signal};
  const saved=structuredClone(await readSavedFacts(s.owner,s.account,ctx));
  requireThat(saved?.source==='actual'&&eq(saved.binding,{owner:s.owner,account:s.account})&&saved.revision===pin.revision&&time(saved.validUntil)&&saved.validUntil>t&&saved.validUntil<=pin.validUntil&&await current());
  // Read the existing normalized ledger and reuse its incremental FIFO cache.
  const {analysis,history}=await core.analyze(s.owner,s.account,...(typeof prepareHabitReview==='function'?[{includeHistory:true}]:[]));const a=structuredClone(analysis);
  requireThat(a?.status==='calculated'&&a.basis==='FIFO_ANALYTICAL_NOT_BROKER'&&Array.isArray(a.closed)&&Array.isArray(a.open)&&time(a.end)&&a.end<=t&&await current());
  const p=saved.performance;
  requireThat(p&&Array.isArray(p.labels)&&p.labels.length===a.closed.length&&time(p.observedAt)&&p.observedAt>=a.end&&p.observedAt<=t&&time(p.validUntil)&&p.validUntil>t&&p.validUntil>p.observedAt&&p.validUntil<=saved.validUntil&&id(p.proofRef));
  const actual={analysis:a,labels:p.labels,policy:p.policy,observedAt:p.observedAt,validUntil:p.validUntil,proofRef:p.proofRef};
  requireThat(await attestPerformance(s.owner,s.account,structuredClone(actual),ctx)===true&&await current());
  // Do not accept a separately supplied analysis, or fabricate labels for missing fills.
  const performanceSnapshot={source:'actual',revision:pin.revision,validUntil:p.validUntil,actual};
  if(typeof attestPreferences==='function'&&validPreferences(saved.preferences)){
   const preferenceEvidence={binding:{owner:s.owner,account:s.account},revision:pin.revision,validUntil:saved.validUntil,preferences:structuredClone(saved.preferences)};
   let verified=false;try{verified=await attestPreferences(s.owner,s.account,structuredClone(preferenceEvidence),ctx)===true;}catch{/* optional data; preserve actual */}
   requireThat(await current());
   if(verified&&now()<saved.validUntil)performanceSnapshot.preferences=preferenceEvidence.preferences;
  }
  // Only the exact same actual close-level cohort may reach the original comparison engine.
  if(saved.comparison&&eq(saved.comparison.actual,actual))performanceSnapshot.comparison=structuredClone(saved.comparison);
  let habitReview=null;
  if(typeof prepareHabitReview==='function'&&saved.habitEvidence!=null&&history){
   try{habitReview=await prepareHabitReview(session,{scope:structuredClone(s),pin:structuredClone(pin),history:structuredClone(history),analysis:structuredClone(a),facts:structuredClone(saved.habitEvidence),asOf:t,validUntil:Math.min(saved.validUntil,p.validUntil),signal});}catch{habitReview=null;}
   requireThat(await current());
  }
  // Holdings may lag the ledger. Preserve attested performance but never classify a new position from incomplete holdings.
  let planning=null;
  const h=saved.inventory;
  if(h?.coverage?.complete===true&&time(h.coverage.asOf)&&h.coverage.asOf>=a.end&&h.coverage.asOf<=t&&time(h.validUntil)&&h.validUntil>t&&h.validUntil<=saved.validUntil&&t-h.coverage.asOf<holdingMaxAgeMs&&sameInventory(a.open,h.holdings)){
   const evidence={revision:pin.revision,asOf:t,analysis:a,holdings:h.holdings,coverage:h.coverage};
   if(await attestHoldings(s.owner,s.account,structuredClone(evidence),ctx)===true&&await current()){
    const expiresAt=Math.min(h.validUntil,h.coverage.asOf+holdingMaxAgeMs,saved.validUntil,p.validUntil);
    if(time(expiresAt)&&expiresAt>now()){
     const facts={revision:pin.revision,asOf:t,expiresAt,holdings:h.holdings,holdingCoverage:h.coverage};
     let budget=null;const b=saved.riskBudget;
     // The existing prepareSharedRisk/allocateSharedRisk still must validate the full candidate coverage and allocate limits.
     if(b?.revision===pin.revision&&time(b.observedAt)&&b.observedAt<=t&&time(b.validUntil)&&b.validUntil>now()&&b.validUntil<=saved.validUntil&&id(b.policyId)&&id(b.proofRef)&&await attestBudget(s.owner,s.account,structuredClone(b),ctx)===true&&await current())budget=structuredClone(b);
     planning={analysis:a,facts,budget};
    }
   }
  }
  const done=now();requireThat(await current()&&time(done)&&done>=t&&done<performanceSnapshot.validUntil&&now()<performanceSnapshot.validUntil);
  if(planning&&now()>=planning.facts.expiresAt)planning=null;
  if(planning?.budget&&now()>=planning.budget.validUntil)planning.budget=null;
  // Host-only; no identity/facts in any browser DTO. Caller must recheck pin at publication.
  return structuredClone({status:'ready',performanceSnapshot,planning,...(habitReview?{habitReview}:{})});
 }catch{return unavailable();}};
}
