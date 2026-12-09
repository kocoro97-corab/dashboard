import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {attachMarketResourceCron,ordinaryCadenceCapacity,ordinaryOutcome} from './market-cron-resource-overlay.mjs';
import {FREE_DAILY_LIMITS} from './cf-free-usage-snapshot.mjs';
const D=86400000,M=60000;
const start=Date.parse('2026-12-08T00:00:00Z');
function setup(t,{headroom=1000,closeActive=false,verified=true,lanes=['KR-index','US-index'],priorities={},outcomes=null,pilot=false,partial=false,planFactory,ctx,writerFixture=false}={}){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(readFileSync(new URL('./shared-state.sql',import.meta.url),'utf8'));
 if(writerFixture)db.exec('CREATE TABLE public_market_index_observations_v1(snapshot_key TEXT PRIMARY KEY,payload TEXT,sha256 TEXT)');
 const binding={prepare:sql=>({bind:(...args)=>({
  first:async()=>db.prepare(sql.replaceAll(/\?\d+/g,'?')).get(...args)??null,
  run:async()=>{const result=db.prepare(sql.replaceAll(/\?\d+/g,'?')).run(...args);return {success:true,meta:{changes:result.changes,rows_read:0,rows_written:result.changes}}}
 })})};
 let at=start+M,period=start,operating=true,needed=true;
 const calls=[],events=[];
 const env={MARKET_D1:binding,MYINVEST_MARKET_CRON_MODE:'bounded-existing-dev'};
 const promise=()=>attachMarketResourceCron({fetch:()=>Response.json({legacy:true}),scheduled:async()=>{events.push('close');
  return {status:'finished',markets:[{market:'KR',status:closeActive?'deferred-capacity':'idle'},{market:'US',status:'denied'}],queryBudget:{used:10,admitted:0,blocked:0}};}},
 {now:()=>at,allowUnmeasuredPilot:pilot,allowMeteredWrites:writerFixture,loadUsage:async()=>{events.push('resources');return {sample:{plan:'workers-free',scope:'account',evidence:verified?'complete-or-bounded-upper-tally':'estimate',
  periodStart:period,through:at,measuredAt:at,metrics:Object.entries(FREE_DAILY_LIMITS).slice(0,partial?1:3).map(([name,limit])=>({name,used:limit-headroom,concurrentUpper:0}))},
  policy:Object.fromEntries(Object.keys(FREE_DAILY_LIMITS).map(name=>[name,{requiredRemaining:10,perJobUpper:10}]))}},
 planOrdinary:planFactory??(async()=>lanes.map(key=>({key,priority:priorities[key]??1,authorized:true,operating,needsUpdate:needed,boundedExistingProvider:key==='KR-nh-daily',run:async()=>{calls.push(key);return outcomes?.shift()}})))});
 return {tick:()=>promise().scheduled({cron:'*/5 * * * *',scheduledTime:at},env,ctx),calls,events,
 now:()=>at,setTime:v=>{at=v},sql:db,setDay:v=>{period=v},stop:()=>{operating=false},idle:()=>{needed=false},env,
 read:key=>JSON.parse(db.prepare('SELECT v FROM ic6_state WHERE k=?').get('ordinary-cron-cadence-v1:'+key)?.v??'null')};
}
test('five-minute invocations preserve close-first order and durable 30 minute independent cadence',async t=>{
 const f=setup(t);await f.tick();assert.deepEqual(f.events,['close','resources']);assert.deepEqual(f.calls,['KR-index']);
 f.setTime(start+6*M);await f.tick();assert.deepEqual(f.calls,['KR-index','US-index']);
 f.setTime(start+11*M);await f.tick();assert.equal(f.calls.length,2);
 f.setTime(start+31*M);await f.tick();assert.equal(f.calls.length,3);
});
test('near reserve uses 60 minutes; no confirmed headroom or active close means no ordinary run',async t=>{
 const f=setup(t,{headroom:25,lanes:['KR-index']});assert.equal((await f.tick()).ordinary.gapMode,'conserve');
 f.setTime(start+31*M);await f.tick();assert.equal(f.calls.length,1);
 f.setTime(start+61*M);await f.tick();assert.equal(f.calls.length,2);
 for(const opts of [{headroom:19},{closeActive:true},{verified:false}]){
  const g=setup(t,opts);assert.equal((await g.tick()).ordinary.status,'held');assert.equal(g.calls.length,0);
 }
});
test('UTC day rollover rejects previous-day proof until fresh evidence, and inactive/unchanged work stays off',async t=>{
 const f=setup(t);f.setTime(start+D+M);assert.equal((await f.tick()).ordinary.reason,'USAGE_STALE_OR_WRONG_UTC_DAY');
 f.setDay(start+D);f.idle();assert.equal((await f.tick()).ordinary.status,'idle');assert.equal(f.calls.length,0);
});
test('external binding remains opt-in and does not generate faux Cloudflare row analytics',async t=>{
 const f=setup(t);const r=await f.tick();
 assert.equal(r.ordinary.physicalProviderCalls,null);assert.equal(r.ordinary.d1.d1Rows.complete,false);assert.ok(r.ordinary.d1.d1Rows.unknown>=1);
 f.env.MYINVEST_MARKET_CRON_MODE='off';assert.equal((await f.tick()).ordinary.reason,'CRON_OR_BINDING_UNVERIFIED');
});
test('resource diagnostics distinguish authenticated actuals, estimate and missing days',async()=>{
 const {describeWorkerUsage}=await import('./market-cron-resource-overlay.mjs');
 const p={issuer:'cloudflare-account-analytics',verified:true};
 const v=describeWorkerUsage({nowMs:start+M,sample:{...p,dayStart:start,through:start,metrics:{'worker-requests':91}},
  completeDays:[{...p,complete:true,dayStart:start-D,metrics:{'d1-reads':13}},{...p,complete:true,dayStart:start-8*D,metrics:{'d1-reads':17}}],
  internalEstimates:{'worker-cpu-ms':5}});
 assert.equal(v.nextResetUtc,start+D);assert.equal(v.today.values['worker-requests'],91);
 assert.equal(v.today.values['worker-cpu-ms'],null);assert.equal(v.estimates.values['worker-cpu-ms'],5);
 assert.deepEqual(v.last7['d1-reads'],{days:1,value:13});assert.deepEqual(v.last30['d1-reads'],{days:2,value:15});
 assert.equal(describeWorkerUsage({nowMs:start+D,sample:{...p,dayStart:start,through:start}}).today,null);
});
test('existing D1 state lookups hit the primary-key index in the SQLite query planner',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec(readFileSync(new URL('./shared-state.sql',import.meta.url),'utf8'));
  const q=db.prepare('EXPLAIN QUERY PLAN SELECT c.rev,s.v FROM ic6_state_clock c LEFT JOIN ic6_state s ON s.k=? WHERE c.id=1');
  const rows=q.all('ordinary-cron-cadence-v1:KR-index');
  assert.ok(rows.some(x=>/SEARCH s USING.*k=/.test(x.detail)),JSON.stringify(rows));
 }finally{db.close();}
});

