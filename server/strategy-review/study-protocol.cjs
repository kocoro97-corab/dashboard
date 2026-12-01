'use strict';
// Offline trusted-host study ledger. No provider access, no route or order.
// The host must supply independent point-in-time universe/configuration/rights
// attestations; a caller cannot make a study valid by setting booleans alone.
const {createHash}=require('node:crypto');
const {sealCohort,analyzeCohort,netReturn,comparisonDimensions}=require('./cohort-review.cjs');
const ok=(v,m)=>{if(!v)throw Error(m);};
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,96}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const stamp=x=>Number.isSafeInteger(x)&&x>=0&&x<=253402300799999;
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const clone=structuredClone;
const fields=['studyId','policyVersion','universePolicyDigest','trainStarts','trainEnds','trainLabelsThrough','validationStarts','validationEnds','validationLabelsThrough','testStarts','testEnds','testLabelsThrough','embargoMs','variants','baseline','trialBudget','minClosed','minDays','minSymbols','stressBps','decisionGridDigest'];
function validatePlan(p){
 ok(p&&Object.keys(p).length===fields.length&&fields.every(k=>Object.hasOwn(p,k)),'STUDY_SCHEMA');
 ok(token(p.studyId)&&token(p.policyVersion)&&sha(p.universePolicyDigest)&&sha(p.decisionGridDigest),'STUDY_ID');
 const times=fields.slice(3,12).map(k=>p[k]);ok(times.every(stamp),'STUDY_CLOCK');
 const [a,b,c,d,e,f,g,h,i]=times;
 ok(a<b&&b<=c&&c<d&&d<e&&e<=f&&f<g&&g<h&&h<=i,'STUDY_SPLIT');
 ok(Number.isSafeInteger(p.embargoMs)&&p.embargoMs>0&&d-c>=p.embargoMs&&g-f>=p.embargoMs,'STUDY_EMBARGO');
 ok(Array.isArray(p.variants)&&p.variants.length>=2&&p.variants.length<=100&&p.variants.every(v=>v&&Object.keys(v).length===2&&token(v.id)&&sha(v.configDigest))&&new Set(p.variants.map(v=>v.id)).size===p.variants.length&&new Set(p.variants.map(v=>v.configDigest)).size===p.variants.length&&p.variants.some(v=>v.id===p.baseline),'STUDY_VARIANTS');
 ok(Number.isSafeInteger(p.trialBudget)&&p.trialBudget>=p.variants.length&&p.trialBudget<=1000,'STUDY_BUDGET');
 ok([p.minClosed,p.minDays,p.minSymbols].every(n=>Number.isSafeInteger(n)&&n>=1&&n<=10000)&&Number.isFinite(p.stressBps)&&p.stressBps>0&&p.stressBps<=1000,'STUDY_SAMPLE');
 return clone(p);
}
function checkSelection(p,s){
 ok(s&&Object.keys(s).length===4&&['chosen','trainingEvidenceDigest','validationEvidenceDigest','trials'].every(k=>Object.hasOwn(s,k))&&token(s.chosen)&&s.chosen!==p.baseline&&p.variants.some(v=>v.id===s.chosen)&&sha(s.trainingEvidenceDigest)&&sha(s.validationEvidenceDigest)&&Array.isArray(s.trials)&&s.trials.length<=p.trialBudget,'STUDY_SELECTION');
 // A trial ledger contains ALL observed trials (including failed ones), not only the winner.
 const seen=new Set(),used=new Set();for(const t of s.trials){ok(t&&Object.keys(t).length===5&&['trialId','variant','configDigest','evidenceDigest','status'].every(k=>Object.hasOwn(t,k))&&token(t.trialId)&&!seen.has(t.trialId)&&p.variants.some(v=>v.id===t.variant&&v.configDigest===t.configDigest)&&sha(t.evidenceDigest)&&['completed','failed'].includes(t.status),'STUDY_TRIAL');seen.add(t.trialId);used.add(t.variant);}
 ok(used.size===p.variants.length&&[s.chosen,p.baseline].every(v=>s.trials.some(t=>t.variant===v&&t.status==='completed')),'STUDY_TRIAL_COVERAGE');
 return clone(s);
}
const group=(market,mode,at)=>JSON.stringify([market,mode,at]);
const opp=(market,mode,at,id)=>JSON.stringify([market,mode,at,id]);
function checkRoster(p,rosters){
 ok(Array.isArray(rosters)&&rosters.length>0&&rosters.length<=10000,'STUDY_ROSTER');
 const groups=new Set(),eligible=new Set();let screened=0;
 for(const r of rosters){
  ok(r&&['KR','US'].includes(r.market)&&['swing','intraday'].includes(r.mode)&&stamp(r.recordedAt)&&r.recordedAt>=p.testStarts&&r.recordedAt<p.testEnds&&stamp(r.availableAt)&&r.availableAt<=r.recordedAt&&token(r.revision)&&r.pointInTime===true&&r.includesDelisted===true&&Array.isArray(r.members)&&r.members.length>0,'STUDY_ROSTER_PROOF');
  const k=group(r.market,r.mode,r.recordedAt);ok(!groups.has(k),'STUDY_ROSTER_DUPLICATE');groups.add(k);
  const ids=new Set();for(const m of r.members){ok(m&&typeof m.listingId==='string'&&/^(KR|US):[A-Z0-9._-]{1,24}:[A-Z0-9.-]{1,24}$/.test(m.listingId)&&m.listingId.startsWith(r.market+':')&&!ids.has(m.listingId)&&typeof m.eligible==='boolean','STUDY_ROSTER_MEMBER');ids.add(m.listingId);screened++;ok(screened<=100000,'STUDY_ROSTER_LIMIT');if(m.eligible)eligible.add(opp(r.market,r.mode,r.recordedAt,m.listingId));}
 }
 // Compare all scheduled market/mode/decision instants, even groups with
 // no eligible member. A consistently omitted group must not go unnoticed.
 ok(sha(p.decisionGridDigest)&&hash([...groups].sort())===p.decisionGridDigest,'STUDY_TEST_GRID');
 ok(eligible.size>0&&eligible.size<=10000,'STUDY_ELIGIBLE');return {eligible,screened,groups:groups.size};
}
function testReport(p,selection,bundle){
 const {eligible,screened,groups}=checkRoster(p,bundle?.rosters);
 ok(Array.isArray(bundle.variants)&&bundle.variants.length===2,'STUDY_TEST_VARIANTS');
 const reports=new Map();
 for(const v of bundle.variants){
  const config=p.variants.find(x=>x.id===v?.id);
  ok(config&&[p.baseline,selection.chosen].includes(v.id)&&!reports.has(v.id)&&config.configDigest===v.configDigest,'STUDY_FROZEN_VARIANT');
  const m=sealCohort(v.manifest.payload),mp=m.payload;
  ok(m.digest===v.manifest.digest&&mp.studyId===p.studyId&&mp.policyVersion===p.policyVersion&&mp.from===p.testStarts&&mp.to===p.testEnds&&mp.minClosed===p.minClosed&&mp.minDays===p.minDays&&mp.minSymbols===p.minSymbols&&mp.stressBps===p.stressBps,'STUDY_TEST_POLICY');
  const keys=new Map();for(const x of mp.entries){const s=x.snapshot.signal,k=opp(s.market,s.mode,s.recordedAt,s.listingId);ok(eligible.has(k)&&!keys.has(k)&&s.strategyVersion===v.id,'STUDY_TEST_ROSTER');keys.set(k,x);}
  ok(keys.size===eligible.size,'STUDY_TEST_ROSTER_MISSING');
  // Attestations here are delegated only after the trusted host has attested the
  // entire exact bundle, including prices, label availability and universe.
  const report=analyzeCohort(m,v.results,{asOf:p.testLabelsThrough,attest:()=>true,attestResult:()=>true});
  ok(report.received===report.total&&v.results.every(r=>['closed','no-trade'].includes(r.status)),'STUDY_TEST_INCOMPLETE');
  const byId=new Map(v.results.map(r=>[r.id,r]));const rows=new Map([...keys].map(([k,x])=>[k,{s:x.snapshot.signal,context:x.context,r:byId.get(x.snapshot.signal.id)}]));
  reports.set(v.id,{report,rows});
 }
 const b=reports.get(p.baseline),c=reports.get(selection.chosen);ok(b&&c,'STUDY_TEST_VARIANTS');
 // Only matched completed trades under comparable cost and timing settings.
 // Different entry rules/horizons may be compared descriptively but not merged
 // into an apparently equivalent paired estimate.
 const comparable=s=>JSON.stringify([...comparisonDimensions(s).filter((_,index)=>index!==3),s.trigger?.level??null,s.entryDeadline??null]);
 let matchedClosed=0,bothNoTrade=0,discordant=0,nonComparable=0,sum=0,stress=0;
 for(const [k,x] of b.rows){const y=c.rows.get(k);if(comparable(x.s)!==comparable(y.s)||JSON.stringify(x.context)!==JSON.stringify(y.context)){nonComparable++;continue;}
  if(x.r.status!==y.r.status){discordant++;continue;}
  if(x.r.status==='no-trade'){bothNoTrade++;continue;}
  matchedClosed++;sum+=y.r.netReturn-x.r.netReturn;stress+=netReturn(y.r.entry,y.r.exit,y.s.buyCostBps+p.stressBps,y.s.sellCostBps+p.stressBps)-netReturn(x.r.entry,x.r.exit,x.s.buyCostBps+p.stressBps,x.s.sellCostBps+p.stressBps);
 }
 const adequate=[b,c].every(x=>{const a=x.report.reports.filter(r=>r.dimension==='overall');return a.length===1&&a[0].assessment==='descriptive-only';});
 const paired=adequate&&discordant===0&&nonComparable===0&&matchedClosed>=p.minClosed;
 return {studyId:p.studyId,source:'backtest',conclusion:'descriptive-only-no-superiority-or-live-trade-claim',screened,eligible:eligible.size,decisionGroups:groups,baseline:b.report,chosen:c.report,paired:{matchedClosed,bothNoTrade,discordant,nonComparable,meanNetDelta:paired?sum/matchedClosed:null,stressMeanDelta:paired?stress/matchedClosed:null}};
}
function createStudyProtocol({storage,authorize,attestSelection,reserveHoldout,readTest,attestTestBundle,authorizeReport,now=Date.now}={}){
 ok(typeof storage?.transaction==='function'&&[authorize,attestSelection,reserveHoldout,readTest,attestTestBundle,authorizeReport,now].every(f=>typeof f==='function'),'STUDY_CONFIG');
 const clock=()=>{const t=now();ok(stamp(t),'STUDY_CLOCK');return t;};
 const key=(owner,id)=>{ok(typeof owner==='string'&&owner.length>0&&owner.length<=256&&token(id),'STUDY_SCOPE');return 'strategy-study:v1:'+hash([owner,id]);};
 const ledger=owner=>key(owner,'holdout-ledger')+':ranges';
 const auth=async(owner,action)=>ok(await authorize(owner,action)===true,'STUDY_DENIED');
 const wrap=x=>({payload:x,digest:hash(x)});
 const get=async(tx,k)=>{const x=await tx.get(k);if(x===undefined)return null;ok(x&&x.digest===hash(x.payload),'STUDY_CORRUPT');return x.payload;};
 const put=(tx,k,x)=>tx.put(k,wrap(x));
 async function register(owner,plan){const p=validatePlan(plan),k=key(owner,p.studyId);await auth(owner,'register');const at=clock();ok(at<p.validationStarts,'STUDY_LATE_REGISTER');return storage.transaction(async tx=>{
  const old=await get(tx,k);ok(!old,'STUDY_EXISTS');const ranges=await get(tx,ledger(owner))??[];
  // Conservative owner-wide reservation: a new study ID or universe label cannot
  // reopen the same/overlapping holdout, even if the first study failed.
  ok(Array.isArray(ranges)&&ranges.length<10000&&ranges.every(r=>p.testLabelsThrough<r.start||p.testStarts>r.end),'STUDY_HOLDOUT_OVERLAP');
  await auth(owner,'register');const done=clock();ok(done>=at&&done<p.validationStarts,'STUDY_LATE_REGISTER');await put(tx,ledger(owner),[...ranges,{start:p.testStarts,end:p.testLabelsThrough,id:p.studyId}]);await put(tx,k,{plan:p,registeredAt:done,state:'registered'});return {studyId:p.studyId,state:'registered'};
 });}
 async function freeze(owner,id,input){const k=key(owner,id);await auth(owner,'freeze');const first=await storage.transaction(tx=>get(tx,k));ok(first?.state==='registered','STUDY_STATE');const s=checkSelection(first.plan,input),at=clock();ok(at>=first.plan.validationLabelsThrough&&at<first.plan.testStarts&&at>=first.registeredAt,'STUDY_FREEZE_CLOCK');
  ok(await attestSelection(owner,clone(first.plan),clone(s),at)===true,'STUDY_SELECTION_UNATTESTED');return storage.transaction(async tx=>{const x=await get(tx,k);ok(x?.state==='registered'&&hash(x)===hash(first),'STUDY_STATE');await auth(owner,'freeze');const done=clock();ok(done>=at&&done<x.plan.testStarts,'STUDY_FREEZE_CLOCK');await put(tx,k,{...x,state:'frozen',selection:s,frozenAt:done});return {studyId:id,state:'frozen',chosen:s.chosen};});}
 async function evaluateOnce(owner,id){const k=key(owner,id);await auth(owner,'evaluate');const reserved=await storage.transaction(async tx=>{const x=await get(tx,k);ok(x?.state==='frozen','STUDY_HOLDOUT_CONSUMED_OR_NOT_FROZEN');const at=clock();ok(at>=x.plan.testLabelsThrough&&at>=x.frozenAt,'STUDY_TEST_NOT_READY');await auth(owner,'evaluate');const consumed={...x,state:'consumed',consumedAt:at};await put(tx,k,consumed);return consumed;});
  // Commit consumption BEFORE the first holdout read. Exceptions/crashes do not
  // restore the right to test. Never expose the raw held-out data to callers.
  const {plan:p,selection:s}=reserved;
  // Atomic owner-wide range reservation must be durable independently of any
  // study DB restore. A restored frozen row is not permission to read again.
  await auth(owner,'evaluate');
  ok(await reserveHoldout(owner,Object.freeze({studyId:p.studyId,start:p.testStarts,end:p.testLabelsThrough}))===true,'STUDY_HOLDOUT_RESERVATION_DENIED');
  await auth(owner,'evaluate');
  const bundle=clone(await readTest(owner,clone(p),clone(s),p.testLabelsThrough));
  ok(await attestTestBundle(owner,clone(p),clone(s),clone(bundle),p.testLabelsThrough)===true,'STUDY_TEST_UNATTESTED');const report=testReport(p,s,bundle);
  return storage.transaction(async tx=>{const x=await get(tx,k);ok(x?.state==='consumed'&&hash(x)===hash(reserved),'STUDY_STATE');await auth(owner,'evaluate');const at=clock();ok(at>=x.consumedAt&&await authorizeReport(owner,clone(p),clone(report),at)===true,'STUDY_REPORT_DENIED');await put(tx,k,{...x,state:'completed',completedAt:at,report});return clone(report);});
 }
 async function status(owner,id){await auth(owner,'read');return storage.transaction(async tx=>{const x=await get(tx,key(owner,id));await auth(owner,'read');return x?{studyId:id,state:x.state}:null;});}
 async function readReport(owner,id){await auth(owner,'read');const x=await storage.transaction(tx=>get(tx,key(owner,id)));ok(x?.state==='completed','STUDY_REPORT_NOT_READY');const at=clock();ok(at>=x.completedAt&&await authorizeReport(owner,clone(x.plan),clone(x.report),at)===true,'STUDY_REPORT_DENIED');await auth(owner,'read');return clone(x.report);}
 return Object.freeze({register,freeze,evaluateOnce,status,readReport});
}
module.exports=Object.freeze({createStudyProtocol,validatePlan});
