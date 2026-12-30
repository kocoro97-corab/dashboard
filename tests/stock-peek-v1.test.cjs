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
  assert.ok(all.some(e=>/^일봉 캔들 30개 · \d{4}\.\d\d\.\d\d ~ /.test(e.attrs['aria-label']||'')),'캔들 차트');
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
test('오늘(잠정) 봉: 5분 기록으로 시가·고가·저가·종가·거래대금, 더 새 공용 현재가 반영, 저장 일봉이 이미 있으면 없음',()=>{
 const intra={day:'2026-12-21',rows:[['0900',300000,2,1e9,10],['0905',320000,9,5e9,20],['1000',290000,-1,8e9,30],['1535',338000,15.2,9e9,40]]};
 const b=P.todayBar(intra,null,'2026-12-18');
 assert.deepEqual([b.day,b.o,b.h,b.l,b.c,b.v,b.prov],['2026-12-21',300000,338000,290000,338000,9e9,true]);
 assert.equal(P.todayBar(intra,null,'2026-12-21'),null);
 // 같은 날 더 새 현재가: 종가·고가 갱신
 const h={price:345000,observedAt:Date.parse('2026-12-21T15:40:00+09:00')};
 const b2=P.todayBar(intra,h,'2026-12-18');assert.equal(b2.c,345000);assert.equal(b2.h,345000);assert.equal(b2.l,290000);
 // 5분 기록이 없으면 현재가만 있는 봉(시가·고저 없음), 주말 현재가는 무시
 const b3=P.todayBar(null,h,'2026-12-18');assert.deepEqual([b3.o,b3.h,b3.l,b3.c],[null,null,null,345000]);
 assert.equal(P.todayBar(null,{price:1,observedAt:Date.parse('2026-12-20T12:00:00+09:00')},'2026-12-18'),null);
 assert.equal(P.todayBar({day:'2026-12-21',rows:[]},null,'2026-12-18'),null);
});
test('오늘(잠정) 봉을 붙이면 등락·5일·20일 고가에 오늘이 들어가고 잠정 표시가 남는다',()=>{
 const base=rows(25),last=base.at(-1);
 const s0=P.summarize(base),s=P.summarize(base,{today:{day:'2026-11-01',o:124,h:160,l:120,c:150,v:5,prov:true}});
 assert.equal(s.bars.length,26);assert.equal(s.prov,true);assert.equal(s0.prov,false);
 assert.ok(Math.abs(s.rate-(150/last[4]-1)*100)<1e-9);assert.equal(s.hi20,160);
 assert.ok(Math.abs(s.r5-(150/base.at(-5)[4]-1)*100)<1e-9);
 // 저장 일봉보다 앞이거나 같은 날이면 붙이지 않는다
 assert.equal(P.summarize(base,{today:{day:last[0],c:1}}).bars.length,25);
 const k=P.candleShapes(s.bars);assert.equal(k.candles.at(-1).prov,true);assert.equal(k.candles.at(-2).prov,false);
});
test('날짜 축: 첫·마지막 봉 포함 약 5개, 붙은 눈금은 빼고 해가 바뀌면 연도 표시',()=>{
 const P=require('../js/stock-peek-v1.js');
 const days=Array.from({length:60},(_,i)=>{const d=new Date(Date.UTC(2026,9,20)+i*86400000);return d.toISOString().slice(0,10)}),xs=days.map((_,i)=>4+i*312/60+2.6);
 const t=P.dateTicks(days,xs);
 assert.equal(t.length,5);assert.equal(t[0].day,'2026-10-20');assert.equal(t.at(-1).day,'2026-12-18');
 assert.equal(t[0].label,'26/10/20');assert.equal(t.at(-1).label,'12/18');
 const y=P.dateTicks(['2026-12-30','2026-12-31','2027-01-02','2027-01-05'],[10,100,200,310]);
 assert.deepEqual(y.map(x=>x.label),['26/12/30','12/31','27/1/2','1/5']);
 const near=P.dateTicks(['2026-12-17','2026-12-18'],[150,170]);assert.deepEqual(near.map(x=>x.day),['2026-12-18']);
 assert.equal(P.rangeText(days),'2026.10.20 ~ 12.18');assert.equal(P.rangeText(['2026-12-30','2027-01-05']),'2026.12.30 ~ 2027.01.05');
});
test('오늘 날짜를 주면 수집일이 오늘인지 표시(주말·장 전엔 지난 영업일 봉을 오늘이라 부르지 않음)',()=>{
 const intra={day:'2026-12-18',rows:[['1530',300000,2,1e9,10]]};
 assert.equal(P.todayBar(intra,null,'2026-12-17',{today:'2026-12-19'}).today,false);
 assert.equal(P.todayBar(intra,null,'2026-12-17',{today:'2026-12-18'}).today,true);
 assert.equal(P.todayBar(intra,null,'2026-12-17').today,undefined);
});
test("미리보기의 '투자 전략 →'는 누른 화면을 함께 넘기고 투자 전략으로 간다",()=>{
 const prev=globalThis.InvestWorkflow,prevL=globalThis.location,picked=[];globalThis.InvestWorkflow={select:(s,o)=>{picked.push([s,o]);return {symbol:s}},ensure:async()=>null};
 try{
  for(const [hash,from] of [['','home'],['#/leaders','top20'],['#/sectors','industry']]){
   globalThis.location={hash};const doc=peekDoc(),add=[];const make=doc.createElement;doc.createElement=t=>{const n=make(t);n.addEventListener=(k,f)=>{if(k==='click')add.push([n,f])};return n};
   const p=P.create({doc});p.open({code:'TEST',name:'합성미국'});add.find(([n])=>n.className==='spk-plan')[1]();
   assert.equal(globalThis.location.hash,'#/strategy');assert.equal(picked.at(-1)[0],'TEST');assert.equal(picked.at(-1)[1].from,from);
  }
 }finally{globalThis.InvestWorkflow=prev;globalThis.location=prevL}
});
