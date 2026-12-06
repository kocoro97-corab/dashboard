// Host-only connection to the existing V6 plan generator and composition guard.
// No order, write, collection, sizing formula or browser endpoint.
import {createComposedMarketPlans} from '../analysis/personal-coach/composed-market-plans-v1.mjs';
import {createPerformanceEvidenceView} from '../analysis/personal-coach/performance-evidence-view-v1.mjs';
import {prepareSharedRisk} from '../v6/shared-risk-budget.mjs';
import {equalEvidence as eq} from '../analysis/evidence-equality.mjs';
const time=x=>Number.isSafeInteger(x)&&x>0;
const id=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const fail=()=>({status:'unavailable',performance:null,planning:null});
const ck=x=>{if(!x)throw Error('PLAN_INPUT_UNAVAILABLE')};
export function createStoredMarketPlanInputs({enabled=false,readStoredInputs,resolveScope,authorize,readRevision,generate,composition,loadPublicScopes,readMarketRevision,attestInventory,attestPlanBinding,buildPersonalEvidence,compareStrategy,attestActual,attestComparison,holdingMaxAgeMs,enableHoldingAddReview=false,now=Date.now}={}){
 if(enabled!==true||![readStoredInputs,resolveScope,authorize,readRevision,generate,composition?.read,loadPublicScopes,readMarketRevision,attestInventory,attestPlanBinding,buildPersonalEvidence,compareStrategy,attestActual,attestComparison,now].every(f=>typeof f==='function')||!time(holdingMaxAgeMs))throw Error('PLAN_INPUT_HOST_REQUIRED');
 return async function prepare(session,{signal}={}){try{
  const start=now(),s=structuredClone(await resolveScope(session));ck(time(start)&&s&&typeof s.owner==='string'&&s.owner.length>0&&s.owner.length<=256&&id(s.account)&&id(s.generation));
  const allowed=async()=>!signal?.aborted&&eq(await resolveScope(session),s)&&await authorize(s.owner,s.account,session)===true&&!signal?.aborted;
  ck(await allowed());const pin=structuredClone(await readRevision(s.owner,s.account,{signal}));ck(pin&&hex(pin.revision)&&time(pin.validUntil)&&pin.validUntil>start);
  const current=async()=>await allowed()&&eq(await readRevision(s.owner,s.account,{signal}),pin)&&await allowed()&&now()>=start&&now()<pin.validUntil;
  const input=structuredClone(await readStoredInputs(session,{signal}));ck(input?.status==='ready'&&input.performanceSnapshot?.revision===pin.revision&&await current());
  const own=(o,a)=>o===s.owner&&a===s.account;
  const auth=async(o,a)=>own(o,a)&&await current();
  const performanceReader=createPerformanceEvidenceView({resolveScope,authorize:auth,readRevision,readSnapshot:async(o,a)=>{ck(await auth(o,a));return structuredClone(input.performanceSnapshot)},buildPersonalEvidence,compareStrategy,attestActual,attestComparison,now});
  const performance=await performanceReader(session,{signal});ck(performance?.status==='ready'&&await current()&&performance.expiresAt>now());
  const performanceOnly=async()=>{ck(await current()&&performance.expiresAt>now());return {status:'performance-only',performance,planning:null}};
  const p=input.planning;if(!p)return await performanceOnly();
  ck(eq(p.analysis,input.performanceSnapshot.actual.analysis)&&p.facts?.revision===pin.revision&&time(p.facts.asOf)&&p.facts.asOf>=start&&p.facts.asOf<=now()&&time(p.facts.expiresAt)&&p.facts.expiresAt<=pin.validUntil);
  if(p.facts.expiresAt<=now())return await performanceOnly();
  const select=createComposedMarketPlans({generate,composition,loadPublicScopes,readMarketRevision,readAccountRevision:async(o,a)=>await auth(o,a)?pin.revision:null,authorize:auth,attestInventory,attestPlanBinding,enableHoldingAddReview,now,holdingMaxAgeMs});
  const result=await select({owner:s.owner,account:s.account,analysis:p.analysis,facts:p.facts,asOf:p.facts.asOf,revision:pin.revision},{signal});
  ck(await current()&&performance.expiresAt>now());
  if(result?.status!=='ready')return await performanceOnly();
  const validUntil=Math.min(pin.validUntil,performance.expiresAt,p.facts.expiresAt,...result.plans.map(x=>x.validUntil));
  if(validUntil<=now())return await performanceOnly();
  // Exact candidate coverage required. Do not trim costs or reallocate risk to fit filtered plans.
  // Existing publisher performs sizing and allocation later; this adapter supplies no quantity.
  const budget=p.budget&&prepareSharedRisk(result.plans,p.budget,{revision:pin.revision,asOf:p.facts.asOf,now:now()})?structuredClone(p.budget):null;
  ck(await current()&&now()<validUntil);
  return structuredClone({status:'ready',performance,planning:{binding:s,revision:pin.revision,asOf:p.facts.asOf,validUntil,batchRef:result.batchRef,plans:result.plans,budget:budget&&budget.validUntil>now()?budget:null}});
 }catch{return fail()}};
}
