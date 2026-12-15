'use strict';
// 화면 간 시세 공유: 공용 현재가(quote-hub), 공용 일봉(daily-series), 지수 값 고르기(market-quote-view), 목록·쪽 번호(account-list).
// 시험 자료는 모두 형식만 같은 가짜 값이다.
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const src=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const tick=()=>new Promise(setImmediate);

function hubContext(){
 const ctx={Q:{},SRC:{},QT:{},Date,Promise,Number,Object,Math,String,Array,Map,Set,JSON,console,CustomEvent:class{constructor(t,o){this.type=t;this.detail=o?.detail}},dispatchEvent(){}};
 ctx.window=ctx;ctx.globalThis=ctx;vm.createContext(ctx);
 vm.runInContext('var Q=globalThis.Q,SRC=globalThis.SRC,QT=globalThis.QT;',ctx);
 vm.runInContext(src('js/quote-hub-v1.js'),ctx);
 return ctx;
}

test('공용 현재가: 더 새로운 관측만 바꾸고 등락률은 전일 종가 기준 한 식으로 낸다',()=>{
 const c=hubContext(),h=c.MYInvestQuoteHubV1;
 assert.equal(h.offer('000001',{price:1000,prev:980,observedAt:'2026-12-14T10:00:00',source:'N'}),true);
 // 더 오래된 관측은 무시
 assert.equal(h.offer('000001',{price:900,rate:-5,observedAt:'2026-12-14T09:55:00',source:'S'}),false);
 assert.equal(c.Q['000001'].p,1000);
 // 등락률만 있는 새 값은 전일 종가를 거꾸로 구한다
 assert.equal(h.offer('000001',{price:1010,rate:1,observedAt:'2026-12-14T10:05:00',source:'S'}),true);
 const v=h.read('000001');
 assert.equal(v.price,1010);assert.ok(Math.abs(v.rate-1)<1e-9);assert.equal(v.source,'S');assert.match(v.label,/서버 5분 기록/);
 // 등락률이 없는 같은 날 새 값은 기존 전일 종가를 이어 쓴다
 h.offer('000001',{price:1020,observedAt:'2026-12-14T10:10:00',source:'S'});
 assert.ok(Math.abs(h.read('000001').prev-1000)<1e-6);
});

test('공용 현재가: 목록 행을 공용 값으로 맞추고, 시각 없는 행은 기존 값을 덮지 않는다',()=>{
 const c=hubContext(),h=c.MYInvestQuoteHubV1;
 h.offer('000002',{price:500,prev:490,observedAt:'2026-12-14T11:00:00',source:'H'});
 const rows=[{code:'000002',price:495,rate:1.02},{code:'000003',price:200,rate:2}];
 h.align(rows,'N');
 assert.equal(rows[0].price,500);assert.match(rows[0].quoteSource,/NH 현재가/);
 assert.equal(c.Q['000003'].p,200);assert.equal(c.SRC['000003'],'N');
 assert.equal(h.fresh('000002',30000),true);
});

test('공용 현재가: 새로 넣는 종목 수에 상한이 있다',()=>{
 const c=hubContext(),h=c.MYInvestQuoteHubV1;
 for(let i=0;i<1505;i++)h.offer(String(100000+i),{price:100,prev:99,source:'S'});
 assert.equal(Object.keys(c.Q).length,1500);
 assert.equal(c.Q['100000'],undefined);
});

test('공용 일봉: 같은 순간의 요청은 20종목씩 한 번에 묻고, 더 긴 기간을 받았으면 다시 묻지 않는다',async()=>{
 const {create,periods}=require('../js/daily-series-v1.js');
 const calls=[],bar=(d,c)=>['2026-'+d,c,c+1,c-1,c,1000];
 const mk=n=>Array.from({length:n},(_,i)=>bar(String(i).padStart(5,'0'),100+i));
 const post=async(action,body)=>{calls.push(body);const series={};for(const code of body.codes)series[code]=mk(body.days);return {success:true,series}};
 const s=create({post,wait:(fn)=>setImmediate(fn)});
 const codes=Array.from({length:25},(_,i)=>String(200000+i));
 const got=await Promise.all(codes.map(c=>s.get(c,{days:130})));
 assert.equal(calls.length,2);assert.equal(calls[0].codes.length,20);assert.equal(got[0].length,130);
 const short=await s.get(codes[0],{days:60});
 assert.equal(calls.length,2);assert.equal(short.length,60);
 await s.get(codes[0],{days:250});
 assert.equal(calls.length,3);
 const p=periods(mk(250));
 assert.equal(p.bars,250);assert.ok(Math.abs(p.chg5-((349/344-1)*100))<1e-9);assert.equal(p.avg5,347);
 assert.equal(p.hi52,350);assert.equal(p.lo52,99);
 assert.equal(periods(mk(30)).hi52,null);
});

