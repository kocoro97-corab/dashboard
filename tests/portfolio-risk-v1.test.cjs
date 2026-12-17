'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {model,layout,position,color}=require('../js/portfolio-risk-v1.js');
const row=(name,valueKrw,avg,cur,o={})=>({name,code:name,market:'domestic',currency:'KRW',valueKrw,profitKrw:valueKrw-avg*valueKrw/cur,returnPct:(cur/avg-1)*100,avgPrice:avg,currentPrice:cur,verified:true,...o});

test('concentration shares and effective holdings',()=>{
 const m=model({complete:true,combined:[row('A',500,100,110),row('B',300,100,90),row('C',200,100,100)]});
 assert.equal(m.total,1000);assert.equal(m.concentration.top1,0.5);assert.equal(m.concentration.top3,1);
 assert.equal(m.concentration.effectiveN.toFixed(3),(1/(0.25+0.09+0.04)).toFixed(3));
 assert.equal(m.signals.concentrated,2);assert.deepEqual(m.concentration.over.map(r=>r.label),['A','B']);
 assert.equal(m.market.domestic,1);
});

test('stop/target states and risk ordering',()=>{
 assert.equal(position({avgPrice:100,currentPrice:92}).state,'stop');
 assert.equal(position({avgPrice:100,currentPrice:96}).state,'below');
 assert.equal(position({avgPrice:100,currentPrice:120}).state,'target');
 assert.equal(position({avgPrice:100,currentPrice:null}).state,'unknown');
 const m=model({combined:[row('UP',100,100,120),row('DOWN',100,100,90),row('NEAR',100,100,97),row('X',100,100,100,{currentPrice:null})]});
 assert.deepEqual(m.risk.map(r=>r.label),['DOWN','NEAR','UP','X']);
 assert.equal(m.signals.stop,1);assert.equal(m.signals.target,1);assert.equal(m.signals.unknown,1);
 assert.equal(m.complete,false);
});

test('zero, negative and missing values are excluded; empty is not judged',()=>{
 const m=model({combined:[row('Z',0,100,100),{name:'N',valueKrw:null,verified:false}]});
 assert.equal(m.count,0);assert.equal(m.total,null);assert.equal(m.concentration.effectiveN,null);assert.equal(m.market,null);
 assert.equal(m.signals.unknown,1);
});

test('treemap boxes tile the full area proportionally',()=>{
 const boxes=layout([{value:50},{value:30},{value:20}]);
 assert.equal(boxes.length,3);
 const area=boxes.reduce((a,b)=>a+b.w*b.h,0);assert.ok(Math.abs(area-10000)<1e-6);
 assert.ok(Math.abs(boxes[0].w*boxes[0].h-5000)<1e-6);
 for(const b of boxes){assert.ok(b.x>=0&&b.y>=0&&b.x+b.w<=100+1e-9&&b.y+b.h<=100+1e-9)}
});

test('colour scale: gain green, loss red, unknown grey',()=>{
 assert.match(color(20),/^rgb\(22,150,90\)$/);assert.match(color(-20),/^rgb\(190,45,55\)$/);assert.equal(color(null),'#3a4658');
});

test('position distribution buckets and value-weighted pnl',()=>{
 const m=model({combined:[row('L',100,100,80),row('S',300,100,95),row('G',100,100,120),row('U',100,100,100,{currentPrice:null})]});
 assert.deepEqual(m.distribution.map(b=>b.count),[1,0,1,0,0,1]);
 assert.equal(m.unknownPosition,1);
 assert.equal(m.weightedPnl.toFixed(3),((-20*100+-5*300+20*100)/500).toFixed(3));
});

test('현재가 기준 안내: 관측·조회 시각 종목 수와 가장 이른 조회 시각(한국 시각)',()=>{
 const R=require('../js/portfolio-risk-v1.js');
 const rows=[{currentPrice:10,priceBasis:'observed',priceAt:'2026-12-16T06:30:00.000Z'},{currentPrice:10,priceBasis:'received',priceAt:'2026-12-16T13:06:01.000Z'},{currentPrice:10,priceBasis:'received',priceAt:'2026-12-16T12:00:00.000Z'},{currentPrice:null,priceBasis:null,priceAt:null}];
 assert.equal(R.priceBasisNote(rows),'현재가 기준: 시세 관측 1종목 · 조회해 받은 시각 기준 2종목(가장 이른 12/16 21:00)');
 assert.equal(R.priceBasisNote([{currentPrice:null}]),null);
 const snap={complete:true,combined:[{identity:'KR:900010',name:'합성',code:'900010',market:'domestic',currency:'KRW',valueKrw:100,avgPrice:10,currentPrice:9.6,priceBasis:'received',priceAt:'2026-12-16T13:06:01.000Z',verified:true}]};
 const m=R.model(snap);assert.equal(m.holdings[0].state,'below');assert.equal(m.holdings[0].priceBasis,'received');assert.equal(m.signals.unknown,0);
});

