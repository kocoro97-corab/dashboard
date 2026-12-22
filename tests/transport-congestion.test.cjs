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
  return {context,api:context.DashboardTransport,calls,events,timers,advance:ms=>{clock+=ms},TOKEN};
}
// 가짜 시계에서 예약된 타이머를 시간 순으로 돌린다.
const settle=async()=>{for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r))};
async function elapse(f,ms){f.advance(ms);for(const [key,t] of [...f.timers])if(t.ms<=ms){f.timers.delete(key);t.fn()}await settle()}
const busy={status:503,data:{success:false,code:'RELAY_BUSY',layer:'relay'},retryAfter:'5'};
test('verified RELAY_BUSY 503 pauses queued reads, reduces concurrency, and recovers by itself',async()=>{
  const f=fixture([busy,{status:200,data:{success:true,accounts:[]}}]);
  const first=f.api.post({action:'nhAccounts',token:TOKEN});await settle();
  assert.equal(f.api.readState().limit,1);
  assert.ok(f.api.readState().backpressureMs>=30000);
  assert.equal(f.calls.length,1,'the retry must not stampede the congested Worker');
  assert.equal(f.api.readState().queued,1);
  await elapse(f,4000);assert.equal(f.calls.length,1,'Retry-After is respected');
  await elapse(f,5000);
  assert.equal((await first).status,200);
  assert.equal(f.calls.length,2);
  assert.ok(f.events.includes('myinvest:relay-busy'));
  assert.equal(f.api.readState().busyRecovered,1);
  await elapse(f,30001);
  assert.equal(f.api.readState().limit,2,'normal budget restored automatically');
  assert.equal(f.api.readState().backpressureMs,0);
});
test('a save refused by the gate is sent again at most twice and only with the same login',async()=>{
  const ok={status:200,data:{success:true,revision:'r1'}};
  let f=fixture([busy,busy,ok]);
  let job=f.api.post({action:'cashLedgerSave',token:TOKEN,rows:[1]});await settle();
  assert.equal(f.calls.length,1);await elapse(f,7000);assert.equal(f.calls.length,2);await elapse(f,8000);
  assert.equal((await job).status,200);assert.equal(f.calls.length,3);
  f=fixture([busy]);job=f.api.post({action:'cashLedgerSave',token:TOKEN});await settle();
  await elapse(f,7000);await elapse(f,8000);
  assert.equal((await job).status,503,'the last refusal reaches the screen');assert.equal(f.calls.length,3);
  assert.equal(f.api.readState().busyGaveUp,1);
  // 기다리는 사이 로그인이 바뀌면 다시 보내지 않는다.
  f=fixture([busy,ok]);job=f.api.post({action:'cashLedgerSave',token:TOKEN});await settle();
  f.context.LS=()=>'b'.repeat(64);await elapse(f,7000);
  assert.equal((await job).status,503);assert.equal(f.calls.length,1);
});
test('uncertain saves, network failures, 429 and 502 are never sent again',async()=>{
  for(const reply of [{status:502,data:{success:false,code:'RELAY_WRITE_OUTCOME_UNKNOWN',layer:'relay'}},{status:429,data:{success:false,code:'RELAY_RATE_LIMIT',layer:'relay'}},{status:503,data:{success:false,code:'RELAY_BAD_RESPONSE',layer:'relay'}},{status:200,data:{success:false,code:'RELAY_BUSY',layer:'relay'}},{status:503,data:{success:false,code:'RELAY_BUSY',layer:'gas'}}]){
    const f=fixture([reply]);const r=await f.api.post({action:'cashLedgerSave',token:TOKEN});
    assert.equal(r.status,reply.status);assert.equal(f.calls.length,1);assert.equal(f.timers.size,0);
  }
  const f=fixture([busy]);f.context.fetch=async()=>{f.calls.push({action:'x'});throw new TypeError('synthetic')};
  await assert.rejects(f.api.post({action:'cashLedgerSave',token:TOKEN}));assert.equal(f.calls.length,1);
});
test('sign-in and callers with their own retry are not replayed',async()=>{
  for(const [action,extra] of [['login',{user:'synthetic',pass:'SYNTHETIC_TEST_ONLY'}],['aiMarketBrief',{token:TOKEN,generate:true}],['nhQuotes',{token:TOKEN,items:[]}],['sessionInfo',{token:TOKEN}]]){
    const f=fixture([busy]);assert.equal((await f.api.post({action,...extra})).status,503);assert.equal(f.calls.length,1,action);
  }
});
test('leaving the screen stops a queued read retry but not a save',async()=>{
  const ok={status:200,data:{success:true}};
  let f=fixture([busy,ok]);const read=f.api.post({action:'tradeLedgerAll',token:TOKEN});const failed=assert.rejects(read,{code:'SESSION_CHANGED'});await settle();
  f.context.location.hash='#/market';f.api.cancelReads({keepSharedPublic:true,destinationPage:'market'});await failed;assert.equal(f.calls.length,1);
  f=fixture([busy,ok]);const save=f.api.post({action:'tradeLedgerSave',token:TOKEN});await settle();
  f.context.location.hash='#/market';f.api.cancelReads({keepSharedPublic:true,destinationPage:'market'});await elapse(f,7000);
  assert.equal((await save).status,200);assert.equal(f.calls.length,2);
});
test('reads outside the queue wait while two direct calls run; saves do not wait',async()=>{
  const f=fixture([]),done=[];
  f.context.fetch=(url,o)=>{f.calls.push(JSON.parse(o.body).action);return new Promise(r=>done.push(()=>r(new Response('{"success":true}',{status:200,headers:{'Content-Type':'application/json'}}))))};
  const jobs=['krxPeriodTop','krxEtfTop','cashLedgerAll','usTop'].map(action=>f.api.post({action,token:TOKEN}));
  assert.deepEqual(f.calls,['krxPeriodTop','krxEtfTop']);
  const stop=new AbortController(),gone=assert.rejects(f.api.post({action:'krxDayTop',token:TOKEN},{signal:stop.signal}),{code:'READ_CANCELLED'});stop.abort();await gone;
  const save=f.api.post({action:'cashLedgerSave',token:TOKEN});assert.equal(f.calls.length,3,'a save starts at once');
  done[0]();await settle();assert.equal(f.calls.length,3,'the save still counts');
  done[1]();await settle();assert.equal(f.calls[3],'cashLedgerAll');
  done[2]();await settle();assert.equal(f.calls[4],'usTop');done[3]();done[4]();
  await Promise.all([...jobs,save]);assert.equal(f.api.readState().directActive,0);
});
test('a direct call that never answers stops blocking the lane after 35 seconds',async()=>{
  const f=fixture([]);f.context.fetch=(url,o)=>{f.calls.push(JSON.parse(o.body).action);return new Promise(()=>{})};
  for(const action of ['krxPeriodTop','krxEtfTop','usTop'])void f.api.post({action,token:TOKEN});
  assert.equal(f.calls.length,2);await elapse(f,35001);assert.deepEqual(f.calls,['krxPeriodTop','krxEtfTop','usTop']);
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
  // 혼잡으로 대기 중인 조회가 있어도 로그인·저장은 줄 서지 않는다.
  const waiting=f.api.post({action:'nhAccounts',token:TOKEN});waiting.catch(()=>{});await settle();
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
