'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const P=require('../js/stock-peek-v1.js');
const rows=n=>Array.from({length:n},(_,i)=>['2026-10-'+String(i+1).padStart(2,'0'),0,100+i+1,100+i-1,100+i,1]);
test('저장 일봉 요약: 등락·5·20일 수익률·20일 고저·20일선 위치',()=>{
 const s=P.summarize(rows(25));
 assert.equal(s.last.c,124);assert.equal(s.bars.length,25);
 assert.ok(Math.abs(s.rate-(124/123-1)*100)<1e-9);assert.ok(Math.abs(s.r5-(124/119-1)*100)<1e-9);
 assert.equal(s.hi20,125);assert.equal(s.lo20,104);assert.equal(s.aboveMa,true);
});
test('잘못된 행은 버리고, 날짜순으로 정렬하며, 없으면 null',()=>{
 assert.equal(P.summarize(null),null);assert.equal(P.summarize([['x'],[1,2,3,4,5]]),null);
 const s=P.summarize([['2026-10-02',0,null,null,110],['2026-10-01',0,null,null,100],['2026-10-03',0,0,0,-1]]);
 assert.deepEqual(s.closes,[100,110]);assert.equal(s.r20,null);assert.equal(s.aboveMa,null);
});
test('차트 경로: 점 2개 미만이면 null, 20일 평균선은 20번째부터',()=>{
 assert.equal(P.chartPath([1]),null);
 const c=P.chartPath(rows(30).map(r=>r[4]));assert.match(c.close,/^M/);assert.equal((c.ma.match(/M/g)||[]).length,1);assert.equal(c.lo,100);
});
test('캔들 도형: 상승·하락 색 구분, 시가 없는 날은 종가 가로선, 거래대금 막대 높이 비례',()=>{
 const bars=[{o:100,h:110,l:95,c:108,v:10},{o:108,h:109,l:90,c:92,v:20},{o:null,h:null,l:null,c:95,v:null}];
 const k=P.candleShapes(bars);assert.equal(k.candles.length,3);
 assert.equal(k.candles[0].up,true);assert.equal(k.candles[1].up,false);assert.equal(k.candles[2].up,null);assert.equal(k.candles[2].wick,null);
 assert.equal(k.candles[2].body[0],k.candles[2].body[1]);assert.ok(k.candles[1].vol>k.candles[0].vol);assert.equal(k.candles[2].vol,0);
 assert.equal(P.candleShapes([{c:1}]),null);
});
test('미국 일봉 변환: 뉴욕 날짜, 종가 없는 봉 제외, 거래량 없으면 null',()=>{
 // 2026-11-02 21:00Z = 뉴욕 16:00(11/2), 2026-11-03 04:30Z = 뉴욕 11/2 23:30 → 같은 날로 묶이지 않게 날짜만 확인.
 const r=P.usRows([{t:Date.UTC(2026,10,2,21),o:10,h:11,l:9,c:10.5,v:1000},{t:Date.UTC(2026,10,3,4,30),o:1,h:1,l:1,c:0,v:1},{t:Date.UTC(2026,10,3,14,30),o:10.5,h:12,l:10,c:11.25,v:0},null]);
 assert.deepEqual(r,[['2026-11-02',10,11,9,10.5,null,1000],['2026-11-03',10.5,12,10,11.25,null,null]]);
 assert.deepEqual(P.usRows(null),[]);
 const s=P.summarize(r);assert.equal(s.last.c,11.25);assert.ok(Math.abs(s.rate-(11.25/10.5-1)*100)<1e-9);
});
const peekDoc=()=>{class N{constructor(t){this.tagName=t;this.children=[];this.className='';this.textContent='';this.attrs={};this.style={}}append(...c){this.children.push(...c)}setAttribute(k,v){this.attrs[k]=v}addEventListener(){}remove(){}focus(){}}
 return {createElement:t=>new N(t),createElementNS:(ns,t)=>new N(t),getElementById:()=>null,head:new N('head'),body:new N('body'),activeElement:null,addEventListener(){},removeEventListener(){}}};
