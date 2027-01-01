'use strict';
// 휴장일에는 서버에 저장된 직전 거래일 마감본을 먼저 쓰고, 받은 시각 대신 마감 날짜를 적는다. 지어낸 값만 쓴다.
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const kst=s=>Date.parse(s+(s.length===16?':00':'')+'+09:00');
const yahoo=(s,q='?interval=1d&range=1d')=>'https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(s)+q;
const KR=['^KS11','^KQ11'],US=['^GSPC','^IXIC'],NKR=c=>'https://polling.finance.naver.com/api/realtime/domestic/index/'+c;
const body=(s,when,price=100,prev=99)=>JSON.stringify({chart:{result:[{meta:{symbol:s,regularMarketTime:kst(when)/1000,regularMarketPrice:price,chartPreviousClose:prev}}]}});
const disk=()=>{const m=new Map();return {m,all:async()=>[...m.values()],put:async e=>{m.set(e.key,structuredClone(e))},drop:async k=>k.forEach(x=>m.delete(x)),clear:async()=>m.clear(),
 prune:async ok=>{for(const k of [...m.keys()])if(!ok(k))m.delete(k)}}};
const SCRIPTS=['calendar-market-holidays','kr-completed-session-calendar-v1','krx-saved-close-panel','data-freshness-policy-v1','home-market-policy','us-top-v1','market-rest-v1','market-snapshot-v1','transport','market-quote-view-v1','live-refresh-v1','market'];
// 한 번 연 화면. server: 서버 저장본(심볼 → [원천 시각, 저장 시각, 값]). store를 이어 주면 같은 기기에서 다시 연 것이다.
function screen(at,{server={},store=disk(),naverAt='2026-12-30T15:30',naverOpen=false,snapshot}={}){
 const c={t:kst(at),token:'a'.repeat(64)},asked=[],snaps=[],endpoint='https://synthetic-closed-relay.workers.dev/api';
 class Clock extends Date{constructor(...a){super(...(a.length?a:[c.t]))}static now(){return c.t}}
 const naver=s=>({itemCode:s,reutersCode:s,closePrice:'200',compareToPreviousClosePrice:'2',compareToPreviousPrice:{code:'2'},localTradedAt:naverAt+':00+09:00',marketStatus:naverOpen?'OPEN':'CLOSE'});
 const answer=u=>{
  if(u.startsWith('https://polling.finance.naver.com/'))return JSON.stringify({datas:[naver(u.split('/').pop())]});
  if(u.startsWith('https://stock.naver.com/api/polling/worldstock/index'))return JSON.stringify({datas:u.split('=')[1].split(',').map(naver)});
  const m=/\/chart\/([^?]+)\?/.exec(u);return m?body(decodeURIComponent(m[1]),at,1300,1290):'{}'};
 const location=new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/');location.hash='#/home';
 const ctx=vm.createContext({console,URL,Response,AbortController,Event,CustomEvent,Intl,Date:Clock,performance:{now:()=>c.t},location,setTimeout:(f,ms,...a)=>{const h=setTimeout(f,ms,...a);if(ms===500||ms>5000)h.unref();return h},clearTimeout,setInterval:()=>0,clearInterval(){},
  document:{hidden:false,addEventListener(){},querySelector:()=>null,createElement:()=>({style:{},dataset:{},append(){},setAttribute(){}})},__MYINVEST_TEST_NO_AUTOSTART:true,
  AppRouter:{validHash:()=>true},DevelopmentSession:{getStatus:()=>({state:'VERIFIED'})},MYINVEST_PERSISTENT_RELAY:{endpoint},
  MYINVEST_TRANSPORT_CONFIG:{mode:'relay',endpoint,devSession:true,publicMarket:true,persistentRelay:true},
  LS:k=>k==='invest_session_token'?c.token:null,DEF:{KR:[],US:[]},FUT:{},$:()=>({innerHTML:'',textContent:''}),MYP:()=>'',dispatchEvent(){},addEventListener(){},
  fetch:async(u,o)=>{const q=JSON.parse(o.body);asked.push(q.url);return new Response(JSON.stringify({success:true,text:answer(q.url)}),{status:200,headers:{'Content-Type':'application/json'}})}});
 ctx.window=ctx;
 for(const f of SCRIPTS)vm.runInContext(fs.readFileSync('js/'+f+'.js','utf8'),ctx,{filename:f+'.js'});
 const rest=ctx.MYInvestMarketRestV1.shared=ctx.MYInvestMarketRestV1.create({now:()=>c.t,store});
 const post=snapshot||(async(name,{urls})=>{snaps.push(...urls);return {success:true,items:Object.entries(server).filter(([s])=>urls.includes(yahoo(s))).map(([s,[seen,saved,price]])=>({url:yahoo(s),text:body(s,seen,price,price-1),at:kst(saved)}))}});
 ctx.MYInvestMarketSnapshotV1.shared=ctx.MYInvestMarketSnapshotV1.create({post,now:()=>c.t,token:()=>c.token});
 const get=e=>vm.runInContext(e,ctx),seen=[];
 return {c,ctx,asked,snaps,store,rest,seen,get,fill:(ids=[...KR,...US])=>ctx.refreshPublicQuoteLanes(ids,k=>seen.push(k),{includeFlow:false}),
  q:id=>get('Q['+JSON.stringify(id)+']'),src:id=>get('SRC['+JSON.stringify(id)+']'),at:id=>get('QT['+JSON.stringify(id)+']'),
  line:id=>{const V=ctx.MYInvestMarketQuoteViewV1;return V.sourceLine(V.observe(id,{now:c.t,quotes:get('Q'),sources:get('SRC'),received:get('QT')}))},
  logout:()=>{c.token=null;return rest.clear({disk:true})}};
}
const KRX={'^KS11':['2026-12-30T15:30','2026-12-30T20:05',500],'^KQ11':['2026-12-30T15:30','2026-12-30T20:05',70]};
const NYC={'^GSPC':['2027-01-01T06:00','2027-01-01T10:05',600],'^IXIC':['2027-01-01T06:00','2027-01-01T10:05',700]};
const ALL={...KRX,...NYC},index=u=>/domestic\/index|worldstock\/index|%5E/.test(u);

