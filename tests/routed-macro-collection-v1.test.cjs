'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),{tmpdir}=require('node:os'),{join}=require('node:path');
const {openPrivateMarketStore}=require('../server/private-market-sqlite-v1.cjs');
const {createRuntime}=require('../server/shared-market-read-runtime-v1.cjs');
const {createProviderRouter}=require('../server/provider-read-router-v1.cjs');
const {createReadPool}=require('../server/adaptive-read-pool-v1.cjs');
const {createCollectionHost}=require('../server/market-collection-host-v1.cjs');
const {readSaved}=require('../server/routed-macro-collection-v1.cjs');
function fixture(t,{a={},b={},limit=100,closeReserve=10}={}){
 const dir=fs.mkdtempSync(join(tmpdir(),'macro-')),s=openPrivateMarketStore(dir);t.after(async()=>{await s.close();fs.rmSync(dir,{recursive:true,force:true});});let time=1000000;const now=()=>time,calls=[];
 const target={kind:'index',market:'KR',venue:'KRX',currency:'KRW',listing:'KRX:KOSPI',basis:'INDEX:price',session:'REGULAR',sessionId:'day1',start:900000,end:9000000,validUntil:9000000,scheduleObservedAt:900000,verified:true};
 const quota={scope:'global',start:0,end:86400000,limit,closeReserve,cost:1};const raw=r=>({...r,price:100,observedAt:now(),observationVerified:true});
 const make=(name,priority,over)=>({priority,operations:['publicQuote'],contract:{readAllowed:true,automationAllowed:true,storageAllowed:true,validUntil:86400000},supports:()=>true,windowsFor:()=>[quota],verify:()=>true,read:async r=>{calls.push([name,r.listing]);return raw(r);},...over});
 const pool=createReadPool(s,{now,providers:{A:{initial:1,max:1,queueMs:400,sampleSize:2,targetMs:100,maxQueue:20},B:{initial:1,max:1,queueMs:400,sampleSize:2,targetMs:100,maxQueue:20}}});
 const router=createProviderRouter(s,{now,readPool:pool,timeoutMs:500,providers:{A:make('A',1,a),B:make('B',2,b)}});
 const runtime=createRuntime(s,{now,adapters:{},windowsFor:()=>{throw Error('unexpected legacy');},routedQuotes:{router,resolveListing:()=>{throw Error('unexpected stock resolver');}}});
 const input={market:'KR',group:'index',targets:[target]};
 return {s,now,advance:n=>time+=n,calls,router,runtime,input,target,used:async()=> (await s.transaction(tx=>tx.get('collect-budget-v1:global')))?.used??0,run:(opts={})=>runtime.macroTick(input,opts)};
}
const status=r=>r.results[0].status;
test('index uses real router, reuses stored 30-minute observation and retains provenance',async t=>{const f=fixture(t);assert.equal(status(await f.run()),'published');assert.equal(status(await f.run()),'reuse');assert.equal(await f.used(),1);assert.equal((await readSaved(f.s,f.target,{now:f.now})).provider,'A');f.advance(60000);assert.equal((await readSaved(f.s,f.target,{now:f.now})).fresh,false);assert.equal(status(await f.run()),'reuse');f.advance(1740000);assert.equal(status(await f.run()),'published');assert.equal(await f.used(),2);});
test('pre-session data rejected in router; fallback source persisted',async t=>{const f=fixture(t,{a:{read:async r=>({...r,price:999,observedAt:899999,observationVerified:true})}});assert.equal(status(await f.run()),'published');assert.equal((await readSaved(f.s,f.target,{now:f.now})).provider,'B');assert.equal(await f.used(),2);});
test('foreign market and unverified calendar rejected before physical request',async t=>{const f=fixture(t);f.target.market='US';await assert.rejects(f.run(),/SCOPE/);f.target.market='KR';f.target.verified=false;await assert.rejects(f.run(),/SCOPE/);assert.equal(await f.used(),0);});
test('closed and expired schedule do not call external providers',async t=>{const f=fixture(t);f.target.end=f.now();assert.equal(status(await f.run()),'session-hold');f.target.end=9000000;f.target.validUntil=f.now()-1;assert.equal(status(await f.run()),'session-hold');assert.equal(await f.used(),0);});
test('FX direction, futures expiry and continuous rules isolated; invalid basis rejected',async t=>{const f=fixture(t);f.input.group='fxFutures';const fx={...f.target,kind:'fx',venue:'FX',listing:'USD-KRW',basis:'FX:spot:USD:KRW'};const fut={...f.target,kind:'future',listing:'KOSPI200',basis:'FUTURE:contract:202612'};const other={...fut,basis:'FUTURE:contract:202703'};f.input.targets=[fx,fut,other];assert.ok((await f.run()).results.every(r=>r.status==='published'));assert.equal(await f.used(),3);assert.equal((await readSaved(f.s,other,{now:f.now})).basis,other.basis);assert.equal(await readSaved(f.s,{...fut,basis:'FUTURE:continuous:front'},{now:f.now}),null);f.input.targets=[{...fx,basis:'FX:spot:KRW:USD'}];await assert.rejects(f.run(),/BASIS/);});
test('close budget protection and concurrent identical logical request',async t=>{const f=fixture(t,{limit:2,closeReserve:1});const rs=await Promise.all([f.run(),f.run()]);assert.equal(await f.used(),1);assert.ok(rs.some(r=>status(r)==='published'));f.advance(1800000);assert.equal(status(await f.run()),'held');assert.equal(await f.used(),1);});
test('cancelled read does not overwrite saved observation',async t=>{let enter,release;const entered=new Promise(r=>enter=r),pending=new Promise(r=>release=r);const f=fixture(t,{a:{read:async r=>{enter();await pending;return {...r,price:123,observedAt:1000000,observationVerified:true};}}});const c=new AbortController(),p=f.run({signal:c.signal});await entered;c.abort();assert.equal(status(await p),'cancelled');release();assert.equal(await readSaved(f.s,f.target,{now:f.now}),null);});
test('host optional independent market/group lanes use real runtime and persist only due observations',async t=>{const f=fixture(t);const deps=Object.fromEntries(['authenticateSchedule','collectClose','authenticateClose','loadDaily','authenticateDaily','loadStrategy','authenticateStrategy'].map(k=>[k,async()=>{throw Error('unexpected');}]));let loads=[];const host=createCollectionHost(f.s,{allowStart:true,now:f.now,runtime:f.runtime,pipelineDeps:deps,loadCloseInput:async()=>null,loadQuoteInput:async()=>null,loadMacroInput:async(m,g)=>{loads.push(m+g);return m==='KR'&&g==='index'?f.input:null;},verifyQuote:async()=>true,router:f.router,monitor:{refresh:async()=>[true]},windowFor:()=>({start:0,end:86400000,limitMs:20000,closeReserveMs:1000}),limits:Object.fromEntries(['closeKR','closeUS','quoteKR','quoteUS','indexKR','indexUS','fxFuturesKR','fxFuturesUS','evaluation','resources'].map(k=>[k,500]))});assert.ok((await host.runOnce()).every(x=>x.status==='complete'));assert.equal(loads.length,4);assert.equal(await f.used(),1);await host.runOnce();assert.equal(loads.length,4);f.advance(1800000);await host.runOnce();assert.equal(loads.length,8);assert.equal(await f.used(),2);});
test('saved gateway reads actual collected index without spending a request; stale stays stale',async t=>{const {gateway,request}=require('./saved-gateway-helpers.cjs');const f=fixture(t);await f.run();const h=gateway(f.s,f.now,f.input);const a=await (await h(request('indices'))).json();assert.equal(a.data.items[0].data.provider,'A');assert.equal(a.data.items[0].data.fresh,true);f.advance(60000);const b=await (await h(request('indices'))).json();assert.equal(b.data.items[0].data.fresh,false);assert.equal(b.data.partial,true);assert.equal(await f.used(),1);assert.equal(f.calls.length,1);assert.equal((await h(request('indices','US'))).status,503);});
test('saved gateway preserves distinct FX and futures contracts',async t=>{const {gateway,request}=require('./saved-gateway-helpers.cjs');const f=fixture(t);f.input.group='fxFutures';f.input.targets=[{...f.target,kind:'fx',venue:'FX',listing:'USD-KRW',basis:'FX:spot:USD:KRW'},{...f.target,kind:'future',listing:'KOSPI200',basis:'FUTURE:contract:202612'},{...f.target,kind:'future',listing:'KOSPI200',basis:'FUTURE:contract:202703'}];await f.run();const a=await (await gateway(f.s,f.now,f.input)(request('fxFutures'))).json();assert.deepEqual(a.data.items.map(r=>r.target.basis),f.input.targets.map(r=>r.basis));assert.equal(await f.used(),3);});
test('verified exact previous close survives router, storage and scoped gateway lease',async t=>{const f=fixture(t,{a:{read:async r=>({...r,price:100,observedAt:1000000,observationVerified:true,previousClose:98,previousCloseVerified:true})}});f.target.previousCloseAt=800000;await f.run();const {gateway,request}=require('./saved-gateway-helpers.cjs');const h=gateway(f.s,f.now,f.input,{resolveScope:async()=>({input:f.input,validUntil:f.now()+15000})});const d=(await (await h(request('indices'))).json()).data.items[0];assert.equal(d.data.previousClose,98);assert.equal(d.data.previousCloseAt,800000);assert.equal(d.data.nativeUntil,1015000);assert.equal(d.data.previousCloseVerified,true);f.target.previousCloseAt=700000;const changed=(await (await h(request('indices'))).json()).data.items[0];assert.equal(changed.data.previousClose,undefined);assert.equal(changed.data.nativeUntil,undefined);assert.equal(f.calls.length,0);assert.equal(await f.used(),1);});
test('unverified or wrong comparison remains reference only, not a native lease',async t=>{for(const extra of [{previousClose:99,previousCloseVerified:false},{previousClose:99,previousCloseVerified:true,previousCloseAt:700000}]){const f=fixture(t,{a:{read:async r=>({...r,price:100,observedAt:1000000,observationVerified:true,...extra})}});f.target.previousCloseAt=800000;await f.run();const {gateway,request}=require('./saved-gateway-helpers.cjs');const d=(await (await gateway(f.s,f.now,f.input)(request('indices'))).json()).data.items[0].data;assert.equal(d.price,100);assert.equal(d.previousClose,undefined);assert.equal(d.nativeUntil,undefined);}});

