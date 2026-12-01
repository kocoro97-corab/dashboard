const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const tick=()=>new Promise(r=>setImmediate(r));
function setup(){let token='synthetic-a';const calls=[],release=[];const ctx=vm.createContext({window:{MYINVEST_TRANSPORT_CONFIG:{devSession:true,publicMarket:true}},LS:()=>token,refreshMarket:async symbols=>{calls.push(symbols);await new Promise(r=>release.push(r))}});vm.runInContext(fs.readFileSync('js/app-context.js','utf8'),ctx);return {api:ctx.AppContext.create(),calls,release,setToken:t=>{token=t}}}
test('changing visible market symbol sets queues collectors and deduplicates identical sets',async()=>{const f=setup(),a=f.api.market(false,['^KS11','GC=F']),same=f.api.market(false,['GC=F','^KS11']),b=f.api.market(false,['NQ=F']);await tick();assert.equal(f.calls.length,1);f.release.shift()();await a;await same;await tick();assert.equal(f.calls.length,2);f.release.shift()();await b;assert.equal(JSON.stringify(f.calls),JSON.stringify([['GC=F','^KS11'],['NQ=F']]))});
test('logout discards a pending market job before another credential or request is used',async()=>{const f=setup(),a=f.api.market(false,['^KS11']),b=f.api.market(false,['NQ=F']);await tick();f.setToken(null);f.api.clear();f.release.shift()();await Promise.all([a,b]);assert.equal(f.calls.length,1)});
test('market symbols are bounded and cannot carry target URLs or arbitrary query parameters',async()=>{const f=setup(),p=f.api.market(false,['GC=F','https://private.invalid','token=PRIVATE&x=1',null,'GC=F']);await tick();assert.equal(JSON.stringify(f.calls[0]),'["GC=F"]');f.release.shift()();await p});

test('completed market requests respect cache and explicit refresh',async()=>{
 const f=setup();
 const first=f.api.market(false,['^KS11']);await tick();f.release.shift()();await first;
 await f.api.market(false,['^KS11']);assert.equal(f.calls.length,1,'recent identical market data must be reused');
 const forced=f.api.market(true,['^KS11']);await tick();assert.equal(f.calls.length,2);
 f.release.shift()();await forced;
});
test('a changed session never reuses a prior market cache entry',async()=>{
 const f=setup();
 const first=f.api.market(false,['^KS11']);await tick();f.release.shift()();await first;
 f.setToken('synthetic-b');
 const second=f.api.market(false,['^KS11']);await tick();
 assert.equal(f.calls.length,2,'new session must perform its own read');
 f.release.shift()();await second;
});
test('failed market read is not kept as a successful cache entry',async()=>{
 let token='synthetic-a',count=0,fail=true;
 const context=vm.createContext({window:{MYINVEST_TRANSPORT_CONFIG:{devSession:true,publicMarket:true}},LS:()=>token,refreshMarket:async()=>{
  count++;if(fail){fail=false;throw Error('SYNTHETIC_FAILURE')}
 }});
 vm.runInContext(fs.readFileSync('js/app-context.js','utf8'),context);
 const api=context.AppContext.create();
 await assert.rejects(api.market(false,['^KS11']),/SYNTHETIC_FAILURE/);
 await api.market(false,['^KS11']);
 assert.equal(count,2);
});

test('obsolete queued market jobs never start on the same signed-in session',async()=>{
 const f=setup(),first=f.api.market(false,['^KS11']),obsolete=f.api.market(false,['NQ=F']);
 await tick();assert.equal(f.calls.length,1);
 f.api.cancelPending({keepSharedPublic:true});
 const next=f.api.market(false,['ES=F']);
 f.release.shift()();
 await tick();
 assert.deepEqual(f.calls.map(x=>x.join(',')),['^KS11','ES=F']);
 f.release.shift()();
 await Promise.all([first,obsolete,next]);
 assert.equal(f.api.state().running,0);
});

test('many completed combinations are bounded without losing the stable holdings receipt or hot cache',async()=>{
 const f=setup();
 let protectedReads=0,work=0;
 await f.api.once('protected-holdings',()=>{protectedReads++});
 for(let i=0;i<150;i++)await f.api.once('synthetic-public:'+i,()=>{work++},false,60000);
 assert.equal(work,150);
 assert.equal(f.api.state().retainedJobs,49);
 await f.api.once('protected-holdings',()=>{protectedReads++});
 await f.api.once('synthetic-public:149',()=>{work++},false,60000);
 assert.equal(work,150);assert.equal(protectedReads,1);
 for(let i=0;i<50;i++)await f.api.once('never-retain:'+i,()=>i,false,0);
 assert.equal(f.api.state().retainedJobs,49);
 f.setToken(null);f.api.clear();assert.equal(f.api.state().retainedJobs,0);
});

