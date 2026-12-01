'use strict';

// Independent oracle over supplied evidence. It never generates signals, searches
// parameters, simulates a portfolio, persists data, or calls a provider.
const {createHash}=require('node:crypto');
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const range=(x,a,b)=>finite(x)&&x>=a&&x<=b;
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_.:-]{1,96}$/.test(x);
const day=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&finite(Date.parse(x))&&new Date(Date.parse(x)).toISOString().slice(0,10)===x;
function utc(x){
 if(typeof x!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(x))return NaN;
 const t=Date.parse(x);
 return finite(t)&&new Date(t).toISOString()===(x.length===20?x.slice(0,-1)+'.000Z':x)?t:NaN;
}
const sealUniverse=ids=>createHash('sha256').update(JSON.stringify([...new Set(ids)].sort())).digest('hex');
const violation=(code,row)=>row?{code,row}:{code};
const near=(a,b)=>finite(a)&&finite(b)&&Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(a),Math.abs(b));
const cohortKey=r=>JSON.stringify([r.tradingDay,r.market,r.style,r.scope,utc(r.decisionAt)]);
const validCohort=x=>day(x?.tradingDay)&&['KR','US'].includes(x?.market)&&
 ['day','swing'].includes(x?.style)&&['new','holding'].includes(x?.scope)&&
 finite(utc(x?.decisionAt))&&typeof x?.rosterDigest==='string'&&/^[0-9a-f]{64}$/.test(x.rosterDigest);
