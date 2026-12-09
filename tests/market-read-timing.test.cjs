'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const code=name=>fs.readFileSync('js/'+name+'.js','utf8');
const token='a'.repeat(64), secretUrl='https://synthetic.invalid/x?fake_key=NEVER_SERIALIZE';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function setup({persistent=false}={}){
 let clock=0;
 const requests=[];
 const url=new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/#/market');
 const c=vm.createContext({URL,AbortController,Event,location:url,AppRouter:{validHash:()=>true},performance:{now:()=>clock},
  LS:key=>key==='invest_is_admin'?'true':key==='invest_password_change'?false:token,
  MYINVEST_TRANSPORT_CONFIG:{mode:'relay',endpoint:persistent?'https://myinvest-v2-dev-relay.kocoro97.workers.dev/api':'https://relay.invalid/api',devSession:true,persistentRelay:persistent,accountReads:persistent,privateBriefings:persistent},
  MYINVEST_PERSISTENT_RELAY:{profile:'isolated',endpoint:'https://myinvest-v2-dev-relay.kocoro97.workers.dev/api'},
  MYINVEST_PRIVATE_BRIEFING_RELAY:{profile:'isolated-private-original',endpoint:'https://myinvest-v2-private-original-preview.kocoro97.workers.dev/api'},
  fetch:(_url,options)=>new Promise((resolve,reject)=>requests.push({resolve,reject,action:JSON.parse(options.body).action}))});
 vm.runInContext(code('web-performance-metrics'),c);
 vm.runInContext(code('transport'),c);
 return {m:c.MYInvestWebPerformance,t:c.DashboardTransport,requests,time:ms=>clock=ms,post:(signal)=>c.DashboardTransport.post({action:'publicFetch',url:secretUrl,token},{signal})};
}
const response=(status)=>new Response('{}',{status});
const plain=x=>JSON.parse(JSON.stringify(x));
test('transport associates actual request phases with the partial route, not a UI failure',async()=>{
 const f=setup(),id=f.m.begin('market'),mount=f.m.begin('market','mount');
 f.m.finish(mount);
 const first=f.post(),second=f.post();
 await tick();assert.equal(f.requests.length,1);
 f.time(8);f.requests[0].resolve(response(200));await first;await tick();
 assert.equal(f.requests.length,2);
 f.time(19);f.requests[1].resolve(response(502));await second;await tick();
 f.m.finish(id,'partial');
 const data=plain(f.m.snapshot());
 assert.equal(data.summary.market.partialCount,1);assert.equal(data.summary.market.failedCount,0);
 assert.equal(data.samples.find(x=>x.phase==='navigation').sampleId,id);
 assert.deepEqual(data.marketReads,[
  {routeSampleId:id,page:'market',kind:'public_read',outcome:'response',queueMs:0,physicalMs:8},
  {routeSampleId:id,page:'market',kind:'public_read',outcome:'http_error',queueMs:8,physicalMs:11}
 ]);
 assert.doesNotMatch(JSON.stringify(data),/NEVER_SERIALIZE|https?:\/\/|a{64}/);
});
test('a queued cancellation is not counted as a physical dispatch; logout drops any late record',async()=>{
 const f=setup();
 f.m.begin('market');
 const active=f.post(), abort=new AbortController(), queued=f.post(abort.signal);
 const rejected=assert.rejects(queued,{code:'READ_CANCELLED'});
 await tick();
 f.time(6);abort.abort();await rejected;
 assert.equal(f.requests.length,1);
 assert.equal(f.t.readState().active,1);
 assert.deepEqual(plain(f.m.snapshot().marketReads).map(x=>[x.outcome,x.queueMs,x.physicalMs]),[['cancelled',6,null]]);
 f.m.clear();f.time(20);f.requests[0].resolve(response(200));await active;await tick();
 assert.equal(f.m.snapshot().marketReads.length,0);
});
test('records are capped; private or out-of-route inputs are not eligible',()=>{
 const f=setup();
 assert.equal(f.m.marketRead('market','public_read'),null);
 f.m.begin('market');
 assert.equal(f.m.marketRead('market','nhAccounts'),null);
 assert.equal(f.m.marketRead('accounts','public_read'),null);
 for(let i=0;i<55;i++){f.time(i);const row=f.m.marketRead('market','public_read');row.dispatch();row.finish('response')}
 assert.equal(f.m.snapshot().marketReads.length,50);
});