test('현재가가 평단의 1/5 미만·10배 초과면 값 확인 필요, 정상 급등·큰 수익·환차는 그대로',()=>{
 const R=require('../js/portfolio-risk-v1.js');
 const row=(name,avgPrice,currentPrice,returnPct,currency='KRW',valueKrw=100)=>({identity:'KR:'+name,name,code:name,market:currency==='KRW'?'domestic':'overseas',currency,valueKrw,avgPrice,currentPrice,returnPct,verified:true});
 const snap={complete:true,combined:[row('900010',117000,1170,null),row('900020',1000,1300,0),row('900030',1000,2160,100),row('900040',100,90,5,'USD'),row('900050',1000,900,-10),row('900060',1000,9000,null),row('900070',1000,11000,null)]};
 const m=R.model(snap),by=Object.fromEntries(m.holdings.map(h=>[h.code,h]));
 assert.equal(by['900010'].state,'check');assert.equal(by['900010'].toStopPct,null);
 assert.equal(by['900020'].state,'target','상한가 30%는 그대로 목표 도달');
 assert.equal(by['900030'].state,'target','큰 수익 종목도 그대로');
 assert.equal(by['900040'].state,'stop','해외 외화 기준 −10%는 원화 손익률과 상관없이 손절선 도달');
 assert.equal(by['900050'].state,'stop');assert.equal(by['900060'].state,'target');assert.equal(by['900070'].state,'check');
 assert.equal(m.signals.check,2);assert.equal(m.signals.stop,2);assert.equal(m.risk[0].state,'check');
 assert.equal(m.unknownPosition,0);assert.equal(m.checkPosition,2);
});
test('위험표는 머리줄을 thead에 두고 좁은 화면 카드 전환에서 빠진다(keep-rows)',()=>{
 const R=require('../js/portfolio-risk-v1.js');
 class El{constructor(t){this.tagName=t;this.children=[];this.className='';this.style={};this.dataset={};this.textContent=''}append(...c){this.children.push(...c)}setAttribute(){}get isConnected(){return true}}
 const doc={createElement:t=>new El(t)},target=new El('div');target.ownerDocument=doc;
 const snap={complete:true,combined:[{identity:'KR:900010',name:'합성',code:'900010',market:'domestic',currency:'KRW',valueKrw:100,avgPrice:117000,currentPrice:1170,priceSource:'KRX 종가',verified:true}]};
 R.render(target,snap,{format:v=>String(v)});
 const all=[];(function walk(e){all.push(e);for(const c of e.children||[])if(c&&typeof c==='object')walk(c)})(target);
 const table=all.find(e=>e.tagName==='table');assert.match(table.className,/keep-rows/);
 assert.deepEqual(table.children.map(c=>c.tagName),['thead','tbody']);
 const text=all.map(e=>e.textContent).join('|');
 assert.ok(text.includes('값 확인 필요: 합성 평단 117000원 · 현재가 1170원(KRX 종가)'));
 assert.ok(text.split('|').includes('—'),'값 확인 필요 행은 평단 대비를 비움');
});

test('값 확인 안내는 외화 종목에 통화 단위를 붙인다',()=>{
 const R=require('../js/portfolio-risk-v1.js');
 class El{constructor(t){this.tagName=t;this.children=[];this.className='';this.style={};this.dataset={};this.textContent=''}append(...c){this.children.push(...c)}setAttribute(){}get isConnected(){return true}}
 const doc={createElement:t=>new El(t)},target=new El('div');target.ownerDocument=doc;
 R.render(target,{complete:true,combined:[{identity:'US:XNAS:TEST',name:'합성해외',code:'TEST',market:'overseas',currency:'USD',valueKrw:100,avgPrice:100,currentPrice:5,verified:true}]},{format:v=>String(v)});
 const all=[];(function walk(e){all.push(e);for(const c of e.children||[])if(c&&typeof c==='object')walk(c)})(target);
 assert.ok(all.some(e=>String(e.textContent).includes('합성해외 평단 100 USD · 현재가 5 USD')));
});
