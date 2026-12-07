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
 assert.deepEqual(f.calls,['benchmark','market-inputs']);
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
 assert.equal(f.warm.schedule('market'),false);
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
 const warm=Idle.create({state:()=>state,readState:()=>relay,later:(fn,ms)=>{assert.equal(ms,750);tick=fn;return 1},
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
 warm.schedule('home');await fire();await fire();
 assert.equal(warm.publicStats().reused,1);assert.equal(warm.publicStats().skipped,1);assert.equal(warm.publicStats().completed,0);
 warm.schedule('home');await fire();assert.equal(warm.publicStats().recentSkips,1);assert.equal(warm.publicStats().reused,1);
 state.freshness='session-2';warm.schedule('home');await fire();
 assert.equal(lookups,4);assert.equal(warm.publicStats().unavailable,1);assert.equal(warm.publicStats().completed,0);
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
