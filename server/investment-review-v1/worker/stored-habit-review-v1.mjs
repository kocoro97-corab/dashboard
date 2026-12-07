// Reuse original V6 episode assembler and report publisher. Host-only, opt-in.
import {equalEvidence as eq} from '../analysis/evidence-equality.mjs';
import {projectHabitReview,breakdownFromReport} from '../analysis/personal-coach/habit-review-view-v1.mjs';
const ck=x=>{if(!x)throw Error('HABIT_UNAVAILABLE')};
export function createStoredHabitReview({enabled=false,episodesFromAnalysis,createCoachPublisher,resolveScope,authorize,readRevision,attestHabitEvidence,now=Date.now}={}){
 ck(enabled===true&&[episodesFromAnalysis,createCoachPublisher,resolveScope,authorize,readRevision,attestHabitEvidence,now].every(f=>typeof f==='function'));
 return async (session,{scope,pin,history,analysis,facts,asOf,validUntil,signal}={})=>{try{
  const s=structuredClone(scope),p=structuredClone(pin),f=structuredClone(facts),h=structuredClone(history),a=structuredClone(analysis);
  const current=async()=>!signal?.aborted&&now()<validUntil&&now()<p.validUntil&&now()<(s.expiresAt??Infinity)&&eq(await resolveScope(session),s)&&await authorize(s.owner,s.account,session)===true&&eq(await readRevision(s.owner,s.account,{signal}),p)&&eq(await resolveScope(session),s)&&!signal?.aborted&&now()<validUntil&&now()<p.validUntil&&now()<(s.expiresAt??Infinity);
  ck(await current()&&f?.source==='actual'&&eq(f.binding,{owner:s.owner,account:s.account})&&f.revision===p.revision&&Number.isSafeInteger(f.validUntil)&&f.validUntil>now()&&f.validUntil<=validUntil&&h.status==='available'&&h.openingFlat===true&&a.status==='calculated'&&a.basis==='FIFO_ANALYTICAL_NOT_BROKER'&&h.start===a.start&&h.end===a.end&&h.end<=asOf);
  const assembled=episodesFromAnalysis(h,a,true);ck(!assembled.partial&&Array.isArray(f.metadata)&&f.metadata.length===assembled.episodes.length);
  const metadata=new Map(f.metadata.map(m=>[m.id,m]));ck(metadata.size===assembled.episodes.length);
  const rows=assembled.episodes.map(e=>{const m=metadata.get(e.id);ck(m);const {indices,...core}=e;return {...core,revision:p.revision,decision:m.decision,review:m.review,comparison:m.comparison};});
  const input={schemaVersion:1,source:'actual',asOf,expiresAt:Math.min(f.validUntil,validUntil,p.validUntil,s.expiresAt??Infinity),coverage:{complete:true,from:h.start,to:h.end-1,tradeRevision:p.revision,manifestCount:rows.length},holdingCoverage:{complete:false,asOf},episodes:rows,holdings:[],models:f.models,comparisonCoverage:f.comparisonCoverage};
  // Attestation must independently verify exact ledger revision, historical metadata and pre-registered model roster.
  const proof=await attestHabitEvidence(s.owner,s.account,structuredClone({history:h,analysis:a,facts:f,input}),{revision:p.revision,signal});ck(proof===true&&await current());
  const publish=createCoachPublisher({authenticate:async()=>await current()?s.owner:null,authorize:async o=>o===s.owner&&await current(),readSummary:async()=>structuredClone(input),attest:async o=>o===s.owner&&await current(),now});
  const r=await publish(session);ck(r?.status==='ready'&&r.source==='actual'&&await current());
  return projectHabitReview({source:'actual',revision:p.revision,asOf:r.asOf,expiresAt:r.expiresAt,habits:r.report.habits,comparisons:r.report.comparisons,breakdown:breakdownFromReport(r.report.periods,r.asOf)},now(),p.revision);
 }catch{return null;}};
}
