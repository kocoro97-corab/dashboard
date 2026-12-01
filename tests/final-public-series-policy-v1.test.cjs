'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const policy=require('../js/final-public-series-policy-v1.js');
const clock=require('../js/market-session-context-v1.js');
const holidays=require('../js/calendar-market-holidays.js');
const ms=Date.parse,sec=s=>ms(s)/1000;
const friday={market:'US',date:'2026-11-27',verified:true,source:'NYSE',kind:'early-close',closeAt:ms('2026-11-27T18:00:00Z')};
const thursday={...friday,kind:'closed',date:'2026-11-26',closeAt:null};
const usMeta={symbol:'SPY',currency:'USD',exchangeName:'PCX',instrumentType:'ETF',exchangeTimezoneName:'America/New_York',
 regularMarketTime:sec('2026-11-27T18:00:00Z'),currentTradingPeriod:{regular:{start:sec('2026-11-27T14:30:00Z'),end:sec('2026-11-27T18:00:00Z')}}};
const us={market:'US',symbol:'SPY',schedule:friday,receivedAt:ms('2026-11-27T18:05:00Z'),meta:usMeta,
 timestamps:['2026-11-24','2026-11-25','2026-11-27'].map(d=>sec(d+'T14:30:00Z')),closes:[100,101,102]};
