'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {createLocalHost,createLocalView}=require('../tools/local-private-reports/fixture-binding.cjs');
const {createCoachBridge}=require('../server/personal-coach/coach-bridge.cjs');
const {createCoachRefresh}=require('../server/personal-coach/refresh-runtime.cjs');
const {createPerformancePublisher}=require('../server/strategy-review/performance-publisher.cjs');
const {seal,evaluate}=require('../server/strategy-review/strategy-review.cjs');
const {sealCohort,contextDigest}=require('../server/strategy-review/cohort-review.cjs');
const T=Date.parse('2026-01-15T00:00:00Z'), iso=v=>new Date(v).toISOString();
const deferred=()=>{let done;const promise=new Promise(x=>done=x);return {promise,done};};
const S={owner:'owner-canary',account:'a-canary',generation:'A1',expiresAt:T+10000};
const B={owner:'other-canary',account:'b-canary',generation:'B1',expiresAt:T+10000};
const isoEnd=iso(T+20000);
const strategy=(symbol='MOCK-A')=>({schemaVersion:1,status:'ready',source:'backtest',asOf:iso(T),expiresAt:isoEnd,
 reviewPolicy:{schemaVersion:1,model:'simulated-ohlcv',manifestDigest:'a'.repeat(64),minClosed:1,minDays:1,minSymbols:1},resultRevision:'b'.repeat(64),
 records:[{symbol,account:'private-canary'}],token:'private-canary'});
const coach=()=>({schemaVersion:1,status:'ready',source:'synthetic',asOf:T,expiresAt:T+20000,
 report:{periods:[],habits:[],holdings:[],comparisons:[],warnings:[],ledger:'private-canary'},owner:'private-canary'});
