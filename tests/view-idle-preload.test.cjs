'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const Idle=require('../js/view-idle-preload.js');
function fixture(){
 let next=0;
 const timers=new Map(),calls=[];
 const state={page:'home',revision:1,scope:'synthetic-session-A',authenticated:true,publicConnected:true,visible:true,enabled:true,market:'KR'};
 const relay={active:0,queued:0,backpressureMs:0};
 const warm=Idle.create({state:()=>({...state}),readState:()=>({...relay}),
  load:async kind=>{calls.push(kind.kind);return true},
  later:fn=>{const id=++next;timers.set(id,fn);return id},
  clearLater:id=>timers.delete(id)});
 async function fire(){const callbacks=[...timers.values()];timers.clear();callbacks.forEach(fn=>fn());await new Promise(resolve=>setImmediate(resolve))}
 return {state,relay,warm,calls,fire,timers};
}
test('only permitted public target is prepared after foreground and idle',async()=>{
 const f=fixture();
 assert.equal(f.warm.schedule('home'),true);
 assert.deepEqual(f.calls,[]);
 await f.fire();
 assert.deepEqual(f.calls,['benchmark']);
 assert.equal(f.warm.schedule('home'),true);
 await f.fire();
 assert.deepEqual(f.calls,['benchmark','market-inputs'],'repeat only fills inputs not already prepared');
 f.state.page='sectors';f.state.revision++;
 assert.equal(f.warm.schedule('sectors'),true);
 await f.fire();
 assert.deepEqual(f.calls,['benchmark','market-inputs','benchmark']);
 for(const page of ['accounts','settings','diagnostics']){
  f.state.page=page;f.state.revision++;
  assert.equal(f.warm.schedule(page),false,'private and diagnostic pages never prefetch');
 }
});
test('navigation, hidden tab and logout cancel pending idle work',async()=>{
 const f=fixture();
 assert.equal(f.warm.schedule('home'),true);
 f.warm.cancel();
 await f.fire();
 assert.deepEqual(f.calls,[]);
 assert.equal(f.warm.schedule('home'),true);
 f.state.page='market';f.state.revision++;
 await f.fire();
 assert.deepEqual(f.calls,[]);
 f.state.visible=false;
 assert.equal(f.warm.schedule('market'),true,'remember verified route readiness while hidden');
 assert.equal(f.timers.size,0,'do not queue browser reads while hidden');
 f.state.visible=true;
 assert.equal(f.warm.schedule('market'),true);
 f.state.authenticated=false;
 await f.fire();
 assert.deepEqual(f.calls,[]);
 f.warm.clear();
 assert.equal(f.timers.size,0);
});
test('relay queue, congestion or missing transport state prevent idle fetches',async()=>{
 const f=fixture();
 for(const key of ['active','queued','backpressureMs']){
  f.relay[key]=1;
  assert.equal(f.warm.schedule('home'),true);
  await f.fire();
  assert.deepEqual(f.calls,[]);
  f.relay[key]=0;
 }
 assert.equal(f.warm.schedule('home'),true);
 await f.fire();
 assert.deepEqual(f.calls,['benchmark']);
});
test('a new authorized session resets one-time prefetch without persisting private data',async()=>{
 const f=fixture();
 f.warm.schedule('home');await f.fire();
 f.state.scope='synthetic-session-B';
 f.state.revision++;
 f.warm.schedule('home');await f.fire();
 assert.deepEqual(f.calls,['benchmark','benchmark']);
 assert.equal(typeof f.warm.snapshot,'undefined');
 assert.equal(typeof f.warm.send,'undefined');
});

