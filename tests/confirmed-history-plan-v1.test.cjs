const {test}=require('node:test'),assert=require('node:assert/strict'),p=require('../js/confirmed-history-plan-v1');
const q={market:'US',symbol:'SPY',asOf:'2026-11-29',knownDays:['2026-11-23','2026-11-25'],
 expectedDays:['2026-11-23','2026-11-24','2026-11-25','2026-11-27'],marketConfirmed:true,
 historyBound:true,revisionStatus:'same',providerCanRange:true};
test('calendar proof, identity and source revision are independent; no fabricated manifest or broad fallback',()=>{
 assert.equal(p.plan({...q,marketConfirmed:false}).action,'hold');
 assert.equal(p.plan({...q,revisionStatus:'regressed'}).action,'hold');
 assert.equal(p.plan({...q,revisionStatus:'basis-changed'}).action,'review');
 assert.equal(p.plan({...q,providerCanRange:false}).reason,'PROVIDER_RANGE_UNAVAILABLE');
 assert.equal(p.plan({...q,knownDays:q.expectedDays}).action,'reuse');
 assert.equal(p.plan({...q,knownDays:q.expectedDays,revisionStatus:'unknown'}).action,'review');
 assert.deepEqual(p.plan(q).queries.map(x=>[x.start,x.end]),[['2026-11-24','2026-11-24'],['2026-11-27','2026-11-27']]);
});
test('rejects non-daily scope, ambiguous dates, future, reversed or overlong bounds',()=>{
 for(const a of [{start:'2026-02-30',end:'2026-11-27'},{start:'2026-11-27',end:'2026-11-26'},
 {start:'2026-11-26',end:'2026-11-30'},{start:'2026-10-20',end:'2026-11-23'},
 {start:'2026-11-26',end:'2026-11-27',symbol:'https://host/SPY'}])
  assert.equal(p.range({...q,...a},q.asOf),null);
});
test('mobile return gates visible symbols and does not collapse account calendar into quote TTL',()=>{
 const f=require('../js/data-freshness-policy-v1');
 const now=Date.parse('2026-11-27T00:01:00+09:00');
 assert.deepEqual(f.resumeMarketSymbols(['SPY','SPY','TICK','k3','^KS11','KRW=X'],
  {SPY:now-29999,'^KS11':now-60000},now),['^KS11','KRW=X']);
 assert.equal(f.balanceRefreshDue(now-66000,now),true);
 assert.equal(f.balanceRefreshDue(now-59000,now),false);
 assert.equal(f.balanceRefreshDue(0,now),false);
});