test('stored-close click after navigation measures its own queue, wire and display time without leaking inputs',async()=>{
 const f=setup(),nav=f.m.begin('market');
 f.m.finish(nav,'ready');
 const running=f.post();
 const savedSampleId=f.m.begin('market','saved_lookup'),day='2026-12-04';
 assert.equal(f.m.marketRead('market','public_read'),null);
 assert.equal(f.m.marketRead('home','krx_saved_close',savedSampleId),null);
 const lookup=f.t.post({action:'krxSavedClose',token,tradingDay:day},{savedSampleId});
 await tick();assert.equal(f.requests.length,1);
 f.time(10);f.requests[0].resolve(response(200));await running;await tick();
 f.time(26);f.requests[1].resolve(response(200));await lookup;await tick();
 f.time(29);f.m.finish(savedSampleId,'ready');
 const cached=f.m.begin('market','saved_lookup');f.m.finish(cached,'ready',{cacheHit:true});
 const s=plain(f.m.snapshot());
 assert.equal(f.requests.length,2,'cache hit added no request');
 assert.equal(s.summary.market.count,1,'manual storage is not a navigation sample');
 assert.deepEqual(s.samples.filter(x=>x.phase==='saved_lookup'),[
  {page:'market',phase:'saved_lookup',result:'ready',elapsedMs:29,sampleId:savedSampleId},
  {page:'market',phase:'saved_lookup',result:'ready',elapsedMs:0,cacheHit:true,sampleId:cached}
 ]);
 assert.deepEqual(s.marketReads,[{routeSampleId:savedSampleId,page:'market',kind:'krx_saved_close',outcome:'response',queueMs:10,physicalMs:16}]);
 assert.doesNotMatch(JSON.stringify(s),/2026-12-04|NEVER_SERIALIZE|https?:\/\/|a{64}/);
});

test('market, KRX, Google Calendar, authorized account and private briefing share at most two physical leases',async()=>{
 const f=setup({persistent:true}),savedSampleId=f.m.begin('market','saved_lookup');
 const pending=[f.post(),f.t.post({action:'googleCalendarList',token}),
  f.t.post({action:'krxSavedClose',token},{savedSampleId}),
  f.t.post({action:'nhAccounts',token},{sessionAccountRead:true}),
  f.t.post({action:'privateMorningBriefing',token})];
 await tick();
 assert.equal(f.requests.length,2);
 let i=0;
 while(i<pending.length){
  assert.ok(f.t.readState().active<=2);
  assert.ok(f.requests.length-i<=2);
  assert.ok(f.requests[i],i);
  f.time(++i*5);f.requests[i-1].resolve(response(200));await tick();
 }
 await Promise.all(pending);await tick();
 assert.equal(f.requests.length,5);
 assert.deepEqual(f.requests.map(r=>r.action).sort(),['googleCalendarList','krxSavedClose','nhAccounts','privateMorningBriefing','publicFetch'].sort());
 assert.equal(f.t.readState().active,0);
 assert.deepEqual(plain(f.m.snapshot().marketReads).map(r=>r.kind),['krx_saved_close']);
});

test('a successful saved-store response with no record is not a navigation or transport failure',()=>{
 const f=setup(),nav=f.m.begin('home'),saved=f.m.begin('market','saved_lookup');
 f.m.finish(saved,'missing');f.m.finish(nav,'missing');
 const s=plain(f.m.snapshot());
 assert.equal(s.samples.find(x=>x.phase==='saved_lookup').result,'missing');
 assert.equal(s.summary.home.failedCount,1);
 assert.equal(s.summary.market,undefined);
});

test('NH futures report fixed targets and distinguish queued cancellation from a relay header after consumer cancellation',async()=>{
 const f=setup(),first=new AbortController(),second=new AbortController();
 f.m.begin('market');
 const data={action:'nhQuotes',token,items:[{k:'k3',t:'fut',c:'A01'},{k:'k4',t:'fut',c:'A06'}]};
 const a=assert.rejects(f.t.post(data,{signal:first.signal}),{code:'READ_CANCELLED'});
 const b=assert.rejects(f.t.post(data,{signal:second.signal}),{code:'READ_CANCELLED'});
 await tick();assert.equal(f.requests.length,1);
 f.time(5);second.abort();await b;
 f.time(9);first.abort();await a;
 assert.equal(f.t.readState().active,1);
 f.time(16);f.requests[0].resolve(response(200));await tick();
 const [queued,active]=plain(f.m.snapshot().marketReads);
 assert.deepEqual(queued.futuresTargets,['k3','k4']);
 assert.deepEqual([queued.physicalMs,queued.relayHttp,queued.consumerCancelMs],[null,null,5]);
 assert.deepEqual([active.physicalMs,active.relayHeadersMs,active.relayHttp,active.consumerCancelMs],[16,16,200,9]);
 assert.doesNotMatch(JSON.stringify([queued,active]),/https?:\/\/|a{64}/);
});