test('expired completed entries do not retain captures when another route requests data',async()=>{
 let now=10000;const ctx=vm.createContext({window:{},LS:()=> 'test-session',Date:{now:()=>now}});
 vm.runInContext(fs.readFileSync('js/app-context.js','utf8'),ctx);
 const f=ctx.AppContext.create();
 await f.once('one',()=>1,false,1500);await f.once('lasting',()=>2);
 now+=1500;await f.once('reentry',()=>3,false,0);
 assert.equal(f.state().retainedJobs,1);
});

test('foreground market starts immediately on route change without waiting for the old collector',async t=>{
 let now=1000;
 const starts=[], release=[];
 const world=vm.createContext({window:{},LS:()=> 'synthetic-session', Date:{now:()=>now},
  refreshMarket:async(symbols,options)=>{
   starts.push({symbols:[...symbols],homeOnly:options?.homeOnly===true,atMs:now});
   await new Promise(r=>release.push(r));
  }});
 vm.runInContext(fs.readFileSync('js/app-context.js','utf8'),world);
 const api=world.AppContext.create();
 const old=api.market(false,['^KS11'],{homeOnly:true});
 await tick();
 now=1001;
 api.cancelPending({keepSharedPublic:true});
 const newRoute=api.market(false,['NQ=F']);
 await tick();
 now=41002;
 await tick();
 assert.equal(starts.length,2,'new route starts while the old fixture is still in flight');
 release.shift()();
 await old;await tick();
 assert.deepEqual(starts,[
   {symbols:['^KS11'],homeOnly:true,atMs:1000},
   {symbols:['NQ=F'],homeOnly:false,atMs:1001},
 ]);
 t.diagnostic(JSON.stringify({scope:'deterministic VM, controlled promise, not browser time',
  nextRouteQueuedAtMs:1001, nextRouteCollectorStartedAtMs:1001, deferredByMs:0}));
 release.shift()();await newRoute;
 assert.equal(api.state().running,0);
});

test('route or logout settles queued and in-flight logical waiters without making additional reads',async()=>{
 const f=setup(),running=f.api.market(false,['^KS11']),queued=f.api.market(false,['NQ=F']);
 await tick();
 f.setToken(null);f.api.clear();
 await Promise.all([running,queued]);
 assert.equal(f.calls.length,1);
 assert.equal(f.api.state().running,0);
 assert.equal(f.api.state().retainedJobs,0);
 f.release.shift()();
 await tick();
});

test('a degraded collection is reported but not retained as a successful cache entry',async()=>{
 let n=0;
 const context=vm.createContext({window:{},LS:()=> 'test-session',
  refreshMarket:async()=>++n===1?{dataState:'degraded'}:undefined});
 vm.runInContext(fs.readFileSync('js/app-context.js','utf8'),context);
 const api=context.AppContext.create();
 assert.equal((await api.market(false,['^KS11'])).dataState,'degraded');
 await api.market(false,['^KS11']);
 await api.market(false,['^KS11']);
 assert.equal(n,2);
});

test('global market cannot extend the earliest underlying 30-second receipt or retain missing data as complete',async()=>{
 let clock=100000,calls=0;
 const context=vm.createContext({window:{},LS:()=> 'fixture',Date:{now:()=>clock},refreshMarket:async()=>{
  calls++;
  if(calls===2)return {dataState:'degraded'};
  return {dataState:'ready',expiresAt:calls===1?100001:clock+30000};
 }});
 vm.runInContext(fs.readFileSync('js/app-context.js','utf8'),context);
 const api=context.AppContext.create();
 await api.market(false,['SPY','^KS11']);
 assert.equal((await api.market(false,['^KS11','SPY'])).dataState,'ready');
 assert.equal(calls,1);
 clock=100001;
 assert.equal((await api.market(false,['SPY','^KS11'])).dataState,'degraded');
 assert.equal((await api.market(false,['^KS11','SPY'])).dataState,'ready');
 assert.equal(calls,3);
});

test('context teardown clears the independently cached flow state',()=>{
 let cleared=0;const ctx=vm.createContext({window:{},LS:()=>null,clearMarketFlow:()=>{cleared++}});
 vm.runInContext(fs.readFileSync('js/app-context.js','utf8'),ctx);ctx.AppContext.create().clear();assert.equal(cleared,1);
});
