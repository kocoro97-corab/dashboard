'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const p=require('../js/data-freshness-policy-v1.js');
const base={now:1000000000,trigger:'automatic',marketState:'regular',integrity:true,
 currentScope:'US:2026-11-25',storedScope:'US:2026-11-25'};
const opts=(category,age=0)=>({...base,category,verifiedAt:base.now-age});
test('all approved TTL values share one table and expire exactly at threshold',()=>{
 const expected={indices:60,quotes:30,industryDay:60,swing5:600,swing20:1200,swing60:1800,
  global:300,strategyAnalysis:300,news:300,fxFutures:60,instrumentMetadata:86400,accountHoldings:86400,sectorHistory:600,extendedQuotes:30,fx:60,futures:60,disclosures:300};
 assert.deepEqual(p.TTL_MS,Object.fromEntries(Object.entries(expected).map(([k,v])=>[k,v*1000])));
 for(const [id,n] of Object.entries(p.TTL_MS)){
  assert.equal(p.level(opts(id,n-1)),'fresh');assert.equal(p.level(opts(id,n)),'expired');
 }
 assert.equal(p.level(opts('toString')),'unknown');
});
test('age alone does not expire confirmed closes or closing snapshots',()=>{
 for(const category of ['finalDaily','finalAnalysis']){
  const o={...opts(category,900000000),expectedRevision:'r1',storedRevision:'r1',ageIndependentProof:true};
  assert.equal(p.request(o),'reuse');
  assert.equal(p.request({...o,trigger:'manual'}),'revalidate');
  assert.equal(p.request({...o,currentScope:'US:other'}),'revalidate');
  assert.equal(p.request({...o,expectedRevision:undefined}),'revalidate');
  assert.equal(p.request({...o,expectedRevision:'r2'}),'revalidate');
  assert.equal(p.request({...o,integrity:false}),'revalidate');
  assert.equal(p.request({...o,ageIndependentProof:false}),'revalidate');
 }
});
test('separate market scopes, closed waiting, and user-scoped account refresh',()=>{
 for(const marketState of ['closed','unknown','extended'])
  assert.equal(p.request({...opts('quotes',30000),marketState}),'defer');
 assert.equal(p.request({...opts('quotes',30000),marketState:'closed',hasAuthoritativeDelta:true}),'revalidate');
 assert.equal(p.request({...opts('quotes'),currentScope:'KR:2026-11-26'}),'revalidate');
 const o={...opts('accountHoldings'),authorized:true,marketState:'closed'};
 assert.equal(p.request(o),'reuse');assert.equal(p.request({...o,authorized:false,trigger:'manual'}),'blocked');
 assert.equal(p.request({...o,trigger:'manual'}),'revalidate');
 assert.equal(p.request({...o,now:o.now+86400000}),'revalidate');
});
test('read decision does not grant storage, recalc or onscreen promotion',()=>{
 assert.equal(p.request(opts('quotes',30000)),'revalidate');
 assert.equal(p.storage({category:'quotes',publicOnly:true,verified:true,versionChanged:true,finalProof:true}),'skip');
 assert.equal(p.storage({category:'finalDaily',publicOnly:true,verified:true,versionChanged:true,finalProof:true}),'save-confirmed');
 assert.equal(p.storage({category:'accountHoldings',verified:true,versionChanged:true,userScoped:true}),'private-only');
 assert.equal(p.storage({category:'accountHoldings',verified:true,versionChanged:true,publicOnly:true}),'skip');
 assert.equal(p.analysis({verified:true,alreadyComputed:true,changedInputs:['a'],affectedKeys:['x']}),'recompute-affected');
 assert.equal(p.analysis({verified:true,alreadyComputed:true,changedInputs:['a']}),'withhold');
 assert.equal(p.screen({verified:false,datedPrevious:true,waiting:true}),'previous-updating');
 assert.equal(p.screen({verified:false,datedPrevious:true,failed:true}),'previous-failed');
 assert.equal(p.screen({verified:true,revision:'r2',shownRevision:'r2'}),'keep-verified');
});

test('markets have independent windows; off-hours remain open for eligible feeds only',()=>{
 const closed=category=>({...opts(category,86400001),marketState:'closed'});
 assert.equal(p.request(closed('news')),'revalidate');
 assert.equal(p.request(closed('disclosures')),'revalidate');
 for(const kind of ['fx','futures']){
  assert.equal(p.request({...closed(kind),venueState:'open'}),'revalidate');
  assert.equal(p.request({...closed(kind),venueState:'closed'}),'defer');
 }
 const extended={...opts('extendedQuotes',30000),marketState:'extended'};
 assert.equal(p.request(extended),'defer');
 assert.equal(p.request({...extended,extendedEligible:true}),'revalidate');
 assert.equal(p.request({...opts('indices',60000),marketState:'extended'}),'defer');
 assert.equal(p.request({...closed('quotes'),currentScope:'KR:2026-11-26'}),'defer');
 assert.equal(p.request({...opts('quotes',30000),currentScope:'US:2026-11-25'}),'revalidate');
});