test('verified inclusive end-date/count uses exact missing trading days, not calendar days',()=>{
 const plan=p.endCountPlan({...q,knownDays:[],expectedDays:q.expectedDays},{verifiedEndInclusive:true,maxCount:2});
 assert.deepEqual(plan.queries.map(x=>[x.end,x.count,x.expected]),[
  ['2026-11-24',2,['2026-11-23','2026-11-24']],['2026-11-27',2,['2026-11-25','2026-11-27']]]);
 const last=plan.queries[1];
 assert.equal(p.matchEndCountDates(last,last.expected),true);
 assert.equal(p.matchEndCountDates(last,Array(2)),false);
 assert.equal(p.plan({...q,knownDays:['2026-12-30']}).action,'hold');
 assert.equal(p.plan({...q,knownDays:Array(2)}).action,'hold');
 for(const alt of [['2026-11-27','2026-11-25'],['2026-11-25'],['2026-11-25','2026-11-26'],['2026-11-25','2026-11-25']])
  assert.equal(p.matchEndCountDates(last,alt),false);
 assert.equal(p.endCountPlan(q,{verifiedEndInclusive:false,maxCount:10}).action,'hold');
});
test('missing capability or issued chunk budget never selects an unbounded alternative',()=>{
 const days=['2026-11-20',...q.expectedDays];
 const data={...q,knownDays:[],expectedDays:days};
 for(const contract of [{verifiedEndInclusive:true,maxCount:NaN},{verifiedEndInclusive:true,maxCount:401},null])
  assert.equal(p.endCountPlan(data,contract).action,'hold');
 assert.deepEqual(p.endCountPlan(data,{verifiedEndInclusive:true,maxCount:1}),{action:'review',reason:'END_COUNT_BUDGET_EXCEEDED',queries:[]});
 assert.equal(p.endCountPlan({...q,revisionStatus:'regressed'},{verifiedEndInclusive:true,maxCount:10}).action,'hold');
});
test('broker pages must cover the exact planned window in newest-first order; no tick or integrated/core mix-up',()=>{
 const query={market:'KR',symbol:'005930.KS',end:'2026-09-15',count:3,
  expected:['2026-09-11','2026-09-14','2026-09-15']};
 const first={market:query.market,symbol:query.symbol,session:'core',cadence:'day',
  sourceProfile:'NH-UNT-CORE',requestCursor:null,hasMore:true,nextCursor:'fixture:2',newestFirst:['2026-09-15','2026-09-14']};
 const page2={...first,requestCursor:'fixture:2',hasMore:false,nextCursor:null,newestFirst:['2026-09-11']};
 assert.equal(p.matchEndCountPages(query,[first,page2],'NH-UNT-CORE'),true);
 assert.equal(p.matchEndCountPages(query,[first,{...page2,hasMore:true,nextCursor:'fixture:3'}],'NH-UNT-CORE'),true);
 for(const pages of [[first],[{...first,hasMore:false,nextCursor:null}],  // successful but truncated UNT-like response
  [first,{...page2,hasMore:true,nextCursor:'fixture:2'}],
  [first,{...page2,sourceProfile:'NH-KRX-CORE'}],[first,{...page2,requestCursor:null}],[first,{...page2,session:'overnight'}],
  [first,{...page2,newestFirst:['2026-09-14']}],[first,{...page2,newestFirst:['2026-09-11','2026-09-10']}],
  [{...first,newestFirst:['2026-09-14','2026-09-15']},page2],
  [first,{...page2,hasMore:true,nextCursor:'fixture:3'},page2],
  [{...first,hasMore:false},page2],Array(5).fill(first)])
  assert.equal(p.matchEndCountPages(query,pages,'NH-UNT-CORE'),false);
 const us={...query,market:'US',symbol:'SPY'},usPage={...first,market:'US',symbol:'SPY',
  sourceProfile:'NH-US-CORE',hasMore:false,nextCursor:null,newestFirst:[...us.expected].reverse()};
 assert.equal(p.matchEndCountPages(us,[usPage],'NH-US-CORE'),true);
 assert.equal(p.matchEndCountPages(us,[{...usPage,cadence:'tick'}],'NH-US-CORE'),false);
 assert.equal(p.matchEndCountPages(us,[{...usPage,session:'extended'}],'NH-US-CORE'),false);
});
test('NYSE Arca overnight launch does not move the core clock or core calendar date across New York midnight',()=>{
 const {marketAt}=require('../js/market-session-context-v1');
 const {localDay}=require('../js/exchange-session-proof');
 const {session}=require('../js/sector-closed-preview-v1');
 // NYSE Arca RM-26-08 (2026-11-10). This fixture does not enable overnight data.
 const slices=[
  ['2026-12-07T01:59:59Z','2026-12-06',true],['2026-12-07T02:00:00Z','2026-12-06',true],
  ['2026-12-07T04:59:59Z','2026-12-06',true],['2026-12-07T05:00:00Z','2026-12-07',true],
  ['2026-12-07T14:30:00Z','2026-12-07',false]];
 for(const [stamp,local,prior] of slices){
  const now=Date.parse(stamp),core=marketAt(now,'US');
  assert.equal(localDay(now,'America/New_York'),local);
  assert.equal(core.regularClockWindow,!prior);
  assert.equal(core.tradingOpenConfirmed,false);
  assert.equal(session('US',now)?.date??null,prior?'2026-12-04':null);
 }
});
test('fallback bars are never promoted or merged solely on successful data, scope or overlap',()=>{
 const query={market:'US',symbol:'SPY',asOf:'2026-11-27',end:'2026-11-27',expected:['2026-11-27']};
 const bar=(day,close=100)=>({day,open:99,high:105,low:98,close,volume:3100});
 const p1={market:'US',symbol:'SPY',listing:'US:ARCX:SPY',venue:'ARCX',currency:'USD',session:'core',cadence:'1d',
  provider:'fixture-primary',adjustmentVersion:'fixture-adjust-tags-3',basis:'split-adjusted',
  bindingVerified:true,calendarVerified:true,basisVerified:true,
  rows:[bar('2026-11-24'),bar('2026-11-25')]};
 const p2={...p1,provider:'fixture-alternate',rows:[...p1.rows,bar('2026-11-27',103)]};
 const before=structuredClone([p1,p2]);
 assert.deepEqual(p.fallbackComparison(query,p1,p2,'SOURCE_UNAVAILABLE'),
  {status:'comparison-only',reason:'ALTERNATE_EVIDENCE_NOT_CANONICAL'});
 for(const extra of [{listing:'US:XNAS:SPY'},{venue:'XNAS'},{currency:'KRW'},{basis:'raw'},
  {adjustmentVersion:'fixture-adjust-tags-4'},{basisVerified:false},{bindingVerified:false},
  {session:'overnight'},{calendarVerified:false},{cadence:'tick'},{provider:p1.provider},{symbol:'SPX'}])
  assert.equal(p.fallbackComparison(query,p1,{...p2,...extra},'SOURCE_PARTIAL').reason,'CROSS_SOURCE_SCOPE_UNVERIFIED');
 for(const [rows,reason] of [
  [[bar('2026-11-27')],'INSUFFICIENT_OVERLAP'],
  [[bar('2026-11-25'),bar('2026-11-27')],'INSUFFICIENT_OVERLAP'],
  [[bar('2026-11-24'),bar('2026-11-25',101),bar('2026-11-27')],'OVERLAP_DISAGREES'],
  [[bar('2026-11-24'),{...bar('2026-11-25'),volume:3200},bar('2026-11-27')],'OVERLAP_DISAGREES'],
  [[bar('2026-11-24'),bar('2026-11-26'),bar('2026-11-27')],'OVERLAP_DISAGREES'],
  [[bar('2026-11-24'),bar('2026-11-25'),bar('2026-11-26')],'INCOMPLETE_OR_OVERLAPPING_DELTA'],
  [[bar('2026-11-24'),bar('2026-11-25'),bar('2026-11-27'),bar('2026-11-30')],'INVALID_BAR'],
  [[bar('2026-11-24'),bar('2026-11-25'),{...bar('2026-11-27'),open:1000}],'INVALID_BAR']])
  assert.equal(p.fallbackComparison(query,p1,{...p2,rows},'MISSING_SESSIONS').reason,reason);
 assert.equal(p.fallbackComparison(query,{...p1,rows:p2.rows},p2,'MISSING_SESSIONS').reason,'INCOMPLETE_OR_OVERLAPPING_DELTA');
 for(const failure of ['AUTH_REQUIRED','SOURCE_REVISION_REGRESSION','UNKNOWN_REVISION','BASIS_CHANGED'])
  assert.equal(p.fallbackComparison(query,p1,p2,failure).reason,'PRIMARY_FAILURE_NOT_ELIGIBLE');
 assert.equal(p.fallbackComparison({...query,asOf:'2026-11-26'},p1,p2,'MISSING_SESSIONS').reason,'WINDOW_UNVERIFIED');
 assert.equal(p.fallbackComparison({...query,asOf:'2026-11-30'},{...p1,rows:[...p1.rows,bar('2026-11-30')]},p2,'MISSING_SESSIONS').status,'comparison-only');
 assert.deepEqual([p1,p2],before);
});
