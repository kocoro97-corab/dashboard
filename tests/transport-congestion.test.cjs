'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('js/transport.js','utf8');
const TOKEN='a'.repeat(64);
function fixture(responses,{persistent=true}={}){
  const endpoint='https://synthetic-relay.synthetic.workers.dev/api';
  let clock=0,requestCount=0;
  const calls=[],events=[],timers=new Map();let id=0;
  const context=vm.createContext({
    URL,Response,AbortController,Event,dispatchEvent:e=>events.push(e.type),Date:class extends Date {static now(){return clock}},performance:{now:()=>clock},
    location:new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/'),
    MYINVEST_PERSISTENT_RELAY:{endpoint},
    MYINVEST_TRANSPORT_CONFIG:{mode:'relay',endpoint,persistentRelay:persistent,devSession:true},
    AppRouter:{validHash:()=>true},
    LS:()=>TOKEN,
    setTimeout:(fn,ms)=>{timers.set(++id,{fn,ms});return id},clearTimeout:key=>timers.delete(key),
    fetch:async(url,options)=>{
      assert.equal(url,endpoint);
      assert.equal(options.redirect,'error');
      assert.equal(options.credentials,'omit');
      const body=JSON.parse(options.body);
      calls.push({action:body.action,authorization:options.headers.Authorization||null});
      const reply=responses[Math.min(requestCount++,responses.length-1)];
      return new Response(JSON.stringify(reply.data),{
        status:reply.status,headers:{'Content-Type':'application/json',...(reply.retryAfter?{'Retry-After':reply.retryAfter}:{})}
      });
    }
  });
  vm.runInContext(source,context,{filename:'transport.js'});
  return {api:context.DashboardTransport,calls,events,timers,advance:ms=>{clock+=ms},TOKEN};
}
test('verified RELAY_BUSY 503 pauses queued reads, reduces concurrency, and recovers',async()=>{
  const f=fixture([
    {status:503,data:{success:false,code:'RELAY_BUSY',layer:'relay'},retryAfter:'5'},
    {status:200,data:{success:true,accounts:[]}}
  ]);
  const first=await f.api.post({action:'nhAccounts',token:TOKEN});
  assert.equal(first.status,503);
  assert.equal(f.api.readState().limit,1);
  assert.ok(f.api.readState().backpressureMs>=30000);
  const second=f.api.post({action:'nhAccounts',token:TOKEN});
  assert.equal(f.calls.length,1,'new requests must not stampede the congested Worker');
  assert.equal(f.api.readState().queued,1);
  f.advance(30001);
  f.api.deferReads(0);
  assert.equal((await second).status,200);
  assert.equal(f.calls.length,2);
  assert.equal(f.api.readState().limit,2,'normal budget restored automatically');
  assert.equal(f.api.readState().backpressureMs,0);
});
test('arbitrary 503 and benign 200 do not trigger client congestion mode',async()=>{
  const f=fixture([
    {status:503,data:{success:false,code:'GAS_REJECTED',layer:'gas'}},
    {status:200,data:{success:true,accounts:[]}}
  ]);
  assert.equal((await f.api.post({action:'nhAccounts',token:TOKEN})).status,503);
  assert.equal(f.api.readState().limit,2);
  assert.equal(f.api.readState().backpressureMs,0);
  assert.equal((await f.api.post({action:'nhAccounts',token:TOKEN})).status,200);
  assert.equal(f.calls.length,2);
});
test('login/write never get replayed or queued after read congestion',async()=>{
  const f=fixture([
    {status:503,data:{success:false,code:'RELAY_BUSY',layer:'relay'},retryAfter:'5'},
    {status:200,data:{success:true,session:'synthetic'}},
    {status:403,data:{success:false,code:'STORE_CONFLICT',layer:'storage'}}
  ]);
  await f.api.post({action:'nhAccounts',token:TOKEN});
  const auth=await f.api.post({action:'login',user:'synthetic',pass:'SYNTHETIC_TEST_ONLY'});
  assert.equal(auth.status,200);
  const write=await f.api.post({action:'saveExternalAccounts',token:TOKEN});
  assert.equal(write.status,403);
  assert.deepEqual(f.calls.map(x=>x.action),['nhAccounts','login','saveExternalAccounts']);
  assert.equal(f.calls[1].authorization,null);
  assert.equal(f.calls[2].authorization,'Bearer '+TOKEN);
});
test('platform 503 without a verified busy code does not extend throttle',async()=>{
  const f=fixture([{status:503,data:{success:false,code:'RELAY_BAD_RESPONSE'}}]);
  await f.api.post({action:'nhAccounts',token:TOKEN});
  assert.equal(f.api.readState().limit,2);
});
test('quota Retry-After seconds/date and hidden header survive repeated route changes',async()=>{
  for(const form of ['seconds','date','hidden']){
    const f=fixture([
      {status:429,data:{success:false,code:'RELAY_RATE_LIMIT',layer:'relay'},retryAfter:
        form==='seconds'?'60':form==='date'?new Date(60000).toUTCString():undefined},
      {status:200,data:{success:true,text:'fixture'}}
    ]);
    const url='https://example.invalid/quote';
    await assert.rejects(f.api.publicRead(url),{code:'RELAY_RATE_LIMIT'});
    assert.equal(f.api.readState().backpressureMs,60000,form);
    for(const step of [30001,29998]){
      f.advance(step);
      const next=f.api.publicRead(url);
      assert.equal(f.calls.length,1,form+' must not hit the limited Worker early');
      f.api.cancelReads();
      await assert.rejects(next,{code:'SESSION_CHANGED'});
      assert.equal(f.api.readState().queued,0);
      assert.equal(f.api.readState().active,0);
      assert.equal(f.timers.size,0,'cancellation leaves no scheduled work');
    }
    f.advance(1);
    assert.equal(await (await f.api.publicRead(url)).text(),'fixture');
    assert.equal(f.calls.length,2);
  }
});
test('a long relay cooldown uses safe timer slices and does not send early',async()=>{
  const maxTimer=2147483647;
  const total=2147485000;
  const f=fixture([
    {status:429,data:{success:false,code:'RELAY_RATE_LIMIT',layer:'relay'},retryAfter:'2147485'},
    {status:200,data:{success:true,text:'fixture'}}
  ]);
  const url='https://example.invalid/quote';
  await assert.rejects(f.api.publicRead(url),{code:'RELAY_RATE_LIMIT'});
  const next=f.api.publicRead(url);
  const tick=ms=>{
    assert.equal(f.timers.size,1);
    const [[key,timer]]=f.timers;
    assert.equal(timer.ms,ms);
    f.advance(ms);f.timers.delete(key);timer.fn();
  };
  tick(maxTimer);
  assert.equal(f.calls.length,1);
  tick(total-maxTimer);
  assert.equal(await (await next).text(),'fixture');
  assert.equal(f.calls.length,2);
});
test('a non-quota upstream 429 cannot stop an unrelated queued public read',async()=>{
  const f=fixture([
    {status:429,data:{success:false,code:'RELAY_PUBLIC_FAILED',layer:'relay'},retryAfter:'60'},
    {status:200,data:{success:true,text:'fixture'}}
  ]);
  await assert.rejects(f.api.publicRead('https://example.invalid/a'),{code:'RELAY_PUBLIC_FAILED'});
  assert.equal(f.api.readState().backpressureMs,0);
  assert.equal(await (await f.api.publicRead('https://example.invalid/b')).text(),'fixture');
  assert.equal(f.calls.length,2);
});

