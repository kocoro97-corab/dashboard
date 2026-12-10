'use strict';
// Synthetic: GAS phase 1 public futures shared cache. No NH, GAS or network access.
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const KST=9*3600000;
// KST wall clock -> epoch ms. 2026-12-14 is a Monday.
const kst=(y,m,d,hh,mm=0,ss=0)=>Date.UTC(y,m-1,d,hh,mm,ss)-KST;
function setup({start=kst(2026,12,14,10,0),codeFor=p=>p+'6C000'}={}){
  const ctx=vm.createContext({Date,JSON,Math,Number,Object,CacheService:{getScriptCache:()=>({get:()=>null,put(){}})},Utilities:{formatDate:()=> '20261214',sleep(){}}});
  vm.runInContext(fs.readFileSync('gas/Nhplug.gs','utf8'),ctx);
  const state={now:start,store:new Map(),puts:[],fetches:0,sleeps:0,code:codeFor,failGet:false};
  const cache={get:k=>{if(state.failGet)throw new Error('cache down');const v=state.store.get(k);return v&&v.until>state.now?v.value:null},
    put:(k,value,s)=>{state.puts.push({k,s});state.store.set(k,{value,until:state.now+s*1000})},remove:k=>state.store.delete(k)};
  const reader=ctx.createNhFutureCacheV2_({code:p=>state.code(p),cache:()=>cache,now:()=>state.now,sleep:ms=>{state.sleeps++;state.now+=ms;if(state.onSleep)state.onSleep()}});
  const quote=(prefix,over={})=>{const code=state.code(prefix);return {p:1500,prev:1490,code,requestCode:'K'+code,expiry:'20261217',contractVerified:true,
    observedAt:state.now-30000,receivedAt:new Date(state.now).toISOString(),...over}};
  const fresh=over=>prefix=>{state.fetches++;return quote(prefix,typeof over==='function'?over():over)};
  return {ctx,reader,state,cache,fresh,quote};
}

test('session calendar: regular, night, closed, weekend and night roll-over in KST',()=>{
  const {ctx}=setup();const s=ms=>ctx.nhFutSession_(ms);
  assert.equal(s(kst(2026,12,14,8,44)).kind,'CLOSED');
  assert.equal(s(kst(2026,12,14,8,45)).kind,'DAY');assert.equal(s(kst(2026,12,14,8,45)).id,'D20261214');
  assert.equal(s(kst(2026,12,14,15,44)).kind,'DAY');assert.equal(s(kst(2026,12,14,15,45)).kind,'CLOSED');
  assert.equal(s(kst(2026,12,14,15,45)).endAt,kst(2026,12,14,18,0),'closed until the night open');
  assert.equal(s(kst(2026,12,14,18,0)).id,'N20261214');assert.equal(s(kst(2026,12,15,5,59)).id,'N20261214');
  assert.equal(s(kst(2026,12,15,6,0)).kind,'CLOSED');
  assert.equal(s(kst(2026,12,19,5,0)).id,'N20261218','Friday night runs into Saturday morning');
  const sat=s(kst(2026,12,19,12,0));assert.equal(sat.kind,'CLOSED');assert.equal(sat.endAt,kst(2026,12,21,8,45),'weekend closes until Monday');
  assert.equal(s(kst(2026,12,21,3,0)).kind,'CLOSED','no Sunday night session');
});

test('miss then hit inside 12 s; expiry after 12 s triggers one new upstream read',()=>{
  const {reader,state,fresh}=setup();
  const a=reader.read('A06',fresh());assert.equal(a.sharedCache.state,'MISS');assert.equal(state.puts.find(x=>x.k==='nhq_shared_v2_A066C000').s,12);
  state.now+=11000;const b=reader.read('A06',fresh());assert.equal(b.sharedCache.state,'HIT');assert.equal(b.p,1500);assert.equal(b.sharedCache.ageMs,11000);
  assert.equal(b.receivedAt,a.receivedAt,'original receipt time and observation are preserved');assert.equal(b.observedAt,a.observedAt);
  state.now+=1500;assert.equal(reader.read('A06',fresh()).sharedCache.state,'MISS');assert.equal(state.fetches,2);
  assert.ok(state.puts.every(x=>/^nhq_(shared|flight)_v2_A0[16][0-9][1-9ABC]000$/.test(x.k)),'only public contract keys are written');
});

