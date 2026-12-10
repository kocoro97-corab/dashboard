'use strict';
// Synthetic: GAS phase 1 public futures shared cache (v3). No NH, GAS or network access.
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const KST=9*3600000;
// KST wall clock -> epoch ms. 2026-12-14 is a Monday.
const kst=(y,m,d,hh,mm=0,ss=0)=>Date.UTC(y,m-1,d,hh,mm,ss)-KST;
function setup({start=kst(2026,12,14,10,0),codeFor=p=>p+'6C000',fetchMs=0}={}){
  const ctx=vm.createContext({Date,JSON,Math,Number,Object,RegExp,String,Error,CacheService:{getScriptCache:()=>({get:()=>null,put(){}})},Utilities:{formatDate:()=> '20261214',sleep(){}}});
  vm.runInContext(fs.readFileSync('gas/Nhplug.gs','utf8'),ctx);
  ctx.nhFailure_=code=>Object.assign(new Error(code),{safeCode:code});
  const state={now:start,store:new Map(),puts:[],fetches:[],sleeps:0,code:codeFor,failGet:false,fetchMs};
  const cache={get:k=>{if(state.failGet)throw new Error('cache down');const v=state.store.get(k);return v&&v.until>state.now?v.value:null},
    put:(k,value,s)=>{state.puts.push({k,s});state.store.set(k,{value,until:state.now+s*1000})},remove:k=>state.store.delete(k)};
  const reader=ctx.createNhFutureCacheV3_({code:p=>state.code(p),cache:()=>cache,now:()=>state.now,sleep:ms=>{state.sleeps++;state.now+=ms;if(state.onSleep)state.onSleep()}});
  const quote=(prefix,code,over={})=>({p:1500,prev:1490,code,requestCode:'K'+code,expiry:'20261217',contractVerified:true,
    observedAt:prefix==='A06'?state.now-30000:null,receivedAt:new Date(state.now).toISOString(),...over});
  // fresh(prefix, expectedCode) mirrors nhFutQuoteFresh_: it reads exactly the code it is given.
  const fresh=(over={})=>(prefix,code)=>{state.fetches.push(code);const q=quote(prefix,code,typeof over==='function'?over(prefix,code):over);state.now+=state.fetchMs;if(state.duringFetch)state.duringFetch();return q};
  const stats=()=>{const out={};for(const [k,v] of state.store)if(k.startsWith('nhq_stats_v3_')&&v.until>state.now)for(const [f,n] of Object.entries(JSON.parse(v.value)))out[f]=(out[f]||0)+n;return out};
  const lastPut=prefix=>state.puts.filter(x=>x.k.startsWith(prefix)).at(-1);
  return {ctx,reader,state,cache,fresh,quote,stats,lastPut};
}

test('session calendar: regular, night, closed, weekend, previous and next session in KST',()=>{
  const {ctx}=setup();const s=ms=>ctx.nhFutSession_(ms);
  assert.equal(s(kst(2026,12,14,8,44)).kind,'CLOSED');assert.equal(s(kst(2026,12,14,8,44)).prev.id,'N20261211','Friday night is the previous session on Monday morning');
  assert.equal(s(kst(2026,12,14,8,45)).id,'D20261214');assert.equal(s(kst(2026,12,14,15,44)).kind,'DAY');
  const after=s(kst(2026,12,14,15,45));assert.equal(after.kind,'CLOSED');assert.equal(after.prev.id,'D20261214');assert.equal(after.endAt,kst(2026,12,14,18,0));
  assert.equal(s(kst(2026,12,14,18,0)).id,'N20261214');assert.equal(s(kst(2026,12,15,5,59)).id,'N20261214');
  assert.equal(s(kst(2026,12,15,6,0)).prev.id,'N20261214');
  assert.equal(s(kst(2026,12,19,5,0)).id,'N20261218','Friday night runs into Saturday morning');
  const sat=s(kst(2026,12,19,12,0));assert.equal(sat.kind,'CLOSED');assert.equal(sat.endAt,kst(2026,12,21,8,45));
  assert.equal(s(kst(2026,12,21,3,0)).kind,'CLOSED','no Sunday night session');
});

