'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const setup=require('../js/stock-setup-engine.js');
const adapter=require('../js/stock-setup-adapter.js');
const strategy=require('../js/integrated-strategy-engine.js');
const events=require('../js/integrated-event-adapter.js');
const queue=require('../js/opportunity-review-queue.js');
const bridge=require('../js/cached-strategy-bridge.js');
const panel=require('../js/analysis-integration-panel-v1.js');
const asOf='2025-12-01', now=Date.parse(asOf+'T12:00:00Z');
const dates=Array.from({length:90},(_,i)=>new Date(now-(89-i)*86400000)).filter(d=>d.getUTCDay()!==0&&d.getUTCDay()!==6).map(d=>d.toISOString().slice(0,10));
const bars=dates.map((date,i)=>({date,o:100+i,h:102+i,l:99+i,c:101+i,v:1000+i,closed:true}));
function fixture(symbol,market){
 const currency=market==='KR'?'KRW':'USD';
 return {symbol,market,currency,source:'Yahoo Finance (synthetic test)',verified:true,bars,nowDay:asOf};
}
const coverage=Object.fromEntries(['BLS','BEA','BOK_STAT','EARNINGS','FED','BOK_MPC'].map(k=>[k,true]));
function report(symbol,market){return {coverage,events:[{symbol,market,date:asOf,category:'earnings',publisher:'EARNINGS',sourceUrl:'https://example.invalid/synthetic',dateStatus:'confirmed',type:'synthetic'}]}}
Object.assign(globalThis,{MYInvestStockSetup:setup,MYInvestStockSetupAdapter:adapter,MYInvestIntegratedStrategy:strategy,MYInvestIntegratedEventAdapter:events,MYInvestOpportunityQueue:queue,MYInvestCachedStrategyBridge:bridge,MYInvestExchangeSessionProof:{localDay:()=>asOf}});
for(const [symbol,market] of [['00000A','KR'],['005930','KR'],['AAPL','US']]){
 test('existing verified cache reaches whole analysis chain: '+symbol,()=>{
  const f=fixture(symbol,market), stock=setup.assess(f);
  assert.equal(stock.status,'descriptive');
  assert.equal(stock.evidence.symbol,symbol);
  const event=events.eventsFromPublicContext(report(symbol,market),{symbol,market,asOf});
  assert.equal(event.events.length,1);
  const result=strategy.assess({stock,event,nowDay:asOf});
  assert.equal(result.action,'review-only');
  assert.equal(result.events.nearby,true);
  assert.equal(queue.collect({candidates:[result],nowDay:asOf}).coverage.candidates.verified,1);
  const integrated=bridge.evaluate({selection:{symbol,market,mode:'swing'},stockSetup:stock,publicEvents:report(symbol,market),nowDay:asOf});
  assert.equal(integrated.candidate.verifiedEvents,1);
  assert.equal(integrated.queue.candidateQueue.length,1);
  const analysis={...f,provider:market==='KR'?symbol+'.KS':symbol,exchange:market==='KR'?'KSC':'NMS',observedAt:now,receivedAt:now,bars:bars.map(b=>({...b,t:Date.parse(b.date+'T06:00:00Z')})),sessionProof:{status:'ready',zone:market==='KR'?'Asia/Seoul':'America/New_York',dates,closedDates:dates,openDates:[]}};
  const view=panel.evaluate({selection:{symbol,market,mode:'swing'},analysis,publicEvents:report(symbol,market),now});
  assert.equal(view.canUseStrictStockSetup,true);
  assert.equal(view.integrated.candidate.verifiedEvents,1);
 });
}
test('mixed KR code cannot cross market or currency boundary',()=>{
 assert.equal(setup.assess(fixture('00000A','US')).status,'unavailable');
 assert.equal(setup.assess({...fixture('00000A','KR'),currency:'USD'}).status,'unavailable');
 assert.equal(setup.assess(fixture('AAPL','KR')).status,'unavailable');
 const stock=setup.assess(fixture('00000A','KR'));
 assert.equal(strategy.validateStock({...stock,market:'US'},'swing').ok,false);
 assert.equal(bridge.evaluate({selection:{symbol:'00000A',market:'US'},stockSetup:stock,nowDay:asOf}).status,'unavailable');
 assert.equal(panel.evaluate({selection:{symbol:'00000A',market:'US'},now}).status,'unavailable');
 assert.equal(events.eventsFromPublicContext(report('00000A','US'),{symbol:'00000A',market:'KR',asOf}).events.length,0);
 const result=strategy.assess({stock,nowDay:asOf});
 assert.equal(queue.collect({candidates:[{...result,market:'US'}],nowDay:asOf}).coverage.candidates.invalid,1);
});
test('identity and finality remain fail closed',()=>{
 const f=fixture('00000A','KR');
 assert.equal(setup.assess({...f,verified:false}).status,'unavailable');
 assert.equal(setup.assess({...f,bars:[...bars.slice(0,-1),{...bars.at(-1),closed:false}]}).status,'unavailable');
 assert.equal(setup.assess(fixture('00A','KR')).status,'unavailable');
 assert.equal(panel.evaluate({selection:{symbol:f.symbol,market:f.market},now}).canUseStrictStockSetup,false);
 const stock=setup.assess(f);
 assert.equal(strategy.validateStock({...stock,evidence:{...stock.evidence,symbol:'005930'}},'swing').ok,false);
 const r=strategy.assess({stock,nowDay:asOf});
 assert.equal(queue.collect({candidates:[r,r],nowDay:asOf}).coverage.candidates.invalid,2);
});