test('FX and continuous futures independently verified comparisons survive storage and scoped gateway',async t=>{const adapter={read:async r=>({...r,price:100,observedAt:1000000,observationVerified:true,previousClose:98,previousCloseVerified:true})};const f=fixture(t,{a:adapter,b:adapter});f.input.group='fxFutures';f.input.targets=[{...f.target,kind:'fx',venue:'FX',listing:'USD-KRW',basis:'FX:spot:USD:KRW',previousCloseAt:800000},{...f.target,kind:'future',listing:'KOSPI200',basis:'FUTURE:continuous:verifiedRoll',previousCloseAt:800000}];assert.ok((await f.run()).results.every(r=>r.status==='published'));const {gateway,request}=require('./saved-gateway-helpers.cjs');const h=gateway(f.s,f.now,f.input,{resolveScope:async()=>({input:f.input,validUntil:f.now()+12000})});const rows=(await (await h(request('fxFutures'))).json()).data.items;assert.equal(rows.length,2);for(const row of rows){assert.equal(row.data.previousClose,98);assert.equal(row.data.nativeUntil,1012000);}f.input.targets[0].previousCloseAt=700000;const next=(await (await h(request('fxFutures'))).json()).data.items;assert.equal(next[0].data.nativeUntil,undefined);assert.equal(next[1].data.nativeUntil,1012000);assert.equal(await f.used(),2);});
test('AB42 server session lease is opt-in, bounded by scope and observation; stale/denied/incomplete are not leased',async t=>{const f=fixture(t,{a:{read:async r=>({...r,price:100,observedAt:1000000,observationVerified:true,previousClose:98,previousCloseVerified:true})}});f.target.previousCloseAt=800000;await f.run();const {gateway,request}=require('./saved-gateway-helpers.cjs');const get=async(over={})=>(await (await gateway(f.s,f.now,f.input,over)(request('indices'))).json());assert.equal((await get()).reuseUntil,undefined);assert.equal((await get({allowSessionReuse:true})).reuseUntil,1030000);assert.equal((await get({allowSessionReuse:true,resolveScope:async()=>({input:f.input,validUntil:f.now()+7000})})).reuseUntil,1007000);assert.equal((await get({allowSessionReuse:true,authorizeView:async()=>false})).reuseUntil,undefined);f.advance(55000);assert.equal((await get({allowSessionReuse:true})).reuseUntil,1060000);f.advance(5000);assert.equal((await get({allowSessionReuse:true})).reuseUntil,undefined);assert.equal(await f.used(),1);});
test('AB57 KR closed while US open: independent calls and session boundaries; no re-fetch of KR saved values',async t=>{const f=fixture(t);assert.equal(status(await f.run()),'published');const us={...f.target,market:'US',venue:'NYSE',currency:'USD',listing:'SPX',sessionId:'us-day1',start:1000000,end:9000000};f.advance(1);f.target.end=f.now();const kr=await f.run();assert.equal(status(kr),'session-hold');assert.equal(kr.results[0].display.fresh,false);const usInput={market:'US',group:'index',targets:[us]};assert.equal(status(await f.runtime.macroTick(usInput)),'published');assert.equal(status(await f.runtime.macroTick(usInput)),'reuse');assert.equal(await f.used(),2);assert.equal(f.calls.length,2);});