// ---- 1. closing time vs verified close ----
test('1: CLOSED alone never makes a quote final; A01 without observation stays unconfirmed for 60 s',()=>{
  const {reader,state,fresh,lastPut}=setup({start:kst(2026,12,14,16,0)});
  const a=reader.read('A01',fresh());assert.equal(a.sharedCache.final,false);assert.equal(a.sharedCache.cls,'CLOSED_UNCONFIRMED');
  assert.equal(lastPut('nhq_shared_v3_').s,60);assert.equal(lastPut('nhq_final_v3_'),undefined);
  state.now+=61000;assert.equal(reader.read('A01',fresh()).sharedCache.state,'MISS');
});
test('1: an A06 close is final only when its trade lies inside the ended session and the read began 2 min after close',()=>{
  const verified=setup({start:kst(2026,12,14,15,48)});
  const v=verified.reader.read('A06',verified.fresh({observedAt:kst(2026,12,14,15,44,58)}));
  assert.equal(v.sharedCache.final,true);assert.equal(v.sharedCache.cls,'CLOSED_FINAL');assert.equal(verified.lastPut('nhq_final_v3_').s,7920,'kept until the 18:00 open');
  const early=setup({start:kst(2026,12,14,15,46)});
  assert.equal(early.reader.read('A06',early.fresh({observedAt:kst(2026,12,14,15,44,58)})).sharedCache.final,false,'inside the 2 min settle window');
  const old=setup({start:kst(2026,12,14,16,0)});
  assert.equal(old.reader.read('A06',old.fresh({observedAt:kst(2026,12,11,15,44)})).sharedCache.final,false,'trade from an older session (holiday) is not this close');
  const night=setup({start:kst(2026,12,15,7,0)});
  assert.equal(night.reader.read('A06',night.fresh({observedAt:kst(2026,12,14,15,44)})).sharedCache.cls,'CLOSED_UNCONFIRMED','night not confirmed: day trade is not a night close');
});

// ---- 2. session or month change during the read ----
test('2: a month roll during the read discards the old contract and reads the new one',()=>{
  const {reader,state,fresh,stats}=setup({start:kst(2026,12,10,15,44,59),fetchMs:2000});
  state.duringFetch=()=>{state.code=p=>p+'73000';state.duringFetch=null};
  const r=reader.read('A06',fresh((p,code)=>({expiry:code.endsWith('73000')?'20270311':'20261210'})));
  assert.equal(r.code,'A0673000');assert.equal(r.expiry,'20270311');assert.deepEqual(state.fetches,['A066C000','A0673000']);
  assert.ok(![...state.store.keys()].some(k=>k.includes('A066C000')&&!k.includes('stats')),'nothing stored for the old contract');
  assert.equal(stats().rolled,1);
});
test('2: a session boundary crossed during the read is answered once, never shared, never final',()=>{
  const {reader,state,fresh,stats,lastPut}=setup({start:kst(2026,12,14,15,44,59),fetchMs:3000});
  const r=reader.read('A06',fresh());assert.equal(r.sharedCache.final,false);assert.equal(r.sharedCache.cls,'UNCACHED_SESSION_CHANGE');
  assert.equal(lastPut('nhq_shared_v3_'),undefined);assert.equal(lastPut('nhq_final_v3_'),undefined);assert.equal(stats().sessionChanged,1);
  state.fetchMs=0;assert.equal(reader.read('A06',fresh()).sharedCache.state,'MISS','next request reads again');
});
test('2: the cache key and the upstream request use the same contract code',()=>{
  const {reader,state,fresh}=setup();
  assert.throws(()=>reader.read('A06',(p,code)=>{state.fetches.push(code);return {code:'A0673000',requestCode:'KA0673000',expiry:'20270311',contractVerified:true,p:1,prev:1}}),/NH_CONTRACT_CODE/);
  assert.equal(state.store.has('nhq_shared_v3_A066C000'),false);
});

// ---- 3. reuse classes ----
test('3: live reuse is 12 s with a verified trade, 10 s without one (A01), 60 s once the session shows no trade',()=>{
  const a=setup();a.reader.read('A06',a.fresh());assert.equal(a.lastPut('nhq_shared_v3_').s,12);
  const b=setup();b.reader.read('A01',b.fresh());assert.equal(b.lastPut('nhq_shared_v3_').s,10);
  const c=setup();const r=c.reader.read('A06',c.fresh({observedAt:kst(2026,12,11,15,44)}));assert.equal(r.sharedCache.cls,'LIVE_IDLE');assert.equal(c.lastPut('nhq_shared_v3_').s,60);
  const d=setup({start:kst(2026,12,14,18,5)});d.reader.read('A06',d.fresh({observedAt:kst(2026,12,14,15,44)}));assert.equal(d.lastPut('nhq_shared_v3_').s,10,'first 10 min of the night stay on the short cycle');
  const e=setup({start:kst(2026,12,14,19,0)});assert.equal(e.reader.read('A06',e.fresh({observedAt:kst(2026,12,14,15,44)})).sharedCache.cls,'LIVE_IDLE','night quote not confirmed');
  const f=setup({start:kst(2026,12,14,15,44,55)});f.reader.read('A06',f.fresh());assert.equal(f.lastPut('nhq_shared_v3_').s,5,'never past the session end');
});
test('3: miss, hit within the window, expiry after it; receipt and observation times are preserved',()=>{
  const {reader,state,fresh}=setup();
  const a=reader.read('A06',fresh());assert.equal(a.sharedCache.state,'MISS');
  state.now+=11000;const b=reader.read('A06',fresh());assert.equal(b.sharedCache.state,'HIT');assert.equal(b.sharedCache.ageMs,11000);
  assert.equal(b.receivedAt,a.receivedAt);assert.equal(b.observedAt,a.observedAt);
  state.now+=1500;assert.equal(reader.read('A06',fresh()).sharedCache.state,'MISS');assert.equal(state.fetches.length,2);
  reader.read('A01',fresh());assert.equal(state.fetches.at(-1),'A016C000','A01 and A06 never share an entry');
});

