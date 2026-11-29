'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
test('Worker and Python relay expose fixed Yahoo windows, not a period1/period2 delta contract',async()=>{
 const {allowedMarketUrl}=await import('../relay/worker/worker.mjs');
 const base='https://query1.finance.yahoo.com/v8/finance/chart/SPY?';
 const queries=['interval=1d&range=1y','interval=1d&range=1d',
  'interval=1d&period1=1795536000&period2=1795708800',
  'interval=1d&range=1y&period1=1795536000&period2=1795708800'];
 const expected=[true,true,false,false];
 assert.deepEqual(queries.map(q=>allowedMarketUrl(base+q)),expected);
 const r=spawnSync('python',['-c',"import sys,json; from relay.market_routes import allowed_market_url; print(json.dumps([allowed_market_url(u) for u in sys.argv[1:]]))",...queries.map(q=>base+q)],{encoding:'utf8'});
 assert.equal(r.status,0,r.stderr);
 assert.deepEqual(JSON.parse(r.stdout),expected);
});
