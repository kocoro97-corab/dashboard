'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {verifyInput}=require('../server/invest-coach/verify-input.cjs');
const t=Date.parse('2026-11-28T12:00:00Z'),at=n=>t+n;
const make=()=>({
 schemaVersion:1,source:'synthetic',asOf:t,expiresAt:at(300),
 coverage:{complete:true,from:at(-100),to:t,tradeRevision:'rev-1',manifestCount:1},
 holdingCoverage:{complete:true,asOf:at(-1)},
 episodes:[{id:'episode-1',revision:'r1',listingId:'KR:KRX:000001',currency:'KRW',openAt:at(-120),closeAt:at(-30),
  costMinor:100,proceedsMinor:120,feesMinor:3,netMinor:17,
  decision:{style:'swing',regime:'risk-on',industry:'합성 산업',theme:'sample',availableAt:at(-125),ref:'decision-1'},
  review:{entry:{availableAt:at(-120),ref:'entry-1',priorClose:94,price:100,sessionHighSoFar:100},
   stop:{planAt:at(-120),breachAt:at(-76),ref:'stop-1'},
   exit:{asOf:at(-30),ref:'exit-1',peakWhileHeld:0.3,returnAtExit:0.2,followupAsOf:at(-10),followupReturn:0.5},
   adds:[{at:at(-60),knownAt:at(-65),ref:'add-1',unrealizedReturnBefore:-0.1}]},
  comparison:{opportunityId:'opp-1',comparisonKey:'same',costBasis:'model-1',registeredAt:at(-140)}}],
 holdings:[{listingId:'US:NASDAQ:ABC',label:'합성 보유',currency:'USD',valueMinor:1234,quoteAt:at(-12),
  context:{availableAt:at(-2),ref:'ctx-1',industry:'industry',theme:'theme',trend:'down',support:90,resistance:100,referencePrice:95,regime:'neutral'}}],
 models:[{opportunityId:'opp-1',listingId:'KR:KRX:000001',currency:'KRW',knownAt:at(-140),readyAt:at(-30),netReturn:0.2,comparisonKey:'same',costBasis:'model-1',preRegistered:true}]
});
const run=s=>verifyInput(s,{now:at(25)});
function rejected(name,mutate,code){test(name,()=>{const s=make();mutate(s);a.throws(()=>run(s),new RegExp(code));});}
test('closed window permits earlier open; currencies partition by identity with exact source numbers',()=>{
 const s=make(),out=run(s);a.deepEqual(out,s);a.notEqual(out,s);a.notEqual(out.episodes[0].review.exit,s.episodes[0].review.exit);
});
test('inclusive first and last closing instants with earlier opens',()=>{
 const s=make();const e=s.episodes[0];e.closeAt=s.coverage.from;e.review=null;s.episodes.push({...e,id:'episode-2',closeAt:t});s.coverage.manifestCount=2;
 a.equal(run(s).episodes.length,2);
});
test('known zero-episode manifest is different from incomplete holdings',()=>{
 const s=make();s.episodes=[];s.coverage.manifestCount=0;s.holdingCoverage.complete=false;s.holdings=[];s.models=[];const out=run(s);
 a.deepEqual(out.episodes,[]);a.equal(out.holdingCoverage.complete,false);
});
test('keep negative and zero outcomes exact',()=>{
 const s=make();Object.assign(s.episodes[0],{costMinor:100,proceedsMinor:0,feesMinor:0,netMinor:-100});a.equal(run(s).episodes[0].netMinor,-100);
 Object.assign(s.episodes[0],{costMinor:1,proceedsMinor:2,feesMinor:1,netMinor:0});a.equal(run(s).episodes[0].netMinor,0);
});
test('exact BigInt computation at safe-integer boundaries',()=>{
 const s=make(),max=Number.MAX_SAFE_INTEGER;
 Object.assign(s.episodes[0],{costMinor:max,proceedsMinor:max,feesMinor:1,netMinor:-1});a.equal(run(s).episodes[0].netMinor,-1);
 Object.assign(s.episodes[0],{costMinor:max,proceedsMinor:0,feesMinor:1,netMinor:-max});a.throws(()=>run(s),/EPISODE_NET/);
});
rejected('unknown source',s=>s.source='actual-looking','INPUT_SCHEMA');
rejected('unknown schema',s=>s.schemaVersion=2,'INPUT_SCHEMA');
rejected('now equal to expiration is not valid',s=>s.expiresAt=at(25),'INPUT_CLOCK');
rejected('future snapshot is not valid',s=>s.asOf=at(26),'INPUT_CLOCK');
rejected('coverage after source time',s=>s.coverage.to=at(1),'INPUT_COVERAGE');
rejected('incomplete trade feed cannot imply zero',s=>s.coverage.complete=false,'INPUT_COVERAGE');
rejected('missing expected episode',s=>s.episodes.length=0,'MANIFEST_COUNT');
rejected('episode ID duplicates across revisions',s=>{s.episodes.push({...s.episodes[0],revision:'r2'});s.coverage.manifestCount=2},'EPISODE_ID');
rejected('currency inconsistent with canonical listing',s=>s.episodes[0].currency='USD','EPISODE_ID');
rejected('unqualified ticker identity',s=>s.episodes[0].listingId='000001','EPISODE_ID');
rejected('future or out of coverage closing',s=>s.episodes[0].closeAt=at(1),'EPISODE_CLOCK');
rejected('closing before opening',s=>s.episodes[0].openAt=at(-20),'EPISODE_CLOCK');
rejected('numeric strings are not amounts',s=>s.episodes[0].feesMinor='3','EPISODE_NET');
rejected('rounded or fabricated costs cannot alter net',s=>s.episodes[0].netMinor=18,'EPISODE_NET');
rejected('invalid quote cannot enter portfolio',s=>s.holdings[0].quoteAt=at(1),'HOLDING_VALUE');
rejected('holding duplicate across accounts',s=>s.holdings.push({...s.holdings[0]}),'HOLDING_ID');
rejected('malformed holding coverage',s=>s.holdingCoverage.complete='true','HOLDING_COVERAGE');
test('future decision does not enter grouping; future context does not enter holding advice',()=>{
 const s=make();s.episodes[0].decision.availableAt=at(-119);s.holdings[0].context.availableAt=at(1);
 const out=run(s);a.deepEqual(out.episodes[0].decision,{style:'unknown',regime:'unknown',industry:'unknown',theme:'unknown',availableAt:null,ref:null});
 a.equal(out.holdings[0].context,null);
});
test('future entry, ex post stop and mismatching peak are omitted independently',()=>{
 const s=make(),r=s.episodes[0].review;r.entry.availableAt=at(-100);r.stop.planAt=at(-75);r.exit.returnAtExit=0.4;
 const out=run(s);a.deepEqual(out.episodes[0].review,{adds:r.adds});
});
test('future follow-up is stripped without losing known exit',()=>{
 const s=make();s.episodes[0].review.exit.followupAsOf=at(1);
 const x=run(s).episodes[0].review.exit;a.equal(x.returnAtExit,0.2);a.equal(x.followupReturn,undefined);
});
test('future or duplicate add evidence cannot become loss escalation evidence',()=>{
 const s=make();const adds=s.episodes[0].review.adds;adds.push({...adds[0],ref:'same-time'},{at:at(-55),knownAt:at(-54),ref:'after',unrealizedReturnBefore:-0.5});
 a.equal(run(s).episodes[0].review.adds,undefined);
});
test('model and episode comparison timing fail closed independently',()=>{
 const s=make();s.episodes[0].comparison.registeredAt=at(-119);s.models[0].readyAt=at(1);
 const out=run(s);a.equal(out.episodes[0].comparison,undefined);a.deepEqual(out.models,[]);
});
test('even malformed duplicate opportunity suppresses apparently valid model',()=>{
 const s=make();s.models.push({opportunityId:'opp-1',knownAt:at(1)});a.deepEqual(run(s).models,[]);
});
test('extras and untrusted UI presentation text cannot reach normalized evidence',()=>{
 const s=make();s.episodes[0].account='never-project';s.holdings[0].context.password='never-project';s.episodes[0].decision.industry='<img>';
 const out=run(s);a.equal(JSON.stringify(out).includes('never-project'),false);a.equal(out.episodes[0].decision.industry,'unknown');
});
test('adds coverage flag preserves only entirely checked lists including genuinely empty',()=>{
 const s=make(),r=s.episodes[0].review;r.addsComplete=true;
 a.equal(run(s).episodes[0].review.addsComplete,true);
 r.adds.push({...r.adds[0],at:at(-45),knownAt:at(-44)});
 let out=run(s).episodes[0].review;a.equal(out.adds.length,1);a.equal(out.addsComplete,undefined);
 r.adds=[];out=run(s).episodes[0].review;a.deepEqual(out.adds,[]);a.equal(out.addsComplete,true);
 delete r.adds;a.equal(run(s).episodes[0].review.addsComplete,undefined);
});
test('entry is inclusive, stop plan must predate breach, exit close instant must be known',()=>{
 const s=make(),r=s.episodes[0].review;r.stop.planAt=r.stop.breachAt=s.episodes[0].closeAt;
 a.equal(run(s).episodes[0].review.stop,undefined);
 r.stop.planAt-=1;a.ok(run(s).episodes[0].review.stop);
 r.exit.asOf=s.episodes[0].closeAt+1;
 a.equal(run(s).episodes[0].review.exit,undefined);
});