test('휴장일 첫 방문: 서버 마감본으로 채우고 지수는 바깥에 묻지 않으며, 마감 날짜를 적는다',async()=>{
 const s=screen('2027-01-01T17:30',{server:ALL});await s.fill([...KR,...US,'KRW=X']);
 assert.deepEqual(s.asked.filter(index),[]);assert.ok(s.asked.some(u=>/KRW|marketindex/.test(u)),'환율은 오늘도 묻는다');
 assert.equal(s.q('^KS11').p,500);assert.equal(s.q('^GSPC').p,600);assert.deepEqual(s.seen.filter(k=>KR.includes(k)).sort(),[...KR].sort());
 assert.equal(s.at('^KS11'),kst('2026-12-30T20:05'),'서버가 저장한 시각을 그대로 둔다');
 assert.equal(s.line('^KS11'),'Yahoo · 12-30 마감');assert.equal(s.line('^GSPC'),'Yahoo · 12-31 마감');
});
test('로그아웃 뒤 다시 로그인·로그인 시간 만료 뒤 새로 열기: 서버에도 바깥에도 지수를 다시 묻지 않는다',async()=>{
 const s=screen('2027-01-01T17:30',{server:ALL});await s.fill();await s.logout();
 const out=screen('2027-01-01T18:00',{store:s.store});out.c.token=null;await out.fill(['^KS11']);assert.notEqual(out.q('^KS11')?.p,500,'로그인 전에는 남긴 자료를 쓰지 않음');
 assert.deepEqual(s.asked,[]);
 s.c.token='b'.repeat(64);s.c.t+=3600000;s.snaps.length=0;s.get('for(const k in Q)delete Q[k]');await s.fill();
 assert.deepEqual(s.asked,[]);assert.deepEqual(s.snaps,[]);assert.equal(s.q('^KS11').p,500);assert.equal(s.line('^KS11'),'Yahoo · 12-30 마감');
 const again=screen('2027-01-02T20:00',{store:s.store});await again.fill();
 assert.deepEqual(again.asked,[]);assert.deepEqual(again.snaps,[]);assert.equal(again.q('^KQ11').p,70);assert.equal(again.line('^KQ11'),'Yahoo · 12-30 마감');
});
test('서버 마감본이 없으면 바깥에 한 번만 묻고, 다음부터는 그 답을 쓴다',async()=>{
 const s=screen('2027-01-01T17:30');await s.fill(KR);
 assert.deepEqual(s.asked.sort(),[NKR('KOSDAQ'),NKR('KOSPI')]);assert.equal(s.line('^KS11'),'네이버 · 12-30 마감');
 s.snaps.length=0;s.c.t+=7200000;await s.fill(KR);assert.equal(s.asked.length,2);assert.deepEqual(s.snaps,[],'서버에도 거듭 묻지 않음');
 assert.equal(s.at('^KS11'),kst('2027-01-01T17:30'),'처음 받은 시각');
});
test('서버 저장본이 직전 거래일 것이 아니거나 장중 값이면 쓰지 않고 한 번 묻는다',async()=>{
 for(const row of [['2026-12-29T15:30','2026-12-29T20:05',50],['2026-12-30T14:00','2026-12-30T14:01',50],['2026-12-30T14:00','2026-12-30T20:05',50]]){
  const s=screen('2027-01-01T17:30',{server:{'^KS11':row}});await s.fill(['^KS11']);
  assert.deepEqual(s.asked,[NKR('KOSPI')],row.join(' '));assert.equal(s.q('^KS11').p,200);
 }
});
test('서버 저장본이 실패하거나 늦으면 기다림을 끝내고 평소 길로 묻는다',async()=>{
 const bad=screen('2027-01-01T17:30',{snapshot:async()=>{throw Error('SNAP_DOWN')}});await bad.fill(['^KS11']);assert.deepEqual(bad.asked,[NKR('KOSPI')]);
 const late=screen('2027-01-01T17:30',{snapshot:()=>new Promise(()=>{})}),t=performance.now();await late.fill(['^KS11']);
 const took=performance.now()-t;assert.ok(took>=2900&&took<4500,String(took));assert.deepEqual(late.asked,[NKR('KOSPI')]);
});
test('한국만 쉬는 날: 국내 지수만 마감본을 쓰고 미국 지수는 평소처럼 묻는다',async()=>{
 const s=screen('2026-12-31T23:40',{server:{...KRX,'^GSPC':['2026-12-31T23:39','2026-12-31T23:39',600]},naverAt:'2026-12-31T23:39',naverOpen:true});await s.fill();
 assert.ok(!s.asked.some(u=>/domestic\/index|%5EKS11|%5EKQ11/.test(u)));assert.ok(s.asked.some(u=>/worldstock\/index/.test(u)));
 assert.equal(s.line('^KS11'),'Yahoo · 12-30 마감');assert.doesNotMatch(s.line('^GSPC'),/마감/);
});
test('미국만 쉬는 날: 미국 지수만 마감본을 쓰고 국내 지수는 평소처럼 묻는다',async()=>{
 // 2027-01-18은 미국 휴장(마틴 루서 킹의 날), 한국은 거래일. 미국 직전 거래일은 01-15.
 const s=screen('2027-01-18T15:00',{server:{...KRX,'^GSPC':['2027-01-16T06:00','2027-01-16T10:05',610],'^IXIC':['2027-01-16T06:00','2027-01-16T10:05',710]},naverAt:'2027-01-18T14:59',naverOpen:true});await s.fill();
 assert.deepEqual(s.asked.sort(),[NKR('KOSDAQ'),NKR('KOSPI')]);assert.equal(s.line('^GSPC'),'Yahoo · 01-15 마감');
 assert.doesNotMatch(s.line('^KS11'),/마감/);assert.equal(s.q('^KS11').observedAt,undefined,'거래일의 값 모양은 그대로');
});
test('다음 거래일이 되면 남은 마감본을 쓰지 않고 평소처럼 묻는다(1월 4일 10시 개장 전후)',async()=>{
 const s=screen('2027-01-01T17:30',{server:ALL});await s.fill();
 for(const at of ['2027-01-04T00:01','2027-01-04T09:30','2027-01-04T10:00']){
  const n=screen(at,{store:s.store,server:KRX,naverAt:at});await n.fill(KR);
  assert.deepEqual(n.asked.sort(),[NKR('KOSDAQ'),NKR('KOSPI')],at);assert.deepEqual(n.snaps,[],'거래일에는 저장본을 기다리지 않음');assert.doesNotMatch(n.line('^KS11'),/마감/);
 }
});
test('로그아웃하면 정해진 지수 주소만 남고, 종목·순위·수급 자료는 기억과 기기에서 지워진다',async()=>{
 const s=screen('2027-01-01T17:30'),r=s.rest,t=body('^KS11','2026-12-30T15:30'),keep=[yahoo('^KS11'),yahoo('^KS11','?interval=1d&range=3mo'),NKR('KOSPI')];await r.ready;
 const drop=[yahoo('900010.KS'),yahoo('900010.KS','?interval=1d&range=3mo'),'https://polling.finance.naver.com/api/realtime/domestic/stock/900010','https://m.stock.naver.com/api/index/KOSPI/integration'];
 for(const u of [...keep,...drop])r.url.put(u,t);r.action.put('krxDayTop',{},{success:true,day:'2026-12-30',rows:[['900010']]});
 assert.ok([...s.store.m.keys()].some(k=>k.startsWith('act')||!k.startsWith('url|')),'로그아웃 전에는 순위도 남아 있음');
 await s.logout();assert.deepEqual([...s.store.m.keys()].sort(),keep.map(u=>'url|'+u).sort());for(const u of drop)assert.equal(r.url.take(u),null,u);
 assert.equal(JSON.stringify([...s.store.m.keys()]).includes('900010'),false);
 const ok=s.ctx.MYInvestMarketRestV1.indexUrl;for(const u of keep)assert.equal(ok(u),true,u);
 for(const u of [...drop,yahoo('^KS11')+'&x=900010',yahoo('^KS11')+'#900010',yahoo('^KS11','?interval=1d&range=1d&range=900010'),NKR('KOSPI')+'?q=900010',NKR('900010'),'https://stock.naver.com/api/polling/worldstock/index?reutersCodes=.INX,AAPL.O','https://u:p@query1.finance.yahoo.com/v8/finance/chart/%5EKS11?interval=1d&range=1d','x'])assert.equal(ok(u),false,u);
});
test('기기 저장소: 남길 것만 두고, 목록을 읽지 못하면 모두 지운다',async()=>{
 const run=async broken=>{
  const m=new Map([['url|'+yahoo('^KS11'),1],['url|'+yahoo('900010.KS'),1]]),later=f=>queueMicrotask(f);
  const st={getAll(){const r={result:[]};later(()=>r.onsuccess());return r},getAllKeys(){const r={result:[...m.keys()]};later(()=>broken?r.onerror({preventDefault(){}}):r.onsuccess());return r},delete:k=>m.delete(k),clear:()=>m.clear(),put(){}};
  const idb={open(){const r={result:{objectStoreNames:{contains:()=>true},transaction:()=>{const tx={objectStore:()=>st};setTimeout(()=>tx.oncomplete?.(),5);return tx},close(){}}};later(()=>r.onsuccess());return r}};
  const s=screen('2027-01-01T17:30');s.ctx.indexedDB=idb;const r=s.ctx.MYInvestMarketRestV1.create({now:()=>s.c.t});await r.ready;await r.clear({disk:true});return [...m.keys()]};
 assert.deepEqual(await run(false),['url|'+yahoo('^KS11')]);assert.deepEqual(await run(true),[]);
});
test('마감 판정: 쉬는 시장의 직전 거래일 정규장이 끝난 뒤 값만, 모르는 시각·장중·옛날·환율은 아니다',()=>{
 const {closeOf}=screen('2027-01-01T17:30').ctx.MYInvestMarketRestV1,now=kst('2027-01-01T17:30'),f=(id,s,at=now)=>closeOf(id,s===null?null:kst(s),at);
 assert.equal(f('^KS11','2026-12-30T15:30'),'2026-12-30');assert.equal(f('^KS11','2026-12-30T15:29'),null);assert.equal(f('^KS11','2026-12-29T15:30'),null);assert.equal(f('^KS11',null),null);
 assert.equal(f('k3','2026-12-30T15:45'),'2026-12-30');assert.equal(f('k3','2026-12-30T15:30'),null);assert.equal(f('k3','2026-12-31T05:59'),null,'밤 거래 값은 마감이 아님');
 assert.equal(f('^GSPC','2027-01-01T06:00'),'2026-12-31');assert.equal(f('^GSPC','2027-01-01T05:59'),null);
 assert.equal(f('^GSPC','2026-12-25T03:00',kst('2026-12-25T20:00')),'2026-12-24','조기 폐장일은 13시에 끝남');
 assert.equal(f('^VIX','2027-01-01T06:15'),null,'평일 휴장일의 변동성 지수는 계속 묻는다');assert.equal(f('^VIX','2027-01-01T06:15',kst('2027-01-02T20:00')),'2026-12-31');
 for(const id of ['KRW=X','ES=F','DX-Y.NYB','900010.KS'])assert.equal(f(id,'2026-12-30T16:00'),null,id);
 assert.equal(f('^KS11','2026-12-30T15:30',kst('2027-01-04T09:00')),null,'거래일이 되면 마감이라 하지 않음');
});
test('마감 날짜를 확인할 수 없으면 날짜를 지어내지 않고, 전날 받은 값에는 받은 날짜를 적는다',()=>{
 const s=screen('2027-01-02T10:00');s.get('Q["^KS11"]={p:10,prev:9};SRC["^KS11"]="N";QT["^KS11"]='+kst('2027-01-01T17:30'));
 assert.doesNotMatch(s.line('^KS11'),/마감/);assert.match(s.line('^KS11'),/수신 01-01 17:30/);
});
test('마감 값은 오래됐다거나 받기에 실패했다고 적지 않고, 판정에도 쓴다',()=>{
 const s=screen('2027-01-03T20:00'),V=s.ctx.MYInvestMarketQuoteViewV1;
 s.get('Q["^KS11"]={p:10,prev:9,observedAt:'+kst('2026-12-30T15:30')+',refreshFailed:true};SRC["^KS11"]="N";QT["^KS11"]='+kst('2026-12-30T20:05'));
 const m=V.observe('^KS11',{now:s.c.t,quotes:s.get('Q'),sources:s.get('SRC'),received:s.get('QT')});
 assert.equal(m.closeDay,'2026-12-30');assert.equal(m.stale,false);assert.equal(m.timely,false,'실시간으로 적지 않음');assert.equal(V.sourceLine(m),'네이버 · 12-30 마감');assert.equal(V.usable(m,s.c.t),true);
});
test('머리말: 쉬는 날에는 화면에 들어온 시각 대신 직전 거래일을 적고, 거래일은 그대로다',()=>{
 const s=screen('2027-01-01T17:33'),L=s.ctx.MYInvestLiveRefreshV1,base={page:'home',loggedIn:true,visible:true,now:s.c.t,lastAt:s.c.t};
 const text=L.label(L.decide(base),s.c.t);assert.match(text,/^휴장일 · 자동 갱신 멈춤 · 직전 거래일 국내 12-30 · 미국 12-31$/);assert.doesNotMatch(text,/17:33/);
 const day=L.label(L.decide({...base,now:kst('2026-12-30T18:00')}),s.c.t);assert.match(day,/^마지막 갱신 17:33:00/);
});
// ---- 홈·글로벌 시장 화면 ----
const between=(f,a,b)=>{const s=fs.readFileSync('js/'+f,'utf8'),i=s.indexOf(a),j=s.indexOf(b,i);assert.ok(i>=0&&j>i,a);return s.slice(i,j)};
const held=(s,id,o)=>s.get('Q['+JSON.stringify(id)+']='+JSON.stringify(o.q)+';SRC['+JSON.stringify(id)+']="N";QT['+JSON.stringify(id)+']='+o.at);
test('홈 카드와 보조 지표: 12-30 마감으로 적고, 날짜를 모르는 값은 받은 시각 그대로 둔다',()=>{
 const s=screen('2027-01-01T17:33'),V=s.ctx.MYInvestMarketQuoteViewV1;held(s,'^KS11',{q:{p:500,prev:505,observedAt:kst('2026-12-30T15:30')},at:s.c.t});held(s,'^KQ11',{q:{p:70,prev:69},at:s.c.t});
 Object.assign(s.ctx,{setText:(n,t)=>{n.textContent=t},setAttr:(n,k,v)=>{n[k]=v},num:String,unit:()=>'',pct:v=>v.toFixed(2)+'%',dir:()=>'x',time:t=>'T'+t});
 vm.runInContext('(()=>{const root=window;'+between('page-home.js',' function renderCard(',' function createSupport(')+between('page-home.js',' function renderSupport(','\n }\n')+'\n }\nglobalThis.home={renderCard,renderSupport}})()',s.ctx);
 const look=id=>{const m=V.observe(id,{now:s.c.t,quotes:s.get('Q'),sources:s.get('SRC'),received:s.get('QT')}),card={value:{},change:{},source:{}},sup={value:{}};s.ctx.home.renderCard(card,{id,observation:m,expired:false});s.ctx.home.renderSupport(sup,{id,observation:m,expired:false});return {card,sup}};
 const a=look('^KS11');assert.equal(a.card.source.textContent,'네이버 · 12-30 마감');assert.match(a.card.source.title,/2026-12-30 마감/);assert.doesNotMatch(a.card.source.title,/수신/);assert.match(a.sup.value.textContent,/12-30 마감$/);
 const b=look('^KQ11');assert.equal(b.card.source.textContent,'네이버 · 수신 17:33');assert.doesNotMatch(b.sup.value.textContent,/마감/);
});
test('글로벌 시장 카드·확대 차트: 마감 날짜를 적고 이전 자료라 하지 않으며, 남겨 둔 차트는 처음 받은 시각을 쓴다',async()=>{
 const s=screen('2027-01-01T17:33'),seen=kst('2026-12-30T15:30');held(s,'^KS11',{q:{p:500,prev:505,observedAt:seen},at:kst('2026-12-30T20:05')});held(s,'^KQ11',{q:{p:70,prev:69},at:kst('2026-12-30T20:05')});
 vm.runInContext('(()=>{const root=window,timeLabel=(t,none)=>t?String(t):none;'+between('page-market.js','function quote(id){','function create(){')+';globalThis.market={quote,cardQuote,closeOfChart}})()',s.ctx);
 const q=s.ctx.market.cardQuote('^KS11',s.c.t);assert.equal(q.closeDay,'2026-12-30');assert.equal(q.stale,false);assert.equal(q.line,'네이버 · 12-30 마감');
 const r=s.ctx.market.quote('^KS11');assert.equal(r.stale,false);assert.equal(r.closeDay,'2026-12-30');assert.equal(s.ctx.market.quote('^KQ11').stale,true,'날짜를 모르는 오래된 값은 그대로 이전 자료');
 const expr=between('page-market.js',"quoteSummary.textContent=value?",'}\n').slice('quoteSummary.textContent='.length),sum=vm.runInNewContext('value=>'+expr,{id:'^KS11',format:String,unitFor:()=>'지수 포인트'})(q);
 assert.match(sum,/출처 네이버 · 12-30 마감$/);assert.doesNotMatch(sum,/이전 자료|수신/);
 const bar=kst('2026-12-30T09:00')/1000,meta={regularMarketTime:seen/1000},C=s.ctx.market.closeOfChart;
 assert.equal(C('^KS11','일',meta,bar),'2026-12-30');assert.equal(C('^KS11','일',meta,bar-86400),null,'마지막 봉이 전날이면 마감이라 하지 않음');assert.equal(C('^KS11','주',meta,bar-86400*2),'2026-12-30');
 assert.equal(C('^KS11','일',{},bar),null);assert.equal(C('KRW=X','일',meta,bar),null);
 const foot=between('page-market.js','info.textContent=\'봉: \'',';\n').slice('info.textContent='.length),f=chartClose=>vm.runInNewContext(foot,{chartClose,receivedAt:'X시각',selected:'일',visibleCount:1,chartBars:[{t:bar,v:1}],bars:[{t:bar,v:1}]});
 assert.match(f('2026-12-30'),/ · 12-30 마감 · 마지막 봉/);assert.doesNotMatch(f('2026-12-30'),/수신/);assert.match(f(null),/수신 X시각/);
 const line=between('page-market.js','let heldAt=null;','\n    if(!raw)'),read=at=>vm.runInNewContext('(async()=>{'+line+';return at})()',{shared:null,url:'u',Date,Number,getTxt:async(u,o)=>{if(at)o.onReceipt(at);return 'x'}});
 assert.equal(await read(seen),seen);assert.ok(Math.abs(await read(null)-Date.now())<5000);
});
test('국내 지수 선물: 남겨 둔 답에는 처음 받은 시각을 적고 다시 묻지 않는다',async()=>{
 const s=screen('2027-01-01T17:30');let asked=0;
 Object.assign(s.ctx,{SafeDiagnostics:require('../js/diagnostics.js'),hms:()=>'',post:async()=>{asked++;return {ok:true,status:200,text:async()=>JSON.stringify({success:true,data:{k3:{p:400,prev:399,code:'A0163000',observedAt:kst('2026-12-30T15:45')}}})}}});
 s.ctx.NHF={k3:'A01'};await s.ctx.fillNH(['k3']);assert.equal(s.at('k3'),s.c.t);assert.equal(s.line('k3'),'NH · 12-30 마감');
 s.c.t+=3600000;await s.ctx.fillNH(['k3']);assert.equal(asked,1);assert.equal(s.at('k3'),kst('2027-01-01T17:30'));
});
test('시장 새로 고침: 채워진 마감 값은 다시 점검하지 않고 환율만 조회 대상으로 넘긴다',async()=>{
 const s=screen('2027-01-01T17:30',{server:ALL}),wanted=[];Object.assign(s.ctx,{sess:()=>'KR',hms:()=>'',renderCards(){},updateTickGauge(){},generateScenario(){}});
 await s.fill();const real=s.ctx.refreshPublicQuoteLanes;s.ctx.refreshPublicQuoteLanes=(ids,...a)=>{wanted.push(...ids);return real(ids,...a)};
 s.ctx.NHF={};const r=await s.ctx.refreshMarket([...KR,...US,'KRW=X']);
 assert.ok(wanted.includes('KRW=X'));for(const id of [...KR,...US])assert.ok(!wanted.includes(id),id);assert.deepEqual(s.asked.filter(index),[]);
 const only=await s.ctx.refreshMarket(KR,{homeOnly:true});assert.equal(only.dataState,'ready');assert.ok(only.expiresAt>s.c.t,'화면을 오갈 때마다 다시 점검하지 않음');
});