test('stock re-entry expires at 30 seconds without expiring index and FX receipts',()=>{
 const now=100000,ids=['005930','005930.KS','SPY','^KS11','DX-Y.NYB','KRW=X','NQ=F'];
 const received=Object.fromEntries(ids.map(id=>[id,now-30000]));
 assert.deepEqual(p.resumeMarketSymbols(ids,received,now),ids.slice(0,3));
 assert.deepEqual(p.resumeMarketSymbols(ids,received,now-1),[]);
 assert.deepEqual(p.resumeMarketSymbols(ids,received,now+30000),ids);
});

test('resume admits only due named domestic futures and only with the existing capability',()=>{
 const now=86400000,ids=['k3','k4','k9','TICK','^KS11','NQ=F','k3'],rx={k4:now-59000};
 assert.deepEqual(p.resumeMarketSymbols(ids,rx,now),['^KS11','NQ=F']);
 assert.deepEqual(p.resumeMarketSymbols(ids,rx,now,{publicFutures:true}),['k3','^KS11','NQ=F']);
 assert.deepEqual(p.resumeMarketSymbols(ids,rx,now+1000,{publicFutures:true}),['k3','k4','^KS11','NQ=F']);
});
test('changed source without impact proof is held; verified no impact alone permits reuse',()=>{
 const a={verified:true,alreadyComputed:true,sourceHash:'b'.repeat(64),previousSourceHash:'a'.repeat(64)};
 assert.equal(p.analysis(a),'withhold');
 assert.equal(p.analysis({...a,changedInputs:['origin-1'],affectedKeys:['sector:1']}),'recompute-affected');
 assert.equal(p.analysis({...a,impactVerified:true}),'reuse');
 assert.equal(p.analysis({...a,sourceHash:a.previousSourceHash}),'reuse');
 assert.equal(p.analysis({...a,sourceHash:a.previousSourceHash,methodVersion:'v2',previousMethodVersion:'v1'}),'compute');
 assert.equal(p.analysis({...a,sourceHash:undefined}),'withhold');
});

test('30/60-minute collection never extends display or day-analysis freshness',()=>{
 const P=require('../js/data-freshness-policy-v1.js');
 const now=1796126400000;
 const row={now,observedAt:now-20*60000,receivedAt:now-1000,storedAt:now-500,integrity:true,scopeMatches:true,marketState:'regular'};
 assert.deepEqual(P.savedMarketUse({...row,category:'indices',purpose:'day',collectionIntervalMs:30*60000}),
  {display:'dated',refresh:'revalidate',analysis:'withhold'});
 assert.deepEqual(P.savedMarketUse({...row,category:'quotes',purpose:'day',collectionIntervalMs:60*60000}),
  {display:'dated',refresh:'revalidate',analysis:'withhold'});
 const recent={...row,observedAt:now-40000,category:'indices',purpose:'day'};
 assert.equal(P.savedMarketUse(recent).analysis,'intraday-input');
 assert.equal(P.savedMarketUse({...recent,category:'quotes'}).analysis,'withhold');
 assert.equal(P.savedMarketUse({...row,category:'indices',marketState:'closed'}).refresh,'defer');
});
test('final close is not age-based, but revisions, manual requests and wrong scopes stay safe',()=>{
 const P=require('../js/data-freshness-policy-v1.js');
 const now=1796126400000, old=now-3*86400000;
 const fact={category:'finalDaily',now,observedAt:old,receivedAt:old+10,storedAt:old+20,integrity:true,
  scopeMatches:true,finalRevision:'rev-1',expectedRevision:'rev-1'};
 assert.deepEqual(P.savedMarketUse({...fact,purpose:'swing'}),{display:'final',refresh:'reuse',analysis:'historical-input'});
 assert.equal(P.savedMarketUse({...fact,purpose:'day'}).analysis,'withhold');
 assert.equal(P.savedMarketUse({...fact,trigger:'manual'}).refresh,'revalidate');
 assert.equal(P.savedMarketUse({...fact,hasAuthoritativeDelta:true}).refresh,'revalidate');
 assert.equal(P.savedMarketUse({...fact,scopeMatches:false}).display,'unverified');
 assert.equal(P.savedMarketUse({...fact,storedAt:now+10}).display,'unverified');
});

test('a closed cash lane bypasses an empty memory cache only with a matching authorized final receipt',()=>{
 const now=Date.parse('2026-12-07T00:00:00Z');
 const finalClose={until:now+1000,displayAuthorized:true,tradingDay:'2026-12-04',expectedTradingDay:'2026-12-04',
  revision:2,expectedRevision:2,closeAt:now-3*86400000,verifiedAt:now-1,integrity:true,scopeMatches:true};
 const scope={id:'^KS11',category:'indices',marketState:'closed',now,finalClose};
 assert.equal(p.marketQuoteRequest(scope),'reuse-final');
 for(const patch of [{displayAuthorized:false},{integrity:false},{scopeMatches:false},{until:now},
  {expectedRevision:3},{expectedTradingDay:'2026-12-07'},{hasAuthoritativeDelta:true}]){
  assert.equal(p.marketQuoteRequest({...scope,finalClose:{...finalClose,...patch}}),'revalidate');
 }
 for(const patch of [{marketState:'regular'},{marketState:'extended'},{category:'extendedQuotes'},
  {category:'fxFutures'},{category:'news'},{force:true}]){
  assert.equal(p.marketQuoteRequest({...scope,...patch}),'revalidate');
 }
});