test('A01 and A06 never share an entry',()=>{
  const {reader,state,fresh}=setup();reader.read('A01',fresh());reader.read('A06',fresh());assert.equal(state.fetches,2);
  assert.equal(reader.read('A01',fresh()).code,'A016C000');assert.equal(reader.read('A06',fresh()).code,'A066C000');assert.equal(state.fetches,2);
});

test('concurrent request waits for the in-flight read instead of calling NH again',()=>{
  const {reader,state,cache,fresh,quote}=setup();
  cache.put('nhq_flight_v2_A066C000','1',8);
  state.onSleep=()=>{if(state.sleeps===2){const now=state.now;cache.put('nhq_shared_v2_A066C000',JSON.stringify({v:2,q:quote('A06'),code:'A066C000',expiry:'20261217',session:'D20261214',kind:'DAY',cachedAt:now,until:now+12000}),12)}};
  const r=reader.read('A06',fresh());assert.equal(r.sharedCache.state,'SHARED');assert.equal(state.fetches,0);assert.equal(state.sleeps,2);
});

test('an abandoned in-flight marker costs at most the bounded wait, then reads directly',()=>{
  const {reader,state,cache,fresh}=setup();cache.put('nhq_flight_v2_A066C000','1',8);
  const before=state.now,r=reader.read('A06',fresh());
  assert.equal(r.sharedCache.state,'MISS');assert.equal(state.fetches,1);assert.ok(state.now-before<=3000);
  assert.equal(cache.get('nhq_flight_v2_A066C000'),null,'marker removed after the read');
});

test('correction: a changed upstream quote replaces the cached one at the next refresh',()=>{
  const {reader,state,fresh}=setup();reader.read('A06',fresh({p:1500}));
  state.now+=5000;assert.equal(reader.read('A06',fresh({p:1503})).p,1500,'within the refresh window');
  state.now+=8000;const r=reader.read('A06',fresh({p:1503}));assert.equal(r.p,1503);assert.equal(r.sharedCache.state,'MISS');
});

test('contract roll: a new month code never reuses the previous contract',()=>{
  const {reader,state,fresh}=setup({start:kst(2026,12,10,15,44,50)});
  reader.read('A06',fresh());assert.equal(state.fetches,1);
  state.now=kst(2026,12,10,15,45,1);state.code=p=>p+'73000';
  const r=reader.read('A06',fresh({expiry:'20270311'}));assert.equal(r.code,'A0673000');assert.equal(r.expiry,'20270311');assert.equal(state.fetches,2);
});

test('expired, mismatched or unverified entries are never served',()=>{
  for(const bad of [{expiry:'20261213'},{code:'A016C000'},{requestCode:'KA066C001'},{contractVerified:false},{observedAt:kst(2026,12,14,11,0)}]){
    const {reader,state,cache,quote,fresh}=setup();const now=state.now,q=Object.assign(quote('A06'),bad);
    cache.put('nhq_shared_v2_A066C000',JSON.stringify({v:2,q,code:'A066C000',expiry:q.expiry,session:'D20261214',kind:'DAY',cachedAt:now,until:now+12000}),12);
    assert.equal(reader.read('A06',fresh()).sharedCache.state,'MISS',JSON.stringify(bad));assert.equal(state.fetches,1);
  }
  const {reader,state,cache,fresh}=setup();cache.put('nhq_shared_v2_A066C000','{not json',12);
  assert.equal(reader.read('A06',fresh()).sharedCache.state,'MISS');assert.equal(state.fetches,1);
});

