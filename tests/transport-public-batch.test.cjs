'use strict';
// publicFetchBatch v1 client contract: one physical POST for reads started
// together, per-item Responses identical to single publicFetch, partial
// failures isolated, batch-level busy/auth applied to every caller, and the
// existing scope checks still blocking late responses.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('js/transport.js','utf8');
const TOKEN='a'.repeat(64),OTHER='b'.repeat(64);
const U=n=>'https://query1.finance.yahoo.com/v8/finance/chart/T'+n+'?interval=1d&range=1d';
const tick=()=>new Promise(r=>setImmediate(r));
function fixture({batch=true,max=12,handler}={}){
  const endpoint='https://synthetic-relay.synthetic.workers.dev/api';
  let clock=0,token=TOKEN;const calls=[],timers=new Map();let id=0;
  const config={mode:'relay',endpoint,persistentRelay:true,devSession:true,publicMarket:true,publicBatch:batch,publicBatchMax:batch?max:0};
  const context=vm.createContext({
    URL,Response,AbortController,Event,dispatchEvent:()=>true,Date:class extends Date {static now(){return clock}},performance:{now:()=>clock},
    location:new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/#/home'),
    MYINVEST_PERSISTENT_RELAY:{endpoint},MYINVEST_TRANSPORT_CONFIG:config,
    AppRouter:{validHash:()=>true},LS:k=>k==='invest_session_token'?token:null,
    setTimeout:(fn,ms)=>{timers.set(++id,{fn,ms});return id},clearTimeout:key=>timers.delete(key),
    fetch:async(url,options)=>{
      assert.equal(url,endpoint);assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');
      const body=JSON.parse(options.body);assert.equal(body.token,undefined);
      assert.equal(options.headers.Authorization,'Bearer '+TOKEN);
      calls.push(body);
      const out=await handler(body,calls.length);
      return new Response(JSON.stringify(out.data),{status:out.status??200,headers:{'Content-Type':'application/json',...(out.retryAfter?{'Retry-After':out.retryAfter}:{})}});
    }
  });
  vm.runInContext(source,context,{filename:'transport.js'});
  return {api:context.DashboardTransport,calls,context,config,setToken:t=>{token=t}};
}
const okItems=body=>({data:{success:true,items:body.urls.map(url=>({url,ok:true,text:'T:'+url,source:'direct',receivedAt:1}))}});
const okSingle=body=>({data:{success:true,text:'T:'+body.url}});
const read=(f,url)=>f.api.publicRead(url).then(r=>r.text(),e=>({code:e.code,http:e.http,upstreamHttp:e.upstreamHttp}));

test('six reads started together become one batch POST with ordered per-item text',async()=>{
  const f=fixture({handler:b=>b.action==='publicFetchBatch'?okItems(b):okSingle(b)});
  const urls=[1,2,3,4,5,6].map(U);
  const out=await Promise.all(urls.map(u=>read(f,u)));
  assert.deepEqual(out,urls.map(u=>'T:'+u));
  assert.equal(f.calls.length,1);
  assert.equal(f.calls[0].action,'publicFetchBatch');
  assert.deepEqual([...f.calls[0].urls],urls);
  const st=f.api.readState();
  assert.equal(st.batches,1);assert.equal(st.batchedItems,6);assert.equal(st.active,0);assert.equal(st.leases,0);
});

test('partial failure rejects only that item; the follow-up re-reads only the failed URL',async()=>{
  const f=fixture({handler:b=>b.action==='publicFetchBatch'?{data:{success:true,items:b.urls.map((url,i)=>i===1?{url,ok:false,code:'RELAY_PUBLIC_FAILED',upstreamHttp:503}:i===2?{url,ok:false,code:'RELAY_REDIRECT_DENIED'}:{url,ok:true,text:'T:'+url})}}:okSingle(b)});
  const urls=[1,2,3,4].map(U);
  const out=await Promise.all(urls.map(u=>read(f,u)));
  assert.equal(out[0],'T:'+urls[0]);assert.equal(out[3],'T:'+urls[3]);
  assert.deepEqual({...out[1]},{code:'RELAY_PUBLIC_FAILED',http:502,upstreamHttp:503});
  assert.equal(out[2].code,'RELAY_REDIRECT_DENIED');assert.equal(out[2].upstreamHttp,undefined);
  assert.equal(await read(f,urls[1]),'T:'+urls[1]);
  assert.equal(f.calls.length,2);
  assert.deepEqual({...f.calls[1]},{action:'publicFetch',url:urls[1]});
});