test('public counters exclude scope and distinguish unavailable, failure, cancellation and success',async()=>{
 const state={page:'home',revision:1,scope:'synthetic-secret',authenticated:true,publicConnected:true,visible:true,enabled:true,market:'KR'};
 const relay={active:0,queued:0,backpressureMs:0,limit:1};
 let tick,reply=async()=>null;
 const warm=Idle.create({state:()=>state,readState:()=>relay,later:(fn,ms)=>{assert.ok(ms>=750);tick=fn;return 1},
  clearLater:()=>{tick=null},load:()=>reply()});
 const fire=async()=>{const fn=tick;tick=null;await fn()};
 warm.schedule('home');await fire();assert.equal(warm.publicStats().started,0);
 relay.limit=2;warm.capacity();await fire();assert.equal(warm.publicStats().unavailable,1);
 reply=async()=>{throw Error('secret-failure');};await fire();assert.equal(warm.publicStats().failed,1);
 let finish;reply=()=>new Promise(r=>finish=r);warm.schedule('home');const pending=fire();
 warm.hold();finish(true);await pending;assert.equal(warm.publicStats().cancelled,1);
 assert.equal(warm.publicStats().completed,0);
 assert.doesNotMatch(JSON.stringify(warm.publicStats()),/secret/);
 warm.clear();assert.equal(warm.publicStats(),null);
});

test('explicit cache reuse, market-scope changes, policy skips and failed-shaped replies stay distinct',async()=>{
 const state={page:'home',revision:1,scope:'fixture',authenticated:true,publicConnected:true,visible:true,enabled:true,market:'KR',freshness:'session-1'};
 let tick,lookups=0;
 const warm=Idle.create({state:()=>state,readState:()=>({active:0,queued:0,backpressureMs:0,limit:2}),
  later:fn=>{tick=fn;return 1},clearLater:()=>{tick=null},load:async({kind},_,reuse)=>{
   lookups++;
   if(kind==='market-inputs')return 'skipped';
   if(state.freshness==='session-2')return {status:'failed'};
   reuse();return true;
  }});
 const fire=async()=>{const fn=tick;tick=null;await fn()};
 warm.schedule('home');await fire();await fire();await fire();await fire();
 assert.equal(warm.publicStats().reused,2);assert.equal(warm.publicStats().skipped,2);assert.equal(warm.publicStats().completed,0);
 warm.schedule('home');await fire();assert.equal(lookups,4);
 state.freshness='session-2';warm.schedule('home');await fire();
 assert.equal(lookups,5);assert.equal(warm.publicStats().unavailable,1);assert.equal(warm.publicStats().completed,0);
});

test('partial market readiness queues only the distinct benchmark and never starts an account refresh',async()=>{
 const state={page:'market',revision:1,scope:'fixture',authenticated:true,publicConnected:true,visible:true,enabled:true,market:'KR',
 accountAllowed:true,selection:{symbol:'005930',market:'KR'}};
 const calls=[];let fn;
 const warm=Idle.create({state:()=>state,readState:()=>({active:0,queued:0,backpressureMs:0,limit:2}),
  later:f=>{fn=f;return 1},clearLater:()=>{fn=null},load:async item=>{calls.push(item.kind);return true},
  loadAccount:async()=>{calls.push('account');return true}});
 const release=warm.hold();warm.armAccount();warm.schedule('market',{partial:true});await Promise.resolve();
 assert.deepEqual(calls,[]);release();
 const next=fn;fn=null;await next();const done=fn;fn=null;await done();
 assert.deepEqual(calls,['benchmark']);assert.equal(warm.publicStats().partialScheduled,1);
});