test('disabled composition preserves original fetch, non-enumerable runtime descriptors and existing Cron result',async()=>{
 const fetch=()=>new Response('original');
 const original=Object.freeze(Object.defineProperties({}, {
  fetch:{value:fetch}, scheduled:{value:async()=>({status:'disabled'})}
 }));
 const guarded=attachMarketResourceCron(original,{loadUsage:async()=>assert.fail('disabled composition cannot read quotas'),
  planOrdinary:async()=>assert.fail('disabled composition cannot plan collection')});
 assert.equal(guarded.fetch,fetch);
 assert.deepEqual(await guarded.scheduled({},{}),{close:{status:'disabled'},ordinary:{status:'held',reason:'CRON_OR_BINDING_UNVERIFIED'}});
});

test('collection and persistence are distinct and do not export private receipt fields',()=>{
 const at=start+M,ended=at+2,r={receiptVerified:true,storageVerified:true,receivedAt:at+1,storedAt:ended,tradingDay:'2026-12-08',revision:1,token:'PRIVATE'};
 for(const status of ['held','failed','skipped','partial']){
  assert.equal(ordinaryOutcome({status,reason:'PRIVATE'},at,ended).status,status);
  assert.equal(ordinaryOutcome({status,reason:'PRIVATE'},at,ended).storedAt,null);
 }
 assert.equal(ordinaryOutcome({status:'saved'},at,ended).status,'unknown');
 assert.equal(ordinaryOutcome({status:'saved',evidence:{...r,storedAt:ended+1}},at,ended).status,'unknown');
 assert.equal(ordinaryOutcome({status:'saved',evidence:{...r,tradingDay:'2026-02-31'}},at,ended).status,'unknown');
 const collected=ordinaryOutcome({status:'collected',evidence:r},at,ended);
 assert.equal(collected.collectedAt,at+1);assert.equal(collected.storedAt,null);
 const saved=ordinaryOutcome({status:'saved',evidence:r},at,ended);
 assert.equal(saved.collectedAt,at+1);assert.equal(saved.storedAt,ended);assert.doesNotMatch(JSON.stringify(saved),/PRIVATE/);
 const reused=ordinaryOutcome({status:'reused',evidence:r},at+M,ended+M);
 assert.equal(reused.collectedAt,null);assert.equal(reused.storedAt,ended);
});
test('persisted attempt, collection and storage clocks stay separate after a failed retry',async t=>{
 const at=start+M, evidence={receiptVerified:true,storageVerified:true,receivedAt:at,storedAt:at,tradingDay:'2026-12-08',revision:1};
 const f=setup(t,{lanes:['KR-index'],outcomes:[{status:'saved',evidence},{status:'failed'}]});
 let r=await f.tick();assert.equal(r.ordinary.status,'saved');assert.equal(r.ordinary.evidencePersisted,true);
 assert.equal(f.read('KR-index').lastStoredAt,at);
 f.setTime(at+30*M);r=await f.tick();assert.equal(r.ordinary.status,'failed');assert.equal(r.ordinary.collectedAt,null);
 const saved=f.read('KR-index');
 assert.equal(saved.attemptedAt,at+30*M);assert.equal(saved.lastStoredAt,at);assert.equal(saved.lastCollectedAt,at);
});
const allLanes=['KR-index','US-index','KR-quotes','KR-nh-daily','US-quotes','FX','FUTURES','NEWS'];
test('8 groups at 30 minutes are oversubscribed, but do not starve; the first sweep is 40 slot-minutes',async t=>{
 const f=setup(t,{lanes:allLanes}),slots=[];
 for(let i=0;i<24;i++){f.setTime(start+(1+i*5)*M);slots.push((await f.tick()).ordinary);}
 assert.equal(new Set(f.calls.slice(0,8)).size,8);
 assert.equal(slots[0].capacity.minimumSweepMs,40*M);
 assert.equal(slots[0].capacity.deficitPerHour,4);
 assert.equal(ordinaryCadenceCapacity(Array.from({length:8},()=>({priority:1})),{heldTicksPerHour:2}).deficitPerHour,6);
});
test('deadline scheduling reaches 4 fast + 4 slow targets in the unblocked scenario without more slots',async t=>{
 const priorities=Object.fromEntries(allLanes.map((l,i)=>[l,i<4?1:2]));
 const f=setup(t,{lanes:allLanes,priorities}),last=new Map();
 for(let i=0;i<36;i++){
  const at=start+(1+i*5)*M;f.setTime(at);
  const {ordinary:r}=await f.tick();assert.equal(r.capacity.deficitPerHour,0);
  if(r.lane){
   if(last.has(r.lane))assert.equal(at-last.get(r.lane),(priorities[r.lane]===1?30:60)*M);
   last.set(r.lane,at);
  }
 }
 assert.equal(last.size,8);assert.equal(f.calls.length,36);
 assert.equal(ordinaryCadenceCapacity(Object.values(priorities).map(priority=>({priority})),{heldTicksPerHour:1}).deficitPerHour,1);
});