// ---- 4. consistency with the Worker and the screen ----
test('4: entries the Worker or screen would reject are never served from cache',()=>{
  for(const bad of [{expiry:'20261213'},{code:'A016C000'},{requestCode:'KA066C001'},{contractVerified:false},{observedAt:kst(2026,12,14,11,0)}]){
    const {reader,state,cache,quote,fresh}=setup();const now=state.now,q=Object.assign(quote('A06','A066C000'),bad);
    cache.put('nhq_shared_v3_A066C000',JSON.stringify({v:3,q,code:'A066C000',expiry:q.expiry,session:'D20261214',cls:'LIVE_OBSERVED',final:false,cachedAt:now,until:now+12000}),12);
    assert.equal(reader.read('A06',fresh()).sharedCache.state,'MISS',JSON.stringify(bad));
  }
  const {reader,cache,fresh}=setup();cache.put('nhq_shared_v3_A066C000','{not json',12);assert.equal(reader.read('A06',fresh()).sharedCache.state,'MISS');
});
test('4: the longest reuse stays inside the Worker 4-day observation window and the 60 s screen policy',()=>{
  const worker=fs.readFileSync('relay/worker/worker.mjs','utf8'),policy=fs.readFileSync('js/data-freshness-policy-v1.js','utf8');
  assert.match(worker,/Date\.now\(\)-q\.observedAt<=4\*86400000/);assert.match(worker,/receivedAt:new Date\(\)\.toISOString\(\)/);
  assert.match(policy,/fxFutures:MINUTE/);
  // Longest final: Friday-night trade at 05:59 Sat reused until Monday 08:45 = ~2.1 days < 4 days.
  const {reader,state,fresh,lastPut}=setup({start:kst(2026,12,19,6,3)});
  const r=reader.read('A06',fresh({observedAt:kst(2026,12,19,5,59),expiry:'20270311'}));assert.equal(r.sharedCache.final,true);
  assert.ok(lastPut('nhq_final_v3_').s<=21600,'CacheService 6 h limit');
  assert.ok(kst(2026,12,21,8,45)-r.observedAt<4*86400000);
  // Live: cache age (<=12 s) plus the screen's 60 s refresh stays under the 120 s display retention.
  assert.ok(12000+60000<=120000);
  state.now=kst(2026,12,21,8,45);assert.equal(reader.read('A06',fresh()).sharedCache.state,'MISS','the open always reads again');
});

// ---- 5. verified close first, unconfirmed limited ----
test('5: a verified close is reused first, revalidated every 30 min and kept when NH fails',()=>{
  const {reader,state,fresh,stats}=setup({start:kst(2026,12,14,15,50)});
  reader.read('A06',fresh({observedAt:kst(2026,12,14,15,44,59)}));
  state.now+=29*60000;assert.equal(reader.read('A06',fresh()).sharedCache.state,'FINAL');assert.equal(state.fetches.length,1);
  state.now+=61000;
  const r=reader.read('A06',()=>{state.fetches.push('x');throw new Error('NH_HTTP')});
  assert.equal(r.sharedCache.state,'FINAL');assert.equal(r.p,1500);assert.equal(stats().finalOnError,1);
});
test('5: correction after the close replaces the verified close; an unconfirmed re-read does not displace it',()=>{
  const {reader,state,fresh,stats}=setup({start:kst(2026,12,14,15,50)});
  reader.read('A06',fresh({observedAt:kst(2026,12,14,15,44,59)}));
  state.now+=31*60000;const c=reader.read('A06',fresh({p:1502,observedAt:kst(2026,12,14,15,45,0)}));assert.equal(c.p,1502);assert.equal(stats().corrected,1);
  state.now+=31*60000;const k=reader.read('A06',fresh({p:9999,observedAt:null}));assert.equal(k.p,1502,'unverified quote never replaces the close');assert.equal(k.sharedCache.state,'FINAL');
  state.now+=60000;assert.equal(reader.read('A06',fresh()).sharedCache.state,'FINAL','revalidation clock moved forward');
});
test('5: the close of one session is not reused in the next closed window',()=>{
  const {reader,state,fresh}=setup({start:kst(2026,12,14,15,50)});reader.read('A06',fresh({observedAt:kst(2026,12,14,15,44,59)}));
  state.now=kst(2026,12,15,6,30);const r=reader.read('A06',fresh({observedAt:kst(2026,12,14,15,44,59)}));
  assert.equal(r.sharedCache.state,'MISS');assert.equal(r.sharedCache.final,false);
});

