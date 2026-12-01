'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const codec=require('../js/sector-public-preview-v1.js');
const stamp=1794884400000,last=1794528000;
const us={market:'US',group:'industry'},theme={market:'US',group:'theme'},kr={market:'KR',group:'industry'};
function record(c,offset=0,n=100){
 const times=Array.from({length:n},(_,i)=>last-(n-1-i)*86400);
 const s=(symbol,start=100)=>({readAt:stamp+offset,series:{symbol,times,bars:times.map((_,i)=>start+i+offset/1000),volume:times.map(()=>1000),last:last*1000,instrumentType:c.market==='US'?'ETF':'INDEX',
  exchange:c.market==='US'?'PCX':'KSC',currency:c.market==='US'?'USD':'KRW',sessionProof:{status:'unavailable'}}});
 return {...c,kind:'ordinary-app-validated',formula:codec.FORMULA,at:stamp+offset,session:c.market+':2026-11-17:1',
  series:c.market==='US'?[s('SPY'),s('XLB',110)]:[s('^KS11'),s('005930',110)],pairs:[]};
}
test('one byte-exact validation for concurrent periods; bounded, immutable and time checked for every read',async()=>{
 codec.clearGeneralMemo();
 const {wire}=await codec.encodeGeneral(record(us),us);
 const [a,b,c]=await Promise.all(['5d','20d','60d'].map(period=>codec.decodeGeneral(wire,{...us,period},stamp+500)));
 assert.strictEqual(a,b);assert.strictEqual(a,c);
 assert.ok(Object.isFrozen(a.series[0].series.bars)&&Object.isFrozen(a.series)&&Object.isFrozen(a));
 assert.throws(()=>{a.series[0].series.bars[0]=500},TypeError);
 const [x,y]=await Promise.all([codec.evidenceBinding(a.series),codec.evidenceBinding(a.series)]);
 assert.equal(x,y);
 assert.deepEqual(codec.generalMemoCounts(),{validationRuns:1,memoHits:2,bindingRuns:1,bindingHits:1,size:1});
 assert.equal(await codec.decodeGeneral(wire,us,stamp-1),null);
 assert.equal(await codec.decodeGeneral(wire,us,stamp+1800000),null);
 const different=(await codec.encodeGeneral(record(us,1000),us)).wire;
 const hit=await codec.decodeGeneral(different,us,stamp+5000);
 assert.notStrictEqual(hit,a);
 assert.notEqual(await codec.evidenceBinding(hit.series),x);
 // A copied mutable receipt is never treated as the same validated object.
 const caller=structuredClone(hit.series);
 const orig=await codec.evidenceBinding(caller);caller[0].series.bars[0]+=1;
 assert.notEqual(await codec.evidenceBinding(caller),orig);
 const bad=different.replace('110','112');
 assert.equal(await codec.decodeGeneral(bad,us,stamp+5000),null);
});
test('new bytes win concurrent cached work, retention is two scopes, logout retires in-flight validation',async()=>{
 codec.clearGeneralMemo();
 const a=(await codec.encodeGeneral(record(us),us)).wire;
 const b=(await codec.encodeGeneral(record(us,1000),us)).wire;
 const [before,after]=await Promise.all([codec.decodeGeneral(a,us,stamp+2000),codec.decodeGeneral(b,us,stamp+2000)]);
 assert.equal(before.at,stamp);assert.equal(after.at,stamp+1000);
 assert.strictEqual(await codec.decodeGeneral(b,us,stamp+2000),after);
 for(const c of [theme,kr]){
  const pack=(await codec.encodeGeneral(record(c),c)).wire;
  assert.ok(await codec.decodeGeneral(pack,c,stamp+500));
  assert.ok(codec.generalMemoCounts().size<=2);
 }
 const start=codec.generalMemoCounts().validationRuns;
 assert.ok(await codec.decodeGeneral(b,us,stamp+2000));
 assert.equal(codec.generalMemoCounts().validationRuns,start+1);
 const pending=codec.decodeGeneral(a,us,stamp+2000);
 codec.clearGeneralMemo();
 assert.equal(await pending,null);
 assert.equal(codec.generalMemoCounts().size,0);
});
