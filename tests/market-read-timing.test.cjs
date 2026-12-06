'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const code=name=>fs.readFileSync('js/'+name+'.js','utf8');
const token='a'.repeat(64), secretUrl='https://synthetic.invalid/x?fake_key=NEVER_SERIALIZE';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function setup(){
 let clock=0;
 const requests=[];
 const url=new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/#/market');
 const c=vm.createContext({URL,AbortController,Event,location:url,AppRouter:{validHash:()=>true},performance:{now:()=>clock},
  LS:()=>token,MYINVEST_TRANSPORT_CONFIG:{mode:'relay',endpoint:'https://relay.invalid/api',devSession:true,persistentRelay:false},
  fetch:()=>new Promise((resolve,reject)=>requests.push({resolve,reject}))});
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
