'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const daily=require('../server/strategy-review/strategy-review.cjs'),intra=require('../server/strategy-review/intraday-review.cjs'),cohort=require('../server/strategy-review/cohort-review.cjs');
const {createStrategyComparison}=require('../server/personal-coach/strategy-comparison.cjs');
const {evaluateFifo}=require('../server/personal-coach/fifo-performance.cjs');
const compare=createStrategyComparison({daily,intraday:intra,cohort});
const at=s=>Date.parse(s+'Z');const start=at('2026-01-05T00:00:00'),end=at('2026-01-10T00:00:00'),observedAt=end+100,validUntil=end+10000;
const scope={owner:'synthetic-owner',account:'alias',authorize:async()=>true,attestActual:async()=>true,attestComparison:async()=>true,now:()=>end+200};
function fixture(mode='swing'){
 const fills=[],labels=[],opportunities=[];
 for(let i=0;i<2;i++){
  const day=`2026-01-0${6+i}`,listingId=`US:TEST:ZZ${i===0?'AAA':'BBB'}`,openAt=at(day+'T14:30:00'),closeAt=mode==='swing'?at(day+'T21:00:00'):openAt+300000*3,recordedAt=openAt-1000,entryAt=openAt+1000,closedAt=closeAt-1000;
  const f=(side,at,grossMinor)=>({id:`${i}-${side}`,listingId,side,at,sequence:0,quantity:1,grossMinor,feeMinor:'1',taxMinor:'0',currency:'USD'});
  fills.push(f('BUY',entryAt,'10000'),f('SELL',closedAt,i===0?'12000':'9500'));
  labels.push({index:i,strategy:'PULLBACK',horizon:mode==='swing'?'SWING':'DAY',marketRegime:'BULL',sessionId:day,classificationAt:recordedAt,entryAt});
  const raw={id:`synthetic-${i}`,listingId,market:'US',currency:'USD',mode,intent:'candidate',strategyVersion:'demo-v1',recordedAt,evidenceCutoff:recordedAt,evidenceRefs:[{id:'fake',sha256:'a'.repeat(64),availableAt:recordedAt}],horizon:1,stop:90,target:110,buyCostBps:10,sellCostBps:20};
  const session={day,market:'US',openAt,closeAt};
  const simulationInput={asOf:end,calendarVerified:true,priceBasisVerified:true,analysisAllowed:true};let snapshot;
  if(mode==='swing'){snapshot=daily.seal(raw);Object.assign(simulationInput,{sessions:[session],bars:[{day,listingId,currency:'USD',open:100,high:105,low:95,close:i===0?104:98,availableAt:closeAt,final:true}]});}
  else{snapshot=intra.sealIntraday({...raw,intervalMinutes:5,trigger:{kind:'immediate',level:null,minVolume:0,minTurnover:0},quantity:1,maxParticipationBps:100,buySlippageBps:10,sellSlippageBps:20,entryDeadline:closeAt});Object.assign(simulationInput,{session,bars:[0,1,2].map(j=>({listingId,currency:'USD',openAt:openAt+300000*j,closeAt:openAt+300000*(j+1),open:100,high:105,low:95,close:i===0?104:98,volume:1000,turnover:100000,availableAt:openAt+300000*(j+1),final:true}))});}
  opportunities.push({snapshot,simulationInput,actualIndex:i,strategy:'PULLBACK',marketRegime:'BULL',sessionId:day,registeredAt:recordedAt});
 }
 const analysis=evaluateFifo({status:'available',openingFlat:true,start,end,fills});
 return {actual:{analysis,labels,policy:{policyId:'p1',minClosedFills:2,minSessions:2},observedAt,validUntil,proofRef:'synthetic-proof'},policy:{policyId:'p2',minPairs:2,minSessions:2,minListings:2},opportunities,observedAt,validUntil,proofRef:'synthetic-roster'};
}
const run=(edit=()=>{},opts={},mode='swing')=>{const input=fixture(mode);edit(input);return compare({...scope,input,...opts});};
test('paired swing compares actual and V6 model equal weight without order permission',async()=>{const r=await run();a.equal(r.status,'descriptive_only');const g=r.reports[0];a.equal(g.paired,2);a.equal(g.assessment,'matched_descriptive_only');a.equal(g.actualWinRate,.5);a.equal(g.simulatedWinRate,.5);a.ok(Math.abs(g.actualMeanNetReturn-((1998/10001)+(-502/10001))/2)<1e-12);a.ok(Math.abs(g.meanDifference-(g.actualMeanNetReturn-g.simulatedMeanNetReturn))<1e-12);a.equal(r.orderPermitted,false);a.equal(r.portfolioReturn,null)});
test('intraday uses actual V6 evaluator including slippage',async()=>{const r=await run(()=>{},{},'intraday');a.equal(r.reports[0].horizon,'DAY');a.equal(r.reports[0].paired,2);a.ok(r.reports[0].simulatedMeanNetReturn<.01)});
test('missing simulated bar blocks summary',async()=>{const r=await run(x=>x.opportunities[0].simulationInput.bars=[]);a.equal(r.reports[0].simulatedPending,1);a.equal(r.reports[0].meanDifference,null)});
test('no trade preserved, not a zero return',async()=>{const r=await run(x=>Object.assign(x.opportunities[0].simulationInput.bars[0],{open:90,low:89}));a.equal(r.reports[0].simulatedNoTrade,1);a.equal(r.reports[0].paired,1);a.equal(r.reports[0].actualMeanNetReturn,null)});
test('unlinked actual rows reported',async()=>{const r=await run(x=>x.opportunities[0].actualIndex=null);a.equal(r.actualClosedUnmatched,1);a.equal(r.reports[0].actualNotLinked,1);a.equal(r.reports[0].meanDifference,null)});
test('duplicate actual attribution refused',async()=>a.equal((await run(x=>x.opportunities[1].actualIndex=0)).reason,'ACTUAL_LINK'));
test('duplicate signal refused',async()=>a.equal((await run(x=>x.opportunities.push(structuredClone(x.opportunities[0])))).reason,'ROSTER_ID_OR_TIME'));
test('snapshot mutation refused',async()=>a.equal((await run(x=>x.opportunities[0].snapshot.signal.target=111)).status,'unavailable'));
test('late registration refused',async()=>a.equal((await run(x=>x.opportunities[0].registeredAt++)).reason,'ROSTER_ID_OR_TIME'));
test('actual entry before signal refused',async()=>a.equal((await run(x=>x.actual.labels[0].entryAt=x.opportunities[0].registeredAt)).reason,'ACTUAL_WINDOW_OR_CONTEXT'));
test('wrong actual context refused',async()=>a.equal((await run(x=>x.opportunities[0].marketRegime='BEAR')).reason,'ACTUAL_WINDOW_OR_CONTEXT'));
test('future simulation asOf refused',async()=>a.equal((await run(x=>x.opportunities[0].simulationInput.asOf=end+1)).reason,'SIMULATION_INPUT'));
test('analysis rights required even for swing',async()=>a.equal((await run(x=>x.opportunities[0].simulationInput.analysisAllowed=false)).reason,'SIMULATION_INPUT'));
test('calendar proof required',async()=>a.equal((await run(x=>x.opportunities[0].simulationInput.calendarVerified=false)).reason,'SIMULATION_INPUT'));
test('cost assumptions separate cohorts',async()=>{const r=await run(x=>{const o=x.opportunities[1];o.snapshot=daily.seal({...o.snapshot.signal,buyCostBps:20})});a.equal(r.reports.length,2);a.ok(r.reports.every(g=>g.meanDifference===null))});
test('minimum sample not satisfied',async()=>a.equal((await run(x=>x.policy.minPairs=3)).reports[0].meanDifference,null));
test('unknown regime cannot yield aggregate',async()=>{const r=await run(x=>{x.actual.labels.forEach(l=>l.marketRegime='UNKNOWN');x.opportunities.forEach(o=>o.marketRegime='UNKNOWN')});a.equal(r.reports[0].meanDifference,null)});
test('actual attestation required',async()=>a.equal((await run(()=>{},{attestActual:async()=>false})).reason,'UNVERIFIED'));
test('roster and simulation attestation required',async()=>a.equal((await run(()=>{},{attestComparison:async()=>false})).reason,'UNVERIFIED_COMPARISON'));
test('access revocation during comparison refused',async()=>{let allowed=true;const r=await run(()=>{},{authorize:async()=>allowed,attestComparison:async()=>{allowed=false;return true}});a.equal(r.reason,'DENIED')});
test('expiry during comparison refused',async()=>{let t=end+200;const r=await run(()=>{},{now:()=>t,attestComparison:async()=>{t=validUntil;return true}});a.equal(r.reason,'STALE_OR_INVALID')});
test('host callback exception fails closed',async()=>a.equal((await run(()=>{},{attestComparison:async()=>{throw Error('private')}})).reason,'INVALID_OR_HOST_ERROR'));
test('private details and raw evidence do not escape output',async()=>{const s=JSON.stringify(await run());for(const k of ['synthetic-owner','"account"','"listingId"','"actualIndex"','"snapshot"','"simulationInput"'])a.ok(!s.includes(k))});
test('earlier simulation cutoff cannot be compared with later actual close',async()=>a.equal((await run(x=>x.opportunities[0].simulationInput.asOf=end-1)).reason,'SIMULATION_INPUT'));
test('stricter existing actual sample policy cannot be bypassed',async()=>a.equal((await run(x=>x.actual.policy.minClosedFills=3)).reports[0].meanDifference,null));