test('batch-level 429 reaches every caller once and applies the relay cooldown',async()=>{
  const f=fixture({handler:()=>({status:429,data:{success:false,code:'RELAY_RATE_LIMIT',layer:'relay'},retryAfter:'40'})});
  const out=await Promise.all([1,2,3].map(n=>read(f,U(n))));
  assert.deepEqual(out.map(x=>x.code),['RELAY_RATE_LIMIT','RELAY_RATE_LIMIT','RELAY_RATE_LIMIT']);
  assert.deepEqual(out.map(x=>x.http),[429,429,429]);
  assert.equal(f.calls.length,1);
  const st=f.api.readState();
  assert.ok(st.pausedMs>=39000&&st.pausedMs<=40000,String(st.pausedMs));
});

test('batch-level 401 and malformed item lists fail every caller without partial guessing',async()=>{
  const a=fixture({handler:()=>({status:401,data:{success:false,code:'AUTH_REQUIRED',layer:'relay'}})});
  assert.deepEqual((await Promise.all([1,2].map(n=>read(a,U(n))))).map(x=>x.code),['AUTH_REQUIRED','AUTH_REQUIRED']);
  const b=fixture({handler:body=>({data:{success:true,items:body.urls.slice(1).map(url=>({url,ok:true,text:'x'}))}})});
  assert.deepEqual((await Promise.all([1,2,3].map(n=>read(b,U(n))))).map(x=>x.code),['RELAY_PUBLIC_FAILED','RELAY_PUBLIC_FAILED','RELAY_PUBLIC_FAILED']);
  const c=fixture({handler:body=>({data:{success:true,items:[...body.urls].reverse().map(url=>({url,ok:true,text:'x'}))}})});
  assert.deepEqual((await Promise.all([1,2].map(n=>read(c,U(n))))).map(x=>x.code),['RELAY_PUBLIC_FAILED','RELAY_PUBLIC_FAILED']);
});

test('network failure rejects all batched callers; later reads still run',async()=>{
  let fail=true;
  const f=fixture({handler:b=>{if(fail){fail=false;throw new TypeError('network')}return b.action==='publicFetchBatch'?okItems(b):okSingle(b)}});
  const out=await Promise.all([1,2,3].map(n=>f.api.publicRead(U(n)).then(()=>'ok',e=>e.name)));
  assert.deepEqual(out,['TypeError','TypeError','TypeError']);
  assert.deepEqual(await Promise.all([1,2].map(n=>read(f,U(n)))),[1,2].map(n=>'T:'+U(n)));
  assert.equal(f.api.readState().active,0);
});

test('max size splits reads into several batches within the physical limit',async()=>{
  let inflight=0,peak=0;
  const f=fixture({max:3,handler:async b=>{inflight++;peak=Math.max(peak,inflight);await tick();inflight--;return b.action==='publicFetchBatch'?okItems(b):okSingle(b)}});
  const urls=[1,2,3,4,5,6,7].map(U);
  assert.deepEqual(await Promise.all(urls.map(u=>read(f,u))),urls.map(u=>'T:'+u));
  assert.ok(f.calls.every(c=>(c.urls?.length??1)<=3));
  assert.deepEqual(f.calls.flatMap(c=>c.urls?[...c.urls]:[c.url]).sort(),[...urls].sort());
  assert.ok(peak<=2,'physical leases '+peak);
  assert.ok(f.calls.length<=4);
});

test('duplicate URL in one batch is sent once and answered to both callers',async()=>{
  const f=fixture({handler:b=>b.action==='publicFetchBatch'?okItems(b):okSingle(b)});
  const p=[U(1),U(2),U(1)].map(url=>f.api.post({action:'publicFetch',url,token:TOKEN}).then(r=>r.json()));
  const out=await Promise.all(p);
  assert.deepEqual(out.map(x=>x.text),['T:'+U(1),'T:'+U(2),'T:'+U(1)]);
  assert.equal(f.calls.length,1);assert.deepEqual([...f.calls[0].urls],[U(1),U(2)]);
});

