// Node host candidate. Original V6 buildPlans and shared allocation are injected by the trusted host.
// No browser invocation, order, provider, scheduler or storage provisioning.
import {createStoredMarketPlanInputs} from './stored-market-plan-inputs-v1.mjs';
import {projectHoldingReview} from '../analysis/personal-coach/holding-review-view-v1.mjs';
import {projectHabitReview} from '../analysis/personal-coach/habit-review-view-v1.mjs';
import {createReviewBundleProducer} from './review-bundle-producer-v1.mjs';
import {equalEvidence as eq} from '../analysis/evidence-equality.mjs';
import {validScope,validPin} from '../http/review-web-primitives.mjs';
const ck=x=>{if(!x)throw Error('PUBLICATION_UNAVAILABLE')};
const bad=()=>({status:'unavailable',bundle:null});
const time=x=>Number.isSafeInteger(x)&&x>0;
export function createStoredReviewPublication({enabled=false,buildPlans,buildHoldingReview,prepareSharedRisk,allocateSharedRisk,attestPublication,commitIfCurrent,...options}={}){
 const {resolveScope,authorize,readRevision,readStoredInputs,composition,loadPublicScopes,readMarketRevision,now=Date.now}=options;
 ck(enabled===true&&[buildPlans,prepareSharedRisk,allocateSharedRisk,attestPublication,commitIfCurrent,resolveScope,authorize,readRevision,readStoredInputs,composition?.read,loadPublicScopes,readMarketRevision,now].every(f=>typeof f==='function'));
 return async function publish(session,{signal}={}){try{
  const start=now(),s=structuredClone(await resolveScope(session));ck(time(start)&&validScope(s)&&typeof s.owner==='string'&&s.owner&&typeof s.account==='string'&&s.account&&typeof s.generation==='string'&&s.generation);
  const allowed=async()=>!signal?.aborted&&(!Object.hasOwn(s,'expiresAt')||now()<s.expiresAt)&&eq(await resolveScope(session),s)&&await authorize(s.owner,s.account,session)===true&&!signal?.aborted&&(!Object.hasOwn(s,'expiresAt')||now()<s.expiresAt);
  ck(await allowed());const pin=structuredClone(await readRevision(s.owner,s.account,{signal}));ck(validPin(pin)&&/^[a-f0-9]{64}$/.test(pin.revision)&&time(pin.validUntil)&&pin.validUntil>start);
  const current=async()=>await allowed()&&eq(await readRevision(s.owner,s.account,{signal}),pin)&&await allowed()&&now()>=start&&now()<pin.validUntil;
  let input,scopes;const contexts=[];
  const cachedScopes=async(args,opts)=>{ck(await current());if(!scopes)scopes=structuredClone(await loadPublicScopes(args,opts));return structuredClone(scopes)};
  const cachedComposition={read:async(q,opts)=>{ck(await current());let c=contexts.find(x=>eq(x.scope,q));if(!c){const before=structuredClone(await readMarketRevision(q,opts));const market=structuredClone(await composition.read(q,opts));ck(before&&market?.revision===before.revision&&time(before.validUntil)&&before.validUntil>now());c={scope:structuredClone(q),pin:before,market};contexts.push(c);}return structuredClone(c.market)}};
  const marketsCurrent=async()=>{for(const c of contexts){const p=await readMarketRevision(structuredClone(c.scope),{signal});if(!eq(p,c.pin)||now()>=p.validUntil||now()>=c.market.expiresAt)return false;}return true;};
  const select=createStoredMarketPlanInputs({...options,enabled:true,readStoredInputs:async(sess,opts)=>{ck(input===undefined&&await current());input=structuredClone(await readStoredInputs(sess,opts));return structuredClone(input)},composition:cachedComposition,loadPublicScopes:cachedScopes,now});
  const selected=await select(session,{signal});ck(['ready','performance-only'].includes(selected.status)&&await current());
  const habitReview=projectHabitReview(input.habitReview,now(),pin.revision);
  // Private inputs already verified complete holdings against the FIFO ledger, with
  // an independent attestHoldings callback. Never infer holdings from new candidates.
  // The optional host callback must be the original read-only V1 holding rules.
  let holdingReview=null;
  const hf=input.planning?.facts;
  if(typeof buildHoldingReview==='function'&&hf&&await current()){
   try{const review=buildHoldingReview({holdings:structuredClone(hf.holdings),coverage:structuredClone(hf.holdingCoverage),asOf:hf.asOf,validUntil:Math.min(hf.expiresAt,pin.validUntil,s.expiresAt??Infinity),now});
   if(review)holdingReview=projectHoldingReview({...review,source:'actual',revision:pin.revision},now(),pin.revision);}catch{holdingReview=null;}
   ck(await current());
  }
  const planning=selected.planning;let plans=[],allocationBasis=null;
  if(planning){ck(eq(planning.binding,s)&&planning.revision===pin.revision&&time(planning.validUntil)&&planning.validUntil>now()&&await marketsCurrent());
   const raw=input.planning;ck(raw&&eq(raw.analysis,input.performanceSnapshot.actual.analysis));
   const shared=planning.budget?prepareSharedRisk(planning.plans,planning.budget,{revision:pin.revision,asOf:planning.asOf,now:now()}):null;
   const source=shared?shared.prepared:planning.plans.map(p=>({...p,risk:undefined}));
   const authorized=async(o,a)=>o===s.owner&&a===s.account&&await current()&&await marketsCurrent();
   const actual=input.performanceSnapshot.actual;
   // Independent source verification was already required by select; only these exact
   // original evidence and derived budget rows may reach the original sizing function.
   const attest=async(o,a,x)=>await authorized(o,a)&&(eq(x,actual)||!!shared&&source.some(p=>p.risk&&eq(x,p.risk)));
   // Reuse the validated, scoped declarations from the existing performance view.
   // No user preference is inferred from past trades or from a browser-supplied score.
   const preferences=selected.performance.preferences?.map(({currency,horizon,strategy,marketRegime})=>({currency,horizon,strategy,marketRegime}));
   plans=await buildPlans({owner:s.owner,account:s.account,analysis:raw.analysis,plans:source,evidence:actual,preferences:preferences?.length?preferences:undefined,holdings:raw.facts.holdings,heldPositions:raw.analysis.open,authorize:authorized,attest,now,asOf:planning.asOf,expiresAt:planning.validUntil});
   const allocated=shared&&now()<shared.validUntil?allocateSharedRisk(plans,shared):null;
   if(allocated){plans=allocated;allocationBasis='shared-conditional';}
   else plans=plans.map(p=>({...p,quantity:null,plannedCostMinor:null,modeledLossMinor:null}));
  }
  const expiresAt=Math.min(pin.validUntil,selected.performance.expiresAt,planning?.validUntil??Infinity,s.expiresAt??Infinity,...plans.map(p=>p.validUntil),allocationBasis?planning.budget.validUntil:Infinity);
  ck(time(expiresAt)&&now()<expiresAt&&await current()&&await marketsCurrent());
  const coach={source:'actual',status:'ready',expiresAt,report:{plans,allocationBasis}};
  const prepare=createReviewBundleProducer({enabled:true,resolveScope,authorize,readRevision,loadPublicScopes:cachedScopes,composition:cachedComposition,readCoach:async()=>structuredClone(coach),readPerformance:async()=>structuredClone(selected.performance),attestInputs:async(o,a,x)=>o===s.owner&&a===s.account&&eq(x.coach,coach)&&eq(x.performance,selected.performance)&&await current()&&await marketsCurrent()&&await attestPublication(o,a,structuredClone({inputs:x,planning,habitReview,holdingReview,marketPins:contexts.map(c=>({scope:c.scope,pin:c.pin}))}),{signal})===true,now});
  const result=await prepare(session,{signal});ck(result.status==='ready'&&eq(result.bundle.binding,{owner:s.owner,account:s.account,generation:s.generation})&&result.bundle.revision===pin.revision&&await current()&&await marketsCurrent()&&now()<result.bundle.validUntil);
  if(holdingReview&&holdingReview.expiresAt>now())result.bundle.holdingReview=holdingReview;
  if(habitReview&&habitReview.expiresAt>now())result.bundle.habitReview=habitReview;
  // The existing authorized transactional host MUST compare account/session + all
  // market pins and expiry atomically with the write, not rely on preflight checks.
  // The host may return 'unchanged' for an already committed identical bundle.
  const outcome=await commitIfCurrent({binding:structuredClone(result.bundle.binding),pin:structuredClone(pin),marketPins:contexts.map(c=>({scope:structuredClone(c.scope),pin:structuredClone(c.pin)})),bundle:structuredClone(result.bundle)},{signal});
  ck(['stored','unchanged'].includes(outcome)&&await current()&&await marketsCurrent()&&now()<result.bundle.validUntil);
  return {status:outcome,bundle:result.bundle};
 }catch{return bad()}};
}
