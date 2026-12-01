'use strict';
const {test}=require('node:test');
const A=require('node:assert/strict');
const P=require('../js/strategy-performance-v1.js');
function row(id,date='2026-11-25',netReturn=0.02,overrides={}){
 return {id,tradeDate:date,strategy:'돌파',style:'day',market:'KR',industry:'반도체',
  symbol:'SYNTH',scope:'new',status:'closed',signalAt:date+'T00:01:00Z',entryAt:date+'T00:02:00Z',
  exitAt:date+'T00:03:00Z',netReturn,...overrides};
}
const basis=(capitalReturn,capitalBasisId='dummy')=>({capitalBasisVerified:true,capitalReturn,capitalBasisId});
test('cost-adjusted win rate, arithmetic mean and gain/loss ratio',()=>{
 const data=[row('a'),row('b','2026-11-26',-0.01),row('c','2026-11-26',0),
  row('d','2026-11-27',null,{status:'unfilled',entryAt:null,exitAt:null,failureReason:'모의 체결 불가'})];
 const m=P.summarize(data);A.equal(m.closed,3);A.equal(m.total,4);A.equal(m.winRate,1/3);
 A.equal(m.profitLossRatio,2);A.ok(Math.abs(m.avgNetReturn-0.01/3)<1e-12);
 A.deepEqual(m.failures,[{key:'모의 체결 불가',count:1},{key:'사유 미제공',count:1}].sort((a,b)=>a.key.localeCompare(b.key,'ko')));
 A.equal(m.realizedMaxDrawdown,null);A.equal(m.realizedCapitalReturn,null);
});
test('filters and groupings preserve hold/new, style, market and industry',()=>{
 const m=P.summarize([row('a'),row('b','2026-11-26',0.03,{style:'swing',market:'US',industry:'SW',scope:'holding'})],
  {from:'2026-11-26',scope:'holding',style:'swing',market:'US',industry:'SW'});
 A.deepEqual(m.rows.map(r=>r.id),['b']);
 for(const [field,key] of [['byStrategy','돌파'],['byStyle','swing'],['byMarket','US'],['byIndustry','SW']])
  A.equal(m[field][0].key,key);
 A.equal(P.summarize([row('a')],{from:'2026-02-31'}).invalidFilters,true);
 A.equal(P.summarize([]).winRate,null);
});
test('realized fixed-capital drawdown groups same close time and reorders by exit',()=>{
 const data=[row('a','2026-11-25',0.10,basis(0.1)),row('b','2026-11-26',-0.20,basis(-0.2)),
  row('c','2026-11-26',0.05,basis(0.05))];
 const m=P.summarize(data.reverse());
 A.equal(m.drawdownStatus,'realized-only');A.ok(Math.abs(m.realizedMaxDrawdown-0.15/1.1)<1e-12);
 A.ok(Math.abs(m.realizedCapitalReturn+0.05)<1e-12);
 A.equal(P.summarize([...data,row('other','2026-11-27',0.02,basis(0.2,'different'))]).realizedMaxDrawdown,null);
 A.equal(P.summarize([row('bad','2026-11-25',-2,basis(-2))]).drawdownStatus,'invalid-equity');
});
test('ambiguous and malformed rows do not become closed outcomes or leak extra fields',()=>{
 const m=P.summarize([row('duplicate'),row('duplicate'),row('future','2026-11-25',0.2,{entryAt:'2026-11-25T00:00:00Z'}),
  row('overflow','2026-11-31'),row('nan','2026-11-25',NaN),row('ok','2026-11-25',0.01,{accountNumber:'DO-NOT-RENDER'})]);
 A.equal(m.rejected,5);A.equal(m.closed,1);A.equal(m.rows[0].accountNumber,undefined);
});
test('unfilled rows carrying outcomes or open rows without an entry are discarded',()=>{
 const m=P.summarize([row('unfilled','2026-11-25',0.02,{status:'unfilled'}),row('open','2026-11-25',null,{status:'open',entryAt:null,exitAt:null})]);
 A.equal(m.rejected,2);A.equal(m.closed,0);
});