test('scheduled index publisher writes the two exact lower-case regular-session readback keys',async t=>{
 const {snapshotKey}=require('../server/routed-macro-collection-v1.cjs');
 const f=fixture(t);const targets=['KOSPI','KOSDAQ'].map(x=>({...f.target,session:'regular',listing:'KRX:'+x}));
 const keys=[
  'routed-macro-v1:e461e4f526f5c1c3e1830217b3038a62ca71e3a373e78b85e01e78d1e2eda04e',
  'routed-macro-v1:c1daf75eb1935046aa1e5c560815d01995eb23e1a1244fdbc4779e8e33565f4c'];
 const input={...f.input,targets};const first=await f.runtime.macroTick(input);
 assert.deepEqual(first.results.map(r=>r.status),['published','published']);
 assert.deepEqual(targets.map(snapshotKey),keys);
 for(const [i,target] of targets.entries()){
  const saved=await f.s.transaction(tx=>tx.get(keys[i]));
  assert.equal(saved.listing,target.listing);assert.equal(saved.session,'regular');
  assert.equal(saved.storedAt,f.now());assert.equal(saved.verified,true);
 }
 const second=await f.runtime.macroTick(input);
 assert.deepEqual(second.results.map(r=>r.status),['reuse','reuse']);
 assert.equal(await f.used(),2);
});