test('failures and 429 remain bounded across menu changes and manual refreshes',async()=>{
 let at=0,timer=null;const calls=[];
 const state={page:'home',revision:1,scope:'fixture',authenticated:true,publicConnected:true,visible:true,enabled:true,market:'KR',freshness:'window1'};
 const w=Idle.create({state:()=>state,readState:()=>({active:0,queued:0,backpressureMs:0,limit:2}),now:()=>at,
  later:(fn,ms)=>{timer={fn,at:at+ms};return 1},clearLater:()=>{timer=null},load:async item=>{
   calls.push({at,item});if(calls.length===1)throw Object.assign(Error('relay'),{status:429});return null;
 }});
 async function through(t){let count=0;while(timer&&timer.at<=t){assert.ok(count++<50);const x=timer;timer=null;at=x.at;await x.fn()}at=t;}
 w.schedule('home',{partial:true});await through(1000);
 w.cancel();state.page='market';state.revision++;w.schedule('market',{partial:true});
 await through(119000);assert.equal(calls.length,1);assert.equal(w.publicStats().rateLimited,1);
 await through(250000);assert.equal(calls.length,3);
 w.cancel();state.page='home';state.revision++;w.schedule('home',{partial:true});
 w.schedule('home',{partial:true,preserve:true});await through(600000);
 assert.equal(calls.length,3);assert.equal(w.publicStats().followups,2);
 state.freshness='window2';await through(665000);assert.ok(calls.length>=4);
});

test('cancelled background work retries after visible return, not while foreground holds',async()=>{
 let at=0,timer,release;const calls=[];
 const s={page:'market',revision:1,scope:'fixture',authenticated:true,publicConnected:true,visible:true,enabled:true,market:'KR'};
 const w=Idle.create({state:()=>s,readState:()=>({active:0,queued:0,backpressureMs:0,limit:2}),now:()=>at,
  later:(fn,ms)=>{timer={fn,at:at+ms};return 1},clearLater:()=>{timer=null},load:t=>{
   calls.push(t.kind);return calls.length===1?new Promise(r=>release=r):true;
 }});
 w.schedule('market',{partial:true});at=750;const {fn:initial}=timer;timer=null;const pending=initial();
 const unhold=w.hold();s.visible=false;release(true);await pending;
 at=61000;unhold();assert.equal(timer,null);
 s.visible=true;w.resume();assert.equal(timer.at,61750);at=61750;await timer.fn();
 assert.deepEqual(calls,['benchmark','benchmark']);assert.equal(w.publicStats().cancelled,1);assert.equal(w.publicStats().followups,0);w.clear();
});

test('market route completing while hidden waits until visible, then warms only once',async()=>{
 const f=fixture();
 f.state.page='market';f.state.revision++;f.state.visible=false;
 assert.equal(f.warm.schedule('market',{partial:true}),true);
 await f.fire();
 assert.equal(f.timers.size,0);
 assert.deepEqual(f.calls,[]);
 f.state.visible=true;f.warm.resume();await f.fire();
 assert.deepEqual(f.calls,['benchmark']);
 f.state.visible=false;f.warm.suspend();
 f.state.visible=true;f.warm.resume();await f.fire();
 assert.deepEqual(f.calls,['benchmark']);
});

test('hidden route readiness cannot warm after the session ends or route changes',async()=>{
 for(const invalidate of [f=>{f.state.authenticated=false;f.state.scope=null},f=>{f.state.page='stocks';f.state.revision++}]){
  const f=fixture();
  f.state.visible=false;
  assert.equal(f.warm.schedule('home',{partial:true}),true);
  invalidate(f);
  f.state.visible=true;f.warm.resume();await f.fire();
  assert.equal(f.timers.size,0);
  assert.deepEqual(f.calls,[]);
 }
});

test('foreground refresh between attempts keeps an unfinished target queued and never resets its retry limit',async()=>{
 let at=0,timer=null;const calls=[];
 const s={page:'market',revision:1,scope:'fixture',authenticated:true,publicConnected:true,visible:true,enabled:true,market:'KR'};
 const w=Idle.create({state:()=>s,readState:()=>({active:0,queued:0,backpressureMs:0,limit:2}),now:()=>at,
  later:(fn,ms)=>{timer={fn,at:at+ms};return 1},clearLater:()=>{timer=null},
  load:async t=>{calls.push(t.kind);return null;}});
 async function fire(){const next=timer;timer=null;at=next.at;await next.fn();}
 w.schedule('market',{partial:true});await fire();assert.deepEqual(calls,['benchmark']);
 const hold=w.hold();w.schedule('market',{partial:true,preserve:true});assert.equal(timer,null);
 hold();assert.equal(timer.at,60750);await fire();
 w.schedule('market',{partial:true,preserve:true});
 while(timer&&timer.at<250000)await fire();
 assert.deepEqual(calls,['benchmark','benchmark','benchmark']);
 assert.equal(w.publicStats().followups,2);assert.equal(w.publicStats().completed,0);
});

