const test=require('node:test'),assert=require('node:assert/strict');
require('../js/coach-avg-price-v1.js');
const C=globalThis.MYInvestAvgPriceCoachV1;

test('positions merge accounts by code and currency with a weighted average price',()=>{
 const rows=C.positions([
  {code:'005930',name:'A',currency:'KRW',quantity:10,avgPrice:100,currentPrice:90},
  {code:'005930',name:'A',currency:'KRW',quantity:30,avgPrice:120,currentPrice:null},
  {code:'AAPL',name:'B',currency:'USD',quantity:2,avgPrice:150},
  {code:'X',currency:'KRW',quantity:1,avgPrice:10,draft:true},
  {code:'Y',currency:'KRW',quantity:0,avgPrice:10}]);
 assert.equal(rows.length,2);
 const a=rows.find(r=>r.code==='005930');
 assert.equal(a.quantity,40);assert.equal(a.avgPrice,115);assert.equal(a.current,90);assert.equal(a.accounts,2);
});

test('levels and assessment classify stop, below, above and target zones',()=>{
 const lv=C.levels(100,7,15);
 assert.deepEqual([Math.round(lv.stop*100)/100,lv.avg,Math.round(lv.target*100)/100],[93,100,115]);
 assert.equal(C.assess(92,lv).state,'stop');
 assert.equal(C.assess(97,lv).state,'below');
 assert.equal(C.assess(105,lv).state,'above');
 assert.equal(C.assess(116,lv).state,'target');
 assert.equal(C.assess(null,lv).state,'unknown');
 assert.equal(C.levels(100,0,15),null);
});

test('add-on purchase recomputes the average price and exposure without rounding drift',()=>{
 const r=C.addOn({quantity:10,avgPrice:100},10,80);
 assert.equal(r.quantity,20);assert.equal(r.avgPrice,90);assert.ok(Math.abs(r.avgChangePct+10)<1e-9);assert.equal(r.exposureChangePct,100);assert.equal(r.addCost,800);
 assert.equal(C.addOn({quantity:10,avgPrice:100},0,80),null);
 assert.equal(C.addOn({quantity:10,avgPrice:100},5,-1),null);
});