const peekWalk=t=>{const all=[];(function w(e){all.push(e);for(const c of e.children||[])if(c&&typeof c==='object')w(c)})(t);return all};
const usBars=n=>Array.from({length:n},(_,i)=>({t:Date.UTC(2026,9,1+i,20),o:100+i,h:101+i,l:99+i,c:100.5+i,v:1000+i}));
const listed=()=>({load:async()=>true,lookup:s=>s==='TEST'?{symbol:'TEST',type:'EQUITY',exchange:'NASDAQ'}:null});
const tick=async()=>{for(let i=0;i<4;i++)await new Promise(r=>setTimeout(r,0))};
test('미국 종목 미리보기: 종목 분석과 같은 일봉 경로(InvestWorkflow.ensure)로 차트·현황 표시',async()=>{
 const calls=[];const prev=globalThis.InvestWorkflow,prevN=globalThis.InstrumentNames;globalThis.InstrumentNames=listed();
 globalThis.InvestWorkflow={ensure:async(sel,force,opt)=>{calls.push([sel,force,opt]);return {symbol:'TEST',currency:'USD',bars:usBars(30),source:'합성 일봉',sessionProof:{status:'ready',openDates:[],closedDates:[]}}}};
 try{
  const doc=peekDoc(),p=P.create({doc});assert.equal(p.open({code:'TEST',name:'합성미국'}),true);
  await tick();
  assert.equal(calls.length,1);assert.deepEqual(calls[0].slice(0,2),[{symbol:'TEST'},false]);
  assert.equal(calls[0][2].background,true,'강제 새로 조회 없이 캐시·진행 중 조회를 재사용');assert.equal(calls[0][2].signal?.aborted,false);
  const all=peekWalk(doc.body),texts=all.map(e=>e.textContent);
  assert.ok(texts.includes('129.50 USD'),'마지막 종가 달러 표시');
  assert.ok(texts.some(t=>/미국 종가$/.test(t)));
  assert.ok(all.some(e=>e.attrs['aria-label']==='일봉 캔들 30일'),'캔들 차트');
  assert.ok(texts.some(t=>/^일봉 30일 · 마지막 \d{4}-\d{2}-\d{2}\(뉴욕\) · 합성 일봉/.test(t)));
  assert.ok(!texts.some(t=>/서버 저장 일봉이 없어/.test(t)),'예전 안내 문구 없음');
  p.close();assert.equal(calls[0][2].signal.aborted,true,'창을 닫으면 이 창의 조회 참여를 끊음');
 }finally{globalThis.InvestWorkflow=prev;globalThis.InstrumentNames=prevN}
});
test('미국 종목 미리보기: 마지막 봉이 마감 전이면 종가라고 하지 않음, 세션 확인 없으면 최근 일봉',async()=>{
 const prev=globalThis.InvestWorkflow,prevN=globalThis.InstrumentNames;globalThis.InstrumentNames=listed();
 const last=P.usRows(usBars(30)).at(-1)[0];
 try{
  for(const [proof,re] of [[{status:'ready',openDates:[last],closedDates:[]},/ 미국 장중\(마감 전\)$/],[{status:'unavailable'},/ 미국 최근 일봉$/],[undefined,/ 미국 최근 일봉$/]]){
   globalThis.InvestWorkflow={ensure:async()=>({symbol:'TEST',currency:'USD',bars:usBars(30),sessionProof:proof})};
   const doc=peekDoc(),p=P.create({doc});p.open({code:'TEST',name:'합성미국'});await tick();
   const texts=peekWalk(doc.body).map(e=>e.textContent);
   assert.ok(texts.some(t=>re.test(t)),String(re));assert.ok(!texts.some(t=>/미국 종가$/.test(t)));p.close();
  }
 }finally{globalThis.InvestWorkflow=prev;globalThis.InstrumentNames=prevN}
});
test('미국 종목 미리보기: 기준표에 없는 티커는 조회하지 않음',async()=>{
 const calls=[],prev=globalThis.InvestWorkflow,prevN=globalThis.InstrumentNames;
 globalThis.InvestWorkflow={ensure:async()=>{calls.push(1);return null}};
 try{
  for(const names of [listed(),undefined]){
   globalThis.InstrumentNames=names;
   const doc=peekDoc(),p=P.create({doc});p.open({code:'NOPE',name:'합성미등재'});await tick();
   assert.ok(peekWalk(doc.body).some(e=>e.textContent==='미국 종목 기준표에서 이 티커를 확인하지 못해 차트를 열지 않았어요.'));p.close();
  }
  assert.equal(calls.length,0);
 }finally{globalThis.InvestWorkflow=prev;globalThis.InstrumentNames=prevN}
});
test('미국 종목 미리보기: 다른 종목·달러 아닌 응답이나 실패면 차트 없이 안내',async()=>{
 const prev=globalThis.InvestWorkflow,prevN=globalThis.InstrumentNames;globalThis.InstrumentNames=listed();
 for(const ensure of [async()=>({symbol:'OTHER',currency:'USD',bars:usBars(30)}),async()=>({symbol:'TEST',currency:'KRW',bars:usBars(30)}),async()=>{throw Error('x')},null]){
  globalThis.InvestWorkflow=ensure?{ensure}:undefined;
  try{
   const doc=peekDoc(),p=P.create({doc});p.open({code:'TEST',name:'합성미국'});
   await tick();
   const all=peekWalk(doc.body);
   assert.ok(all.some(e=>e.textContent==='미국 일봉을 아직 받지 못했어요. 종목 분석에서 확인하세요.'||e.textContent==='받은 일봉의 종목·통화가 맞지 않아 표시하지 않았어요.'));
   assert.ok(!all.some(e=>/^일봉 캔들/.test(e.attrs['aria-label']||'')));
   p.close();
  }finally{globalThis.InvestWorkflow=prev}
 }
 globalThis.InstrumentNames=prevN;
});
