'use strict';
// A public relay body that completes after its route was left is reused once the
// consumer returns, inside the same verified login/config scope and 15 s only.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('js/transport.js','utf8');
const endpoint='https://synthetic-salvage-relay.workers.dev/api';
const quoteUrl='https://query1.finance.yahoo.com/v8/finance/chart/%5EKS11?interval=1d&range=1d';
function fixture(){
 let authToken='a'.repeat(64),nowMs=10000,state='VERIFIED';
 const releases=[],calls=[],listeners={},docListeners={};
 const location=new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/');location.hash='#/home';
 const document={hidden:false,addEventListener:(t,f)=>{(docListeners[t]??=[]).push(f)}};
 const ctx=vm.createContext({
  URL,Response,AbortController,Event,performance:{now:()=>nowMs},location,document,
  AppRouter:{validHash:()=>true},DevelopmentSession:{getStatus:()=>({state})},
  MYINVEST_PERSISTENT_RELAY:{endpoint},
  MYINVEST_TRANSPORT_CONFIG:{mode:'relay',endpoint,devSession:true,publicMarket:true,persistentRelay:true},
  LS:()=>authToken,dispatchEvent:()=>{},addEventListener:(t,f)=>{(listeners[t]??=[]).push(f)},
  setTimeout:()=>1,clearTimeout:()=>{},
  fetch:async(url,options)=>{const body=JSON.parse(options.body);calls.push(body);
   return new Promise(resolve=>releases.push((text='{"chart":1}')=>resolve(new Response(JSON.stringify({success:true,text}),
    {status:200,headers:{'Content-Type':'application/json'}}))));}
 });
 vm.runInContext(source,ctx,{filename:'transport.js'});
 const tick=async()=>{for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r))};
 return {api:ctx.DashboardTransport,ctx,calls,releases,location,document,tick,listeners,
  setToken:v=>{authToken=v},setState:v=>{state=v},advance:ms=>{nowMs+=ms}};
}
async function departed(f){
 const first=f.api.publicRead(quoteUrl).catch(e=>e);await f.tick();
 assert.equal(f.calls.length,1);
 f.location.hash='#/sectors';f.api.cancelReads({destinationPage:'sectors'});
 assert.equal((await first).code,'SESSION_CHANGED');
 f.releases[0]('{"chart":"late"}');await f.tick();
 f.location.hash='#/home';
}
test('a body received after route departure is reused without a second physical read',async()=>{
 const f=fixture();await departed(f);f.advance(4000);
 const r=await f.api.publicRead(quoteUrl);
 assert.equal(f.calls.length,1);assert.equal(r.salvaged,true);assert.equal(await r.text(),'{"chart":"late"}');
 assert.ok(Number.isSafeInteger(r.receivedAt));
 const s=f.api.readState();assert.equal(s.salvageStores,1);assert.equal(s.salvageReuses,1);
});
test('salvaged bodies expire at 15 s and are not reused after login or scope changes',async()=>{
 for(const change of ['expire','token','scope','signout','hidden','force']){
  const f=fixture();await departed(f);
  if(change==='expire')f.advance(15000);
  if(change==='token')f.setToken('b'.repeat(64));
  if(change==='scope')f.api.cancelReads();
  if(change==='signout')f.setState('SIGNED_OUT');
  if(change==='hidden')f.document.hidden=true;
  const pending=f.api.publicRead(quoteUrl,change==='force'?{dailyForce:true}:{}).catch(e=>e);await f.tick();
  assert.equal(f.calls.length,2,change);
  if(change==='hidden')f.document.hidden=false;
  f.releases[1]?.();await pending;
 }
});
test('a scope invalidation before the late response arrives stores nothing',async()=>{
 const f=fixture();
 const first=f.api.publicRead(quoteUrl).catch(e=>e);await f.tick();
 f.api.cancelReads();await first;
 f.releases[0]();await f.tick();
 assert.equal(f.api.readState().salvageStores,0);
});
test('pagehide clears salvaged bodies',async()=>{
 const f=fixture();await departed(f);
 for(const fn of f.listeners.pagehide??[])fn({type:'pagehide'});
 const pending=f.api.publicRead(quoteUrl).catch(e=>e);await f.tick();
 assert.equal(f.calls.length,2);f.releases[1]();await pending;
});
test('market quotes keep the original relay receipt rather than the reuse time',async()=>{
 const nodes={};let receipt=Date.now()-9000;
 const ctx=vm.createContext({LS:()=>null,DEF:{KR:[],US:[]},FUT:{},$:id=>nodes[id]??={innerHTML:'',textContent:''},MYP:()=>'',
  window:{MYINVEST_TRANSPORT_CONFIG:{publicMarket:true}},AbortController,setTimeout:()=>1,clearTimeout:()=>{},
  DashboardTransport:{isRelay:()=>true,publicRead:async()=>({ok:true,receivedAt:receipt,text:async()=>JSON.stringify({chart:{result:[{meta:{symbol:'AAA',regularMarketPrice:10,chartPreviousClose:9,regularMarketTime:1}}]}})})}});
 vm.runInContext(fs.readFileSync('js/market.js','utf8'),ctx);
 await ctx.fillQuotes(['AAA']);
 assert.equal(vm.runInContext('QT.AAA',ctx),receipt);assert.equal(vm.runInContext('"receivedAt" in Q.AAA',ctx),false);
 ctx.DashboardTransport.publicRead=async()=>({ok:true,text:async()=>JSON.stringify({chart:{result:[{meta:{symbol:'AAA',regularMarketPrice:11,chartPreviousClose:9,regularMarketTime:2}}]}})});
 const before=Date.now();await ctx.fillQuotes(['AAA']);assert.ok(vm.runInContext('QT.AAA',ctx)>=before);
});
test('general news failure shows the relay code and records it for diagnostics',async()=>{
 const nodes={},notes=[];
 const ctx=vm.createContext({LS:k=>k==='invest_session_token'?'a'.repeat(64):null,DEF:{KR:[],US:[]},FUT:{},$:id=>nodes[id]??={innerHTML:'',textContent:'',querySelector:()=>null},MYP:()=>'',
  window:{MYINVEST_TRANSPORT_CONFIG:{publicMarket:true},DevelopmentDiagnostics:{note:x=>notes.push(x)},dispatchEvent:()=>{}},Event,AbortController,setTimeout:()=>1,clearTimeout:()=>{},
  DashboardTransport:{isRelay:()=>true,publicRead:async()=>{throw Object.assign(Error('x'),{code:'RELAY_PUBLIC_FAILED',http:502,verifiedLayer:'relay'})}}});
 vm.runInContext(fs.readFileSync('js/market.js','utf8'),ctx);
 await ctx.loadNews();
 assert.match(nodes.nst_mk.textContent,/RELAY_PUBLIC_FAILED · HTTP 502/);
 assert.deepEqual(notes.map(n=>[n.code,n.http,n.layer]),[['RELAY_PUBLIC_FAILED',502,'relay'],['RELAY_PUBLIC_FAILED',502,'relay']]);
});
test('서버 저장본 미리 채우기: 같은 로그인 안에서 유효시간 동안 외부 읽기 없이 쓰고, 로그인이 바뀌면 버린다',async()=>{
 const f=fixture(),now=Date.now();
 assert.equal(f.api.seedPublic(quoteUrl,'{"seed":1}',now-1000,60000),true);
 assert.equal(f.api.seedPublic(quoteUrl,'{"old":1}',now-120000,60000),false,'유효시간 지난 값은 안 받음');
 const r=await f.api.publicRead(quoteUrl,{});assert.equal(await r.text(),'{"seed":1}');assert.equal(f.calls.length,0);
 assert.equal(f.api.seedState().hits,1);
 f.setToken('b'.repeat(64));const p=f.api.publicRead(quoteUrl,{});await f.tick();assert.equal(f.calls.length,1,'다른 로그인은 저장본을 쓰지 않음');
 f.releases.shift()();await p;
});