test('abort and replacement session cannot release a live loader before its promise settles',async()=>{
 let timer=null,finish;const calls=[];
 const state={page:'home',revision:1,scope:'old-fixture',authenticated:true,publicConnected:true,visible:true,enabled:true,market:'KR'};
 const w=Idle.create({state:()=>state,readState:()=>({active:0,queued:0,limit:2,backpressureMs:0}),
  later:fn=>{timer=fn;return 1},clearLater:()=>{timer=null},load:(item,signal)=>{
   calls.push(signal);return calls.length===1?new Promise(r=>finish=r):true;
  }});
 w.schedule('home');const start=timer;timer=null;const old=start();
 w.cancel();assert.ok(calls[0].aborted);
 state.scope='new-fixture';state.revision++;w.schedule('home');w.capacity();
 assert.equal(timer,null);assert.equal(calls.length,1);
 finish(true);await old;assert.equal(w.publicStats().completed,0);
 const next=timer;timer=null;await next();assert.equal(calls.length,2);assert.equal(w.publicStats().completed,1);
 w.clear();
});

test('both markets use independent windows and closed markets do not recheck completed work until their window changes',async()=>{
 let at=0,timer=null;const calls=[],windows={KR:'closed-1',US:'active-1'};
 const state={page:'home',revision:1,scope:'same-login',authenticated:true,publicConnected:true,visible:true,enabled:true,market:'KR'};
 const w=Idle.create({state:()=>state,readState:()=>({active:0,queued:0,limit:2,backpressureMs:0}),now:()=>at,
  freshnessFor:item=>windows[item.market],closedFor:item=>item.market==='KR',
  later:(fn,ms)=>{timer={fn,at:at+ms};return 1},clearLater:()=>{timer=null},
  load:async item=>{calls.push(item.market+':'+item.kind);return true;}});
 async function through(t){let n=0;while(timer&&timer.at<=t){assert.ok(n++<60);const x=timer;timer=null;at=x.at;await x.fn()}at=t;}
 w.schedule('home');await through(5000);
 assert.deepEqual(calls,['KR:benchmark','KR:market-inputs','US:benchmark','US:market-inputs']);
 await through(605000);assert.equal(calls.filter(x=>x.startsWith('KR:')).length,2);
 assert.equal(calls.filter(x=>x==='US:benchmark').length,2);
 assert.equal(calls.filter(x=>x==='US:market-inputs').length,3);
 windows.KR='closed-2';await through(665000);
 assert.equal(calls.filter(x=>x.startsWith('KR:')).length,4);
 assert.equal(calls.filter(x=>x.startsWith('US:')).length,5);
});

test('background receipt distinguishes partial from completion and never claims storage',async()=>{
 let callback,t=100;const s={page:'home',revision:1,scope:'fixture-secret',authenticated:true,publicConnected:true,visible:true,enabled:true,market:'KR',selection:{market:'KR',symbol:'005930'}};
 const i=Idle.create({state:()=>s,readState:()=>({active:0,queued:0,backpressureMs:0}),load:async()=>{t+=12;return 'partial'},now:()=>t,later:fn=>{callback=fn;return 1},clearLater:()=>{}});
 i.schedule('home');await callback();
 const v=i.publicStats();assert.equal(v.completed,0);assert.equal(v.partial,1);
 assert.deepEqual(v.terminal,[{kind:'benchmark',market:'KR',outcome:'partial',elapsedMs:12,storage:'not_verified'}]);
 assert.doesNotMatch(JSON.stringify(v),/fixture-secret|005930/);
 i.clear();assert.equal(i.publicStats(),null);
});
