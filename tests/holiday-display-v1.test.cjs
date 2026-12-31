'use strict';
// 휴장일 표시: 평일이라도 쉬는 날(한국 12-31, 미국 12-25)과 늦게 여는 날(2027-01-04)·일찍 닫는 날(미국 12-24)을 화면이 장중으로 적지 않는지 본다. 모두 지어낸 값.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
globalThis.MyInvestKrCompletedSessionCalendarV1??=require('../js/kr-completed-session-calendar-v1.js');
require('../js/krx-saved-close-panel.js');
globalThis.MYInvestMarketHolidays=require('../js/calendar-market-holidays.js');
globalThis.MYInvestUsTopV1=require('../js/us-top-v1.js');
const K=globalThis.MyInvestKrxSavedClosePanel,R=require('../js/leader-radar-v1.js'),L=require('../js/live-refresh-v1.js'),T=require('../js/top20-period-v1.js');
const kst=s=>Date.parse(s+'+09:00'),read=n=>fs.readFileSync(path.join(__dirname,'../js',n),'utf8');
test('일정표: 쉬는 날과 장 시간 밖을 가른다',()=>{
 assert.equal(K.dayStatus('2026-12-31'),'closed');assert.equal(K.dayStatus('2027-01-01'),'closed');assert.equal(K.dayStatus('2026-12-26'),'closed');
 assert.equal(K.dayStatus('2026-12-30'),'regular');assert.equal(K.dayStatus('2027-01-04'),'regular');assert.equal(K.dayStatus('2028-03-02'),null);
});
test('홈 시간대 띠: 휴장일은 하루 종일 휴장일이고, 평일 장 전·마감 뒤·주말·일정표 밖은 그대로다',()=>{
 for(const h of ['08:00','10:00','14:40','16:00']){const s=R.session(kst('2026-12-31T'+h+':00'));assert.equal(s.phase.label,'휴장일',h);assert.equal(s.holiday,true);assert.equal(s.index,-1)}
 assert.equal(R.session(kst('2026-12-30T07:30:00')).phase.key,'pre');assert.equal(R.session(kst('2026-12-30T16:00:00')).phase.key,'after');
 assert.equal(R.session(kst('2027-01-02T10:00:00')).phase.label,'휴장(주말)');assert.equal(R.session(kst('2027-01-04T10:30:00')).holiday,false);
 assert.equal(R.session(kst('2028-03-02T09:20:00')).phase.key,'watch');
});
test('홈 시간대 띠: 휴장일에는 어느 칸도 지금으로 칠하지 않고, 자정을 넘겨 주말이 되면 글을 바꾼다',()=>{
 const mk=t=>({tag:t,children:[],textContent:'',className:'',dataset:{},attrs:{},append(...c){this.children.push(...c)},replaceChildren(...c){this.children=c},setAttribute(k,v){this.attrs[k]=v},addEventListener(){}});
 const doc={createElement:mk,createTextNode:t=>({textContent:t,children:[]}),getElementById:()=>null,head:mk('head')},host=mk('div');host.ownerDocument=doc;
 const all=n=>[n,...(n.children||[]).flatMap(all)],say=()=>all(host).map(n=>n.textContent).join(' ');
 R.renderSession(host,kst('2027-01-01T10:00:00'));assert.match(say(),/지금 · 휴장일/);assert.ok(!all(host).some(n=>/ now$/.test(n.className||'')));assert.doesNotMatch(say(),/지금 · (장 초반|관찰|매매)/);
 R.renderSession(host,kst('2027-01-02T10:00:00'));assert.match(say(),/지금 · 휴장\(주말\)/);
});
test('자동 갱신: 한국 휴장일과 늦은 개장, 미국 휴장일과 조기 폐장을 따른다',()=>{
 assert.deepEqual(L.session('KR',kst('2026-12-31T10:00:00')),{state:'closed',day:'2026-12-31',holiday:true});
 assert.equal(L.session('KR',kst('2027-01-04T09:30:00')).state,'closed');assert.equal(L.session('KR',kst('2027-01-04T10:05:00')).state,'open');
 assert.equal(L.session('KR',kst('2026-12-30T09:05:00')).state,'open');assert.equal(L.session('KR',kst('2028-03-02T09:05:00')).state,'open');
 assert.equal(L.session('US',Date.parse('2026-12-25T16:00:00Z')).holiday,true);
 assert.equal(L.session('US',Date.parse('2026-12-24T17:30:00Z')).state,'open');assert.equal(L.session('US',Date.parse('2026-12-24T18:30:00Z')).state,'closing');
 assert.equal(L.session('US',Date.parse('2026-12-23T18:30:00Z')).state,'open');
 const base={page:'leaders',status:{market:'KR'},loggedIn:true,visible:true},off=L.decide({...base,now:kst('2026-12-31T10:00:00')});
 assert.equal(off.run,false);assert.match(L.label(off,0),/휴장일 · 자동 갱신 멈춤/);
 assert.match(L.label(L.decide({...base,now:kst('2026-12-30T18:00:00')}),0),/장 마감 · 자동 갱신 멈춤/);
 // 글로벌 화면은 두 시장이 모두 쉬는 날에만 휴장일이라 적는다.
 assert.equal(L.decide({...base,page:'market',status:{},now:kst('2026-12-31T10:00:00')}).holiday,false);
 assert.equal(L.decide({...base,page:'market',status:{},now:kst('2027-01-01T23:50:00')}).holiday,true);
});
test('테마 글의 장중 판정: 휴장일과 여는 시각 전에는 장중이 아니고, 기기 시간대와 상관없이 한국 시각으로 본다',()=>{
 const src=/^const openKR=.*$/m.exec(read('market.js'))[0];
 const at=s=>{const now=kst(s);class D extends Date{constructor(...a){super(...(a.length?a:[now]))}static now(){return now}}return vm.runInNewContext(src+'\nopenKR()',{Date:D,MyInvestKrxSavedClosePanel:K})};
 assert.equal(at('2026-12-31T10:00:00'),false);assert.equal(at('2026-12-30T10:00:00'),true);assert.equal(at('2026-12-30T16:00:00'),false);
 assert.equal(at('2027-01-04T09:30:00'),false);assert.equal(at('2027-01-04T10:30:00'),true);assert.equal(at('2026-12-26T10:00:00'),false);
});
test('TOP20 단타: 지난 거래일 기록은 하루치로 재고, 오늘 기록만 지난 시간만큼 환산한다',()=>{
 assert.equal(T.krElapsed('2026-12-30',kst('2026-12-31T09:05:00')),1,'휴장일');assert.equal(T.krElapsed('2026-12-30',kst('2027-01-04T08:00:00')),1,'장 전');
 assert.equal(T.krElapsed('2026-12-30',kst('2026-12-30T12:15:00')),.5);assert.equal(T.krElapsed('2026-12-30',kst('2026-12-30T20:00:00')),1);
 assert.equal(T.krElapsed('2027-01-04',kst('2027-01-04T10:00:00')),0);assert.equal(T.krElapsed('2027-01-04',kst('2027-01-04T12:45:00')),.5);
 // 하루 거래대금이 평소와 같은 종목이 휴장일 아침에 '평소의 몇 배'로 잡히지 않는다.
 const f=['code','name','price','rate','value','hi','v20','mcap'],d={day:'2026-12-30',fields:f,rows:[['000010','가상',1000,8,2e10,1000,2e10,5e11]]};
 assert.equal(T.dayRows(d,[],T.DEFAULTS,{elapsed:T.krElapsed(d.day,kst('2026-12-31T09:05:00'))}).length,0);
});
test('TOP20 단타 화면: 휴장일에는 지난 거래일 기록이라 적는다',async()=>{
 const had=Object.hasOwn(globalThis,'document'),old=globalThis.document;
 const mk=()=>({dataset:{},style:{},childNodes:[],append(...x){this.childNodes.push(...x)},prepend(...x){this.childNodes.unshift(...x)},replaceChildren(...x){this.childNodes=[...x]},remove(){},setAttribute(){},addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[]});
 const say=n=>String(n.textContent||'')+(n.childNodes||[]).map(say).join('|');
 try{
  globalThis.document={hidden:false,createElement:mk,querySelector:()=>null,getElementById:()=>null,head:mk()};
  for(const [t,want] of [['2026-12-31T10:00:00',/지난 거래일 5분 기록 2026-12-30/],['2026-12-30T10:00:00',/오늘 5분 기록 2026-12-30/]]){
   const p=T.create({},{now:()=>kst(t),storage:()=>({getItem:()=>JSON.stringify({period:'day'}),setItem(){}}),post:async()=>({day:'2026-12-30',fields:['code','name','price','rate','value','hi','v20','mcap'],rows:[['000010','가상',1000,8,2e11,1000,2e10,5e11]]})});
   const root=mk(),host=p.mount(root);for(let i=0;i<20;i++)await Promise.resolve();assert.match(say(host),want);p.unmount();
  }
 }finally{if(had)globalThis.document=old;else delete globalThis.document}
});
test('시장주도 TOP20: 휴장일에는 장중 순위를 묻지 않고, 1월 4일은 10시부터 묻는다',async()=>{
 const run=async s=>{
  const mk=tag=>({tagName:String(tag).toUpperCase(),children:[],textContent:'',className:'',hidden:false,dataset:{},attrs:{},style:{},value:'',append(...c){for(const x of c)this.children.push(typeof x==='string'?{textContent:x,children:[]}:x)},prepend(...c){this.children.unshift(...c)},replaceChildren(...c){this.children=[];this.append(...c)},remove(){},setAttribute(k,v){this.attrs[k]=String(v)},getAttribute(k){return this.attrs[k]??null},addEventListener(){},querySelectorAll(){return []},querySelector(){return null}});
  const doc={createElement:mk,createElementNS:(n,t)=>mk(t),getElementById:()=>null,head:mk('head'),body:mk('body')},now=kst(s);let factory=null,asked=0;
  class D extends Date{constructor(...a){super(...(a.length?a:[now]))}static now(){return now}}
  const node=(t,x,c)=>{const e=mk(t);if(x!=null)e.textContent=String(x);if(c)e.className=c;return e};
  const ctx={Date:D,document:doc,localStorage:{getItem:()=>JSON.stringify({mv:2,market:'KR',metric:'turnover',filter:'all',usFilter:'all',layout:'cards',basis:'krx'}),setItem(){}},location:{hash:'#/leaders'},addEventListener(){},removeEventListener(){},setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,clearInterval(){},
   DashboardPages:{node,button:t=>node('button',t),register:(n,f)=>{factory=f}},AppRouter:{routes:['leaders']},console,MyInvestKrxSavedClosePanel:K,
   MYInvestKrxStockDailyV1:{shared:{loadIntradayTop:async()=>{asked++;return {ok:false,message:'가상'}},loadTop:async()=>({ok:false,message:'가상'}),load:async()=>({ok:false,message:'가상'})}}};
  ctx.globalThis=ctx;vm.createContext(ctx);vm.runInContext(read('page-leaders-v1.js'),ctx);
  const page=factory();const c={subscribe:()=>()=>{},authenticated:()=>true,sectors:async()=>{}};page.mount(mk('div'),c);await page.refresh(c,true);await new Promise(r=>setTimeout(r,10));page.unmount();return asked;
 };
 assert.equal(await run('2026-12-31T10:00:00'),0);assert.ok(await run('2026-12-30T10:00:00')>0);
 assert.equal(await run('2027-01-04T09:30:00'),0);assert.ok(await run('2027-01-04T10:05:00')>0);
});
test('미국 레이더: 휴장일 밤에는 정규장이라 적지 않는다',()=>{
 class El{constructor(t){this.tagName=t;this.children=[];this.className='';this.style={};this.dataset={};this.textContent=''}append(...c){this.children.push(...c)}replaceChildren(...c){this.children=[...c]}addEventListener(){}setAttribute(){}}
 const doc={createElement:t=>new El(t),createTextNode:t=>{const x=new El('#');x.textContent=t;return x},head:new El('head')},walk=n=>[n,...n.children.flatMap(walk)],host=new El('div');host.ownerDocument=doc;
 const U=globalThis.MYInvestUsTopV1;
 R.renderUsRadar(host,{us:U,now:Date.parse('2027-01-01T15:00:00Z'),value:{ok:true,at:Date.parse('2027-01-01T14:58:00Z'),session:'open',stale:false,src:'Y',rows:U.rows({rows:[{s:'AAA',n:'Alpha',p:100,c:2,v:3e7,av:1e7,t:'EQ',at:Date.parse('2026-12-31T21:00:00Z')}]})}});
 const s=walk(host).map(e=>e.textContent).join(' ');assert.match(s,/휴장일/);assert.doesNotMatch(s,/(^|[^난] )정규장 ·/);
});
