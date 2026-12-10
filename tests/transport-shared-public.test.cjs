'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('js/transport.js','utf8');
const receiptsSource=fs.readFileSync('js/public-ohlcv-receipts-v1.js','utf8');
const endpoint='https://synthetic-shared-relay.workers.dev/api';
const token='a'.repeat(64);
const sectorUrl='https://m.stock.naver.com/api/stocks/theme?page=1&pageSize=100';
const newsUrl='https://news.google.com/rss/search?q=test&hl=ko&gl=KR&ceid=KR:ko';
function fixture({development=true}={}){
 let authToken=token, requestId=0,nowMs=5000;
 const releases=[],calls=[];
 const location=new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/');
 location.hash='#/home';
 const ctx=vm.createContext({
   URL,Response,AbortController,Event,performance:{now:()=>nowMs},
   location,AppRouter:{validHash:()=>true},
   DashboardShell:{getStatus:()=>({authenticated:!!authToken,publicConnected:development})},
   MYInvestDataFreshnessPolicyV1:{ageExpired:(at,ttl,now)=>now<at||now-at>=ttl,observationScope:()=>1},
   MYINVEST_PERSISTENT_RELAY:{endpoint},
   MYINVEST_TRANSPORT_CONFIG:{mode:'relay',endpoint,devSession:development,publicMarket:development,persistentRelay:true},
   LS:()=>authToken,dispatchEvent:()=>{},
   setTimeout:()=>1,clearTimeout:()=>{},
   fetch:async(url,options)=>{
     assert.equal(url,endpoint);
     assert.equal(options.credentials,'omit');
     assert.equal(options.redirect,'error');
     const body=JSON.parse(options.body);
     calls.push(body);
     return new Promise(resolve=>releases.push((status=200,code=null)=>resolve(new Response(JSON.stringify(
       status===200?(body.action==='publicFetch'?{success:true,text:'{"groups":[]}'}:{success:true,accounts:[]}):
       {success:false,code}
     ),{status,headers:{'Content-Type':'application/json'}}))));
   }
 });
 vm.runInContext(source,ctx,{filename:'transport.js'});
 const api=ctx.DashboardTransport;
 const tick=async()=>{await new Promise(resolve=>setImmediate(resolve))};
 vm.runInContext(receiptsSource,ctx,{filename:'public-ohlcv-receipts-v1.js'});
 return {api,receipts:ctx.MYInvestPublicOhlcvReceiptsV1,calls,releases,location,tick,setToken:value=>{authToken=value},advance:ms=>{nowMs+=ms}};
}
test('shared themes request survives navigation and is joined instead of repeated',async()=>{
 const f=fixture();
 const first=f.api.publicRead(sectorUrl,{sharedPublic:true,sharedTag:'sectors'});
 await f.tick();
 assert.equal(f.calls.length,1);
 f.location.hash='#/sectors';
 f.api.cancelReads({keepSharedPublic:true});
 const same=f.api.publicRead(sectorUrl,{sharedPublic:true,sharedTag:'sectors'});
 await f.tick();
 assert.equal(f.calls.length,1,'navigation must not reissue an in-flight public request');
 assert.equal(f.api.readState().sharedActive,1);
 assert.equal(f.api.readState().sharedJoins,1);
 f.releases[0]();
 const [a,b]=await Promise.all([first,same]);
 assert.equal(await a.text(),'{"groups":[]}');
 assert.equal(await b.text(),'{"groups":[]}');
 assert.equal(f.api.readState().sharedActive,0);
});
test('logout invalidates an in-flight shared request before its data can be used',async()=>{
 const f=fixture();
 const req=f.api.publicRead(newsUrl,{sharedPublic:true,sharedTag:'news'});
 await f.tick();
 f.setToken('b'.repeat(64));
 f.api.cancelReads();
 await assert.rejects(req,/SESSION_CHANGED/);
 f.releases[0]();
 await f.tick();
 assert.equal(f.api.readState().sharedActive,0);
});
test('NH account read cannot survive route navigation even when public warmers are kept',async()=>{
 const f=fixture();
 const req=f.api.post({action:'nhAccounts',token});
 await f.tick();
 f.location.hash='#/market';
 f.api.cancelReads({keepSharedPublic:true});
 await assert.rejects(req,/SESSION_CHANGED/);
 f.releases[0]();
 await f.tick();
 assert.equal(f.api.readState().sharedActive,0);
});
test('request retention is restricted to explicitly approved public RSS/themes URLs',async()=>{
 const f=fixture();
 const bad='https://query1.finance.yahoo.com/v8/finance/chart/SPY?interval=1d&range=1y';
 const req=f.api.publicRead(bad,{sharedPublic:true,sharedTag:'sectors'});
 await assert.rejects(req,/RELAY_CONFIG_INVALID/);
 assert.equal(f.calls.length,0,'unauthorized shared mode cannot issue a network request');
 assert.equal(f.api.readState().sharedActive,0);
});
test('pending foreground reads move ahead of queued background requests without extra network calls',async()=>{
 const f=fixture();f.location.hash='#/sectors';
 const a=f.api.publicRead(sectorUrl,{sharedPublic:true,sharedTag:'sectors'});
 const b=f.api.publicRead(newsUrl,{sharedPublic:true,sharedTag:'news'});
 await f.tick();assert.equal(f.calls.length,2);
 const c=f.api.publicRead('https://news.google.com/rss/search?q=more&hl=ko&gl=KR&ceid=KR:ko',{sharedPublic:true,sharedTag:'news'});
 const d=f.api.post({action:'nhAccounts',token});
 await f.tick();
 assert.equal(f.calls.length,2);
 assert.ok(f.api.readState().sharedQueued>=1);
 f.releases[0]();await f.tick();await f.tick();
 assert.equal(f.calls[2].action,'nhAccounts','current foreground access must precede idle background');
 f.releases[2]();await f.tick();await f.tick();
 assert.equal(f.calls.length,3,'unrelated background remains queued while another warmer is active');
 f.releases[1]();await f.tick();await f.tick();
 assert.equal(f.calls[3].url,'https://news.google.com/rss/search?q=more&hl=ko&gl=KR&ceid=KR:ko');
 f.releases[3]();
 await Promise.all([a,b,c,d]);
});