test('공용 일봉: 실패는 보관하지 않아 다음에 다시 묻는다',async()=>{
 const {create}=require('../js/daily-series-v1.js');let n=0;
 const s=create({post:async()=>{n++;throw Object.assign(Error('NET'),{code:'NETWORK'})},wait:fn=>setImmediate(fn)});
 assert.equal(await s.get('300000'),null);assert.equal(await s.get('300000'),null);
 assert.equal(n,2);
});

function viewContext({quote,krx,saved}={}){
 const ctx={Date,Number,Object,Math,String,Array,JSON,console};ctx.window=ctx;ctx.globalThis=ctx;vm.createContext(ctx);
 ctx.HomeMarketPolicy={quote:()=>quote||{valid:false}};
 ctx.MyInvestKrxSavedClosePanel={latestDatedCloseForDisplay:()=>krx||null};
 ctx.MYInvestMarketSavedPanelV1={savedQuoteForDisplay:()=>saved||null};
 ctx.Q={};ctx.SRC={};ctx.QT={};
 vm.runInContext(src('js/market-quote-view-v1.js'),ctx);
 return ctx.MYInvestMarketQuoteViewV1;
}

test('지수 값 고르기: 새 시세가 있으면 그대로, 같은 거래일 KRX 공식 마감이 있으면 공식값과 같은 날 등락률',()=>{
 const now=Date.parse('2026-12-14T07:00:00Z');
 const live=viewContext({quote:{valid:true,price:5100,delta:1.2,stale:false,timely:true,observedAt:now-60000,receivedAt:now-10000}});
 const m=live.observe('^KS11',{now});assert.equal(m.kind,'live');assert.equal(m.price,5100);
 assert.equal(live.usable(m,now),true);
 const closeAt='2026-12-14T06:30:00Z';
 const v=viewContext({quote:{valid:true,price:5050,delta:null,stale:true,observedAt:Date.parse('2026-12-14T06:20:00Z'),receivedAt:now-3600000},
  krx:{price:5060,tradingDay:'2026-12-14',closeAt},
  saved:{price:5055,prev:5000,observedAt:'2026-12-14T06:25:00Z',tradingDay:'2026-12-14'}});
 const k=v.observe('^KS11',{now});
 assert.equal(k.kind,'krx-close');assert.equal(k.price,5060);
 assert.ok(Math.abs(k.delta-((5060/5000-1)*100))<1e-9);
 assert.match(v.sourceLine(k),/KRX 공식 마감/);
});

test('지수 값 고르기: 이전 거래일 공식 마감보다 더 새 값을 고른다',()=>{
 const now=Date.parse('2026-12-14T07:00:00Z');
 const v=viewContext({quote:{valid:true,price:5130,delta:1.3,stale:true,observedAt:Date.parse('2026-12-14T06:30:00Z'),receivedAt:now-3600000},
  krx:{price:5064,tradingDay:'2026-12-11',closeAt:'2026-12-11T06:30:00Z'}});
 const m=v.observe('^KS11',{now});assert.equal(m.price,5130);assert.equal(m.kind,'live');
});

test('목록·쪽 번호: 범위 맞추기와 쪽 번호 목록',()=>{
 const ctx={document:{head:{append(){}},createElement:()=>({style:{},append(){},setAttribute(){},addEventListener(){},classList:{add(){}}})}};ctx.window=ctx;ctx.globalThis=ctx;vm.createContext(ctx);
 vm.runInContext(src('js/account-list-v1.js'),ctx);
 const L=ctx.MYInvestAccountListV1;
 assert.deepEqual({...L.clampPage(9,45,20)},{page:3,pages:3});
 assert.deepEqual({...L.clampPage(-1,0,20)},{page:1,pages:1});
 const pages=[...L.pageList(5,20)];
 assert.ok(pages.includes(1)&&pages.includes(20)&&pages.includes(5)&&pages.includes('…'));
});

test('공용 현재가: 등락률을 모르는 공용 값으로 목록 행의 가격만 바꾸지 않는다',()=>{
 const c=hubContext(),h=c.MYInvestQuoteHubV1;
 h.offer('000004',{price:700,observedAt:'2026-12-14T11:00:00',source:'H'});
 const rows=[{code:'000004',price:690,rate:1.5}];h.align(rows,'N');
 assert.equal(rows[0].price,690);assert.equal(rows[0].rate,1.5);
 // 오래된 관측이 거절돼도 같은 날 전일 종가는 채운다
 h.offer('000004',{price:680,prev:670,observedAt:'2026-12-14T10:50:00',source:'N'});
 assert.equal(c.Q['000004'].p,700);assert.equal(c.Q['000004'].prev,670);
});

test('공용 현재가: 기존 수집기가 덮어쓴 값은 상한을 넘어도 지우지 않는다',()=>{
 const c=hubContext(),h=c.MYInvestQuoteHubV1;
 h.offer('400000',{price:100,prev:99,source:'S'});
 c.Q['400000']={p:101,prev:99};
 for(let i=1;i<=1500;i++)h.offer(String(400000+i),{price:100,prev:99,source:'S'});
 assert.equal(c.Q['400000'].p,101);
});
