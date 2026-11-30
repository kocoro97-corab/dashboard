'use strict';
// Host-only descriptive comparison. Never calls a provider or creates orders.
const {createHash}=require('node:crypto');
const {buildPersonalEvidence}=require('./advice-contract.cjs');
const bad=reason=>({status:'unavailable',reason});
const id=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
const time=x=>Number.isSafeInteger(x)&&x>=0&&x<=8640000000000000;
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
// Dependencies must be the pinned V6 engine (or an independently reviewed compatible successor).
// The trusted host attests the complete ex-ante roster, actual attribution, source rights,
// actual FIFO evidence and the verified market-calendar/price input for every simulation.
function createStrategyComparison({daily,intraday,cohort}){
 if(![daily?.verify,daily?.evaluate,intraday?.verifyIntraday,intraday?.evaluateIntraday,cohort?.comparisonDimensions].every(x=>typeof x==='function'))throw Error('ENGINE_REQUIRED');
 return async function compare({owner,account,input,authorize,attestActual,attestComparison,now=Date.now}){
  try{
   if(typeof owner!=='string'||!owner.length||!id(account)||![authorize,attestActual,attestComparison,now].every(f=>typeof f==='function'))return bad('CONFIG');
   const x=structuredClone(input),t=now();if(!time(t)||await authorize(owner,account)!==true)return bad('DENIED');
   if(!exact(x,['actual','policy','opportunities','observedAt','validUntil','proofRef'])||!time(x.observedAt)||!time(x.validUntil)||x.observedAt>t||x.validUntil<=t||x.validUntil<=x.observedAt||!id(x.proofRef))return bad('STALE_OR_INVALID');
   const p=x.policy;
   if(!exact(p,['policyId','minPairs','minSessions','minListings'])||!id(p.policyId)||![p.minPairs,p.minSessions,p.minListings].every(n=>Number.isSafeInteger(n)&&n>=2&&n<=100000))return bad('POLICY');
   const a=await buildPersonalEvidence({owner,account,input:x.actual,authorize,attest:attestActual,now});if(a.status!=='available')return a;
   const actual=x.actual.analysis, labels=x.actual.labels, validUntil=Math.min(a.validUntil,x.validUntil);
   if(actual.end>x.observedAt||!Array.isArray(x.opportunities)||!x.opportunities.length||x.opportunities.length>10000)return bad('ROSTER');
   const seen=new Set(),matched=new Set(),groups=new Map();
   for(const o of x.opportunities){
    if(!exact(o,['snapshot','simulationInput','actualIndex','strategy','marketRegime','sessionId','registeredAt'])||![o.strategy,o.marketRegime,o.sessionId].every(id)||!time(o.registeredAt))return bad('OPPORTUNITY');
    const intra=o.snapshot?.signal?.mode==='intraday';
    const s=intra?intraday.verifyIntraday(o.snapshot):daily.verify(o.snapshot);
    if(seen.has(s.id)||o.registeredAt!==s.recordedAt||s.recordedAt<actual.start||s.recordedAt>=actual.end)return bad('ROSTER_ID_OR_TIME');seen.add(s.id);
    const q=o.simulationInput;
    if(!q||!time(q.asOf)||q.asOf!==actual.end||q.asOf>x.observedAt||q.calendarVerified!==true||q.priceBasisVerified!==true||q.analysisAllowed!==true)return bad('SIMULATION_INPUT');
    // analysisAllowed is also required for daily input, even though the V6 daily evaluator ignores that field.
    const sessions=intra?[q.session]:q.sessions;
    if(!Array.isArray(sessions)||!sessions.length||sessions.some(v=>!time(v?.openAt)||!time(v?.closeAt)||v.closeAt>actual.end))return bad('WINDOW');
    const r=intra?intraday.evaluateIntraday(o.snapshot,q):daily.evaluate(o.snapshot,q);
    const horizon=intra?'DAY':'SWING';
    let real=null;
    if(o.actualIndex!==null){
     const i=o.actualIndex;if(!Number.isInteger(i)||i<0||i>=actual.closed.length||matched.has(i))return bad('ACTUAL_LINK');
     const c=actual.closed[i],l=labels[i];
     if(c.listingId!==s.listingId||c.currency!==s.currency||l.strategy!==o.strategy||l.marketRegime!==o.marketRegime||l.horizon!==horizon||l.sessionId!==o.sessionId||l.entryAt<=s.recordedAt||l.entryAt<sessions[0].openAt||c.closedAt>sessions.at(-1).closeAt||!sessions.some(z=>l.entryAt>=z.openAt&&l.entryAt<z.closeAt)||!sessions.some(z=>c.closedAt>=z.openAt&&c.closedAt<=z.closeAt))return bad('ACTUAL_WINDOW_OR_CONTEXT');
     // Equal-weight close-level comparison: exact actual FIFO net return converted to number only for descriptive statistics.
     real=Number(BigInt(c.netPnlMinor))/Number(BigInt(c.matchedCostMinor));if(!Number.isFinite(real))return bad('RETURN');matched.add(i);
    }
    const dims=cohort.comparisonDimensions(s),key=JSON.stringify([dims,o.strategy,o.marketRegime]);
    if(!groups.has(key))groups.set(key,{market:s.market,currency:s.currency,horizon,strategy:o.strategy,marketRegime:o.marketRegime,comparisonKey:hash([dims,o.strategy,o.marketRegime]),total:0,actualClosed:0,actualNotLinked:0,simulatedClosed:0,simulatedNoTrade:0,simulatedPending:0,simulatedUnverified:0,paired:0,ambiguous:0,actualSum:0,simSum:0,actualWins:0,simWins:0,sessions:new Set(),listings:new Set()});
    const g=groups.get(key);g.total++;if(real===null)g.actualNotLinked++;else g.actualClosed++;
    if(r.status==='closed'){g.simulatedClosed++;if(r.ambiguous)g.ambiguous++;if(real!==null){if(!Number.isFinite(r.netReturn))return bad('RETURN');g.paired++;g.actualSum+=real;g.simSum+=r.netReturn;g.actualWins+=Number(real>0);g.simWins+=Number(r.netReturn>0);g.sessions.add(o.sessionId);g.listings.add(s.listingId);}}
    else if(r.status==='no-trade')g.simulatedNoTrade++;else if(r.status==='pending')g.simulatedPending++;else if(r.status==='unverified')g.simulatedUnverified++;else return bad('SIMULATION_STATUS');
   }
   if(await attestComparison(owner,account,structuredClone(x))!==true)return bad('UNVERIFIED_COMPARISON');
   if(await authorize(owner,account)!==true)return bad('DENIED');
   const end=now();if(!time(end)||end<t||end>=validUntil)return bad('STALE_OR_INVALID');
   const reports=[...groups.values()].map(g=>{const {sessions,listings,actualSum,simSum,actualWins,simWins,...counts}=g;
    const eligible=g.paired>=Math.max(p.minPairs,x.actual.policy.minClosedFills)&&sessions.size>=Math.max(p.minSessions,x.actual.policy.minSessions)&&listings.size>=p.minListings&&!g.simulatedPending&&!g.simulatedUnverified&&g.strategy!=='UNKNOWN'&&g.marketRegime!=='UNKNOWN';
    return {...counts,distinctPairedSessions:sessions.size,distinctPairedListings:listings.size,assessment:eligible?'matched_descriptive_only':'insufficient_or_incomplete',actualMeanNetReturn:eligible?actualSum/g.paired:null,simulatedMeanNetReturn:eligible?simSum/g.paired:null,meanDifference:eligible?(actualSum-simSum)/g.paired:null,actualWinRate:eligible?actualWins/g.paired:null,simulatedWinRate:eligible?simWins/g.paired:null};});
   return {status:'descriptive_only',actualBasis:'FIFO_ANALYTICAL_NOT_BROKER',simulationBasis:'V6_OHLC_MODEL_NOT_EXECUTION',period:a.period,validUntil,evidenceVersion:hash(x),policyId:p.policyId,actualClosedTotal:actual.closed.length,actualClosedUnmatched:actual.closed.length-matched.size,reports,portfolioReturn:null,orderPermitted:false,warning:'MATCHED_CLOSE_SUBSET_NOT_CAUSAL_NOT_OPTIMAL_STRATEGY'};
  }catch{return bad('INVALID_OR_HOST_ERROR');}
 };
}
module.exports=Object.freeze({createStrategyComparison});