test('authenticated diagnostic read uses existing keys and never invokes collection; missing is unknown',async t=>{
 const {readOrdinaryCadenceEvidence}=await import('./market-cron-resource-overlay.mjs');
 const f=setup(t,{lanes:['KR-index'],outcomes:[{status:'held',reason:'PROVIDER_UNAVAILABLE'}]});
 assert.equal(await readOrdinaryCadenceEvidence({authorize:()=>false,db:{prepare:()=>assert.fail()}}),null);
 await f.tick();let checks=0;
 const data=await readOrdinaryCadenceEvidence({authorize:()=>{checks++;return true},db:f.env.MARKET_D1,now:()=>start+M});
 assert.equal(checks,2);assert.equal(f.calls.length,1);
 assert.equal(data.rows.find(r=>r.lane==='KR-index').status,'held');
 assert.equal(data.rows.find(r=>r.lane==='US-index').status,'unknown');
 assert.equal(data.rows.every(r=>r.lastStoredAt===null),true);
});

test('delays and next eligibility are persisted independently of last successful storage',async t=>{
 const {readOrdinaryCadenceEvidence}=await import('./market-cron-resource-overlay.mjs');
 const f=setup(t,{lanes:['KR-index'],outcomes:[{status:'held'},undefined]});
 const at=start+M;await f.tick();f.setTime(at+40*M);
 const r=(await f.tick()).ordinary;
 assert.equal(r.status,'unknown');assert.equal(r.targetIntervalMs,30*M);
 assert.equal(r.queuedDelayMs,10*M);assert.equal(r.nextEligibleAt,at+70*M);
 const got=(await readOrdinaryCadenceEvidence({db:f.env.MARKET_D1,authorize:()=>true,now:()=>at+40*M})).rows[0];
 assert.equal(got.queuedDelayMs,10*M);assert.equal(got.nextEligibleAt,at+70*M);assert.equal(got.lastStoredAt,null);
});

