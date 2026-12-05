'use strict';
// Private host-only composition. Reuses V6 evidence and comparison engines.
// No brokerage calls, storage, new investment criteria, or order capability.
import {equalEvidence as isDeepStrictEqual} from '../evidence-equality.mjs';
const stamp=x=>Number.isSafeInteger(x)&&x>=0;
const id=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const count=x=>Number.isSafeInteger(x)&&x>=0;
const integer=x=>typeof x==='string'&&/^(0|-?[1-9][0-9]{0,29})$/.test(x);
const positive=x=>integer(x)&&BigInt(x)>0n;
const dimension=x=>x&&['KRW','USD'].includes(x.currency)&&['DAY','SWING','LONG','UNKNOWN'].includes(x.horizon)&&id(x.strategy)&&id(x.marketRegime);
const groupKey=x=>JSON.stringify([x.currency,x.horizon,x.strategy,x.marketRegime]);
const cohortKey=x=>JSON.stringify([x.currency,x.horizon,x.marketRegime]);
const fields=(x,keys)=>Object.fromEntries(keys.map(k=>[k,x[k]]));
const fail=reason=>({schemaVersion:1,status:'unavailable',reason,actual:null,comparison:null,orderPermitted:false});
const check=(x,m)=>{if(!x)throw Error(m)};
function projectActual(a,original,t){
 check(a?.status==='available'&&a.kind==='ACTUAL_FIFO_ANALYTICAL'&&a.basis==='FIFO_ANALYTICAL_NOT_BROKER'&&hex(a.evidenceVersion)&&a.policyId===original.policy.policyId&&a.observedAt===original.observedAt&&a.validUntil===original.validUntil&&a.validUntil>t&&a.period?.start===original.analysis.start&&a.period?.end===original.analysis.end&&Array.isArray(a.groups)&&a.groups.length<=100000,'ACTUAL_INVALID');
 const seen=new Set();let total=0;const rows=a.groups.map(g=>{
  check(dimension(g)&&!seen.has(groupKey(g))&&count(g.closedFills)&&g.closedFills>0&&count(g.distinctSessions)&&g.distinctSessions>0&&g.distinctSessions<=g.closedFills&&typeof g.eligible==='boolean'&&integer(g.netPnlMinor)&&positive(g.matchedCostMinor),'ACTUAL_GROUP');seen.add(groupKey(g));total+=g.closedFills;
  const expected=g.closedFills>=original.policy.minClosedFills&&g.distinctSessions>=original.policy.minSessions&&![g.horizon,g.strategy,g.marketRegime].includes('UNKNOWN');check(g.eligible===expected,'ACTUAL_ELIGIBILITY');
  const metrics=['costWeightedReturnBps','winRateBps','profitFactorX10000','averageWinLossRatioX10000'];
  check(metrics.every(k=>g[k]===null||integer(g[k])),'ACTUAL_METRIC');
  if(g.eligible){check(g.costWeightedReturnBps===String(BigInt(g.netPnlMinor)*10000n/BigInt(g.matchedCostMinor))&&integer(g.winRateBps)&&BigInt(g.winRateBps)>=0n&&BigInt(g.winRateBps)<=10000n&&metrics.slice(2).every(k=>g[k]===null||BigInt(g[k])>=0n),'ACTUAL_METRIC');}
  else check(metrics.every(k=>g[k]===null),'ACTUAL_METRIC');
  return fields(g,['currency','horizon','strategy','marketRegime','closedFills','distinctSessions','eligible','netPnlMinor','matchedCostMinor',...metrics]);
 });
 check(total===original.analysis.closed.length,'ACTUAL_TOTAL');
 return {basis:a.basis,period:{start:a.period.start,end:a.period.end},evidenceVersion:a.evidenceVersion,policyId:a.policyId,validUntil:a.validUntil,closedFills:total,groups:rows};
}
function preferencesView(groups,prefs){
 if(prefs==null)return [];
 check(Array.isArray(prefs)&&prefs.length<=30&&prefs.every(p=>dimension(p)&&p.horizon!=='UNKNOWN'&&p.strategy!=='UNKNOWN'&&p.marketRegime!=='UNKNOWN'&&Object.keys(p).length===4),'PREFERENCE');
 const seen=new Set();return prefs.map(p=>{const key=groupKey(p);check(!seen.has(key),'PREFERENCE_DUPLICATE');seen.add(key);
  const own=groups.find(g=>groupKey(g)===key),alternatives=groups.filter(g=>g.eligible&&cohortKey(g)===cohortKey(p)&&g.strategy!==p.strategy);
  const comparable=!!own?.eligible&&alternatives.length>0;
  const higher=comparable?alternatives.filter(g=>BigInt(g.netPnlMinor)*BigInt(own.matchedCostMinor)>BigInt(own.netPnlMinor)*BigInt(g.matchedCostMinor)).map(g=>g.strategy):[];
  return {...fields(p,['currency','horizon','strategy','marketRegime']),status:comparable?'descriptive_only':'insufficient_comparable_evidence',preferredClosedFills:own?.closedFills??0,comparableStrategies:comparable?alternatives.map(g=>g.strategy):[],higherHistoricalCostWeightedReturn:higher};
 });
}
function projectComparison(c,a,original,t){
 check(c?.status==='descriptive_only'&&c.actualBasis===a.basis&&c.simulationBasis==='V6_OHLC_MODEL_NOT_EXECUTION'&&c.period?.start===a.period.start&&c.period?.end===a.period.end&&stamp(c.validUntil)&&c.validUntil>t&&c.validUntil<=a.validUntil&&c.validUntil<=original.validUntil&&c.policyId===original.policy.policyId&&hex(c.evidenceVersion)&&c.actualClosedTotal===a.closedFills&&count(c.actualClosedUnmatched)&&c.actualClosedUnmatched<=a.closedFills&&c.portfolioReturn===null&&c.orderPermitted===false&&Array.isArray(c.reports)&&c.reports.length<=10000,'COMPARISON_INVALID');
 const keys=['total','actualClosed','actualNotLinked','simulatedClosed','simulatedNoTrade','simulatedPending','simulatedUnverified','paired','ambiguous','distinctPairedSessions','distinctPairedListings'];
 const metrics=['actualMeanNetReturn','simulatedMeanNetReturn','meanDifference','actualWinRate','simulatedWinRate'];
 const seen=new Set();let matched=0,roster=0;const reports=c.reports.map(g=>{
  check(dimension(g)&&['DAY','SWING'].includes(g.horizon)&&['KR','US'].includes(g.market)&&g.currency===(g.market==='KR'?'KRW':'USD')&&hex(g.comparisonKey)&&!seen.has(g.comparisonKey)&&keys.every(k=>count(g[k])),'COMPARISON_GROUP');seen.add(g.comparisonKey);
  check(g.total>0&&g.total===g.actualClosed+g.actualNotLinked&&g.total===g.simulatedClosed+g.simulatedNoTrade+g.simulatedPending+g.simulatedUnverified&&g.paired<=Math.min(g.actualClosed,g.simulatedClosed)&&g.ambiguous<=g.simulatedClosed&&g.distinctPairedSessions<=g.paired&&g.distinctPairedListings<=g.paired,'COMPARISON_COUNTS');matched+=g.actualClosed;roster+=g.total;
  const eligible=g.paired>=Math.max(original.policy.minPairs,original.actual.policy.minClosedFills)&&g.distinctPairedSessions>=Math.max(original.policy.minSessions,original.actual.policy.minSessions)&&g.distinctPairedListings>=original.policy.minListings&&!g.simulatedPending&&!g.simulatedUnverified&&g.strategy!=='UNKNOWN'&&g.marketRegime!=='UNKNOWN';
  check(g.assessment===(eligible?'matched_descriptive_only':'insufficient_or_incomplete'),'COMPARISON_ELIGIBILITY');
  if(eligible){check(metrics.every(k=>Number.isFinite(g[k]))&&g.actualWinRate>=0&&g.actualWinRate<=1&&g.simulatedWinRate>=0&&g.simulatedWinRate<=1&&Math.abs((g.actualMeanNetReturn-g.simulatedMeanNetReturn)-g.meanDifference)<=1e-9*Math.max(1,Math.abs(g.meanDifference)),'COMPARISON_METRIC');}else check(metrics.every(k=>g[k]===null),'COMPARISON_METRIC');
  return fields(g,['market','currency','horizon','strategy','marketRegime','comparisonKey','assessment',...keys,...metrics]);
 });
 check(matched===a.closedFills-c.actualClosedUnmatched&&roster===original.opportunities.length,'COMPARISON_TOTAL');
 return {basis:c.simulationBasis,actualBasis:c.actualBasis,period:{...a.period},validUntil:c.validUntil,evidenceVersion:c.evidenceVersion,policyId:c.policyId,actualClosedTotal:c.actualClosedTotal,actualClosedUnmatched:c.actualClosedUnmatched,reports,warning:'MATCHED_CLOSE_SUBSET_NOT_CAUSAL_NOT_OPTIMAL_STRATEGY'};
}
function createPerformanceEvidenceView({resolveScope,authorize,readSnapshot,readRevision,buildPersonalEvidence,compareStrategy,attestActual,attestComparison,now=Date.now}={}){
 check([resolveScope,authorize,readSnapshot,readRevision,buildPersonalEvidence,compareStrategy,attestActual,attestComparison,now].every(f=>typeof f==='function'),'PERFORMANCE_CONFIG');
 return async function read(session,{signal}={}){
  try{
   const start=now();check(stamp(start)&&!signal?.aborted,'CANCELLED');const scope=structuredClone(await resolveScope(session));
   check(scope&&typeof scope.owner==='string'&&scope.owner.length>0&&scope.owner.length<=256&&id(scope.account)&&id(scope.generation),'SCOPE');
   const {owner,account}=scope;
   const allowed=async()=>!signal?.aborted&&isDeepStrictEqual(await resolveScope(session),scope)&&await authorize(owner,account,session)===true&&!signal?.aborted;
   check(await allowed(),'DENIED');const initial=structuredClone(await readRevision(owner,account,{signal}));
   check(initial&&hex(initial.revision)&&stamp(initial.validUntil)&&initial.validUntil>start,'REVISION');
   const x=structuredClone(await readSnapshot(owner,account,{asOf:start,signal}));
   check(x?.source==='actual'&&x.revision===initial.revision&&stamp(x.validUntil)&&x.validUntil>start&&x.validUntil<=initial.validUntil&&x.actual?.analysis?.basis==='FIFO_ANALYTICAL_NOT_BROKER'&&x.actual.observedAt<=start&&x.actual.validUntil<=x.validUntil,'SNAPSHOT');
   const current=async()=>await allowed()&&isDeepStrictEqual(await readRevision(owner,account,{signal}),initial)&&await allowed();
   const auth=async(o,a)=>o===owner&&a===account&&allowed();
   let actualAttested=false,comparisonAttested=false;
   const attActual=async(o,a,input)=>{const ok=await auth(o,a)&&isDeepStrictEqual(input,x.actual)&&await attestActual(o,a,structuredClone(input),{revision:initial.revision,signal})===true&&await auth(o,a);if(ok)actualAttested=true;return ok;};
   const a=await buildPersonalEvidence({owner,account,input:structuredClone(x.actual),authorize:auth,attest:attActual,now});
   check(actualAttested,'ATTESTATION');check(await current(),'CHANGED');const actual=projectActual(a,x.actual,now());const preferences=preferencesView(actual.groups,x.preferences);
   let comparison=null,comparisonStatus='not-provided';
   if(x.comparison!=null){
    // Same actual sample, not a second or cross-account cohort. Missing/invalid model never downgrades actual data.
    if(!isDeepStrictEqual(x.comparison.actual,x.actual)||x.comparison.observedAt>start||x.comparison.validUntil>x.validUntil)comparisonStatus='scope-mismatch';
    else{
     try{const c=await compareStrategy({owner,account,input:structuredClone(x.comparison),authorize:auth,attestActual:attActual,attestComparison:async(o,a,input)=>{const ok=await auth(o,a)&&isDeepStrictEqual(input,x.comparison)&&await attestComparison(o,a,structuredClone(input),{revision:initial.revision,signal})===true&&await auth(o,a);if(ok)comparisonAttested=true;return ok;},now});
      check(comparisonAttested,'ATTESTATION');comparison=projectComparison(c,actual,x.comparison,now());comparisonStatus='descriptive-only';
     }catch{comparisonStatus='unavailable';}
    }
   }
   check(await current(),'CHANGED');const done=now(),expiresAt=Math.min(x.validUntil,actual.validUntil,comparison?.validUntil??Infinity);
   check(stamp(done)&&done>=start&&done<expiresAt,'EXPIRED');
   return {schemaVersion:1,status:'ready',asOf:start,expiresAt,actual,preferences,comparisonStatus,comparison,portfolioReturn:null,orderPermitted:false,warnings:['ACTUAL_FIFO_NOT_BROKER_OR_ACCOUNT_RETURN','PREFERENCES_ARE_DESCRIPTIVE_NOT_CAUSAL','SIMULATED_RESULTS_NOT_ACTUAL_FILLS','NO_AUTOMATIC_RISK_LIMIT_CHANGE']};
  }catch(e){return fail(['CANCELLED','SCOPE','DENIED','REVISION','SNAPSHOT','CHANGED','EXPIRED','ACTUAL_INVALID','ACTUAL_GROUP','ACTUAL_ELIGIBILITY','ACTUAL_METRIC','ACTUAL_TOTAL','PREFERENCE','PREFERENCE_DUPLICATE'].includes(e?.message)?e.message:'EVIDENCE');}
 };
}
export {createPerformanceEvidenceView};
