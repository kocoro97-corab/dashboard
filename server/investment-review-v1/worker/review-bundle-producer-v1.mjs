// Host-only preparation of a private review bundle. Not a browser route or a writer.
import {createRiskReviewView} from '../analysis/personal-coach/risk-review-view-v1.mjs';
import {equalEvidence as eq} from '../analysis/evidence-equality.mjs';
const validTime=x=>Number.isSafeInteger(x)&&x>0;
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
const ck=x=>{if(!x)throw Error('REVIEW_PREPARATION_UNAVAILABLE')};
const failed=()=>({status:'unavailable',bundle:null});
function admitted(p,markets){
 const m=markets.find(m=>m.market===p.listingId?.split(':')[0]);
 if(!m)return false;
 if(p.scope==='holding'&&!['entry-review','add-review'].includes(p.action))return true;
 const mode=p.horizon==='DAY'?'day':p.horizon==='SWING'?'swing':null;
 const item=m.items.find(i=>i.listingId===p.listingId);
 const v=item?.strategies?.[mode];
 return !!mode&&m.marketContext.regime.status==='descriptive'&&m.marketContext.regime.execution[mode]==='context-only'&&['reference-low','elevated'].includes(m.marketContext.regime.risk?.level)&&m.marketContext.eventRisk?.incomplete===false&&m.marketContext.eventRisk?.hasConfirmedCritical===false&&item?.classification!=='issue-only'&&v?.status==='saved-reference'&&v.view?.status==='observed'&&v.view?.action==='review-only'&&Array.isArray(v.view.blocking)&&v.view.blocking.length===0;
}
export function createReviewBundleProducer({enabled=false,resolveScope,authorize,readRevision,loadPublicScopes,composition,readCoach,readPerformance,attestInputs,now=Date.now}={}){
 if(enabled!==true||![resolveScope,authorize,readRevision,loadPublicScopes,composition?.read,readCoach,readPerformance,attestInputs,now].every(f=>typeof f==='function'))throw Error('REVIEW_PRODUCER_DISABLED');
 return async function prepare(session,{signal}={}){try{
 const t=now(),s=structuredClone(await resolveScope(session));ck(validTime(t)&&s&&typeof s.owner==='string'&&s.owner.length>0&&s.owner.length<=256&&id(s.account)&&id(s.generation));
 const allowed=async()=>!signal?.aborted&&eq(await resolveScope(session),s)&&await authorize(s.owner,s.account,session)===true&&!signal?.aborted;
 ck(await allowed());const pin=structuredClone(await readRevision(s.owner,s.account,{signal}));ck(pin&&hex(pin.revision)&&validTime(pin.validUntil)&&pin.validUntil>t);
 const current=async()=>await allowed()&&eq(await readRevision(s.owner,s.account,{signal}),pin)&&await allowed();
 const scopes=structuredClone(await loadPublicScopes({asOf:t,signal}));ck(Array.isArray(scopes)&&scopes.length>=1&&scopes.length<=2&&scopes.every(x=>['KR','US'].includes(x?.market))&&new Set(scopes.map(x=>x.market)).size===scopes.length);
 const markets=[];for(const q of scopes){ck(await allowed());const m=structuredClone(await composition.read(q,{signal}));ck(m?.status==='historical-reference'&&m.canonical===false&&m.action==='review-only'&&m.market===q.market&&m.day===q.day&&m.cutoff===q.cutoff&&m.period===q.period&&validTime(m.expiresAt)&&m.expiresAt>now()&&Array.isArray(m.items));markets.push(m);}
 ck(await current());const coach=structuredClone(await readCoach(s.owner,s.account,{revision:pin.revision,asOf:t,signal}));ck(coach?.source==='actual'&&coach.status==='ready'&&validTime(coach.expiresAt)&&coach.expiresAt>now()&&Array.isArray(coach.report?.plans)&&coach.report.plans.length<=100);
 ck(await allowed());let performance=structuredClone(await readPerformance(s.owner,s.account,{revision:pin.revision,asOf:t,signal}));if(performance?.status!=='ready')performance=null;
 const inputs={revision:pin.revision,scopes,markets,coach,performance};
 ck(await current()&&await attestInputs(s.owner,s.account,structuredClone(inputs),{signal})===true&&await current());
 // Preserve existing V6 allocation; remove unsupported plans, never redistribute their budgets.
 const filtered={...coach,report:{...coach.report,plans:coach.report.plans.filter(p=>admitted(p,markets))}};
 const validUntil=Math.min(pin.validUntil,coach.expiresAt,performance?.expiresAt??Infinity,...markets.map(m=>m.expiresAt));ck(validTime(validUntil)&&validUntil>now());
 const riskInput={revision:pin.revision,validUntil,coach:filtered,performance};
 const readRisk=createRiskReviewView({resolveScope,authorize,readRevision,readBundle:async(o,a)=>{ck(o===s.owner&&a===s.account&&await allowed());return structuredClone(riskInput)},attestBundle:async(o,a,b)=>o===s.owner&&a===s.account&&eq(b,riskInput)&&await current(),now});
 const risk=await readRisk(session,{signal});ck(risk.status==='ready'&&await current()&&now()>=t&&now()<Math.min(validUntil,risk.expiresAt));
 // No persistence here. Host must commit under an independently checked current revision.
 return {status:'ready',bundle:{source:'actual',binding:{owner:s.owner,account:s.account,generation:s.generation},revision:pin.revision,validUntil:Math.min(validUntil,risk.expiresAt),markets,performance,risk}};
 }catch{return failed()}};
}