test('a limited non-persistent relay honors verified Retry-After without a physical early call',async()=>{
  const f=fixture([
    {status:429,data:{success:false,code:'RELAY_RATE_LIMIT',layer:'relay'},retryAfter:'60'},
    {status:200,data:{success:true,text:'fixture'}}
  ],{persistent:false});
  await assert.rejects(f.api.publicRead('https://example.invalid/a'),{code:'RELAY_RATE_LIMIT'});
  f.advance(59999);
  const next=f.api.publicRead('https://example.invalid/b');
  assert.equal(f.calls.length,1);
  assert.equal(f.api.readState().queued,1);
  f.advance(1);
  f.api.deferReads(0);
  assert.equal(await (await next).text(),'fixture');
  assert.equal(f.calls.length,2);
  assert.equal(f.api.readState().limit,1);
});

test('UI public reads settle on known cooldown without an early request or changing its deadline',async()=>{
 const f=fixture([{status:429,data:{success:false,code:'RELAY_RATE_LIMIT',layer:'relay'},retryAfter:'60'},
 {status:200,data:{success:true,text:'fixture'}}]);
 await assert.rejects(f.api.publicRead('https://example.invalid/a',{waitForCooldown:false}),{code:'RELAY_RATE_LIMIT'});
 const deadline=f.api.readState().pausedMs;
 await assert.rejects(f.api.publicRead('https://example.invalid/b',{waitForCooldown:false}),e=>e.code==='READ_COOLDOWN'&&e.retryAfterMs===deadline&&!e.http);
 assert.equal(f.calls.length,1);assert.equal(f.api.readState().queued,0);assert.equal(f.api.readState().pausedMs,deadline);
 f.advance(60000);assert.equal(await (await f.api.publicRead('https://example.invalid/b',{waitForCooldown:false})).text(),'fixture');assert.equal(f.calls.length,2);
});
test('already queued UI public reads leave the queue when a verified busy response arrives',async()=>{
 const f=fixture([{status:429,data:{success:false,code:'RELAY_RATE_LIMIT',layer:'relay'},retryAfter:'60'}],{persistent:false});
 const a=f.api.publicRead('https://example.invalid/a',{waitForCooldown:false}),b=f.api.publicRead('https://example.invalid/b',{waitForCooldown:false});
 const results=await Promise.allSettled([a,b]);assert.equal(results[0].reason.code,'RELAY_RATE_LIMIT');assert.equal(results[1].reason.code,'READ_COOLDOWN');
 assert.equal(f.calls.length,1);assert.equal(f.api.readState().queued,0);assert.ok(f.api.readState().pausedMs>0);
});

test('an already cancelled UI read never schedules a cooldown recovery',async()=>{
 const f=fixture([{status:429,data:{success:false,code:'RELAY_RATE_LIMIT',layer:'relay'},retryAfter:'60'}]);
 await assert.rejects(f.api.publicRead('https://example.invalid/a'),{code:'RELAY_RATE_LIMIT'});
 const controller=new AbortController();controller.abort();
 await assert.rejects(f.api.publicRead('https://example.invalid/b',{waitForCooldown:false,signal:controller.signal}),e=>e.code==='READ_CANCELLED'||e.code==='SESSION_CHANGED');
 assert.equal(f.calls.length,1);assert.equal(f.events.filter(x=>x==='myinvest:public-read-deferred').length,0);
});