test('production relay ignores development-only sharing flags and still cancels on navigation',async()=>{
 const f=fixture({development:false});
 const req=f.api.publicRead(sectorUrl,{sharedPublic:true,sharedTag:'sectors'});
 await f.tick();
 assert.equal(f.calls.length,1);
 assert.equal(f.api.readState().sharedActive,0);
 f.location.hash='#/news';
 f.api.cancelReads({keepSharedPublic:true});
 await assert.rejects(req,/SESSION_CHANGED/);
 f.releases[0]();
 await f.tick();
});

test('background public prefetch reserves one read slot for the visible menu',async()=>{
 const f=fixture();
 const first=f.api.publicRead(sectorUrl,{sharedPublic:true,sharedTag:'sectors'});
 const second=f.api.publicRead(newsUrl,{sharedPublic:true,sharedTag:'news'});
 await f.tick();
 assert.equal(f.calls.length,1,'only one unrelated background request may occupy transport');
 assert.equal(f.api.readState().sharedQueued,1);
 const urgent=f.api.post({action:'nhAccounts',token});
 await f.tick();await f.tick();
 assert.equal(f.calls.length,2);
 assert.equal(f.calls[1].action,'nhAccounts','current view retains a physical read slot');
 f.releases[1]();await f.tick();await f.tick();
 assert.equal(f.calls.length,2,'the other background request remains gated');
 f.releases[0]();await f.tick();await f.tick();
 assert.equal(f.calls.length,3,'queued background work resumes once the warmer settles');
 f.releases[2]();
 await Promise.all([first,second,urgent]);
});

test('a newly visible shared request jumps ahead of unrelated queued idle work',async()=>{
 const f=fixture();
 const a=f.api.publicRead(sectorUrl,{sharedPublic:true,sharedTag:'sectors'});
 const b=f.api.publicRead(newsUrl,{sharedPublic:true,sharedTag:'news'});
 const visibleUrl='https://m.stock.naver.com/api/stocks/theme/12?page=1&pageSize=100';
 const c=f.api.publicRead(visibleUrl,{sharedPublic:true,sharedTag:'sectors'});
 await f.tick();
 assert.equal(f.calls.length,1);
 assert.equal(f.api.readState().sharedQueued,2);
 f.location.hash='#/sectors';
 f.api.cancelReads({keepSharedPublic:true});
 await f.tick();await f.tick();
 assert.equal(f.calls.length,2,'visible sector detail must use the spare slot');
 assert.equal(f.calls[1].url,visibleUrl);
 f.releases[1]();await f.tick();await f.tick();
 assert.equal(f.calls.length,3,'one background read may resume after the visible detail has settled');
 assert.equal(f.calls[2].url,newsUrl);
 f.releases[0]();f.releases[2]();
 await Promise.all([a,b,c]);
});

