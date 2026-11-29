'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const codec=require('../js/sector-public-preview-v1.js');
const c={market:'KR',group:'theme',period:'5d'};
const v={...c,received:1800000000000,observed:1799999999000,kind:'prior-public-only',
 rows:[{name:'공개 테마',change:1,relative:-2,accountHolding:'test-value'}],auth:'test-value'};
test('preview has independent market, group and period scope and finite expiry',async()=>{
 const x=await codec.encode(v,c);assert.ok(x?.wire&&!x.wire.includes('test-value'));
 assert.equal((await codec.decode(x.wire,c,v.received+599999)).kind,'prior-public-only');
 for(const [criteria,time] of [[c,v.received+600000],[c,v.received-1],[{...c,force:true},v.received],
  [{...c,market:'US'},v.received],[{...c,group:'industry'},v.received],[{...c,period:'20d'},v.received]])
  assert.equal(await codec.decode(x.wire,criteria,time),null);
 assert.equal(await codec.decode(x.wire.replace('공개 테마','다른 테마'),c,v.received),null);
});
test('incomplete or finalized claims cannot be stored through preview',async()=>{
 assert.equal(await codec.encode({...v,rows:[]},c),null);
 assert.equal(await codec.encode({...v,kind:'final'},c),null);
 assert.equal(await codec.encode({...v,rows:[v.rows[0],v.rows[0]]},c),null);
});

test('ordinary cache validates shape, exact scope, formula and public provenance boundaries',async()=>{
 const criteria={market:'US',group:'theme'};
 const last=1799999999, time=[last-86400,last];
 const pair={change:3,relative:-1,asof:last*1000,close:102,volume:30};
 const base={instrumentType:'ETF',exchange:'PCX',currency:'USD',times:time,bars:[100,102],
  volume:[20,30],last:last*1000,currentPrice:105,currentObservedAt:last*1000,sessionProof:{status:'unavailable'}};
 const receipt=1800000000000;
 const value={...criteria,at:receipt,session:'US:2027-01-15:3',kind:'ordinary-app-validated',formula:codec.FORMULA,
  secret:'synthetic',series:[{readAt:receipt,series:{...base,symbol:'SPY'}},
   {readAt:receipt,series:{...base,symbol:'XLK',basisObservation:'raw',account:'synthetic'}}],
  pairs:[{symbol:'XLK',reference:'SPY',windows:[pair,null,null,null]}]};
 const wire=await codec.encodeGeneral(value,criteria);
 assert.ok(wire?.wire&&!wire.wire.includes('synthetic'));
 const out=await codec.decodeGeneral(wire.wire,criteria,receipt+1);
 assert.equal(out.series[1].series.basisObservation,'raw');
 assert.equal(await codec.decodeGeneral(wire.wire,{market:'KR',group:'theme'},receipt+1),null);
 assert.equal(await codec.decodeGeneral(wire.wire,criteria,receipt+1800000),null);
 assert.equal(await codec.decodeGeneral(wire.wire.replace('102','103'),criteria,receipt+1),null);
 assert.equal(await codec.encodeGeneral({...value,formula:'different'},criteria),null);
 assert.equal(await codec.encodeGeneral({...value,kind:'exchange-finalized'},criteria),null);
 assert.equal(await codec.encodeGeneral({...value,pairs:[{...value.pairs[0],reference:'XLK'}]},criteria),null);
});

const krStart=1794884400000,krSession='KR:2026-11-17:1';
const krTheme={kind:'naver-ordinary-day-v1',group:'theme',session:krSession,startedAt:krStart,received:krStart+1000,
 auth:'synthetic-private',rows:[{no:12,name:'반도체',rate:2,sc:70,val:500,rows:[
  {code:'005930',name:'삼성전자',rate:3,val:500,price:123,observedAt:'future',account:'synthetic-private'}]}]};
test('Naver day only persists public display fields, with request-start TTL and scope fencing',async()=>{
 const wire=await codec.encodeKrDay(krTheme,'theme');
 assert.ok(wire);
 assert.doesNotMatch(wire.wire,/synthetic-private|observedAt|price/);
 const restored=await codec.decodeKrDay(wire.wire,'theme',krSession,krStart+59999);
 assert.equal(restored.rows[0].rows[0].val,500);
 assert.ok(Object.isFrozen(restored.rows[0].rows[0])&&Object.isFrozen(restored.rows[0].rows));
 for(const [group,session,now] of [['theme',krSession,krStart+60000],['theme',krSession,krStart+999],
  ['industry',krSession,krStart+1000],['theme',krSession.replace(':1',':2'),krStart+1000]])
  assert.equal(await codec.decodeKrDay(wire.wire,group,session,now),null);
 assert.equal(await codec.decodeKrDay(wire.wire.replace('반도체','기타'),'theme',krSession,krStart+1000),null);
});
test('Naver day refuses empty data, incomplete theme details, duplicate symbols and invalid aggregates',async()=>{
 const t=krTheme.rows[0],r=t.rows[0];
 for(const rows of [[],[t,t],[{...t,rows:[]}],[{...t,rows:[r,r],val:1000}],[{...t,val:501}],
  [{...t,rows:[{...r,rate:null}]}],[{...t,sc:101}]])
  assert.equal(await codec.encodeKrDay({...krTheme,rows},'theme'),null);
 assert.equal(await codec.encodeKrDay({...krTheme,kind:'verified-final'},'theme'),null);
 const industry={...krTheme,group:'industry',rows:[{no:2,name:'산업',rate:1,count:5,up:2,down:1,breadth:40}]};
 assert.ok(await codec.encodeKrDay(industry,'industry'));
 assert.equal(await codec.encodeKrDay({...industry,rows:[{...industry.rows[0],breadth:45}]},'industry'),null);
});
