'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const L=require('../js/leader-radar-v1.js');

test('trading value unit is detected from price x volume',()=>{
 assert.equal(L.amountWon({val:150000,price:50000,vol:3000000}),150000*1e6);
 assert.equal(L.amountWon({val:1.5e11,price:50000,vol:3000000}),1.5e11);
 assert.equal(L.amountWon({val:12,price:50000,vol:3000000}),null);
 assert.equal(L.amountWon({val:1000,price:null,vol:10}),null);
});

const themes=[
 {name:'로봇',rate:6.1,sc:88,rows:[
  {code:'000001',name:'대장',rate:12,val:150000,price:50000,vol:3000000},
  {code:'000002',name:'둘째',rate:18,val:40000,price:10000,vol:4000000},
  {code:'000003',name:'셋째',rate:2,val:1000,price:1000,vol:1000000}]},
 {name:'조선',rate:2.0,sc:70,rows:[
  {code:'000004',name:'조선대장',rate:30,val:60000,price:20000,vol:3000000}]}
];

test('leader is the trading value top with rule checks and the rate top noted',()=>{
 const [a,b]=L.leaders(themes);
 assert.equal(a.leader.code,'000001');assert.equal(a.second.code,'000002');
 assert.equal(a.rateLeader.code,'000002');assert.equal(a.leader.alsoRateTop,false);
 assert.deepEqual(a.leader.checks.map(c=>c.ok),[true,true,false]);
 assert.equal(b.second,null);assert.equal(b.rateLeader,null);
 assert.deepEqual(b.leader.checks.map(c=>c.ok),[false,true,true]);
});

test('flow sorts by trading value and keeps the rate rank',()=>{
 const f=L.flow(themes);
 assert.deepEqual(f.map(x=>x.theme),['로봇','조선']);
 assert.equal(f[0].rateRank,1);assert.ok(Math.abs(f[0].share-191000/251000)<1e-9);
 assert.equal(f[0].won,191000*1e6);
});

function bars(n,fn){const out=[];for(let i=0;i<n;i++){const c=fn(i);out.push({t:i,o:c*0.99,h:c*1.01,l:c*0.98,c,v:1000000})}return out}

test('plan gives pullback splits, box stop and new-high flags rounded to KRX ticks',()=>{
 const b=bars(80,i=>10000+i*10);b.push({t:80,o:10800,h:12100,l:10790,c:12000,v:10000000});
 const p=L.plan({bars:b,currency:'KRW',mode:'swing'});
 assert.equal(p.flags.find(f=>f.key==='high20').ok,true);
 assert.equal(p.flags.find(f=>f.key==='high60').ok,true);
 assert.equal(p.flags.find(f=>f.key==='candle').ok,true);
 assert.equal(p.flags.find(f=>f.key==='turnover').ok,true);
 assert.equal(p.recentHigh,12100);
 assert.deepEqual(p.pullback.steps.map(s=>s.price),[11730,11370,11010]);
 assert.equal(p.pullback.stop,Math.floor(Math.min(...b.slice(-10).map(x=>x.l))/10)*10);
 assert.equal(p.swing.trend,'상승 추세 간격');assert.equal(p.swing.candleOpen,10800);
 assert.equal(p.closingBet.ok,true);
 assert.equal(L.plan({bars:b.slice(0,10)}),null);
});

test('session phases follow KST and weekends are closed',()=>{
 const kst=(d,h,m)=>Date.UTC(2026,11,d,h-9,m);
 assert.equal(L.session(kst(11,9,55)).phase.key,'decide');
 assert.equal(L.session(kst(11,9,20)).phase.key,'watch');
 assert.equal(L.session(kst(11,14,40)).phase.key,'close');
 assert.equal(L.session(kst(11,16,0)).phase.key,'after');
 assert.equal(L.session(kst(12,10,0)).phase.key,'closed');
});

test('portfolio rules flag names, weights and non-leaders',()=>{
 const h=[{label:'A',code:'000001',market:'domestic',weight:0.4},{label:'B',code:'000009',market:'domestic',weight:0.3},{label:'C',code:'AAPL',market:'overseas',weight:0.2},{label:'D',code:'000008',market:'domestic',weight:0.1}];
 const r=L.portfolioRules(h,new Set(['000001']));
 assert.equal(r.tooMany,true);assert.deepEqual(r.over.map(x=>x.label),['A']);
 assert.deepEqual(r.leadersHeld,['A']);assert.deepEqual(r.nonLeaders.map(x=>x.label),['B','D']);
 assert.equal(L.portfolioRules(h,new Set()).leaderKnown,false);
});
