'use strict';
// 종목 분석: 새 상장 종목은 있는 일봉만큼 그리고, '목록에 없음'·'목록을 못 읽음'·'시세 연결 실패'를 섞지 않는다.
// 종목·시세는 모두 지어낸 값이다.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=n=>fs.readFileSync(path.join(__dirname,'../js',n),'utf8');
const src={workflow:read('invest-workflow.js'),stocks:read('page-stocks.js')},Peek=require('../js/stock-peek-v1.js');
const indicators=require('../js/public-technical-indicators-v1.js');
class Node{
 constructor(t){this.tagName=t.toUpperCase();this.children=[];this.attrs={};this.dataset={};this.style={};this.listeners={};this.textContent='';this.className='';this.classList={add(){},remove(){},toggle(){}};this.value=''}
 append(...c){for(const x of c){if(x instanceof Node)x.parent=this;this.children.push(x)}}
 prepend(...c){this.children.unshift(...c)}
 replaceChildren(...c){this.children=[];this.append(...c)}
 replaceWith(n){const k=this.parent.children.indexOf(this);if(k>=0){this.parent.children[k]=n;n.parent=this.parent}}
 setAttribute(k,v){this.attrs[k]=String(v)}getAttribute(k){return this.attrs[k]??null}removeAttribute(k){delete this.attrs[k]}
 addEventListener(k,f){this.listeners[k]=f}removeEventListener(){}remove(){}
 querySelector(){return null}querySelectorAll(){return []}
}
const walk=n=>[n,...n.children.flatMap(c=>c instanceof Node?walk(c):[])],texts=n=>walk(n).map(x=>x.textContent||'').join(' ');
const DAY=86400000,NOW=Date.parse('2026-12-28T10:00:00+09:00');
// n개 영업일(주말 제외) 뒤에서부터. 마지막은 12-24.
const days=n=>{const out=[];for(let t=Date.parse('2026-12-24T00:00:00Z');out.length<n;t-=DAY){const w=new Date(t).getUTCDay();if(w&&w<6)out.unshift(new Date(t).toISOString().slice(0,10))}return out};
const row=(d,i)=>[d,1000+i,1030+i,980+i,1010+i,1,5e8+i,'krx'];
function yahoo(symbol,n,{first=0,bad=false}={}){
 const list=days(n),t=list.map(d=>Date.parse(d+'T09:00:00+09:00')/1000);
 const q={open:list.map((_,i)=>1000+i),high:list.map((_,i)=>1030+i),low:list.map((_,i)=>980+i),close:list.map((_,i)=>1010+i),volume:list.map(()=>1000)};if(bad)q.close[1]=null;
 return JSON.stringify({chart:{result:[{timestamp:t,meta:{symbol,currency:/\.K/.test(symbol)?'KRW':'USD',exchangeName:/\.K/.test(symbol)?'KSC':'NMS',firstTradeDate:first?t[0]+(first===2?-90*86400:0):undefined},indicators:{quote:[q]}}]}});
}
function page({master=['111110','111120'],getTxt,daily={},today=null}={}){
 const clock=class extends Date{constructor(...a){super(...(a.length?a:[NOW]))}static now(){return NOW}},pages={},session=new Map(),asked=[];
 const storage={getItem:k=>session.get(k)||null,setItem:(k,v)=>session.set(k,String(v)),removeItem:k=>session.delete(k)};
 const document={getElementById:()=>null,createElement:t=>new Node(t),createElementNS:(n,t)=>new Node(t),createTextNode:t=>{const x=new Node('t');x.textContent=t;return x}};
 const root={location:{hash:''},setTimeout:()=>1,clearTimeout(){},addEventListener(){},removeEventListener(){},dispatchEvent(){},MYInvestPublicTechnicalIndicatorsV1:indicators.create(),MYInvestStockPeekV1:Peek,
  InstrumentNames:{lookup:()=>null,node:s=>{const x=new Node('span');x.textContent=s;return x},label:s=>s,ingest:()=>true,load:async()=>{},search:()=>[]},
  MYInvestDailySeriesV1:{shared:{get:async(c,o)=>{asked.push([c,o.days]);const v=daily[c];if(v instanceof Error)throw v;return v??null}}},
  MYInvestStockStoreV1:{shared:{intraday:async()=>today}},MYInvestQuoteHubV1:{toMs:v=>Date.parse(v+'+09:00'),read:()=>null}};
 const EXT_MASTER=master?{byCode:new Map(master.map(c=>[c,{code:c,market:'KOSPI',name:'가상'}]))}:null;
 for(const s of [src.workflow,src.stocks])new Function('window','document','sessionStorage','localStorage','Event','DashboardPages','getTxt','showQ','EXT_MASTER','EXT_MASTER_SOURCE_AT','EXT_MASTER_ERROR','loadExternalMaster','setTimeout','clearTimeout','Date',s)(
  root,document,storage,storage,class{constructor(t){this.type=t}},{register:(id,f)=>{pages[id]=f},legacy:()=>({mount(){},unmount(){},refresh(){}})},getTxt,()=>{},EXT_MASTER,Date.parse('2026-12-10T13:23:36Z'),master?'':'원천 확인 실패',async()=>{},()=>1,()=>{},clock);
 const ctx={snapshot:()=>({details:[]}),subscribe:()=>()=>{},publicConnected:()=>false,development:()=>true,chart:async()=>{},sectors:async()=>{}};
 return {root,asked,async open(sym){
  root.MYInvestStockSelection.open(sym,{name:sym,mode:'swing'});const c=new Node('main'),p=pages.stocks();p.mount(c,ctx);for(let i=0;i<80;i++)await Promise.resolve();
  return {c,text:texts(c),alert:walk(c).filter(n=>n.className==='sva-alert').map(n=>n.textContent).join('|'),panel:walk(c).find(n=>n.dataset?.module==='stock-partial-daily-v1'),full:walk(c).some(n=>n.dataset?.module==='stock-price-trace-v1'),
   candles:walk(c).filter(n=>/^일봉 캔들/.test(n.attrs['aria-label']||''))};
 }};
}
const fail=e=>async(u,o)=>{o.onReadError?.(e);return null};
test('상장 며칠 안 된 종목: 상장 며칠째, 있는 봉만큼 차트, 못 구하는 지표를 알려 준다',async()=>{
 const x=page({getTxt:async()=>yahoo('111110.KS',7,{first:1})}),r=await x.open('111110');
 assert.match(r.text,/분석 불가 · 일봉이 부족합니다/);assert.match(r.alert,/일봉이 7개뿐/);
 const t=texts(r.panel);assert.match(t,/있는 일봉만큼 보기 · 7봉/);assert.match(t,/상장 7거래일째로 확인됩니다 · Yahoo 첫 거래일 2026-12-16 · 마지막 일봉 2026-12-24까지/);
 assert.match(t,/계산한 지표: 5일선 1,014/);assert.match(t,/아직 계산할 수 없는 지표: RSI\(14\)\(8봉 더 필요\) · 20일선\(13봉 더 필요\)/);assert.match(t,/60일선\(53봉 더 필요\)/);assert.ok(!/아직[^\n]*5일선\(-/.test(t));
 assert.equal(r.candles.length,1);assert.match(t,/거래량 · 원천 Yahoo Finance \(111110\.KS\)/);
 assert.equal(r.full,false);assert.doesNotMatch(r.text,/종합 판단 ·|이 종목 투자전략/);
});
test('상장일을 확인할 수 없으면 며칠째라고 쓰지 않는다',async()=>{
 for(const o of [{},{first:2},{first:1,bad:true}]){const r=await page({getTxt:async()=>yahoo('111110.KS',7,o)}).open('111110');assert.match(texts(r.panel),/상장일은 확인하지 못했습니다/);assert.doesNotMatch(texts(r.panel),/거래일째/)}
 // 서버 일봉: 기준 종목(005930)도 같은 날부터만 있으면 '처음 나온 날'인지 알 수 없다.
 const same=days(3).map(row),r=await page({getTxt:fail({code:'RELAY_PUBLIC_FAILED',upstreamHttp:404}),daily:{'111110':same,'005930':same}}).open('111110');assert.match(texts(r.panel),/상장일은 확인하지 못했습니다/);
});
test('목록에 없는 새 종목: 목록에 없다고 알리고, 서버에 저장된 봉 하나도 그린다',async()=>{
 let calls=0;const x=page({getTxt:async()=>{calls++;return null},daily:{'0999Z0':days(1).map(row),'005930':days(60).map(row)}}),r=await x.open('0999Z0');
 assert.equal(calls,0,'목록에 없는 코드로 바깥 시세를 묻지 않음');
 assert.match(r.text,/분석 불가 · 종목 목록에 없는 종목입니다 · 저장된 일봉 1개만 표시/);assert.match(r.alert,/종목 목록\(2026-12-10 기준\)에 0999Z0이\(가\) 없습니다/);assert.doesNotMatch(r.text,/시세 연결 실패/);
 const t=texts(r.panel);assert.match(t,/상장 1거래일째로 확인됩니다 · KRX 일봉에 처음 나온 날 2026-12-24/);assert.match(t,/종가 1,010 KRW · 시가 1,000 · 고가 1,030 · 저가 980/);assert.match(t,/거래대금 · 원천 서버에 저장된 KRX 일봉/);assert.match(t,/5일선\(4봉 더 필요\)/);
 assert.equal(r.candles.length,1);assert.equal(walk(r.candles[0]).filter(n=>n.tagName==='RECT').length>=1,true);
 assert.deepEqual(x.asked,[['0999Z0',60],['005930',60]]);
});
test('오늘 5분 기록이 있으면 잠정 봉을 붙이되 봉 수·상장 며칠째·지표에는 넣지 않는다',async()=>{
 const r=await page({daily:{'0999Z0':days(1).map(row),'005930':days(60).map(row)},today:{ok:true,day:'2026-12-28',series:{'0999Z0':[['0905',1100,1,1,1],['0955',1120,1,1,1]]}}}).open('0999Z0');
 assert.match(texts(r.panel),/오늘 잠정\(5분 기록 09:55 기준\)/);assert.match(texts(r.panel),/있는 일봉만큼 보기 · 1봉/);assert.match(texts(r.panel),/상장 1거래일째/);assert.equal(r.candles.length,1);assert.match(r.candles[0].attrs['aria-label'],/오늘 잠정 포함/);
});
test('시세 연결 실패는 종목 문제나 봉 부족으로 말하지 않는다',async()=>{
 for(const [e,re] of [[{code:'READ_COOLDOWN'},/잠시 붐벼/],[{code:'RELAY_BUSY',http:503},/잠시 붐벼/],[{code:'RELAY_RATE_LIMIT',http:429},/잠시 붐벼/],[{code:'RELAY_UPSTREAM_NETWORK',http:502},/시세 조회처에서 일봉을 받지 못했습니다/],[{code:'RELAY_PUBLIC_FAILED',upstreamHttp:500},/시세 조회처에서 일봉을 받지 못했습니다/],[{code:'TIMEOUT'},/받지 못했습니다/],[{code:'NETWORK_OR_RESPONSE'},/받지 못했습니다/]]){
  const r=await page({getTxt:fail(e),daily:{'111110':days(216).map(row),'005930':days(216).map(row)}}).open('111110');
  assert.match(r.text,/분석 불가 · 시세 연결 실패/,e.code);assert.match(r.alert,re);assert.doesNotMatch(r.text,/21봉|목록에 없/);assert.equal(r.panel,undefined,'봉이 넉넉한 종목에 새 상장 안내를 붙이지 않음');
 }
 const login=await page({getTxt:fail({code:'AUTH_REQUIRED',http:401})}).open('111110');assert.match(login.text,/로그인 확인이 필요합니다/);
 const none=await page({getTxt:async()=>null}).open('111110');assert.match(none.text,/시세 연결 실패/);
});
test('조회처에 그 종목이 없음·목록을 못 읽음·다른 종목 응답을 따로 말한다',async()=>{
 const missing=await page({getTxt:fail({code:'RELAY_PUBLIC_FAILED',upstreamHttp:404})}).open('ZZZZZ');assert.match(missing.text,/분석 불가 · 시세 조회처에 이 종목의 일봉이 없습니다/);
 const list=await page({master:null,getTxt:async()=>null}).open('111110');assert.match(list.text,/분석 불가 · 국내 종목 목록을 확인하지 못했습니다/);assert.match(list.alert,/원천 확인 실패/);assert.doesNotMatch(list.text,/목록에 없는/);
 const wrong=await page({getTxt:async()=>yahoo('111120.KS',60)}).open('111110');assert.match(wrong.text,/받은 시세가 종목과 맞지 않습니다/);assert.equal(wrong.full,false);
});
test('저장된 일봉을 못 읽어도 안내는 그대로 나오고, 정상 종목은 예전처럼 분석한다',async()=>{
 const r=await page({daily:{'0999Z0':Error('x'),'005930':Error('x')}}).open('0999Z0');assert.match(r.text,/종목 목록에 없는 종목입니다/);assert.equal(r.panel,undefined);
 const x=page({getTxt:async()=>yahoo('111110.KS',60,{first:1})}),ok=await x.open('111110');assert.match(ok.text,/분석 완료 · 일봉 60개/);assert.equal(ok.full,true);assert.equal(ok.panel,undefined);assert.deepEqual(x.asked,[],'정상 종목은 서버 일봉을 더 묻지 않음');
});
test('원천이 막혀 서버 저장본으로 분석하면 그렇게 적고, 새로 받은 자료로 기억하지 않는다',async()=>{
 const keep=globalThis.isSavedCopy,kept=[];
 const open=async saved=>{globalThis.isSavedCopy=(u,t)=>saved&&/range=1y/.test(u)&&typeof t==='string';const x=page({getTxt:async()=>yahoo('TSTA',90)});
  kept.length=0;x.root.MYInvestPublicOhlcvReceiptsV1={begin:()=>({}),current:()=>true,readCompleteDaily:()=>null,remember:()=>false};
  x.root.MYInvestFinalPublicSeriesIdbV1={readStockTechnical:async()=>null,rememberStockTechnical:async d=>{kept.push(d.symbol)}};return x.open('TSTA')};
 try{
  const a=await open(true);assert.match(a.text,/지금 시세를 받지 못해 서버에 저장된 마지막 확정 일봉\(2026-12-24\)으로 계산/);assert.match(a.text,/Yahoo Finance \(TSTA\) · 서버 저장본/);assert.deepEqual(kept,[]);
  const b=await open(false);assert.match(b.text,/분석 완료/);assert.doesNotMatch(b.text,/서버 저장본|저장된 마지막/);assert.deepEqual(kept,['TSTA']);
 }finally{if(keep===undefined)delete globalThis.isSavedCopy;else globalThis.isSavedCopy=keep}
});