test('scheduled ordinary index host publishes and reports from existing committed receipt without refetch',async t=>{
 const f=fixture(t),calls=[],receipts=[];
 f.target.session='regular';f.target.tradingDay='2026-12-09';
 const {createIndexProjection}=require('../server/market-index-projection-run-v1.cjs');
 const proj=createIndexProjection({storage:f.s,now:f.now,
  authorize:async identity=>({identity,storageAllowed:true,displayAllowed:true,validUntil:f.now()+30000}),
  createProject:()=>({transaction:fn=>fn({get:async()=>null,put:async(key,row)=>calls.push({key,row})})})});
 const deps=Object.fromEntries(['authenticateSchedule','collectClose','authenticateClose','loadDaily','authenticateDaily','loadStrategy','authenticateStrategy'].map(k=>[k,async()=>{throw Error('unexpected');}]));
 const host=createCollectionHost(f.s,{allowStart:true,now:f.now,runtime:f.runtime,pipelineDeps:deps,
  loadCloseInput:async()=>null,loadQuoteInput:async()=>null,loadMacroInput:async(m,g)=>m==='KR'&&g==='index'?f.input:null,
  indexProjection:proj,onIndexProjectionReceipt:async r=>{receipts.push(r);throw Error('fixture receipt sink unavailable');},
  verifyQuote:async()=>true,router:f.router,monitor:{refresh:async()=>[true]},
  windowFor:()=>({start:0,end:86400000,limitMs:20000,closeReserveMs:1000}),
  limits:Object.fromEntries(['closeKR','closeUS','quoteKR','quoteUS','indexKR','indexUS','fxFuturesKR','fxFuturesUS','evaluation','resources'].map(k=>[k,500]))});
 const result=await host.runOnce();
 assert.ok(result.some(r=>r.status==='complete'&&r.projectionReport?.receiptRecording==='failed'&&r.projectionReport.storeConfirmed===1));
 assert.equal(await f.used(),1);assert.equal(calls.length,1);assert.equal(receipts.length,1);
 assert.match(receipts[0].runId,/^[0-9a-f-]{36}$/);
 assert.equal(receipts[0].items[0].collectionState,'published');assert.equal(receipts[0].items[0].storeState,'published');
 assert.equal(receipts[0].authenticatedReadback,'NOT_RUN');
});

test('existing provider batch collects two separately verified listings once; unchanged storage does not call the source again',async t=>{
 const batches=[];
 const f=fixture(t,{a:{contract:{readAllowed:true,automationAllowed:true,storageAllowed:true,batchAllowed:true,validUntil:86400000},
  batchMax:20,batchWindowsFor:()=>[{scope:'global',start:0,end:86400000,limit:100,closeReserve:10,cost:1}],
  readBatch:async requests=>{batches.push(requests.map(r=>r.listing));
   return requests.map(r=>({...r,price:100,observedAt:1000000,observationVerified:true}));}}});
 f.input.targets=[f.target,{...f.target,listing:'KRX:KOSDAQ'}];
 const initial=await f.run();
 assert.deepEqual(initial.results.map(x=>x.status),['published','published']);
 assert.deepEqual(batches,[['KRX:KOSPI','KRX:KOSDAQ']]);
 assert.equal(await f.used(),1);
 const second=await f.run();
 assert.deepEqual(second.results.map(x=>x.status),['reuse','reuse']);
 assert.equal(batches.length,1);
 assert.equal(f.calls.length,0);
});
