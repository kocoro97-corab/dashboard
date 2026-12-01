'use strict';
const {test}=require('node:test');
const A=require('node:assert/strict');
const V=require('../js/strategy-validation-v1.js');
const at=(d,h='14:00:00')=>'2026-11-'+d+'T'+h+'Z';
function scenario(){
 const symbols=['LIVE','DELISTED'], digest=V.sealUniverse(symbols);
 const common={tradingDay:'2026-11-24',market:'US',style:'swing',scope:'new',decisionAt:at('24')};
 const plan={studyId:'fixed-study',protocolVersion:'v1',costPolicyVersion:'cost-v1',
  trainEndsAt:at('06'),trainLabelsThroughAt:at('07'),validationStartsAt:at('10'),
  validationEndsAt:at('16'),validationLabelsThroughAt:at('18'),registeredAt:at('08'),
  sealedAt:at('19'),testStartsAt:at('23'),testEndsAt:at('28'),
  minEmbargoMs:86400000,chosenVariant:'a',registeredVariants:['a','b'],observedVariantTrials:2,
  trialBudget:2,holdoutReads:1,minClosedPerRegime:1,maxParticipation:0.01,adverseCostBps:10,
  expectedTestCohorts:[{...common,rosterDigest:digest}]};
 const row={...common,id:'a-LIVE',symbol:'LIVE',regime:'risk-on',status:'closed',
  labelThroughAt:at('25','20:00:00'),split:'test',variant:'a',
  inputs:['price','regime'].map(kind=>({kind,sourceRevision:'v1',observedAt:at('23'),availableAt:at('24','13:00:00')})),
  universe:{expectedSymbols:symbols,digest,rosterRevision:'v1',availableAt:at('23'),pointInTime:true,includesDelisted:true}};
 const fill=(side,price,endDay)=>({side,price,quantity:10,at:at(endDay,'15:00:00'),commission:1,tax:1,slippageCost:1,
  costPolicyVersion:'cost-v1',bar:{low:price-1,high:price+1,volume:10000,startAt:at(endDay,'14:30:00'),
  endAt:at(endDay,'16:00:00'),session:'regular',market:'US',symbol:'LIVE',venueTradable:true}});
 const closed={...row,entry:fill('buy',100,'24'),exit:fill('sell',110,'25'),netReturn:0.094,
  priceBasis:'execution-reference-before-costs'};
 return {plan,rows:[closed,{...row,id:'a-DELISTED',symbol:'DELISTED',status:'unfilled'}]};
}
const fields=(s,f,code)=>{
 f(s);const r=V.verify(s);A.equal(r.status,'rejected');
 A.ok(r.issues.some(x=>x.code===code),JSON.stringify(r.issues));A.deepEqual(r.regimes,[]);
};
test('point-in-time out-of-sample calculation debits explicit costs and stress',()=>{
 const r=V.verify(scenario());A.equal(r.status,'descriptive-only');
 A.equal(r.groundTruthVerified,false);A.equal(r.liveTradeAuthorized,false);
 A.equal(r.regimes[0].opportunities,2);A.equal(r.regimes[0].fillRate,0.5);
 A.equal(r.regimes[0].averageNet,0.094);A.ok(Math.abs(r.regimes[0].averageStressedNet-0.0919)<1e-12);
});
test('rejects feature availability even if observation predates decision',()=>fields(scenario(),s=>{s.rows[0].inputs[0].availableAt=at('25')},'POINT_IN_TIME_INPUT'));
test('rejects survivor-only row selection and omitted date cohorts',()=>{
 fields(scenario(),s=>s.rows.pop(),'COHORT_INCOMPLETE');
 fields(scenario(),s=>{s.plan.expectedTestCohorts.push({...s.plan.expectedTestCohorts[0],tradingDay:'2026-11-25',decisionAt:at('25')})},'TEST_COHORT_MISSING');
 fields(scenario(),s=>{s.rows[0].universe={...s.rows[0].universe,includesDelisted:false}},'UNIVERSE_NOT_POINT_IN_TIME');
});
test('registration, embargo, parameter budget and repeated holdout',()=>{
 fields(scenario(),s=>{s.plan.validationLabelsThroughAt=at('23')},'LABEL_EMBARGO');
 fields(scenario(),s=>{s.plan.observedVariantTrials=3},'SEARCH_LOG_OR_BUDGET');
 fields(scenario(),s=>{s.plan.holdoutReads=2},'HOLDOUT_REUSE');
 fields(scenario(),s=>{s.rows[0].variant='b'},'VARIANT_NOT_FROZEN');
 fields(scenario(),s=>{s.rows[0].labelThroughAt=at('29')},'SPLIT_OR_LABEL_LEAK');
});
test('bar, venue, causality, participation and costs gates',()=>{
 fields(scenario(),s=>{s.rows[0].entry.price=120},'ENTRY_NO_VERIFIED_FILL');
 fields(scenario(),s=>{s.rows[0].entry.bar.venueTradable=false},'ENTRY_NO_VERIFIED_FILL');
 fields(scenario(),s=>{s.rows[0].entry.at=at('24')},'ROUND_TRIP_CLOCK_OR_SIZE');
 fields(scenario(),s=>{s.rows[0].entry.bar.volume=100},'ENTRY_PARTICIPATION');
 fields(scenario(),s=>{s.rows[0].netReturn=0.10},'NET_COST_MISMATCH');
 fields(scenario(),s=>{s.rows[0].exit.commission=-1},'EXIT_COST_UNVERIFIED');
 fields(scenario(),s=>{s.rows[0].exit.bar.startAt=at('24','15:30:00')},'AMBIGUOUS_INTRABAR_SEQUENCE');
 fields(scenario(),s=>{s.rows[1].netReturn=1},'OUTCOME_WITHOUT_FILL');
});
test('small samples and unknown regimes suppress performance claims',()=>{
 const s=scenario();s.plan.minClosedPerRegime=2;s.rows[0].regime='unknown';
 const r=V.verify(s);A.equal(r.status,'insufficient-evidence');
 A.ok(r.regimes.every(b=>b.winRate===null&&b.averageNet===null));
});
test('malformed null rows and duplicate cohort membership do not crash',()=>{
 fields(scenario(),s=>s.rows.push(null),'ROW_SCHEMA');
 fields(scenario(),s=>s.rows.push({...s.rows[0],id:'duplicate'}),'COHORT_CONFLICT');
});