test('opt-in without measurement limits only the existing authenticated pilot and caps claims in D1',async t=>{
 const f=setup(t,{pilot:true,verified:false,lanes:['KR-index','KR-nh-daily']});
 let r=(await f.tick()).ordinary;
 assert.equal(r.usageBasis,'internal-pilot-cap');
 assert.equal(r.targetIntervalMs,60*M);
 assert.deepEqual(f.calls,['KR-nh-daily']);
 f.setTime(start+31*M);assert.equal((await f.tick()).ordinary.status,'held');
 f.setTime(start+61*M);await f.tick();assert.equal(f.calls.length,2);
 f.setTime(start+121*M);assert.equal((await f.tick()).ordinary.reason,'UNMEASURED_PILOT_CAP');
 assert.equal(f.calls.length,2);
 f.setTime(start+D+M);f.setDay(start+D);await f.tick();assert.equal(f.calls.length,3);
});
test('confirmed limit holds even when the rest of the known-account sample is incomplete',async t=>{
 for(const partial of [true,false]){
  const f=setup(t,{pilot:true,partial,headroom:0,lanes:['KR-nh-daily']});
  assert.equal((await f.tick()).ordinary.reason,'INSUFFICIENT_HEADROOM');
  assert.equal(f.calls.length,0);
 }
});
test('unmeasured opt-in cannot override official close lane or enable an ordinary source',async t=>{
 for(const f of [setup(t,{pilot:true,verified:false,closeActive:true,lanes:['KR-nh-daily']}),setup(t,{pilot:true,verified:false,lanes:['KR-index']})]){
  await f.tick();assert.equal(f.calls.length,0);
 }
});

test('existing ordinary scheduler supplies same metered DB and propagates cancellation to approved-provider admission',async t=>{
 const {createRequire}=await import('node:module');
 const {createIndexOrdinaryPlan}=createRequire(import.meta.url)('../../relay/worker/market-index-ordinary-plan.cjs');
 const controller=new AbortController(),at=start+M;
 const target={kind:'index',market:'KR',listing:'KRX:KOSPI',venue:'KRX',currency:'KRW',basis:'INDEX:price',session:'regular',
  sessionId:'fixture',tradingDay:'2026-12-08',verified:true,start:at-30000,end:at+60000,scheduleObservedAt:at-40000,validUntil:at+60000};
 let candidates=0,attempted=0,sawCancellation=false,stored=0;
 const planFactory=createIndexOrdinaryPlan({mode:'bounded-existing-dev',now:()=>at,
  selectApprovedInput:async()=>({market:'KR',group:'index',targets:[target],authorized:true,operating:true,needsUpdate:true}),
  makePorts:async({usage,signal})=>{
   assert.equal(usage.resources.length,3);
   return {runId:'existing-cron-fixture',authorize:async()=>{stored++;return null;},reserveExistingWrite:async()=>false,
    readCommitted:async()=>undefined,recordReceipt:async()=>false,
    verifyExistingProviderAuthority:()=>assert.fail("aborted before rights verification"),
    admitExistingProviderRequest:async(_scope,ctx)=>{assert.equal(signal,ctx.signal);candidates++;controller.abort();
     sawCancellation=ctx.signal.aborted;return true;},
    collectOnce:async(_input,{beforePhysical,signal:inner})=>{
     if(await beforePhysical('fixture',[{...target,operation:'publicQuote'}],{signal:inner}))attempted++;
     return {collection:{results:[{kind:'index',listing:target.listing,status:'held'}]},providerMeterVerified:true,physicalProviderCalls:attempted};
    }};
  }});
 const f=setup(t,{lanes:['KR-index'],planFactory,ctx:{signal:controller.signal}});
 const out=await f.tick();
 assert.equal(f.events[0],'close');
 assert.equal(out.ordinary.status,'held');assert.equal(sawCancellation,true);
 assert.equal(candidates,1);assert.equal(attempted,0);assert.equal(stored,0);
});