test('stale guard: an entry from the previous session is not shown as live',()=>{
  const {reader,state,fresh}=setup({start:kst(2026,12,14,15,44,55)});reader.read('A06',fresh());
  state.now=kst(2026,12,14,15,45,2);const r=reader.read('A06',fresh());
  assert.equal(r.sharedCache.state,'MISS','session changed from DAY to CLOSED inside the 12 s window');assert.equal(state.fetches,2);
});

test('closing reuse: a quote read after the close is reused, capped at 30 min and the next open',()=>{
  const {reader,state,fresh}=setup({start:kst(2026,12,14,16,0)});
  const a=reader.read('A06',fresh());assert.equal(a.sharedCache.final,true);assert.equal(state.puts.at(-1).s,1800);
  state.now+=29*60000;assert.equal(reader.read('A06',fresh()).sharedCache.state,'HIT');assert.equal(state.fetches,1);
  state.now+=61000;assert.equal(reader.read('A06',fresh()).sharedCache.state,'MISS','revalidated for late corrections');
  const near=setup({start:kst(2026,12,14,17,55)});near.reader.read('A06',near.fresh());assert.equal(near.state.puts.at(-1).s,300,'ends exactly at the night open');
  near.state.now=kst(2026,12,14,18,0,1);assert.equal(near.reader.read('A06',near.fresh()).sharedCache.state,'MISS');
});

test('idle session (holiday or halt) keeps the quote 60 s, never marks it final',()=>{
  const {reader,state,fresh}=setup({start:kst(2026,12,14,10,0)});
  const r=reader.read('A06',fresh({observedAt:kst(2026,12,11,15,45)}));
  assert.equal(r.sharedCache.final,false);assert.equal(state.puts.at(-1).s,60);
  const live=setup({start:kst(2026,12,14,8,50)});live.reader.read('A06',live.fresh({observedAt:kst(2026,12,11,15,45)}));
  assert.equal(live.state.puts.at(-1).s,12,'first 10 minutes after the open stay on the live cycle');
});

test('failure recovery: an NH error is not cached and the next request reads again',()=>{
  const {reader,state,cache,fresh}=setup();
  assert.throws(()=>reader.read('A06',()=>{state.fetches++;throw new Error('NH_HTTP')}),/NH_HTTP/);
  assert.equal(cache.get('nhq_flight_v2_A066C000'),null);assert.equal(cache.get('nhq_shared_v2_A066C000'),null);
  assert.equal(reader.read('A06',fresh()).sharedCache.state,'MISS');assert.equal(state.fetches,2);
  state.failGet=true;assert.equal(reader.read('A06',fresh()).p,1500,'cache outage falls back to the existing direct read');assert.equal(state.fetches,3);
});

test('wiring: nhFutQuote_ goes through the shared cache and handleNhQuotes keeps its session check',()=>{
  const src=fs.readFileSync('gas/Nhplug.gs','utf8');
  assert.match(src,/function nhFutQuote_\(prefix\) \{\n  if\(!\/\^\(A01\|A06\)\$\/\.test\(prefix\)\)throw nhFailure_\('NH_UNSUPPORTED'\);\n  return createNhFutureCacheV2_/);
  assert.ok(!src.includes('nhq_dated_v1_'),'old 5 s per-code cache removed');
  assert.match(src,/function handleNhQuotes\(token, items\) \{\n  if \(!sessionUser_\(token\)\) return/);
  const cacheBlock=src.slice(src.indexOf('function createNhFutureCacheV2_'),src.indexOf('function nhFutQuoteFresh_'));
  assert.ok(!/acct|token|session_?User|holding/i.test(cacheBlock.replace(/session\.(kind|id|startAt|endAt)|session:|session\b/g,'')),'no account or identity data in the shared cache');
});
