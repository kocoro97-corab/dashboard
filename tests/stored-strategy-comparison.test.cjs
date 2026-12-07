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
 return {fills,comparison:{actual:{analysis,labels,policy:{policyId:'p1',minClosedFills:2,minSessions:2},observedAt,validUntil,proofRef:'synthetic-proof'},policy:{policyId:'p2',minPairs:2,minSessions:2,minListings:2},opportunities,observedAt,validUntil,proofRef:'synthetic-roster'}};
}

const {join}=require('node:path');
const root=require('node:path').join(__dirname,'../server/investment-review-v1');
const {createPrivateV6Core}=require(join(root,'v6/private-v6-core.mjs'));
const {createStoredPrivateReviewInputs}=require(join(root,'worker/stored-private-review-inputs-v1.mjs'));
const {createPerformanceEvidenceView}=require(join(root,'analysis/personal-coach/performance-evidence-view-v1.mjs'));
const {buildPersonalEvidence}=require('../server/personal-coach/advice-contract.cjs');
function storage(){const m=new Map();return {transaction:async fn=>fn({get:async k=>structuredClone(m.get(k)),put:async(k,v)=>m.set(k,structuredClone(v))})};}
async function integrated(mode='swing',edit=()=>{},allowComparison=true){
 const {fills,comparison}=fixture(mode),{owner,account,now}=scope,revision='a'.repeat(64);let reads=0,analyses=0,comparisons=0;
 const shared={resolveScope:async()=>({owner,account,generation:'g1'}),authorize:async()=>true,readRevision:async()=>({revision,validUntil}),now};
 const core=createPrivateV6Core({enabled:true,ledgerStorage:storage(),derivedStorage:storage(),authorize:async()=>true,authorizeAnalysis:async()=>true,attestWindow:async()=>true,readRevision:async()=>revision,now});
 a.equal((await core.ledger.ingest(owner,account,{start,end,proofRef:'fixture',openingFlat:true,fills})).status,'stored');
 const {analysis,...performance}=comparison.actual;
 const saved={source:'actual',binding:{owner,account},revision,validUntil,performance,comparison};edit(saved);
 const load=createStoredPrivateReviewInputs({enabled:true,...shared,holdingMaxAgeMs:10000,core:{analyze:async(...args)=>{analyses++;return core.analyze(...args)}},readSavedFacts:async()=>{reads++;return saved},attestPerformance:async()=>true,attestHoldings:async()=>false,attestBudget:async()=>false});
 const input=await load('session');a.equal(input.status,'ready');
 const view=createPerformanceEvidenceView({...shared,readSnapshot:async()=>input.performanceSnapshot,buildPersonalEvidence,compareStrategy:async args=>{comparisons++;return compare(args)},attestActual:async()=>true,attestComparison:async()=>allowComparison});
 const result=await view('session');a.equal(result.status,'ready');a.equal(reads,1);a.equal(analyses,1);return {result,comparisons};
}
for(const mode of ['swing','intraday'])test('stored '+mode+' cohort reaches actual original V6 comparison engine',async()=>{const {result,comparisons}=await integrated(mode);a.equal(comparisons,1);a.equal(result.comparisonStatus,'descriptive-only');a.equal(result.comparison.reports[0].paired,2);a.equal(result.comparison.reports[0].assessment,'matched_descriptive_only');a.ok(Number.isFinite(result.comparison.reports[0].actualMeanNetReturn));a.equal(result.orderPermitted,false);});
test('mismatched actual evidence does not reach compare engine',async()=>{const {result,comparisons}=await integrated('swing',s=>s.comparison.actual={...s.comparison.actual,proofRef:'different'});a.equal(comparisons,0);a.equal(result.comparison,null);a.equal(result.actual.closedFills,2);});
test('independent comparison proof denial keeps actual performance',async()=>{const {result,comparisons}=await integrated('swing',()=>{},false);a.equal(comparisons,1);a.equal(result.comparisonStatus,'unavailable');a.equal(result.comparison,null);a.equal(result.actual.closedFills,2);});