function request(record,options={}){
 return {record:{...record,sourceRevision:'pub-01',analysisVersion:'v1'},market:'US',symbol:'SPY',
  latestSession:friday,expectedDates:['2026-11-24','2026-11-25','2026-11-27'],
  sourceRevision:'pub-01',analysisVersion:'v1',integrityVerified:true,...options};
}
test('NYSE holiday and early close are distinct from exchange-local quote proof',()=>{
 const list=holidays.list(2026);
 assert.ok(list.some(x=>x.date===thursday.date&&x.verified&&x.category==='holidayUS'));
 assert.ok(list.some(x=>x.date===friday.date&&x.verified&&x.category==='earlyUS'));
 assert.equal(policy.admit({...us,schedule:thursday}).reason,'NO_VERIFIED_OPEN_SESSION');
 const calendar={US:{[thursday.date]:'closed',[friday.date]:{status:'early-close',closeMinute:780}}};
 const thu=clock.context({now:ms('2026-11-26T16:00:00Z'),calendar});
 assert.equal(thu.regions.US.window,'calendar-supplied-closed');
 const before=clock.context({now:ms('2026-11-27T17:59:00Z'),calendar});
 const after=clock.context({now:friday.closeAt,calendar});
 assert.equal(before.regions.US.window,'regular-clock-window');
 assert.equal(after.regions.US.window,'after-regular-window');
 assert.equal(after.regions.US.exchangeStatusVerified,false);
 assert.equal(after.regions.US.localDate,'2026-11-27');
 assert.equal(after.regions.US.referenceKst.closing.kstDate,'2026-11-28');
 assert.equal(after.regions.US.referenceKst.closing.kstTime,'03:00');
 assert.equal(after.regions.KR.window,'weekend');
 assert.equal(policy.admit({...us,receivedAt:friday.closeAt+299999}).reason,'PROVIDER_CLOSE_UNCONFIRMED');
 assert.equal(policy.admit(us).status,'eligible');
});
test('source conflicts, provisional price, wrong identity, sparse or invalid series fail closed',()=>{
 const bad=[{...usMeta,regularMarketTime:sec('2026-11-27T17:00:00Z')},
  {...usMeta,currentTradingPeriod:{regular:{...usMeta.currentTradingPeriod.regular,end:sec('2026-11-27T21:00:00Z')}}},
  {...usMeta,exchangeTimezoneName:'UTC'},{...usMeta,currency:'KRW'},{...usMeta,exchangeName:'CRYPTO'},
  {...usMeta,symbol:'QQQ'},{...usMeta,regularMarketTime:sec('2026-11-27T18:04:30Z')}];
 for(const [i,meta] of bad.entries()) {
  const receivedAt=i===6?ms('2026-11-27T18:00:00Z'):us.receivedAt;
  assert.equal(policy.admit({...us,meta,receivedAt}).status,'miss');
 }
 assert.equal(policy.admit({...us,closes:[100,,102]}).reason,'SERIES_VALUES');
 assert.equal(policy.admit({...us,timestamps:[...us.timestamps.slice(0,2),us.timestamps[1]+1]}).reason,'UNPROVEN_TRADING_DATES');
 assert.equal(policy.admit({...us,schedule:{...friday,verified:false}}).reason,'NO_VERIFIED_OPEN_SESSION');
});
test('reuse needs complete expected sessions, known integrity and the same source and analysis revisions',()=>{
 const record=policy.admit(us);
 assert.deepEqual(policy.reuse(request(record)),{status:'hit',sessionDate:'2026-11-27'});
 assert.equal(policy.reuse(request(record,{force:true})).reason,'MANUAL_REFRESH');
 assert.equal(policy.reuse(request(record,{integrityVerified:false})).reason,'INTEGRITY_UNVERIFIED');
 assert.equal(policy.reuse(request(record,{sourceRevision:'pub-02'})).reason,'SOURCE_REVISION_CHANGED');
 assert.equal(policy.reuse(request(record,{analysisVersion:'v2'})).reason,'ANALYSIS_VERSION_CHANGED');
 assert.equal(policy.reuse(request(record,{expectedDates:['2026-11-24','2026-11-26','2026-11-27']})).reason,'COVERAGE_INCOMPLETE');
 assert.equal(policy.reuse(request(record,{expectedDates:['2026-11-24',,'2026-11-27']})).reason,'COVERAGE_INCOMPLETE');
 assert.equal(policy.reuse(request(record,{latestSession:null})).reason,'LATEST_SESSION_UNKNOWN');
 assert.equal(policy.reuse(request(record,{latestSession:{...friday,date:'2026-11-30',kind:'regular',closeAt:ms('2026-11-30T21:00:00Z')}})).reason,'SESSION_CHANGED');
 assert.equal(policy.reuse(request(record,{market:'KR'})).reason,'LATEST_SESSION_UNKNOWN');
 assert.equal(policy.reuse(request({...record,closes:[100,,102]})).reason,'COVERAGE_INCOMPLETE');
});
test('approved active lifetimes are separate from the finalized series decision',()=>{
 assert.equal(policy.TTL_MS.quotes,30000);
 assert.deepEqual([policy.TTL_MS.swing5,policy.TTL_MS.swing20,policy.TTL_MS.swing60],[600000,1200000,1800000]);
 const record=policy.admit(us);
 assert.equal(policy.reuse(request(record,{now:us.receivedAt+86400000})).status,'hit');
});
test('KRX series uses its own zone, identity and latest-session date',()=>{
 const krClose=ms('2026-11-26T06:30:00Z');
 const session={market:'KR',source:'KRX',date:'2026-11-26',kind:'regular',verified:true,closeAt:krClose};
 const input={market:'KR',symbol:'005930.KS',schedule:session,receivedAt:krClose+300000,
  meta:{symbol:'005930.KS',currency:'KRW',exchangeName:'KSC',exchangeTimezoneName:'Asia/Seoul',
   regularMarketTime:krClose/1000,
   currentTradingPeriod:{regular:{start:sec('2026-11-26T00:00:00Z'),end:krClose/1000}}},
  timestamps:['2026-11-25','2026-11-26'].map(d=>sec(d+'T00:00:00Z')),closes:[70000,70100]};
 const result=policy.admit(input);
 assert.equal(result.status,'eligible');
 const params={market:'KR',symbol:input.symbol,latestSession:session,expectedDates:result.dates,
  record:{...result,sourceRevision:'r1',analysisVersion:'a1'},
  sourceRevision:'r1',analysisVersion:'a1',integrityVerified:true};
 assert.equal(policy.reuse(params).status,'hit');
 assert.equal(policy.reuse({...params,market:'US',latestSession:friday}).reason,'SERIES_IDENTITY');
 assert.equal(policy.admit({...input,meta:{...input.meta,exchangeName:'KOE'}}).reason,'SERIES_IDENTITY');
});
