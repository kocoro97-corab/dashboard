'use strict';
// Owner-approved (2026-12-10) confirmed regular-close references for fixed indices.
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const flush=async()=>{for(let i=0;i<6;i++)await new Promise(setImmediate)};
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
// 2026-12-09 (Wed): US close 16:00 EST = 21:00 UTC; KR close 15:30 KST = 06:30 UTC.
const usClose=Date.UTC(2026,11,9,21,0,30),krClose=Date.UTC(2026,11,9,6,30,10);

function fakeIndexedDB(){
 const dbs=new Map();
 const request=()=>({onsuccess:null,onerror:null});
 return {open(name){
  const req=request();
  setImmediate(()=>{
   let data=dbs.get(name);const fresh=!data;if(fresh){data=new Map();dbs.set(name,data)}
   const db={close(){},transaction(){
    let pending=0,done=false;const tx={oncomplete:null,onerror:null,onabort:null,error:null,abort(){done=true;setImmediate(()=>tx.onabort?.())}};
    const settle=()=>{if(--pending===0&&!done)setImmediate(()=>{if(!done){done=true;tx.oncomplete?.()}})};
    tx.objectStore=()=>({get(key){pending++;const r=request();setImmediate(()=>{r.result=data.get(key)?structuredClone(data.get(key)):undefined;r.onsuccess?.();settle()});return r},
     put(v){data.set(v.key,structuredClone(v))},createIndex(){}});
    return tx;
   }};
   req.result=db;
   if(fresh&&req.onupgradeneeded){req.transaction={abort(){}};db.createObjectStore=()=>({createIndex(){}});req.onupgradeneeded()}
   req.onsuccess?.();
  });
  return req;
 }};
}
function idbModule(){
 const ctx=vm.createContext({indexedDB:fakeIndexedDB(),setTimeout,clearTimeout,structuredClone,Promise});
 ctx.globalThis=ctx;vm.runInContext(read('js/final-public-series-idb-v1.js'),ctx);return ctx.MYInvestFinalPublicSeriesIdbV1;
}
const rec=(o={})=>({symbol:'^GSPC',market:'US',tradingDay:'2026-12-09',price:6000.5,prev:5990,observedAt:usClose,receivedAt:usClose+1000,storedAt:usClose+2000,source:'Y',...o});

test('approved store keeps one monotonic close per index and rejects malformed records',async()=>{
 const s=idbModule();
 assert.equal((await s.rememberIndexClose(rec())).status,'stored');
 assert.equal((await s.rememberIndexClose(rec({observedAt:usClose-86400000,receivedAt:usClose,storedAt:usClose}))).status,'unchanged');
 assert.equal((await s.rememberIndexClose(rec({price:6001}))).status,'stored'); // same-day correction
 for(const bad of [{symbol:'SPY'},{price:0},{tradingDay:'12/09'},{observedAt:usClose+5000},{source:'X'},{market:'JP'}])
  assert.equal((await s.rememberIndexClose(rec(bad))).status,'ineligible');
 const out=await s.readIndexCloses(['^GSPC','^KQ11','SPY']);
 assert.deepEqual(Object.keys(out),['^GSPC']);assert.equal(out['^GSPC'].price,6001);
});

function market({verified=true}={}){
 const nodes={},writes=[];
 const ctx=vm.createContext({LS:()=>null,DEF:{KR:[],US:[]},FUT:{},$:id=>nodes[id]??={innerHTML:'',textContent:''},MYP:()=>'',Intl,
  window:{MYINVEST_TRANSPORT_CONFIG:{publicMarket:true,devSession:true},DevelopmentSession:{getStatus:()=>({state:verified?'VERIFIED':'PENDING'})},
   MYInvestFinalPublicSeriesIdbV1:{rememberIndexClose:async r=>{writes.push(r);return {status:'stored'}}}},
  AbortController,setTimeout:()=>1,clearTimeout:()=>{},DashboardTransport:{isRelay:()=>true,publicRead:async()=>({ok:true,text:async()=>ctx.body})}});
 vm.runInContext(read('js/market.js'),ctx);return {ctx,writes};
}
const yahoo=(symbol,t)=>JSON.stringify({chart:{result:[{meta:{symbol,regularMarketPrice:6000,chartPreviousClose:5990,regularMarketTime:Math.floor(t/1000)}}]}});
test('only a weekday observation at or after the regular close is stored, once',async()=>{
 const m=market();
 m.ctx.body=yahoo('^GSPC',usClose);await m.ctx.fillQuotes(['^GSPC']);await m.ctx.fillQuotes(['^GSPC']);
 assert.equal(m.writes.length,1);assert.equal(m.writes[0].tradingDay,'2026-12-09');assert.equal(m.writes[0].market,'US');assert.equal(m.writes[0].prev,5990);
 const intraday=market();intraday.ctx.body=yahoo('^GSPC',usClose-3*3600000);await intraday.ctx.fillQuotes(['^GSPC']);assert.equal(intraday.writes.length,0);
 const stock=market();stock.ctx.body=yahoo('AAPL',usClose);await stock.ctx.fillQuotes(['AAPL']);assert.equal(stock.writes.length,0);
 const unverified=market({verified:false});unverified.ctx.body=yahoo('^GSPC',usClose);await unverified.ctx.fillQuotes(['^GSPC']);assert.equal(unverified.writes.length,0);
 const day=vm.runInContext('indexCloseDay',m.ctx);
 assert.deepEqual({...day('^KQ11',krClose,krClose+60000)},{market:'KR',tradingDay:'2026-12-09'});
 assert.equal(day('^KQ11',krClose-3600000,krClose),null);
 assert.equal(day('^GSPC',Date.UTC(2026,11,12,21,0),Date.UTC(2026,11,13)),null); // Saturday
 const naver=vm.runInContext('naverObservedAt',m.ctx);
 assert.equal(naver({localTradedAt:'2026-12-09T15:30:10+09:00',marketStatus:'CLOSE'}),krClose);
 assert.equal(naver({localTradedAt:'2026-12-09T15:30:10+09:00',marketStatus:'OPEN'}),null);
 assert.equal(naver({localTradedAt:'2026-12-09T15:30:10'}),null);
});