function auditPlan(p){
 const issues=[];
 const flag=(bad,code)=>{if(bad)issues.push(violation(code));};
 const times=[p?.trainEndsAt,p?.trainLabelsThroughAt,p?.validationStartsAt,p?.validationEndsAt,p?.validationLabelsThroughAt,p?.registeredAt,p?.sealedAt,p?.testStartsAt,p?.testEndsAt].map(utc);
 const [train,trainLabels,val,valEnd,valLabels,registered,sealed,test,testEnd]=times;
 flag(times.some(t=>!finite(t)),'PLAN_CLOCK');
 flag(!(train<=trainLabels&&trainLabels<val&&val<=valEnd&&valEnd<=valLabels&&valLabels<=sealed&&registered<=val&&registered<=sealed&&sealed<test&&test<testEnd),'HOLDOUT_NOT_ISOLATED');
 flag(!Number.isInteger(p?.minEmbargoMs)||p.minEmbargoMs<1||
      val-trainLabels<p.minEmbargoMs||test-valLabels<p.minEmbargoMs,'LABEL_EMBARGO');
 flag(!id(p?.chosenVariant)||!Array.isArray(p?.registeredVariants)||p.registeredVariants.some(x=>!id(x))||
      new Set(p.registeredVariants).size!==p.registeredVariants.length||
      !p.registeredVariants.includes(p.chosenVariant)||!Number.isInteger(p?.observedVariantTrials)||
      p.observedVariantTrials<p.registeredVariants.length||!Number.isInteger(p?.trialBudget)||
      p.observedVariantTrials>p.trialBudget,'SEARCH_LOG_OR_BUDGET');
 flag(p?.holdoutReads!==1,'HOLDOUT_REUSE');
 const expected=p?.expectedTestCohorts;
 flag(!Array.isArray(expected)||!expected.length||expected.some(x=>!validCohort(x)||
    utc(x.decisionAt)<test||utc(x.decisionAt)>testEnd)||
    new Set(expected.map(cohortKey)).size!==expected.length,'TEST_COHORT_MANIFEST');
 flag(!id(p?.studyId)||!id(p?.protocolVersion)||!id(p?.costPolicyVersion)||
      !Number.isInteger(p?.minClosedPerRegime)||p.minClosedPerRegime<1||
      !range(p?.maxParticipation,0.000001,1)||!range(p?.adverseCostBps,0.01,10000),
      'PLAN_POLICY');
 return {ok:issues.length===0,issues};
}
function phase(p,decision,label){
 const [train,trainLabels,val,valEnd,valLabels,test,end]=[p.trainEndsAt,p.trainLabelsThroughAt,p.validationStartsAt,p.validationEndsAt,p.validationLabelsThroughAt,p.testStartsAt,p.testEndsAt].map(utc);
 if(decision<=train&&label<=trainLabels)return 'train';
 if(decision>=val&&decision<=valEnd&&label<=valLabels)return 'validation';
 if(decision>=test&&decision<=end&&label<=end)return 'test';
 return 'outside';
}
function auditRow(r,p){
 const issues=[];
 const flag=(bad,code)=>{if(bad)issues.push(violation(code,id(r?.id)?r.id:undefined));};
 const decision=utc(r?.decisionAt), label=utc(r?.labelThroughAt);
 flag(!id(r?.id)||!id(r?.symbol)||!day(r?.tradingDay)||!['KR','US'].includes(r?.market)||
  !['day','swing'].includes(r?.style)||!['new','holding'].includes(r?.scope)||
  !['risk-on','neutral','risk-off','unknown'].includes(r?.regime)||
  !['closed','unfilled','rejected'].includes(r?.status),'ROW_SCHEMA');
 flag(!finite(decision)||!finite(label)||label<=decision,'LABEL_CLOCK');
 flag(!r||phase(p,decision,label)!==r.split||!['train','validation','test'].includes(r.split),'SPLIT_OR_LABEL_LEAK');
 flag(!id(r?.variant)||(r.split==='test'?r.variant!==p.chosenVariant:!p.registeredVariants.includes(r.variant)),'VARIANT_NOT_FROZEN');
 const inputs=Array.isArray(r?.inputs)?r.inputs:[];
 const names=new Set(inputs.map(x=>x?.kind));
 flag(!names.has('price')||!names.has('regime')||inputs.some(x=>!id(x?.kind)||!id(x?.sourceRevision)||
     !finite(utc(x.observedAt))||!finite(utc(x.availableAt))||
     !(utc(x.observedAt)<=utc(x.availableAt)&&utc(x.availableAt)<=decision)),'POINT_IN_TIME_INPUT');
 const u=r?.universe;
 const list=Array.isArray(u?.expectedSymbols)?u.expectedSymbols:[];
 flag(!id(u?.rosterRevision)||!finite(utc(u?.availableAt))||utc(u.availableAt)>decision||
     u?.pointInTime!==true||u?.includesDelisted!==true||!list.length||
     list.some(x=>!id(x))||new Set(list).size!==list.length||
     !list.includes(r?.symbol)||typeof u?.digest!=='string'||u.digest!==sealUniverse(list),'UNIVERSE_NOT_POINT_IN_TIME');
 if(r?.status==='closed'){
  const a=r.entry,b=r.exit;
  for(const [fill, side, code] of [[a,'buy','ENTRY'],[b,'sell','EXIT']]){
   const bar=fill?.bar, start=utc(bar?.startAt), end=utc(bar?.endAt), at=utc(fill?.at);
   flag(!finite(at)||!finite(start)||!finite(end)||!(start>=decision&&start<=at&&at<=end&&end<=label)||
      !range(bar?.low,0.00000001,1e12)||!range(bar?.high,bar?.low,1e12)||
      !range(fill?.price,bar?.low,bar?.high)||fill.side!==side||bar?.venueTradable!==true||bar?.symbol!==r.symbol||
      bar?.market!==r.market||bar?.session!=='regular',code+'_NO_VERIFIED_FILL');
   flag(!range(fill?.quantity,0.00000001,1e12)||!range(bar?.volume,0.00000001,1e15)||
        !(fill?.quantity<=p.maxParticipation*bar?.volume),code+'_PARTICIPATION');
   flag(!finite(fill?.commission)||fill.commission<0||!finite(fill?.tax)||fill.tax<0||
        !finite(fill?.slippageCost)||fill.slippageCost<0||fill?.costPolicyVersion!==p.costPolicyVersion,
        code+'_COST_UNVERIFIED');
  }
  flag(!(utc(a?.at)>decision&&utc(b?.at)>utc(a?.at)&&utc(b?.at)<=label)||
       a?.quantity!==b?.quantity,'ROUND_TRIP_CLOCK_OR_SIZE');
  flag(utc(a?.bar?.endAt)>utc(b?.bar?.startAt),'AMBIGUOUS_INTRABAR_SEQUENCE');
  // Prices are execution-reference prices exclusive of the explicitly debited
  // slippageCost. Market impact must not already be embedded in these prices.
  const entry=a?.price*a?.quantity;
  const gross=b?.price*b?.quantity-entry;
  const costs=[a,b].reduce((s,f)=>s+f?.commission+f?.tax+f?.slippageCost,0);
  const adjusted=(gross-costs)/entry;
  flag(r.priceBasis!=='execution-reference-before-costs'||!near(adjusted,r.netReturn),'NET_COST_MISMATCH');
  const stressed=adjusted-p.adverseCostBps/10000*(1+b?.price*b?.quantity/entry);
  return {issues,netReturn:adjusted,stressedReturn:stressed};
 }
 flag(r?.entry!=null||r?.exit!=null||r?.netReturn!=null,'OUTCOME_WITHOUT_FILL');
 return {issues,netReturn:null,stressedReturn:null};
}
function verify(input){
 const p=input?.plan, plan=auditPlan(p);
 if(!plan.ok||!Array.isArray(input?.rows)||!input.rows.length){
  return {status:'rejected',issues:plan.issues.concat(!Array.isArray(input?.rows)||!input.rows.length?[violation('NO_EVIDENCE_ROWS')]:[]),regimes:[]};
 }
 const rows=input.rows, issues=[], seen=new Set(), cohorts=new Map(), buckets=new Map();
 const expected=new Map(p.expectedTestCohorts.map(c=>[cohortKey(c),c.rosterDigest])), covered=new Set();
 for(const r of rows){
  if(seen.has(r?.id))issues.push(violation('DUPLICATE_ROW',id(r?.id)?r.id:undefined));
  seen.add(r?.id);
  const check=auditRow(r,p);issues.push(...check.issues);
  if(check.issues.length)continue;
  // Per decision cohort independently attest a screened outcome for every roster member,
  // including unavailable, rejected and delisted names instead of success-only samples.
  const key=JSON.stringify([cohortKey(r),r.variant]);
  if(!cohorts.has(key))cohorts.set(key,{digest:r.universe.digest,list:r.universe.expectedSymbols,seen:new Set()});
  const c=cohorts.get(key);
  if(c.digest!==r.universe.digest||c.seen.has(r.symbol))issues.push(violation('COHORT_CONFLICT',r.id));
  c.seen.add(r.symbol);
  if(r.split!=='test')continue;
  const tk=cohortKey(r);
  if(expected.get(tk)!==r.universe.digest)issues.push(violation('TEST_COHORT_NOT_SEALED',r.id));
  covered.add(tk);
  const bkey=[r.market,r.style,r.scope,r.regime].join('/');
  if(!buckets.has(bkey))buckets.set(bkey,{market:r.market,style:r.style,scope:r.scope,regime:r.regime,opportunities:0,closed:0,wins:0,returnSum:0,stressSum:0});
  const b=buckets.get(bkey);b.opportunities++;
  if(r.status==='closed'){
   b.closed++;b.wins+=Number(check.netReturn>0);b.returnSum+=check.netReturn;b.stressSum+=check.stressedReturn;
  }
 }
 for(const c of cohorts.values())if(c.list.some(s=>!c.seen.has(s)))issues.push(violation('COHORT_INCOMPLETE'));
 if([...expected.keys()].some(k=>!covered.has(k)))issues.push(violation('TEST_COHORT_MISSING'));
 if(!buckets.size)issues.push(violation('NO_TEST_COHORT'));
 // Never print numerical validation if upstream evidence is incomplete or contradictory.
 const regimes=issues.length?[]:Array.from(buckets.values(),b=>{
  const enough=b.regime!=='unknown'&&b.closed>=p.minClosedPerRegime;
  return {market:b.market,style:b.style,scope:b.scope,regime:b.regime,
   opportunities:b.opportunities,closed:b.closed,fillRate:b.closed/b.opportunities,
   status:enough?'descriptive-only':'insufficient-evidence',
   winRate:enough?b.wins/b.closed:null,averageNet:enough?b.returnSum/b.closed:null,
   averageStressedNet:enough?b.stressSum/b.closed:null};
 }).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
 return {status:issues.length?'rejected':regimes.some(r=>r.status==='descriptive-only')?'descriptive-only':'insufficient-evidence',
  issues,regimes,groundTruthVerified:false,liveTradeAuthorized:false};
}
module.exports=Object.freeze({verify,auditPlan,sealUniverse});
