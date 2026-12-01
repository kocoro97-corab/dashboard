'use strict';
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {openPrivateMarketStore}=require('../server/private-market-sqlite-v1.cjs');
const {createHash}=require('node:crypto');
const {createStudyProtocol,validatePlan}=require('../server/strategy-review/study-protocol.cjs');
const {sealCohort,contextDigest}=require('../server/strategy-review/cohort-review.cjs');
const {seal,evaluate}=require('../server/strategy-review/strategy-review.cjs');
const {sealIntraday,evaluateIntraday}=require('../server/strategy-review/intraday-review.cjs');
const d=n=>Date.UTC(2026,0,n),sha=c=>c.repeat(64);
const grid=(mode='swing')=>createHash('sha256').update(JSON.stringify([11,12].map(n=>JSON.stringify(['KR',mode,d(n)])).sort())).digest('hex');
const plan={studyId:'synthetic-study',policyVersion:'p1',universePolicyDigest:sha('a'),trainStarts:d(1),trainEnds:d(3),trainLabelsThrough:d(4),validationStarts:d(6),validationEnds:d(8),validationLabelsThrough:d(9),testStarts:d(11),testEnds:d(15),testLabelsThrough:d(18),embargoMs:86400000,variants:[{id:'base',configDigest:sha('b')},{id:'new',configDigest:sha('c')}],baseline:'base',trialBudget:3,minClosed:2,minDays:2,minSymbols:2,stressBps:10,decisionGridDigest:grid()};
const selection={chosen:'new',trainingEvidenceDigest:sha('d'),validationEvidenceDigest:sha('e'),trials:plan.variants.map((v,i)=>({trialId:'trial'+i,variant:v.id,configDigest:v.configDigest,evidenceDigest:sha('f'),status:'completed'}))};
function bundle(p=plan){
 const rosters=[11,12].map((n,i)=>({market:'KR',mode:'swing',recordedAt:d(n),availableAt:d(n)-1,revision:'historical-revision',pointInTime:true,includesDelisted:true,members:[{listingId:'KR:KRX:00000'+(i+1),eligible:true},{listingId:'KR:KRX:999999',eligible:false}]}));
 const variants=p.variants.map(v=>{const entries=[],results=[];for(const r of rosters){const {recordedAt}=r,listingId=r.members[0].listingId,context={regime:'risk-on',role:'leader',industry:'tech',theme:'chips',refId:'ctx',availableAt:r.availableAt};const s=seal({id:v.id+listingId,listingId,market:'KR',currency:'KRW',mode:'swing',intent:'candidate',strategyVersion:v.id,recordedAt,evidenceCutoff:r.availableAt,evidenceRefs:[{id:'ctx',sha256:contextDigest(context),availableAt:r.availableAt}],horizon:1,stop:90,target:v.id==='base'?104:108,buyCostBps:10,sellCostBps:20});const openAt=recordedAt+86400000,closeAt=openAt+23400000,day=new Date(openAt).toISOString().slice(0,10);entries.push({snapshot:s,context});results.push(evaluate(s,{sessions:[{day,market:'KR',openAt,closeAt}],bars:[{day,listingId,currency:'KRW',open:100,high:109,low:95,close:105,availableAt:closeAt,final:true}],asOf:p.testLabelsThrough,calendarVerified:true,priceBasisVerified:true}));}return {id:v.id,configDigest:v.configDigest,manifest:sealCohort({studyId:p.studyId,policyVersion:p.policyVersion,from:p.testStarts,to:p.testEnds,minClosed:p.minClosed,minDays:p.minDays,minSymbols:p.minSymbols,stressBps:p.stressBps,entries}),results};});return {rosters,variants};
}
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'study-v6-'));
 const journalDir=fs.mkdtempSync(path.join(os.tmpdir(),'study-v6-ledger-'));
 const file=path.join(dir,'market-private.sqlite'),backup=path.join(dir,'pre-test.sqlite');
 let storage=openPrivateMarketStore(dir),journal=openPrivateMarketStore(journalDir);
 const f={time:d(5),allow:true,selectionProof:true,testProof:true,reportRights:true,reads:0,data:bundle(),read:async()=>f.data};
 f.reserve=(owner,{start,end})=>journal.transaction(async tx=>{
  const k='fixture:'+owner,r=await tx.get(k)??[];
  if(r.some(x=>start<=x.end&&end>=x.start))return false;
  await tx.put(k,[...r,{start,end}]);return true;
 });
 f.options=()=>({storage,now:()=>f.time,authorize:async()=>f.allow,attestSelection:async()=>f.selectionProof,reserveHoldout:f.reserve,readTest:async()=>{f.reads++;return f.read();},attestTestBundle:async()=>f.testProof,authorizeReport:async()=>f.reportRights});
 f.make=()=>createStudyProtocol(f.options());
 f.reopen=async()=>{await storage.close();await journal.close();storage=openPrivateMarketStore(dir);journal=openPrivateMarketStore(journalDir);};
 f.backup=()=>{fs.copyFileSync(file,backup);fs.chmodSync(backup,0o600);};
 f.restore=async()=>{await storage.close();await journal.close();fs.copyFileSync(backup,file);storage=openPrivateMarketStore(dir);journal=openPrivateMarketStore(journalDir);};
 t.after(async()=>{await storage.close();await journal.close();for(const x of [dir,journalDir])fs.rmSync(x,{recursive:true,force:true});});
 return f;
}
async function ready(t,p=plan){const f=fixture(t),s=f.make();await s.register('a',p);f.time=d(10);await s.freeze('a',p.studyId,selection);f.time=d(18);return {f,s};}
const id=plan.studyId;
for(const [name,patch,reason] of [['overlap',{validationStarts:d(4)},'SPLIT'],['embargo',{embargoMs:3*86400000},'EMBARGO'],['duplicate variants',{variants:[plan.variants[0],plan.variants[0]]},'VARIANTS'],['budget',{trialBudget:1},'BUDGET'],['sample',{minClosed:0},'SAMPLE'],['bad date',{testStarts:NaN},'CLOCK']])test(name,()=>a.throws(()=>validatePlan({...plan,...patch}),new RegExp(reason)));
test('paired baseline and improvement with actual evaluator, no profitability certification',async t=>{const {f,s}=await ready(t),r=await s.evaluateOnce('a',id);a.equal(r.screened,4);a.equal(r.eligible,2);a.equal(r.paired.matchedClosed,2);a.ok(r.paired.meanNetDelta>0);a.ok(r.paired.stressMeanDelta>0);a.equal(f.reads,1);a.equal(r.conclusion,'descriptive-only-no-superiority-or-live-trade-claim');await f.reopen();const n=f.make();a.deepEqual(await n.readReport('a',id),r);await a.rejects(n.evaluateOnce('a',id),/CONSUMED/);a.equal(f.reads,1);});
test('late registration denied',async t=>{const f=fixture(t);f.time=d(6);await a.rejects(f.make().register('a',plan),/LATE/);});
test('new study id cannot reopen reserved interval; owner isolation',async t=>{const f=fixture(t),s=f.make();await s.register('a',plan);await a.rejects(s.register('a',{...plan,studyId:'other'}),/OVERLAP/);a.equal(await s.status('b',id),null);await s.register('b',plan);});
test('early and late freeze, denied proof',async t=>{const f=fixture(t),s=f.make();await s.register('a',plan);await a.rejects(s.freeze('a',id,selection),/CLOCK/);f.time=d(10);f.selectionProof=false;await a.rejects(s.freeze('a',id,selection),/UNATTESTED/);f.time=d(11);await a.rejects(s.freeze('a',id,selection),/CLOCK/);});
for(const [name,patch,reason] of [['unknown chosen',{chosen:'unknown'},'SELECTION'],['missing trial',{trials:selection.trials.slice(1)},'COVERAGE'],['duplicate trial',{trials:[...selection.trials,selection.trials[0]]},'TRIAL'],['unregistered config',{trials:[{...selection.trials[0],configDigest:sha('0')},selection.trials[1]]},'TRIAL'],['excess trials',{trials:[...selection.trials,...selection.trials]},'SELECTION']])test(name,async t=>{const f=fixture(t),s=f.make();await s.register('a',plan);f.time=d(10);await a.rejects(s.freeze('a',id,{...selection,...patch}),new RegExp(reason));});
test('cannot read early or before freeze',async t=>{const f=fixture(t),s=f.make();await s.register('a',plan);await a.rejects(s.evaluateOnce('a',id),/NOT_FROZEN/);f.time=d(10);await s.freeze('a',id,selection);await a.rejects(s.evaluateOnce('a',id),/NOT_READY/);a.equal(f.reads,0);});
test('two simultaneous readers only one access',async t=>{const {f,s}=await ready(t);const rs=await Promise.allSettled([s.evaluateOnce('a',id),s.evaluateOnce('a',id)]);a.equal(rs.filter(x=>x.status==='fulfilled').length,1);a.equal(f.reads,1);});
test('reader failure burns holdout across restart',async t=>{const {f,s}=await ready(t);f.read=async()=>{throw Error('synthetic outage');};await a.rejects(s.evaluateOnce('a',id),/outage/);await f.reopen();a.equal((await f.make().status('a',id)).state,'consumed');await a.rejects(f.make().evaluateOnce('a',id),/CONSUMED/);a.equal(f.reads,1);});
for(const [name,mutate,reason] of [['no historical delisted evidence',b=>b.rosters[0].includesDelisted=false,'ROSTER_PROOF'],['future universe',b=>b.rosters[0].availableAt=d(12),'ROSTER_PROOF'],['missing roster member',b=>b.rosters[0].members[0].eligible=false,'TEST_ROSTER'],['extra eligible member',b=>b.rosters[0].members[1].eligible=true,'ROSTER_MISSING'],['config drift',b=>b.variants[1].configDigest=sha('0'),'FROZEN_VARIANT'],['missing result',b=>b.variants[1].results.pop(),'INCOMPLETE'],['future label',b=>b.variants[1].results[0].asOf=d(19),'RESULT_ID_OR_TIME'],['tampered returns',b=>b.variants[1].results[0].netReturn=0.9,'RETURN_MISMATCH']])test(name,async t=>{const {f,s}=await ready(t);mutate(f.data);await a.rejects(s.evaluateOnce('a',id),new RegExp(reason));a.equal((await s.status('a',id)).state,'consumed');});
test('test proof denial consumes attempt, no report',async t=>{const {f,s}=await ready(t);f.testProof=false;await a.rejects(s.evaluateOnce('a',id),/UNATTESTED/);await a.rejects(s.readReport('a',id),/NOT_READY/);});
test('report rights rechecked on every read',async t=>{const {f,s}=await ready(t);await s.evaluateOnce('a',id);f.reportRights=false;await a.rejects(s.readReport('a',id),/REPORT_DENIED/);f.allow=false;await a.rejects(s.status('a',id),/DENIED/);});
test('small sample suppresses paired delta',async t=>{const f=fixture(t),s=f.make(),p={...plan,minClosed:3};f.data=bundle(p);await s.register('a',p);f.time=d(10);await s.freeze('a',id,selection);f.time=d(18);a.equal((await s.evaluateOnce('a',id)).paired.meanNetDelta,null);});
test('different completion status withholds paired gain, retains denominator',async t=>{const {f,s}=await ready(t);const r=f.data.variants[1].results[0];f.data.variants[1].results[0]={...r,status:'no-trade',netReturn:null,reason:'OPEN_OUTSIDE_PLAN'};const result=await s.evaluateOnce('a',id);a.equal(result.paired.discordant,1);a.equal(result.paired.meanNetDelta,null);a.equal(result.eligible,2);});
test('unrecognized selection fields rejected',async t=>{const f=fixture(t),s=f.make();await s.register('a',plan);f.time=d(10);await a.rejects(s.freeze('a',id,{...selection,unregistered:'not allowed'}),/SELECTION/);});