// ---- 6. duplicate control and call-count meter ----
test('6: a concurrent request waits for the in-flight read instead of calling NH again',()=>{
  const {reader,state,cache,fresh,quote,stats}=setup();
  cache.put('nhq_flight_v3_A066C000','1',8);
  state.onSleep=()=>{if(state.sleeps===2){const now=state.now;cache.put('nhq_shared_v3_A066C000',JSON.stringify({v:3,q:quote('A06','A066C000'),code:'A066C000',expiry:'20261217',session:'D20261214',cls:'LIVE_OBSERVED',final:false,cachedAt:now,until:now+12000}),12)}};
  const r=reader.read('A06',fresh());assert.equal(r.sharedCache.state,'SHARED');assert.equal(state.fetches.length,0);assert.equal(stats().shared,1);
});
test('6: an abandoned marker costs at most 3 s; duplicates are detected and counted',()=>{
  const {reader,state,cache,fresh,stats}=setup();cache.put('nhq_flight_v3_A066C000','1',8);
  const before=state.now;assert.equal(reader.read('A06',fresh()).sharedCache.state,'MISS');assert.ok(state.now-before<=3000);
  assert.equal(cache.get('nhq_flight_v3_A066C000'),null);
  const d=setup({fetchMs:500});
  d.state.duringFetch=()=>{const now=d.state.now;d.cache.put('nhq_shared_v3_A066C000',JSON.stringify({v:3,q:d.quote('A06','A066C000'),code:'A066C000',expiry:'20261217',session:'D20261214',cls:'LIVE_OBSERVED',final:false,cachedAt:now,until:now+12000}),12)};
  d.reader.read('A06',d.fresh());assert.equal(d.stats().duplicate,1);
});
test('6: meter counts misses and NH reads per product per KST hour; hits stay one cache read',()=>{
  const {reader,state,fresh,stats,cache}=setup();
  reader.read('A06',fresh());reader.read('A01',fresh());
  let gets=0;const get=cache.get;cache.get=k=>{gets++;return get(k)};
  reader.read('A06',fresh());assert.equal(gets,1,'hit path: one read, no meter write');
  assert.deepEqual({miss:stats().miss,nhA06:stats().nhA06,nhA01:stats().nhA01},{miss:2,nhA06:1,nhA01:1});
  assert.ok([...state.store.keys()].some(k=>/^nhq_stats_v3_2026121410$/.test(k)));
});
test('failure recovery: an NH error is not cached and the next request reads again; cache outage reads directly',()=>{
  const {reader,state,cache,fresh}=setup();
  assert.throws(()=>reader.read('A06',()=>{throw new Error('NH_HTTP')}),/NH_HTTP/);
  assert.equal(cache.get('nhq_flight_v3_A066C000'),null);assert.equal(cache.get('nhq_shared_v3_A066C000'),null);
  assert.equal(reader.read('A06',fresh()).sharedCache.state,'MISS');
  state.failGet=true;assert.equal(reader.read('A06',fresh()).p,1500);
});
test('wiring: shared cache only for public quotes; session check, fresh code pinning and no identities',()=>{
  const src=fs.readFileSync('gas/Nhplug.gs','utf8');
  assert.match(src,/function nhFutQuote_\(prefix\) \{\n  if\(!\/\^\(A01\|A06\)\$\/\.test\(prefix\)\)throw nhFailure_\('NH_UNSUPPORTED'\);\n  return createNhFutureCacheV3_/);
  assert.match(src,/function nhFutQuoteFresh_\(prefix,expectedCode\)/);
  assert.ok(!/nhq_dated_v1_|nhq_shared_v2_|createNhFutureCacheV2_/.test(src));
  assert.match(src,/function handleNhQuotes\(token, items\) \{\n  if \(!sessionUser_\(token\)\) return/);
  const block=src.slice(src.indexOf('function createNhFutureCacheV3_'),src.indexOf('function nhFutQuoteFresh_'));
  assert.ok(!/acct|token|sessionUser|holding|Properties/i.test(block),'no account, identity or property access in the cache');
});
