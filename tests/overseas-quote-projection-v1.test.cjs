'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {project}=require('../js/overseas-quote-projection-v1.js');
const now=1795755600000;
const holding=Object.freeze({market:'overseas',positionVerified:true,positionFresh:true,receivedAt:now-15*60000,
 instrumentId:'US:XNAS:TEST',code:'TEST',currency:'USD',quantity:4,avgPrice:25,evalAmount:160000,profit:22000,returnRate:15});
const quote=Object.freeze({identity:Object.freeze({verified:true,instrumentId:'US:XNAS:TEST'}),
 provider:'NH',currency:'USD',price:30,observedAt:now-5000,receivedAt:now-1000});
const broker={valuationKrw:160000,profitKrw:22000,returnPct:15,receivedAt:holding.receivedAt};
test('an admissible native estimate is a separate result, not an update to the broker balance',()=>{
 const output=project({holding,quote,now});
 assert.equal(output.status,'estimate');assert.deepEqual(output.brokerBalance,broker);
 assert.equal(output.estimate.valuation,120);assert.equal(output.estimate.profit,20);
 assert.ok(Math.abs(output.estimate.returnPct-20)<1e-9);assert.equal(output.estimate.currency,'USD');
 assert.equal(output.estimate.valuationKrw,undefined);assert.equal(output.estimate.quoteObservedAt,quote.observedAt);
 assert.equal(output.estimate.positionReceivedAt,holding.receivedAt);
 const loss=project({holding,quote:{...quote,price:20},now});
 assert.equal(loss.estimate.profit,-20);assert.deepEqual(loss.brokerBalance,broker);
});
test('same ticker, different exchange/currency, unknown proof, and incomplete positions fail closed',()=>{
 for(const [h,q,reason] of [
  [holding,{...quote,identity:{...quote.identity,instrumentId:'US:XNYS:TEST'}},'LISTING_UNVERIFIED'],
  [holding,{...quote,identity:{verified:true}},'LISTING_UNVERIFIED'],
  [{...holding,code:'US0000000000'},quote,'LISTING_UNVERIFIED'],
  [holding,{...quote,provider:'other'},'LISTING_UNVERIFIED'],
  [holding,{...quote,currency:'CAD'},'CURRENCY_MISMATCH'],
  [{...holding,positionFresh:false},quote,'POSITION_UNVERIFIED'],
  [{...holding,positionVerified:false},quote,'POSITION_UNVERIFIED'],
  [{...holding,partial:true},quote,'POSITION_UNVERIFIED'],
  [{...holding,avgPrice:0},quote,'ESTIMATE_INPUT_UNVERIFIED']
 ]){
  const r=project({holding:h,quote:q,now});
  assert.equal(r.reason,reason);assert.equal(r.estimate,null);
  assert.deepEqual(r.brokerBalance,broker);
 }
});
test('receipt cannot substitute for observation; quote age uses the observation boundary',()=>{
 for(const [patch,reason] of [
  [{observedAt:undefined},'QUOTE_TIME_UNVERIFIED'],
  [{observedAt:now+1},'QUOTE_TIME_UNVERIFIED'],
  [{receivedAt:now+1},'QUOTE_TIME_UNVERIFIED'],
  [{observedAt:now-30000},'QUOTE_NOT_CURRENT'],
  [{delayed:true},'QUOTE_NOT_CURRENT'],
  [{refreshFailed:true},'QUOTE_NOT_CURRENT']
 ]){
  assert.equal(project({holding,quote:{...quote,...patch},now}).reason,reason);
 }
 assert.equal(project({holding,quote:{...quote,observedAt:now-29999},now}).status,'estimate');
});
test('current GAS owner quote contract is rejected for real-time estimation',()=>{
 // Execute the existing action synthetically; never call NH or the relay.
 const c=vm.createContext({
  sessionUser_:()=>true,jsonResponse:x=>x,nhAssertResponse_:()=>{},
  nhForeignReferenceV2_:()=>({resolve:()=>({row:{symbol:'TEST',currency:'USD'},proof:{provider:'REFERENCE',schema:1,sourceSha256:'fixture',
   headerSha256:'fixture',fetchedAt:new Date(now).toISOString(),freshness:'DOWNLOAD_TIME_ONLY'}}),matches:(_i,code)=>code==='TEST'}),
  nhCall_:()=>({body:{Output_0:{iem_cd:'TEST',trdprc:30,currency_unit:'USD'}}})
 });
 vm.runInContext(fs.readFileSync('gas/NhAccountsV2.gs','utf8'),c);
 const raw=c.handleNhStockQuotesV2('synthetic',[{market:'OVERSEAS',code:'TEST',currency:'USD'}]).prices['OVERSEAS:TEST'];
 assert.equal(raw.price,30);assert.equal(raw.identity.verified,true);
 assert.equal(raw.identity.freshness,'DOWNLOAD_TIME_ONLY');assert.equal(raw.identity.instrumentId,undefined);
 assert.equal(raw.observedAt,undefined);assert.equal(raw.receivedAt,undefined);
 assert.equal(project({holding,quote:{...raw,provider:'NH'},now}).reason,'LISTING_UNVERIFIED');
});
test('candidate remains offline: no deployed dashboard or transport hookup',()=>{
 for(const file of ['index.html','js/transport.js','js/market.js','tools/build_dev_pages.py']){
  assert.doesNotMatch(fs.readFileSync(file,'utf8'),/overseas-quote-projection-v1|MYInvestOverseasQuoteProjectionV1/);
 }
});