test('restoring a frozen SQLite backup cannot reuse an independently reserved holdout',async t=>{
 const {f,s}=await ready(t);f.backup();
 await s.evaluateOnce('a',id);await f.restore();
 const n=f.make();a.equal((await n.status('a',id)).state,'frozen');
 await a.rejects(n.evaluateOnce('a',id),/STUDY_HOLDOUT_RESERVATION_DENIED/);
 a.equal(f.reads,1);a.equal((await n.status('a',id)).state,'consumed');
});
test('missing or unavailable independent reservation cannot invoke the reader',async t=>{
 const {f}=await ready(t);
 a.throws(()=>createStudyProtocol({...f.options(),reserveHoldout:undefined}),/STUDY_CONFIG/);
 f.reserve=async()=>{throw Error('synthetic reservation outage');};
 await a.rejects(f.make().evaluateOnce('a',id),/outage/);a.equal(f.reads,0);
 await f.reopen();await a.rejects(f.make().evaluateOnce('a',id),/CONSUMED/);a.equal(f.reads,0);
});
function intradayBundle(change){
 const b=bundle(),step=60000;
 b.rosters.forEach(r=>{r.mode='intraday';});
 for(const v of b.variants){
  const entries=v.manifest.payload.entries.map(({snapshot,context},i)=>{
   const {recordedAt:t}=snapshot.signal;
   const trigger={kind:'breakout',level:101,minVolume:100,minTurnover:100};
   if(v.id==='new')Object.assign(trigger,change);
   const s=sealIntraday({...snapshot.signal,mode:'intraday',intervalMinutes:1,trigger,quantity:1,maxParticipationBps:100,buySlippageBps:10,sellSlippageBps:20,entryDeadline:t+6*step});
   const session={day:new Date(t).toISOString().slice(0,10),market:'KR',openAt:t,closeAt:t+6*step};
   const bars=Array.from({length:6},(_,slot)=>({listingId:s.signal.listingId,currency:'KRW',openAt:t+slot*step,closeAt:t+(slot+1)*step,open:100,high:103,low:99,close:102,volume:10000,turnover:1000000,availableAt:t+(slot+1)*step,final:true}));
   v.results[i]=evaluateIntraday(s,{session,bars,asOf:plan.testLabelsThrough,calendarVerified:true,priceBasisVerified:true,analysisAllowed:true});
   a.equal(v.results[i].status,'closed');
   return {snapshot:s,context};
  });
  v.manifest=sealCohort({...v.manifest.payload,entries});
 }
 return b;
}
for(const [name,change] of [['kind',{kind:'pullback'}],['volume',{minVolume:200}],['turnover',{minTurnover:200}],['level',{level:102}]]){
 test('different entry '+name+' keeps descriptive reports but withholds paired delta',async t=>{
  const {f,s}=await ready(t,{...plan,decisionGridDigest:grid('intraday')});f.data=intradayBundle(change);
  const r=await s.evaluateOnce('a',id);a.equal(r.eligible,2);a.equal(r.paired.nonComparable,2);a.equal(r.paired.meanNetDelta,null);a.equal(r.paired.stressMeanDelta,null);a.equal(r.baseline.total,2);a.equal(r.chosen.total,2);
 });
}
test('independent reservation is owner-wide, not bypassed by a new study ID on restore',async t=>{
 const f=fixture(t),s=f.make();f.backup();
 await s.register('a',plan);f.time=d(10);await s.freeze('a',id,selection);
 f.time=d(18);await s.evaluateOnce('a',id);await f.restore();
 const p={...plan,studyId:'different-study'},n=f.make();f.data=bundle(p);
 f.time=d(5);await n.register('a',p);await n.register('b',p);
 f.time=d(10);await n.freeze('a',p.studyId,selection);await n.freeze('b',p.studyId,selection);
 f.time=d(18);await a.rejects(n.evaluateOnce('a',p.studyId),/HOLDOUT_RESERVATION_DENIED/);
 a.equal(f.reads,1);await n.evaluateOnce('b',p.studyId);a.equal(f.reads,2);
});

test('whole missing decision group cannot be hidden by matching omissions across variants',async t=>{
 const {f,s}=await ready(t);
 f.data.rosters.pop();
 for(const v of f.data.variants){v.results.pop();v.manifest=sealCohort({...v.manifest.payload,entries:v.manifest.payload.entries.slice(0,1)});}
 await a.rejects(s.evaluateOnce('a',id),/STUDY_TEST_GRID/);
});
test('preregistered grid order independent',async t=>{
 const {f,s}=await ready(t);f.data.rosters.reverse();
 a.equal((await s.evaluateOnce('a',id)).decisionGroups,2);
});
