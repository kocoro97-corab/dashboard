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