function panel({closes,stage='VERIFIED',at=usClose+3600000}={}){
 let token='SYNTHETIC',state=stage,time=at;
 const doc=new EventTarget(),root=new EventTarget();doc.hidden=false;
 Object.assign(root,{document:doc,Event,MYINVEST_TRANSPORT_CONFIG:{devSession:true,publicMarket:true},
  DevelopmentSession:{getStatus:()=>({state})},MYInvestDataFreshnessPolicyV1:{observationScope:()=>null},
  MyInvestKrxSavedClosePanel:{sessionCalendar:()=>null},
  MYInvestFinalPublicSeriesIdbV1:{readGeneralSector:async()=>null,readIndexCloses:async()=>closes},setTimeout:()=>1,clearTimeout:()=>{}});
 const c=vm.createContext({window:root,Date:class extends Date{static now(){return time}},Intl,LS:()=>token,sessionLeftMs:()=>60000});
 vm.runInContext(read('js/market-saved-panel-v1.js'),c);
 const r=root.MYInvestMarketSavedPanelV1.mountDurableReference('home');
 return {r,root,logout(){token=null;state='EXPIRED';root.dispatchEvent(new Event('myinvest:development-session'))},advance:n=>{time+=n}};
}
test('home restores every saved index close as a dated non-live reference and stops at logout',async()=>{
 const f=panel({closes:{'^GSPC':rec(),'^KQ11':rec({symbol:'^KQ11',market:'KR',observedAt:krClose,receivedAt:krClose+1,storedAt:krClose+2,source:'N',price:900})}});await flush();
 const v=f.r.get('^GSPC');
 assert.equal(v.price,6000.5);assert.ok(Math.abs(v.delta-(6000.5/5990-1)*100)<1e-9,'저장 종가도 전일값으로 그날 등락률을 낸다');assert.equal(v.stale,true);assert.equal(v.tradingDay,'2026-12-09');assert.match(v.source,/저장 종가 2026-12-09 · 실시간 아님/);
 assert.equal(f.r.get('^KQ11').price,900);assert.equal(f.r.get('^DJI'),null);
 assert.deepEqual({...f.root.MYInvestMarketSavedPanelV1.closeRestoreSnapshot(),at:0,readMs:0},{page:'home',requested:9,hit:2,readMs:0,at:0});
 f.logout();assert.equal(f.r.get('^GSPC'),null);
});
test('a saved close older than four days is not displayed',async()=>{
 const f=panel({closes:{'^GSPC':rec()}});await flush();
 assert.ok(f.r.get('^GSPC'));f.advance(4*86400000);assert.equal(f.r.get('^GSPC'),null);
});
test('연휴가 길어 4일이 지나도 가장 최근 마감이면 보여 주고, 장이 열리면 거둔다',async()=>{
 const seen=Date.parse('2026-12-30T15:30:00+09:00'),f=panel({at:seen+3600000,closes:{'^KS11':rec({symbol:'^KS11',market:'KR',tradingDay:'2026-12-30',observedAt:seen,receivedAt:seen+1,storedAt:seen+2,source:'N'})}});await flush();
 let open=false;const asked=[];f.root.MYInvestMarketRestV1={latestClose:(...a)=>{asked.push(a);return open?null:'2026-12-30'}};
 assert.ok(f.r.get('^KS11'));assert.equal(asked.length,0,'4일 안에는 달력을 보지 않는다');
 f.advance(4.5*86400000);assert.equal(f.r.get('^KS11').tradingDay,'2026-12-30');assert.deepEqual(asked[0],['^KS11',seen,seen+3600000+4.5*86400000]);
 open=true;assert.equal(f.r.get('^KS11'),null);
});
test('no reads before the login is verified',async()=>{
 let reads=0;const f=panel({closes:{'^GSPC':rec()},stage:'PENDING'});
 f.root.MYInvestFinalPublicSeriesIdbV1.readIndexCloses=async()=>{reads++;return {}};await flush();
 assert.equal(reads,0);assert.equal(f.r.get('^GSPC'),null);
});
