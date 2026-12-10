'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const flush=()=>new Promise(setImmediate);
const day='2026-12-09',now=Date.parse('2026-12-10T08:45:00+09:00');
const source=fs.readFileSync(require('node:path').join(__dirname,'../js/market-saved-panel-v1.js'),'utf8');
function setup({verified=true,symbol='^KS11',tradeDay=day,market='KR',session='before-open',slow=false,usClosed=false,fixtureMarket='KR',exchange='KSC',instrumentType='INDEX'}={}){
 let token='SYNTHETIC',left=60000,stage=verified?'VERIFIED':'PENDING',time=now,r;
 let reads=0,release;
 const doc=new EventTarget(),root=new EventTarget(),events=[];
 doc.hidden=false;
 Object.assign(root,{document:doc,Event,MYINVEST_TRANSPORT_CONFIG:{devSession:true,publicMarket:true},
  DevelopmentSession:{getStatus:()=>({state:stage})},MYInvestDataFreshnessPolicyV1:{observationScope:()=> 'before-open'},
  MyInvestKrxSavedClosePanel:{sessionCalendar:()=>({latestCompletedDay:day})},MYInvestSectorClosedPreviewV1:{session:()=>usClosed?{date:day}:null},
  MYInvestFinalPublicSeriesIdbV1:{readGeneralSector:async({group,market:queried})=>{
   reads++;if(group!=='theme'||queried!==fixtureMarket)return null;if(slow)await new Promise(x=>{release=x});
   return {kind:'ordinary-app-validated',market,session,at:now-1000,series:[{readAt:now-2000,series:{
    symbol,currency:fixtureMarket==='US'?'USD':'KRW',instrumentType,exchange,bars:[991,1001],last:now-86400000,
    sessionDates:[tradeDay],sessionProof:{status:'ready',zone:fixtureMarket==='US'?'America/New_York':'Asia/Seoul',closedDates:[tradeDay]}
   }}]};
  }},MYInvestWebPerformance:{marketRestore:()=>({finish:x=>events.push(x),shown:()=>events.push('shown')})},
  setTimeout:()=>1,clearTimeout:()=>{}});
 const c=vm.createContext({window:root,Date:class extends Date{static now(){return time}},
  Intl,LS:()=>token,sessionLeftMs:()=>left});
 vm.runInContext(source,c);r=root.MYInvestMarketSavedPanelV1.mountDurableReference('home');
 return {r,root,doc,events,reads:()=>reads,finish:()=>release(),logout(){token=null;left=0;stage='EXPIRED';root.dispatchEvent(new Event('myinvest:development-session'));},
  verify(){stage='VERIFIED';root.dispatchEvent(new Event('myinvest:development-session'));},advance:n=>{time+=n}};
}
test('approved cohort restores exact KOSPI as a dated reference without new storage or transport',async()=>{
 const f=setup();await flush();
 const val=f.r.get('^KS11');assert.equal(val.price,1001);assert.equal(val.tradingDay,day);
 assert.equal(val.storedAt,now-1000);assert.equal(val.barTimeOnly,true);assert.equal(val.delta,null);
 assert.match(val.source,/실시간 아님/);
 assert.equal(f.r.get('^GSPC'),null);assert.equal(f.r.get('SPY'),null);
 assert.deepEqual(f.events,['hit']);
 f.r.shown();assert.deepEqual(f.events,['hit','shown']);
 f.advance(30*60000);assert.equal(f.r.get('^KS11'),null);
 f.r.destroy();
});
test('unverified login performs no IDB reads and same verified scope reads only once',async()=>{
 const f=setup({verified:false});await flush();assert.equal(f.reads(),0);assert.equal(f.r.get('^KS11'),null);
 f.verify();await flush();assert.equal(f.reads(),2);
 f.verify();await flush();assert.equal(f.reads(),2);
 f.logout();assert.equal(f.r.get('^KS11'),null);f.r.destroy();
});
test('wrong symbol, trade date, provider scope or market never qualifies',async()=>{
 for(const opts of [{tradeDay:'2026-12-08'},{symbol:'^KQ11'},{market:'US'},{session:'another-session'}]){
  const f=setup(opts);await flush();assert.equal(f.r.get('^KS11'),null);
  assert.deepEqual(f.events,['miss']);f.r.destroy();
 }
});
test('a completed local read after logout does not resurrect stored data',async()=>{
 const f=setup({slow:true});await flush();f.logout();f.finish();await flush();
 assert.equal(f.r.get('^KS11'),null);assert.deepEqual(f.events,[]);f.r.destroy();
});

test('KOSDAQ and an exact USD index are restored only with the matching venue and session proof',async()=>{
 const kr=setup({symbol:'^KQ11',exchange:'KOE'});await flush();assert.equal(kr.r.get('^KQ11').price,1001);kr.r.destroy();
 const us=setup({symbol:'^GSPC',market:'US',fixtureMarket:'US',exchange:'SNP',usClosed:true});await flush();
 assert.equal(us.r.get('^GSPC').price,1001);us.r.destroy();
 for(const opts of [{symbol:'^KQ11',exchange:'KSC'},{symbol:'SPY',instrumentType:'ETF'},
  {symbol:'^GSPC',exchange:'PCX'},{symbol:'^GSPC',instrumentType:'ETF'},{symbol:'^GSPC',usClosed:false}]){
  const b=setup({market:'US',fixtureMarket:'US',exchange:'SNP',usClosed:true,...opts});await flush();
  assert.equal(b.r.get('^GSPC'),null);assert.equal(b.r.get('^KQ11'),null);b.r.destroy();
 }
});
