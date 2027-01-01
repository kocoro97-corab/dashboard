'use strict';
// 휴장일에는 시세를 묻지 않고 직전 마감 자료만 쓴다. 가상 종목과 지어낸 값만 쓴다.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
globalThis.__MYINVEST_TEST_NO_AUTOSTART=true;
globalThis.MYInvestMarketHolidays=require('../js/calendar-market-holidays.js');
require('../js/kr-completed-session-calendar-v1.js');require('../js/krx-saved-close-panel.js');
globalThis.MYInvestUsTopV1=require('../js/us-top-v1.js');
const R=globalThis.MYInvestMarketRestV1=require('../js/market-rest-v1.js');
const kst=s=>Date.parse(s+(s.length===16?':00':'')+'+09:00');
const chart=s=>'https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(s)+'?interval=1d&range=1d';
const body=(when,price=100)=>JSON.stringify({chart:{result:[{meta:{regularMarketTime:kst(when)/1000,regularMarketPrice:price}}]}});
const KOSPI=chart('^KS11'),SPX=chart('^GSPC');
const box=(t,store=null)=>{const c={t};c.r=R.create({now:()=>c.t,store});return c};
const fakeDisk=(rows=[])=>{const m=new Map(rows.map(e=>[e.key,e]));return {m,all:async()=>[...m.values()],put:async e=>{m.set(e.key,structuredClone(e))},drop:async k=>k.forEach(x=>m.delete(x)),clear:async()=>m.clear(),prune:async ok=>{for(const k of [...m.keys()])if(!ok(k))m.delete(k)}}};