test('late batch response is blocked per caller after route change or logout',async()=>{
  let release;const gate=new Promise(r=>{release=r});
  const f=fixture({handler:async b=>{await gate;return okItems(b)}});
  const pending=[1,2,3].map(n=>f.api.publicRead(U(n)).then(()=>'ok',e=>e.code));
  await tick();assert.equal(f.calls.length,1);
  f.context.location.hash='#/market';
  release();
  assert.deepEqual(await Promise.all(pending),['SESSION_CHANGED','SESSION_CHANGED','SESSION_CHANGED']);
  let release2;const gate2=new Promise(r=>{release2=r});
  const g=fixture({handler:async b=>{await gate2;return okItems(b)}});
  const pending2=[1,2].map(n=>g.api.publicRead(U(n)).then(()=>'ok',e=>e.code));
  await tick();g.setToken(OTHER);release2();
  assert.deepEqual(await Promise.all(pending2),['SESSION_CHANGED','SESSION_CHANGED']);
});

test('reads queued under another session never ride a batch for the current one',async()=>{
  const f=fixture({handler:b=>b.action==='publicFetchBatch'?okItems(b):okSingle(b)});
  // Different token: post() builds a different batch key; the session check rejects it.
  const p=f.api.post({action:'publicFetch',url:U(1),token:OTHER}).then(()=>'ok',e=>e.code);
  assert.equal(await p,'SESSION_CHANGED');
  assert.equal(f.calls.length,0);
});

test('batch disabled keeps single publicFetch and the two-lease limit',async()=>{
  let inflight=0,peak=0;
  const f=fixture({batch:false,handler:async b=>{inflight++;peak=Math.max(peak,inflight);await tick();inflight--;return okSingle(b)}});
  const urls=[1,2,3,4,5].map(U);
  assert.deepEqual(await Promise.all(urls.map(u=>read(f,u))),urls.map(u=>'T:'+u));
  assert.ok(f.calls.every(c=>c.action==='publicFetch'));assert.equal(f.calls.length,5);assert.equal(peak,2);
});

test('non-public reads are never batched and keep their lease',async()=>{
  const f=fixture({handler:b=>b.action==='publicFetchBatch'?okItems(b):b.action==='publicFetch'?okSingle(b):{data:{success:true,quotes:[]}}});
  await Promise.all([f.api.post({action:'nhQuotes',token:TOKEN,items:[]}),...[1,2,3].map(n=>read(f,U(n)))]);
  assert.deepEqual(f.calls.map(c=>c.action).sort(),['nhQuotes','publicFetchBatch']);
});

test('dev_connect enables batching only for the advertised v1 contract',()=>{
  const src=fs.readFileSync('js/dev_connect.js','utf8');
  assert.match(src,/config\.publicBatch=config\.publicMarket&&data\.developmentPublicBatchVersion===1&&Number\.isInteger\(data\.developmentPublicBatchMax\)&&data\.developmentPublicBatchMax>=2;/);
  assert.match(src,/config\.publicBatchMax=config\.publicBatch\?Math\.min\(12,data\.developmentPublicBatchMax\):0;/);
});
test('중계가 저장본으로 대신한 답은 묶음·한 건 모두 stale로 알리고 보통 답에는 없다',async()=>{
  const f=fixture({handler:b=>b.action==='publicFetchBatch'?{data:{success:true,items:b.urls.map((url,i)=>({url,ok:true,text:'T',source:'snap',receivedAt:1,...(i===0?{stale:true}:{})}))}}:{data:{success:true,text:'T',stale:true}}});
  const [a,b]=await Promise.all([f.api.publicRead(U(1)),f.api.publicRead(U(2))]);assert.equal(f.calls[0].action,'publicFetchBatch');assert.equal(a.stale,true);assert.equal(b.stale,undefined);
  const g=fixture({batch:false,handler:()=>({data:{success:true,text:'T',stale:true}})});assert.equal((await g.api.publicRead(U(3))).stale,true);
});

test('네이버 미국 종목 주소는 따로 묶어, 이전 중계가 거절해도 다른 시세는 받는다',async()=>{
  const N=c=>'https://api.stock.naver.com/stock/'+c+'.O/basic',denied=u=>u.startsWith('https://api.stock.naver.com/');
  const f=fixture({handler:b=>(b.urls||[b.url]).some(denied)?{status:403,data:{success:false,code:'RELAY_PUBLIC_URL_DENIED',layer:'relay'}}:b.action==='publicFetchBatch'?okItems(b):okSingle(b)});
  const out=await Promise.all([U(1),N('SYNA'),U(2),N('SYNB')].map(u=>read(f,u)));
  assert.equal(out[0],'T:'+U(1));assert.equal(out[2],'T:'+U(2));assert.equal(out[1].code,'RELAY_PUBLIC_URL_DENIED');assert.equal(out[3].code,'RELAY_PUBLIC_URL_DENIED');
  assert.deepEqual(f.calls.map(c=>c.urls.length),[2,2]);
});
