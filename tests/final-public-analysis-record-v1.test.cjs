'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const codec=require('../js/final-public-analysis-record-v1.js');
const c={verified:true,market:'US',group:'theme',day:'2026-11-27',manifestDigest:'c'.repeat(64),
 analysisVersion:'a1',closedAt:1795802400000,sessionMarket:'US',sessionDay:'2026-11-27',
 expected:[['one','two'],['one','two'],['one','two'],['one','two']]};
const sample={status:'ready',market:c.market,group:c.group,day:c.day,manifestDigest:c.manifestDigest,
 analysisVersion:c.analysisVersion,producedAt:c.closedAt+300000,credential:'synthetic',
 windows:[1,5,20,60].map(period=>({period,expectedCount:2,
  rows:['one','two'].map(id=>({id,change:1.5,relative:-2,observedCount:3,asOf:c.day,account:'synthetic'}))})),
 features:[{id:'XNAS:TEST',inputDigest:'a'.repeat(64),lastClose:100,lastVolume:10,account:'synthetic'}]};
test('public projection is immutable and keyed to the exact trusted manifest and analysis version',async()=>{
 const x=await codec.encode(sample,c);
 assert.ok(x.key.startsWith('public-final-analysis:v1:'));assert.ok(!x.wire.includes('synthetic'));
 const saved=await codec.decode(x.wire,c);
 assert.deepEqual(saved.windows.map(w=>w.period),[1,5,20,60]);
 assert.ok(Object.isFrozen(saved.windows[0].rows[0]));
 for(const altered of [{trigger:'manual'},{verified:false},{analysisVersion:'a2'},
  {market:'KR',sessionMarket:'KR'},{manifestDigest:'b'.repeat(64)}])
  assert.equal(await codec.decode(x.wire,{...c,...altered}),null);
 assert.equal(await codec.decode(x.wire.replace('1.5','1.6'),c),null);
});
test('manifest expectations prevent marking missing or wrong rows as complete',async()=>{
 const wrong=structuredClone(sample);wrong.windows[0].rows.pop();wrong.windows[0].expectedCount=1;
 assert.equal(await codec.encode(wrong,c),null);
 wrong.windows[0].rows=[...sample.windows[0].rows,{...sample.windows[0].rows[0],id:'other'}];
 wrong.windows[0].expectedCount=3;
 assert.equal(await codec.encode(wrong,c),null);
 assert.equal(await codec.encode({...sample,status:'partial'},c),null);
 assert.equal(await codec.encode({...sample,status:'cancelled'},c),null);
 assert.equal(await codec.encode({...sample,producedAt:c.closedAt-1},c),null);
});