test('anonymous relay telemetry separates queued wait from physical read duration',async()=>{
 const f=fixture();
 const first=f.api.post({action:'nhAccounts',token});
 const second=f.api.post({action:'nhQuotes',token});
 const third=f.api.post({action:'externalAccounts',token});
 await f.tick();await f.tick();
 assert.equal(f.calls.length,2,'only two physical relay reads at once');
 assert.equal(f.api.readState().queued,1);
 f.advance(1500);
 let state=f.api.readState();
 assert.equal(state.oldestQueuedMs,1500);
 assert.equal(state.oldestActiveMs,1500);
 assert.equal(state.maxQueueWaitMs,0);
 f.releases[0]();await f.tick();await f.tick();
 state=f.api.readState();
 assert.equal(f.calls.length,3);
 assert.equal(state.maxQueueWaitMs,1500);
 assert.equal(state.maxPhysicalReadMs,1500);
 assert.equal(state.oldestQueuedMs,0);
 assert.ok(!('url' in state)&&!('token' in state)&&!('account' in state),'no identity or request metadata');
 f.advance(250);
 assert.equal(f.api.readState().oldestActiveMs,1750);
 f.releases[1]();f.releases[2]();
 await Promise.all([first,second,third]);
 await f.tick();
 assert.equal(f.api.readState().active,0);
 assert.equal(f.api.readState().maxPhysicalReadMs,1750);
});

test('cancelled route releases its UI result but still reports occupied physical lease',async()=>{
 const f=fixture();
 const request=f.api.post({action:'nhAccounts',token});
 await f.tick();
 f.advance(1200);
 f.location.hash='#/market';
 f.api.cancelReads({keepSharedPublic:true});
 await assert.rejects(request,/SESSION_CHANGED/);
 assert.equal(f.api.readState().active,1,'cancelled request still occupies physical slot');
 assert.equal(f.api.readState().oldestActiveMs,1200,'diagnostics must not hide a cancelled pending transport');
 f.advance(300);
 f.releases[0]();await f.tick();await f.tick();
 assert.equal(f.api.readState().active,0);
 assert.equal(f.api.readState().maxPhysicalReadMs,1500);
});

test('navigation cancels an unneeded queued shared job, but not a needed read or a physical lease', async()=>{
 const f=fixture();
 const sector=f.api.publicRead(sectorUrl,{sharedPublic:true,sharedTag:'sectors'});
 const abortSector=assert.rejects(sector,/SESSION_CHANGED/);
 const news=f.api.publicRead(newsUrl,{sharedPublic:true,sharedTag:'news'});
 const other=f.api.publicRead(newsUrl.replace('q=test','q=another'),{sharedPublic:true,sharedTag:'news'});
 const abortOther=assert.rejects(other,/SESSION_CHANGED/);
 await f.tick();assert.equal(f.calls.length,1);
 f.location.hash='#/sectors';
 f.api.cancelReads({keepSharedPublic:true,destinationPage:'sectors'});
 await abortOther;await assert.rejects(news,/SESSION_CHANGED/);
 assert.equal(f.api.readState().active,1);assert.equal(f.calls.length,1);
 const joined=f.api.publicRead(sectorUrl,{sharedPublic:true,sharedTag:'sectors'});
 await f.tick();assert.equal(f.calls.length,1);
 f.location.hash='#/home';
 const abortJoined=assert.rejects(joined,/SESSION_CHANGED/);
 f.api.cancelReads({keepSharedPublic:true,destinationPage:'home'});
 await Promise.all([abortSector,abortJoined]);
 assert.equal(f.api.readState().active,1);
 f.releases[0]();await f.tick();assert.equal(f.api.readState().active,0);
});

const krCore='https://polling.finance.naver.com/api/realtime/domestic/index/KOSPI';
test('home to market joins one in-flight core request after old consumer cancels',async()=>{
 const f=fixture(),first=new AbortController(),next=new AbortController();
 const home=f.api.marketPublicRead(krCore,{signal:first.signal,waitForCooldown:false});
 const cancelled=assert.rejects(home,e=>e.code==='READ_CANCELLED');
 await f.tick();assert.equal(f.calls.length,1);
 f.api.cancelReads({keepSharedPublic:true,destinationPage:'market'});first.abort();
 f.location.hash='#/market';
 const market=f.api.marketPublicRead(krCore,{signal:next.signal,waitForCooldown:false});
 await cancelled;await f.tick();assert.equal(f.calls.length,1);assert.equal(f.api.readState().sharedJoins,1);
 f.releases[0]();assert.equal(await (await market).text(),'{"groups":[]}');
});
test('core request cannot bridge unrelated routes, and keeps its physical slot while draining',async()=>{
 const f=fixture(),c=new AbortController();
 const old=f.api.marketPublicRead(krCore,{signal:c.signal});
 const failed=assert.rejects(old,e=>e.code==='SESSION_CHANGED'||e.code==='READ_CANCELLED');
 await f.tick();
 f.api.cancelReads({keepSharedPublic:true,destinationPage:'stocks'});c.abort();f.location.hash='#/stocks';
 await failed;assert.equal(f.api.readState().active,1);
 f.location.hash='#/market';
 const next=f.api.marketPublicRead(krCore,{signal:new AbortController().signal});
 await f.tick();assert.equal(f.calls.length,2);assert.equal(f.api.readState().sharedJoins,0);
 f.releases[0]();f.releases[1]();await next;
});
test('different session or a non-allowlisted quote does not join the retained core request',async()=>{
 const f=fixture();const left=new AbortController();
 const p=f.api.marketPublicRead(krCore,{signal:left.signal});const fail=assert.rejects(p,/SESSION_CHANGED|READ_CANCELLED/);
 await f.tick();f.setToken('b'.repeat(64));f.api.cancelReads();left.abort();
 const q=f.api.marketPublicRead(krCore,{signal:new AbortController().signal});await f.tick();assert.equal(f.calls.length,2);
 f.releases[0]();f.releases[1]();await Promise.all([fail,q]);
 const altered=krCore+'?extra=1';
 const notShared=f.api.marketPublicRead(altered,{signal:new AbortController().signal});await f.tick();
 assert.equal(f.api.readState().sharedActive,0);f.releases[2]();await notShared;
});