for(const ack of [true,false])test('local Cron overlay projects a Writer receipt only when recorded; ack='+ack,async t=>{
 const {createRequire}=await import('node:module');
 const {createIndexOrdinaryPlan}=createRequire(import.meta.url)('../../relay/worker/market-index-ordinary-plan.cjs');
 const at=start+M, target={kind:'index',market:'KR',listing:'KRX:KOSPI',venue:'KRX',currency:'KRW',basis:'INDEX:price',session:'regular',
  sessionId:'fixture',tradingDay:'2026-12-08',verified:true,start:at-M,end:at+120*M,scheduleObservedAt:at-M-1,validUntil:at+120*M};
 const value={...target,price:2700,provider:'fixture',observedAt:at-3000,receivedAt:at-2000,storedAt:at-1000};
 let f,records=[],reserves=0;
 const planFactory=createIndexOrdinaryPlan({mode:'bounded-existing-dev',now:()=>f.now(),
  selectApprovedInput:async()=>({market:'KR',group:'index',targets:[target],authorized:true,operating:true,needsUpdate:true,reconcileOnly:true}),
  makePorts:async()=>({runId:'writer-run-'+f.now(),authorize:async identity=>({identity,storageAllowed:true,displayAllowed:true,validUntil:target.validUntil}),
   reserveExistingWrite:async()=>{reserves++;f.setTime(f.now()+1000);return true;},
   readCommitted:async()=>value,recordReceipt:async r=>{records.push(r);return ack;},collectOnce:()=>assert.fail('storage-only cannot call the provider')})});
 f=setup(t,{planFactory,writerFixture:true});
 const first=(await f.tick()).ordinary;
 assert.equal(first.physicalProviderCalls,0,'reconcile-only path records zero actual provider dispatches');
 assert.ok(first.d1.readCalls>0&&first.d1.writeCalls>0);
 assert.equal(first.d1.readCalls+first.d1.writeCalls,first.d1.used);
 if(!ack){
  assert.equal(first.status,'partial');
  assert.equal(first.writerReceiptRecorded,false);
  assert.equal(first.evidencePersisted,true,'attempt result recorded separately');
  assert.equal(f.read('KR-index').lastStoredAt,null);
  assert.equal(f.read('KR-index').lastWriterReceipt,null);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM public_market_index_observations_v1').get().n,1);
  return;
 }
 assert.equal(first.status,'saved');assert.equal(first.collectedAt,null);assert.equal(first.storedAt,at+1000);
 assert.equal(first.evidencePersisted,true);assert.equal(f.events[0],'close');
 const row=f.sql.prepare('SELECT sha256 FROM public_market_index_observations_v1').get();
 const state=f.read('KR-index');
 assert.deepEqual(state.lastWriterReceipt,{runId:records[0].runId,scheduledAt:at,sha256:row.sha256,sourceContentHash:records[0].items[0].writeEvidence.sourceContentHash,
  revision:row.sha256,tradingDay:target.tradingDay,storedAt:at+1000});
 assert.match(state.lastWriterReceipt.sourceContentHash,/^[a-f0-9]{64}$/);
 assert.notEqual(state.lastWriterReceipt.sourceContentHash,row.sha256);
 assert.equal(first.nextEligibleAt,at+30*M+1000);
 f.setTime(at+30*M);assert.equal((await f.tick()).ordinary.status,'held');assert.equal(records.length,1);
 f.setTime(at+35*M);
 const next=(await f.tick()).ordinary;
 assert.equal(next.status,'partial');assert.equal(f.read('KR-index').lastStoredAt,at+1000);assert.equal(reserves,1);
 assert.equal(f.sql.prepare('SELECT count(*) AS n FROM public_market_index_observations_v1').get().n,1);
});