test('달력: 한국과 미국을 따로 보고, 늦은 개장·조기 폐장·모르는 해를 구분한다',()=>{
 const at=kst('2026-12-31T23:40');// 한국은 연말 휴장, 미국은 정규장
 assert.equal(R.off('KR',at),true);assert.equal(R.off('US',at),false);assert.equal(R.open('US',at),true);assert.equal(R.open('KR',at),false);
 assert.equal(R.lastDay('KR',kst('2027-01-03T12:00')),'2026-12-30');assert.equal(R.lastDay('US',kst('2027-01-03T12:00')),'2026-12-31');
 assert.equal(R.off('US',kst('2027-01-01T10:00')),false,'뉴욕은 아직 12월 31일 저녁');assert.equal(R.off('US',kst('2027-01-01T14:30')),true);
 assert.equal(R.open('KR',kst('2027-01-04T09:30')),false,'1월 4일은 10시 개장');assert.equal(R.open('KR',kst('2027-01-04T10:00')),true);
 assert.equal(R.open('US',Date.parse('2026-12-24T17:59:00Z')),true);assert.equal(R.open('US',Date.parse('2026-12-24T18:00:00Z')),false,'조기 폐장');
 assert.equal(R.off('KR',kst('2029-05-01T10:00')),false,'달력에 없는 해의 평일은 평소처럼');assert.equal(R.off('KR',kst('2029-05-05T10:00')),true,'주말');
 assert.equal(R.off('FX',at),false);
});
test('주소 나누기: 국내·미국 시세만, 환율·선물·뉴스·모르는 주소는 늘 묻는다',()=>{
 for(const s of ['^KS11','^KQ11','900010.KS','900020.KQ'])assert.equal(R.urlMarket(chart(s)),'KR',s);
 for(const s of ['^GSPC','^SOX','AAAA','AA.B'])assert.equal(R.urlMarket(chart(s)),'US',s);
 for(const s of ['KRW=X','GC=F','NQ=F','DX-Y.NYB'])assert.equal(R.urlMarket(chart(s)),null,s);
 for(const u of ['https://news.google.com/rss/search?q=x','http://query1.finance.yahoo.com/v8/finance/chart/%5EKS11','https://query1.finance.yahoo.com.evil.example/v8/finance/chart/%5EKS11','x'])assert.equal(R.urlMarket(u),null,u);
});
test('마감 자료를 받은 뒤에는 다음 거래일까지 그것만 돌려주고, 거래일이 되면 비켜선다',()=>{
 const c=box(kst('2027-01-01T10:00'));assert.equal(c.r.url.take(KOSPI),null,'처음 한 번은 받아야 함');
 assert.equal(c.r.url.put(KOSPI,body('2026-12-30T15:30')),true);
 for(const t of ['2027-01-01T10:01','2027-01-02T09:30','2027-01-03T23:59']){c.t=kst(t);assert.equal(c.r.url.take(KOSPI)?.final,true,t)}
 c.t=kst('2027-01-04T00:00');assert.equal(c.r.url.take(KOSPI),null,'거래일에는 평소처럼');assert.equal(c.r.url.put(KOSPI,body('2026-12-30T15:30')),false);
 const d=box(kst('2027-01-01T10:00'));assert.equal(d.r.url.put(SPX,body('2027-01-01T05:59')),true,'뉴욕 저녁 8시 뒤, 내일이 쉬는 날');d.t=kst('2027-01-01T14:30');assert.ok(d.r.url.take(SPX));
});
test('더 옛날 날짜의 답은 잠정: 오전에는 한 시간, 낮에 받으면 그날은 그대로, 다음 날 한 번 더',()=>{
 const c=box(kst('2027-01-01T08:00'));c.r.url.put(KOSPI,body('2026-12-29T15:30'));
 c.t+=59*60000;assert.equal(c.r.url.take(KOSPI)?.final,false);c.t+=60000;assert.equal(c.r.url.take(KOSPI),null);
 c.t=kst('2027-01-01T13:00');c.r.url.put(KOSPI,body('2026-12-29T15:30'));c.t=kst('2027-01-01T23:50');assert.ok(c.r.url.take(KOSPI));
 c.t=kst('2027-01-02T00:10');assert.equal(c.r.url.take(KOSPI),null);
 c.r.url.put(KOSPI,body('2026-12-30T15:30',200));assert.equal(c.r.url.put(KOSPI,body('2026-12-29T15:30')),false,'확정된 것을 옛 답으로 덮지 않음');assert.match(c.r.url.take(KOSPI).text,/200/);
});
test('서버가 일봉으로 만드는 순위는 낮에 하루 늦은 것을 받아도 한 시간 뒤 다시 묻고, 직전 거래일 자료가 오면 그친다',()=>{
 const late={success:true,day:'2026-12-29',rows:[['900010']]},last={...late,day:'2026-12-30'},q={days:20};
 for(const name of ['krxPeriodTop','krxEtfTop','krxDayTop','krxLeaders'])for(const day of ['2027-01-01','2027-01-02']){
  const c=box(kst(day+'T13:00'));assert.equal(c.r.action.put(name,q,late),true);
  c.t=kst(day+'T13:59');assert.ok(c.r.action.take(name,q),name);c.t=kst(day+'T14:00');assert.equal(c.r.action.take(name,q),null,name);
  c.t=kst(day+'T15:50');assert.equal(c.r.action.put(name,q,last),true);
  for(const t of [day+'T23:59','2027-01-03T12:00']){c.t=kst(t);assert.equal(c.r.action.take(name,q).day,'2026-12-30',name+t)}
 }
 // 5분 기록은 쉬는 날에 새로 쌓이지 않으므로 그날은 다시 묻지 않는다.
 const c=box(kst('2027-01-01T13:00'));assert.equal(c.r.action.put('krxIntradayTop',{},late),true);c.t=kst('2027-01-01T23:50');assert.ok(c.r.action.take('krxIntradayTop',{}));
});
test('오늘 날짜의 지수가 오면 달력이 틀린 것으로 보고 그날은 평소처럼 묻는다',()=>{
 let t=kst('2027-01-11T10:30');while(!R.off('KR',t)||[0,6].includes(new Date(t).getUTCDay()))t+=86400000;// 달력의 첫 평일 휴장일
 const day=new Date(t).toISOString().slice(0,10),c=box(t),stock=chart('900010.KS');c.r.url.put(stock,body(R.lastDay('KR',t)+'T15:30'));assert.ok(c.r.url.take(stock));
 assert.equal(c.r.url.put(stock,body(day+'T10:30')),false);assert.equal(R.off('KR',t),true,'종목 하나로는 뒤집지 않음');
 assert.equal(c.r.url.put(KOSPI,body(day+'T10:30')),false);assert.equal(R.off('KR',t),false);assert.equal(c.r.url.take(stock),null);let sat=t;do sat+=86400000;while(new Date(sat).getUTCDay()!==6);assert.equal(R.off('KR',sat),true,'다른 날에는 이어지지 않음');
});
test('실패·일부만 온 답·지난 값은 보관하지 않고, 요청 내용이 다르면 따로 본다',()=>{
 const c=box(kst('2027-01-02T10:00')),q={codes:['900010','900020']},p={price:1,observedAt:null};
 assert.equal(c.r.action.put('nhExternalQuotes',q,{success:true,prices:{'900010':p}}),false,'하나가 빠짐');
 assert.equal(c.r.action.put('nhExternalQuotes',q,{success:true,prices:{'900010':p,'900020':p},errors:{x:1}}),false);
 assert.equal(c.r.action.put('nhExternalQuotes',q,{success:true,prices:{'900010':p,'900020':{price:1,observedAt:'2026-12-30T15:30:00+09:00'}}}),false,'화면이 30초만 믿는 값');
 assert.equal(c.r.action.put('krxDayTop',{},{success:true,stale:true,day:'2026-12-30',rows:[1]}),false);assert.equal(c.r.action.put('krxDayTop',{},{success:true,day:'2026-12-30',rows:[]}),false);
 assert.equal(c.r.action.put('usTop',{},{success:true,status:'failed',rows:[{at:1}]}),false);
 assert.equal(c.r.action.put('nhExternalQuotes',q,{success:true,prices:{'900010':p,'900020':p}}),true);
 assert.ok(c.r.action.take('nhExternalQuotes',{codes:['900020','900010']}),'순서만 다른 것은 같은 요청');assert.equal(c.r.action.take('nhExternalQuotes',{codes:['900010']}),null);
 const a=c.r.action.take('nhExternalQuotes',q);a.prices['900010'].price=999;assert.equal(c.r.action.take('nhExternalQuotes',q).prices['900010'].price,1,'받은 쪽이 고쳐도 보관본은 그대로');
 for(const name of ['externalHoldings','saveExternalHoldings','publicSnapshot','toString']){assert.equal(c.r.action.market(name),null,name);assert.equal(c.r.action.put(name,{},{success:true,rows:[1],day:'2026-12-30'}),false)}
});
test('기기에는 코드 없는 공개 시세만 남고, 다시 열어도 묻지 않으며, 로그아웃하면 정해진 지수만 남기고 지운다',async()=>{
 const store=fakeDisk(),c=box(kst('2027-01-01T10:00'),store);assert.equal(c.r.waiting('KR'),true);assert.equal(c.r.waiting(null),false);await c.r.ready;assert.equal(c.r.waiting('KR'),false);
 c.r.url.put(KOSPI,body('2026-12-30T15:30'));c.r.action.put('krxDayTop',{},{success:true,day:'2026-12-30',rows:[['900010']]});
 c.r.action.put('nhExternalQuotes',{codes:['900010']},{success:true,prices:{'900010':{price:1,observedAt:null}}});
 assert.equal(c.r.state().held,3);assert.equal(store.m.size,2);assert.ok(![...store.m.keys()].some(k=>k.includes('codes')));
 const again=box(kst('2027-01-02T10:00'),store);await again.r.ready;assert.ok(again.r.url.take(KOSPI));assert.ok(again.r.action.take('krxDayTop',{}));
 c.r.clear();assert.equal(c.r.state().held,2,'접속이 바뀌면 코드 담은 답만 버림');
 await c.r.clear({disk:true});assert.equal(c.r.state().held,1);assert.deepEqual([...store.m.keys()],['url|'+KOSPI],'지수 마감 자료만 남음');assert.ok(c.r.url.take(KOSPI));assert.equal(c.r.action.take('krxDayTop',{}),null);
 const old=fakeDisk([{key:'url|'+KOSPI,market:'KR',text:body('2026-12-30T15:30'),at:kst('2027-01-01T10:00'),last:'2026-12-30',final:true,keep:true},{key:'x',text:5}]);
 const later=box(kst('2027-01-04T11:00'),old);await later.r.ready;assert.equal(old.m.size,0,'지난 것과 깨진 것은 지움');
});
// ---- 실제 전송 계층 ----
const endpoint='https://synthetic-rest-relay.workers.dev/api';
function relay(at,{answer}={}){
 const calls=[],c={t:kst(at)};let token='a'.repeat(64);
 const shared=R.create({now:()=>c.t,store:null}),location=new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/');location.hash='#/home';
 class Clock extends Date{static now(){return c.t}}
 const ctx=vm.createContext({URL,Response,AbortController,Event,Date:Clock,performance:{now:()=>c.t},location,document:{hidden:false,addEventListener(){}},
  AppRouter:{validHash:()=>true},DevelopmentSession:{getStatus:()=>({state:'VERIFIED'})},MYINVEST_PERSISTENT_RELAY:{endpoint},
  MYINVEST_TRANSPORT_CONFIG:{mode:'relay',endpoint,devSession:true,publicMarket:true,persistentRelay:true},MYInvestMarketRestV1:{...R,shared},
  LS:()=>token,dispatchEvent(){},addEventListener(){},setTimeout:()=>1,clearTimeout(){},
  fetch:async(u,o)=>{const b=JSON.parse(o.body);calls.push(b.url);return new Response(JSON.stringify(answer?answer(b.url):{success:true,text:body('2026-12-30T15:30')}),{status:200,headers:{'Content-Type':'application/json'}})}});
 vm.runInContext(fs.readFileSync('js/transport.js','utf8'),ctx,{filename:'transport.js'});
 return {api:ctx.DashboardTransport,calls,c,shared,setToken:v=>{token=v}};
}
test('전송 계층: 휴장일에는 한 번만 받고 강제 조회도 묻지 않으며, 환율은 계속 묻는다',async()=>{
 const f=relay('2027-01-01T10:00'),fx=chart('KRW=X');
 await f.api.publicRead(KOSPI);assert.deepEqual(f.calls,[KOSPI]);
 for(const o of [{},{force:true},{dailyForce:true}]){f.c.t+=3600000;const r=await f.api.publicRead(KOSPI,o);assert.equal(r.rested,true);assert.match(await r.text(),/regularMarketPrice/)}
 assert.deepEqual(f.calls,[KOSPI]);
 for(let i=0;i<2;i++){f.c.t+=3600000;await f.api.publicRead(fx)}assert.equal(f.calls.filter(u=>u===fx).length,2);
 const before=f.calls.length;f.setToken(null);assert.notEqual((await f.api.publicRead(KOSPI).catch(()=>({}))).rested,true,'로그인 전에는 보관본을 주지 않음');assert.ok(f.calls.length>=before);
});
test('전송 계층: 거래일에는 그대로 묻고, 서버가 지난 값이라고 한 답은 보관하지 않는다',async()=>{
 const f=relay('2027-01-04T11:00');for(let i=0;i<2;i++){f.c.t+=3600000;await f.api.publicRead(KOSPI)}assert.equal(f.calls.length,2);
 const s=relay('2027-01-01T10:00',{answer:()=>({success:true,stale:true,text:body('2026-12-30T15:30')})});for(let i=0;i<2;i++){s.c.t+=3600000;await s.api.publicRead(KOSPI)}assert.equal(s.calls.length,2);
});
test('전송 계층: 미리 채운 서버 저장본도 마감 자료로 인정한다',async()=>{
 const f=relay('2027-01-01T10:00');f.api.seedPublic(KOSPI,body('2026-12-30T15:30'),f.c.t-1000,60000);f.c.t+=5*3600000;
 await f.api.publicRead(KOSPI);assert.equal(f.calls.length,0);
});
// ---- 계좌·순위 요청 ----
function accounts(at){
 const c={t:kst(at)},asked=[],storage={invest_session_token:'test-session'},shared=R.create({now:()=>c.t,store:null});
 const ctx=vm.createContext({console,Date,setInterval,clearInterval,window:{MYInvestMarketRestV1:{shared}},document:{createElement:()=>({style:{}})},$:()=>null,LS:k=>storage[k],MYP:()=>'/test-gas',NH_ACCOUNTS:[],
  post:async b=>{asked.push(b.action);return {ok:true,text:async()=>JSON.stringify({success:true,day:'2026-12-30',rows:[['900010']],holdings:[]})}}});
 ctx.SafeDiagnostics=require('../js/diagnostics.js');ctx.ExternalCore=require('../js/external_core.js');
 vm.runInContext(fs.readFileSync('js/external_accounts.js','utf8'),ctx);
 return {c,asked,storage,ask:(a,x={})=>vm.runInContext('extPost',ctx)(a,x)};
}
test('순위 요청: 휴장일에는 한 번만, 계좌 요청과 거래일은 그대로, 로그인 전에는 주지 않는다',async()=>{
 const f=accounts('2027-01-01T10:00');for(let i=0;i<3;i++){await f.ask('krxDayTop');await f.ask('externalHoldings')}
 assert.deepEqual(f.asked.filter(x=>x==='krxDayTop').length,1);assert.equal(f.asked.filter(x=>x==='externalHoldings').length,3);
 f.storage.invest_session_token=null;await assert.rejects(f.ask('krxDayTop'),/로그인/);
 const d=accounts('2027-01-04T11:00');for(let i=0;i<3;i++)await d.ask('krxDayTop');assert.equal(d.asked.length,3);
});
test('로그아웃 코드는 기기에 남긴 휴장일 자료를 정리한다(지수 말고는 지움)',()=>{
 const src=fs.readFileSync('js/auth.js','utf8'),body=src.slice(src.indexOf('function logout('));let got=null;
 assert.match(body.slice(0,2500),/MYInvestMarketRestV1\?\.shared\?\.clear\(\{disk:true\}\)/);
});
test('국내 지수 선물: 휴장일에는 한 번만 받고, 밤 거래가 이어지는 새벽 값은 보관하지 않는다',async()=>{
 const src=fs.readFileSync('js/market.js','utf8'),from=src.indexOf('async function nhFetch('),code=src.slice(from,src.indexOf('\n}\n',from)+3);
 const run=async(at,seen)=>{const c={t:kst(at)},asked=[],shared=R.create({now:()=>c.t,store:null});
  const ctx=vm.createContext({AbortController,setTimeout,clearTimeout,LS:()=>'test-session',SafeDiagnostics:require('../js/diagnostics.js'),MYInvestMarketRestV1:{shared},
   post:async b=>{asked.push(b.action);return {ok:true,status:200,text:async()=>JSON.stringify({success:true,data:{k3:{p:400,prev:399,code:'A01000',observedAt:kst(seen)}}})}}});
  vm.runInContext(code,ctx);const ask=()=>vm.runInContext("nhFetch([{k:'k3',t:'fut',c:'A01'}])",ctx);
  const a=await ask();c.t+=7200000;const b=await ask();assert.equal(b.data.k3.p,a.data.k3.p);return asked.length};
 assert.equal(await run('2027-01-01T10:00','2026-12-30T15:45'),1);
 const ok=q=>R.answerDay('nhQuotes',{items:Object.keys(q).map(k=>({k}))},{success:true,data:q},kst('2027-01-01T10:00')).ok;assert.equal(ok({k3:{p:1,observedAt:null}}),true);assert.equal(ok({k4:{p:1,observedAt:null}}),false,'시각 없는 코스닥150은 화면이 쓰지 않는 답');
assert.equal(await run('2027-01-01T10:00','2026-12-31T05:59'),1,'밤 거래 마지막 값은 앞 거래일 것');
 assert.equal(await run('2026-12-31T03:00','2026-12-31T02:59'),2,'밤 거래 중');assert.equal(await run('2026-12-30T21:00','2026-12-30T20:59'),2,'거래일 저녁');assert.equal(await run('2027-01-04T11:00','2027-01-04T10:59'),2,'거래일');
});
// ---- 묻는 쪽 모듈 ----
test('첫 화면 저장본: 쉬는 시장에서 가진 것은 빼고 다른 시장·환율·선물만 묻는다',async()=>{
 const S=require('../js/market-snapshot-v1.js'),t=kst('2026-12-31T23:40'),asked=[];
 assert.equal(S.sessionOpen(kst('2026-12-31T10:00')),false,'한국 연말 휴장');assert.equal(S.sessionOpen(t),true,'미국은 정규장');
 const shared=R.create({now:()=>t,store:null});shared.url.put(KOSPI,body('2026-12-30T15:30'));globalThis.MYInvestMarketRestV1={...R,shared};
 try{
  const inst=S.create({post:async(a,b)=>{asked.push(...b.urls);return {success:true,items:[]}},transport:()=>({isRelay:()=>true,seedPublic:()=>true,readState:()=>({active:0,queued:0,backpressureMs:0})}),now:()=>t,token:()=>'a'.repeat(64)});
  await inst.pull();assert.ok(!asked.includes(KOSPI));for(const s of ['^KQ11','^GSPC','KRW=X','GC=F'])assert.ok(asked.includes(S.quoteUrl(s)),s);
 }finally{globalThis.MYInvestMarketRestV1=R}
});
test('보유 종목·주도주·출처 점검: 휴장일을 장중으로 보지 않는다',()=>{
 const H=require('../js/holding-quotes-v1.js');assert.equal(H.krOpen(kst('2027-01-01T11:00')),false);assert.equal(H.krOpen(kst('2026-12-30T11:00')),true);
});
test('출처 점검: 휴장일에 온 전날 마감 값을 늦은 값으로 세지 않는다',()=>{
 const M=require('../js/source-manager-v1.js'),kind=Object.keys(M.KINDS).find(k=>!['krClose','krDaily','usDaily','usStock'].includes(k)),who=M.KINDS[kind].providers[0];
 const score=at=>{const m=M.create({now:()=>kst(at),persist:false});m.record(kind,who,{ok:true,ms:300,observedAt:kst(at)-20*3600000});return m.score(kind,who)};
 assert.equal(score('2027-01-01T11:00'),100);assert.ok(score('2026-12-30T11:00')<100,'거래일 장중에는 늦은 값');
});
test('주도주: 휴장일에는 5분마다가 아니라 한 시간 간격으로만 다시 본다',async()=>{
 const P=require('../js/leader-pick-v1.js');globalThis.MYInvestLeaderRuleV1??=require('../js/leader-rule-v1.js');
 const count=async at=>{let t=kst(at),n=0;const s=P.create({post:async()=>{n++;return {success:true,day:'2026-12-30',fields:['code','name','venue','price','rate','value','hi','t','v20','h20p','mcap','prevClose','ma5','ma20','h19'],rows:[['900010','가상가','KOSPI',100,5,2e11,101,'1535',1e11,99,1e12,95,90,80,102]]}},now:()=>t});
  await s.kr({});const first=n;t+=6*60000;await s.kr({});return n-first};
 assert.equal(await count('2027-01-01T11:00'),0);assert.equal(await count('2026-12-30T11:00'),1);
});
