'use strict';
const {test}=require('node:test');
const A=require('node:assert/strict');
const Regime=require('../js/market-regime-engine.js');
const Sector=require('../js/sector-rotation-engine.js');
const now=Date.parse('2026-11-26T06:45:00Z');
const quote=(observedAt)=>({value:104,previous:100,observedAt,receivedAt:'2026-11-26T06:44:00Z',source:'synthetic'});
const pair=(a,b)=>({'^KS11':quote(a),'^KQ11':quote(b)});
const histories=()=>Array.from({length:29},(_,i)=>({date:new Date(Date.UTC(2026,9,29+i)).toISOString().slice(0,10),close:100+i}));
test('different core data clocks cannot be combined into one market direction or shock',()=>{
 const r=Regime.assess({region:'KR',observations:pair('2026-11-26T06:30:00Z','2026-11-26T00:05:00Z'),now});
 A.equal(r.direction.state,'insufficient');A.equal(r.direction.averageDailyChangePct,null);
 A.equal(r.execution.day,'undetermined');
});
test('contemporaneous delayed quotes are not represented as confirmed closing values',()=>{
 const r=Regime.assess({region:'KR',observations:pair('2026-11-26T05:00:00Z','2026-11-26T05:05:00Z'),now});
 A.equal(r.direction.state,'up');A.equal(r.delayed,true);
 A.match(r.direction.label,/최근 확인 시세/);A.doesNotMatch(r.direction.label,/종가/);
});
test('two independently valid but differently dated series cannot yield combined momentum',()=>{
 const hs=histories();
 const r=Regime.assess({region:'KR',observations:pair('2026-11-26T06:30:00Z','2026-11-26T06:30:00Z'),
  histories:{'^KS11':hs,'^KQ11':hs.slice(0,-2)},now});
 A.equal(r.direction.state,'up');A.equal(r.momentum.state,'unknown');
 A.equal(r.execution.swing,'undetermined');A.notEqual(r.history[0].basis,r.history[1].basis);
});
const member=(symbol,changePct,turnover=500)=>({symbol,changePct,turnover,sourceVerified:true});
test('small leading and lagging samples are disjoint with the midpoint unlabelled',()=>{
 const r=Sector.memberRank([member('A',-1),member('B',0),member('C',1)]);
 A.deepEqual(r.leaders.map(x=>x.symbol),['C']);A.deepEqual(r.laggards.map(x=>x.symbol),['A']);
});
test('identical sample returns do not imply different rising/falling names',()=>{
 const r=Sector.memberRank([member('A',1),member('B',1,600),member('C',1,700)]);
 A.deepEqual(r.leaders,[]);A.deepEqual(r.laggards,[]);
});
test('same last session does not mask a missing session inside a market comparison',()=>{
 const hs=histories(), shortened=hs.filter((_,i)=>i!==hs.length-3);
 const r=Regime.assess({region:'KR',observations:pair('2026-11-26T06:30:00Z','2026-11-26T06:30:00Z'),
  histories:{'^KS11':hs,'^KQ11':shortened},now});
 A.equal(r.history[0].basis,r.history[1].basis);A.equal(r.momentum.state,'unknown');
});