function fixture(over={}){
 let time=T,scope={...S},session='test-session',allowed=true;
 const inc={performance:0,coach:0};
 const host=createLocalHost({
  now:()=>time,resolve:async id=>id===session?scope:null,authorize:async()=>allowed,
  readers:{performance:async()=>{inc.performance++;return strategy(scope===B?'MOCK-B':'MOCK-A');},
    coach:async()=>{inc.coach++;return coach();}},...over.host
 });
 const view=createLocalView({now:()=>time,currentGeneration:()=>scope?.generation,
  read:over.read??((kind,x)=>host(kind,{...x,session})),
 });
 return {host,view,inc,p:view.globals.MYInvestStrategyPerformanceSourceV1,c:view.globals.MYInvestCoachSourceV1,
  advance:ms=>time+=ms,switch:next=>scope=next,deny:()=>allowed=false};
}
test('read-only view: explicit selected route only, no calls on open, snapshot minimization and defensive copy',async()=>{
 const f=fixture();a.deepEqual(f.inc,{performance:0,coach:0});a.equal(f.view.open(),true);
 a.equal(f.p.getSnapshot(),null);a.deepEqual(f.inc,{performance:0,coach:0});
 a.equal(await f.view.refresh('performance'),'ready');
 a.deepEqual(f.inc,{performance:1,coach:0});a.equal(f.p.getSnapshot().expiresAt,iso(S.expiresAt));
 const snap=f.p.getSnapshot();snap.records[0].symbol='mutated';a.equal(f.p.getSnapshot().records[0].symbol,'MOCK-A');
 a.doesNotMatch(JSON.stringify(f.p.getSnapshot()),/private-canary|owner-canary|a-canary/);
 a.equal(await f.view.refresh('coach'),'ready');
 a.equal(f.c.getSnapshot().expiresAt,S.expiresAt);
 a.doesNotMatch(JSON.stringify(f.c.getSnapshot()),/private-canary|owner-canary|a-canary/);
 const hostResult=await f.host('coach',{session:'test-session',generation:'A1'});
 a.equal(hostResult.status,'ready');a.doesNotMatch(JSON.stringify(hostResult),/private-canary|owner-canary|a-canary/);
});
test('read-only host: missing / wrong session, stale generation, unrecognized kind and denied permission fail before readers',async()=>{
 const f=fixture();
 for(const [k,id,gen] of [['unknown','test-session','A1'],['coach',null,'A1'],['performance','unknown','A1'],['coach','test-session','B1']]){
  a.equal((await f.host(k,{session:id,generation:gen})).status,'unavailable');
 }
 f.deny();a.equal((await f.host('coach',{session:'test-session',generation:'A1'})).status,'unavailable');
 a.deepEqual(f.inc,{performance:0,coach:0});
});
test('read-only host: same session cannot return another account/owner or generation after pending reader',async()=>{
 for(const change of [{...S,account:'changed-account'},{...S,owner:'changed-owner'},{...S,generation:'A2'},null]){
  const entered=deferred(),end=deferred();let scope=S;
  const h=createLocalHost({resolve:async()=>scope,authorize:async()=>true,now:()=>T,
   readers:{coach:async()=>{entered.done();return end.promise;},performance:async()=>strategy()}});
  const pending=h('coach',{session:'test-session',generation:'A1'});
  await entered.promise;scope=change;end.done(coach());a.equal((await pending).status,'unavailable');
 }
});
test('revocation or expiry while the same backend reader is pending is denied on release',async()=>{
 for(const expire of [false,true]){
  const entered=deferred(),end=deferred();let allow=true,t=T;
  const h=createLocalHost({resolve:async()=>S,authorize:async()=>allow,now:()=>t,
   readers:{coach:async()=>{entered.done();return end.promise;},performance:async()=>strategy()}});
  const pending=h('coach',{session:'test-session',generation:'A1'});
  await entered.promise;if(expire)t=S.expiresAt;else allow=false;
  end.done(coach());a.equal((await pending).status,'unavailable');
 }
});
test('account switch and new session never reuse old snapshots; session deadline caps both leases',async()=>{
 const f=fixture();f.view.open();
 await Promise.all(['coach','performance'].map(f.view.refresh));
 f.switch(B);a.equal(f.c.getSnapshot(),null);a.equal(f.p.getSnapshot(),null);
 a.equal(await f.view.refresh('performance'),'unavailable');
 f.view.open();a.equal(await f.view.refresh('performance'),'ready');a.equal(f.p.getSnapshot().records[0].symbol,'MOCK-B');
 a.equal(await f.view.refresh('coach'),'ready');
 f.advance(10000);a.equal(f.p.getSnapshot(),null);a.equal(f.c.getSnapshot(),null);
});
test('logout through either source aborts both lanes; late callbacks cannot repaint reopened same generation',async()=>{
 const reads=[],f=fixture({read:(kind,args)=>{const d=deferred();reads.push({kind,args,...d});return d.promise;}});
 f.view.open();const first=f.view.refresh('coach'),other=f.view.refresh('performance');
 a.equal(first,f.view.refresh('coach'));await Promise.resolve();a.equal(reads.length,2);
 f.p.clear();a.ok(reads.every(x=>x.args.signal.aborted));a.equal(f.p.getSnapshot(),null);a.equal(f.c.getSnapshot(),null);
 f.view.open();const fresh=f.view.refresh('performance');await Promise.resolve();
 reads[2].done(strategy('NEW-ONLY'));a.equal(await fresh,'ready');
 reads[0].done(coach());reads[1].done(strategy('OLD-ONLY'));
 a.equal(await first,'unavailable');a.equal(await other,'unavailable');
 a.equal(f.p.getSnapshot().records[0].symbol,'NEW-ONLY');a.equal(f.c.getSnapshot(),null);
});
test('one lane can settle while another waits; malformed or rejected data never substitutes an old report',async()=>{
 let error=false;const slow=deferred(),f=fixture({read:async k=>{
  if(k==='coach')return slow.promise;
  if(error)throw Error('private-canary');return strategy();
 }});
 f.view.open();const pending=f.view.refresh('coach');
 a.equal(await f.view.refresh('performance'),'ready');a.equal(f.c.getSnapshot(),null);
 error=true;a.equal(await f.view.refresh('performance'),'unavailable');a.equal(f.p.getSnapshot(),null);
 slow.done({status:'bogus',private:'canary'});a.equal(await pending,'unavailable');a.equal(f.c.getSnapshot(),null);
});
test('coach rehearsal explicitly refuses an actual-source report',async()=>{
 const f=fixture({host:{readers:{coach:async()=>({...coach(),source:'actual'}),performance:async()=>strategy()}}});
 f.view.open();a.equal(await f.view.refresh('coach'),'unavailable');a.equal(f.c.getSnapshot(),null);
});
test('existing strategy publisher and coach read runtime hand their summaries to the existing view sources',async()=>{
 const day=Date.parse('2026-01-05T00:00:00Z'),session='test-session';
 const context={regime:'risk-on',role:'leader',industry:'tech',theme:'chips',refId:'fixture',availableAt:day-1};
 const listingId='KR:KRX:000001';
 const plan=seal({id:'fixture',listingId,market:'KR',currency:'KRW',mode:'swing',intent:'candidate',strategyVersion:'fixture-v1',recordedAt:day,
  evidenceCutoff:day-1,evidenceRefs:[{id:'fixture',sha256:contextDigest(context),availableAt:day-1}],horizon:1,stop:90,target:110,buyCostBps:10,sellCostBps:20});
 const openAt=day+86400000,closeAt=openAt+23400000,tradeDay='2026-01-06';
 const proof={sessions:[{day:tradeDay,market:'KR',openAt,closeAt}],
  bars:[{listingId,currency:'KRW',day:tradeDay,open:100,high:105,low:95,close:104,availableAt:closeAt,final:true}],
  asOf:T,calendarVerified:true,priceBasisVerified:true};
 const manifest=sealCohort({studyId:'fixture-study',policyVersion:'fixture-v1',from:day,to:openAt+86400000,minClosed:1,minDays:1,minSymbols:1,stressBps:10,entries:[{snapshot:plan,context}]});
 const publisher=createPerformancePublisher({authenticate:async id=>id===session?S.owner:null,
  authorizeView:async()=>true,resolveStudy:async()=>({manifest,results:[evaluate(plan,proof)],proofs:{fixture:proof},validUntil:T+20000}),
  attestManifest:async()=>true,attestResult:async()=>true,now:()=>T});
 const ledger={readForAnalysis:async(owner,account)=>{a.deepEqual([owner,account],[S.owner,S.account]);return {status:'available',start:1,end:T-1,openingFlat:true,fills:[]};}};
 const publish=createCoachBridge({ledger,authenticate:async id=>id===session?S.owner:null,resolveAccount:async()=>S.account,authorize:async()=>true,
  readFacts:async(_o,_a,{revision,asOf})=>({revision,source:'synthetic',asOf,expiresAt:T+20000,metadata:[],holdingCoverage:{complete:true,asOf},holdings:[]}),attest:async()=>true,now:()=>T});
 let syncs=0;const coachRuntime=createCoachRefresh({ledger,loadWork:async()=>({session,scope:S,requiredEnd:T-1,syncDue:false}),
  resolveScope:async()=>S,authorize:async()=>true,sync:async()=>{syncs++;throw Error('unexpected collection');},publish,now:()=>T});
 const f=fixture({host:{readers:{performance:publisher,coach:coachRuntime.read}}});f.view.open();
 a.equal(await f.view.refresh('coach'),'unavailable');
 a.equal((await coachRuntime.tick()).status,'ready'); // seeds local fixture only, not triggered by a UI read
 a.equal(await f.view.refresh('coach'),'ready');a.equal(syncs,0);
 a.equal(await f.view.refresh('performance'),'ready');
 a.equal(f.p.getSnapshot().records[0].symbol,listingId);a.match(f.p.getSnapshot().resultRevision,/^[0-9a-f]{64}$/);
 const r=f.p.getSnapshot();
 const digest=require('node:crypto').createHash('sha256').update(JSON.stringify({reviewPolicy:r.reviewPolicy,records:r.records})).digest('hex');
 a.equal(r.resultRevision,digest,'the actual publisher revision still matches projected fields');
 a.deepEqual(f.c.getSnapshot().report.fillSummary,[]);
 coachRuntime.invalidate();a.equal(await f.view.refresh('coach'),'unavailable');a.equal(f.c.getSnapshot(),null);
 a.equal(f.p.getSnapshot().records[0].symbol,listingId);
});
test('session invalidation from a source subscriber does not report successful publication',async()=>{
 const f=fixture();f.view.open();
 const off=f.p.subscribe(()=>{if(f.p.getSnapshot())f.p.clear();});
 a.equal(await f.view.refresh('performance'),'unavailable');
 a.equal(f.p.getSnapshot(),null);off();
});
test('view fixture rejects real-source coach data even if the injected adapter returns it directly',async()=>{
 const f=fixture({read:async()=>({...coach(),source:'actual'})});f.view.open();
 a.equal(await f.view.refresh('coach'),'unavailable');a.equal(f.c.getSnapshot(),null);
});