const dailyUrl='https://query1.finance.yahoo.com/v8/finance/chart/AAPL?interval=1d&range=1y';
const dailyLoader=(f,signal)=>f.api.publicRead(dailyUrl,{signal}).then(r=>r.text());

test('a current daily chart consumer can join the physical request on another eligible menu',async()=>{
 const f=fixture(),first=new AbortController();
 const old=f.receipts.readDailyCoalesced(dailyUrl,f.receipts.begin(),{signal:first.signal,loader:s=>dailyLoader(f,s)});
 const cancelled=assert.rejects(old,/READ_CANCELLED/);
 await f.tick();assert.equal(f.calls.length,1);
 f.location.hash='#/stocks';
 f.api.cancelReads({keepSharedPublic:true,destinationPage:'stocks'});
 const next=f.receipts.readDailyCoalesced(dailyUrl,f.receipts.begin(),{loader:s=>dailyLoader(f,s)});
 await f.tick();
 assert.equal(f.calls.length,1);
 assert.equal(f.api.readState().sharedJoins,1,'destination joins before the old physical response settles');
 f.releases[0]();assert.equal(await next,'{"groups":[]}');await cancelled;
 assert.equal(f.receipts.read(dailyUrl),null,'an unverified response is not a reusable receipt');
});

test('a queued daily response starts no network request after its last consumer or session is gone',async()=>{
 const a=fixture(),consumer=new AbortController();
 const abandoned=a.api.publicRead(dailyUrl,{signal:consumer.signal});
 const noConsumer=assert.rejects(abandoned,/READ_CANCELLED/);
 consumer.abort();await noConsumer;await a.tick();
 assert.equal(a.calls.length,0);
 const b=fixture(),old=b.api.publicRead(dailyUrl);
 const noSession=assert.rejects(old,/READ_CANCELLED|SESSION_CHANGED/);
 b.setToken('b'.repeat(64));await b.tick();
 for(const release of b.releases)release();
 await noSession;assert.equal(b.calls.length,0);
});

test('an exact Yahoo fallback joins a pending Home request when Market needs the same quote',async()=>{
 const f=fixture();
 const url='https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?interval=1d&range=1d';
 const ctrl=new AbortController();
 const home=f.api.marketPublicRead(url,{signal:ctrl.signal});void home.catch(()=>{});
 await f.tick();assert.equal(f.calls.length,1);
 f.location.hash='#/market';f.api.cancelReads({keepSharedPublic:true,destinationPage:'market'});ctrl.abort();
 const market=f.api.marketPublicRead(url);
 await f.tick();assert.equal(f.calls.length,1);
 f.releases[0]();assert.equal((await market).ok,true);await assert.rejects(home,e=>e.code==='READ_CANCELLED');
});
test('a queued market fallback with no surviving consumer spends no provider request',async()=>{
 const f=fixture();const u='https://query1.finance.yahoo.com/v8/finance/chart/';
 const a=f.api.marketPublicRead(u+'%5EGSPC?interval=1d&range=1d');
 const b=f.api.marketPublicRead(u+'%5EIXIC?interval=1d&range=1d');
 const ctrl=new AbortController();
 const c=f.api.marketPublicRead(u+'%5EDJI?interval=1d&range=1d',{signal:ctrl.signal});
 const cancelled=assert.rejects(c,e=>e.code==='READ_CANCELLED');
 await f.tick();assert.equal(f.calls.length,2);
 ctrl.abort();f.releases[0]();f.releases[1]();await Promise.all([a,b,cancelled]);await f.tick();
 assert.equal(f.calls.length,2);
});
