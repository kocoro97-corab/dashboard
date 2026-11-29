/* Isolated coordinator. All calendar and source receipts must originate in a
 * trusted adapter. No network, writes, account access, or fabricated proof. */
(function(root){'use strict';
const cjs=typeof module==='object'&&module.exports;
const archive=cjs?require('./final-public-ohlcv-record-v1.js'):root.MYInvestFinalPublicOhlcvRecordV1;
const planner=cjs?require('./confirmed-history-plan-v1.js'):root.MYInvestConfirmedHistoryPlanV1;
const freshness=cjs?require('./data-freshness-policy-v1.js'):root.MYInvestDataFreshnessPolicyV1;
const date=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const time=x=>Number.isSafeInteger(x)&&x>0&&x<8640000000000000;
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:^=-]{1,128}$/.test(x);
function identity(s){return !!s&&['KR','US'].includes(s.market)&&s.currency===(s.market==='KR'?'KRW':'USD')&&token(s.symbol)&&token(s.source)&&token(s.quoteSource);}
function same(record,s){return record?.market===s.market&&record.instrument===s.symbol&&record.currency===s.currency&&record.source===s.source;}
function quoteLane(s,q,calendar,now,manual){
 if(calendar?.verified!==true||calendar.market!==s.market||!['regular','closed','extended'].includes(calendar.state)||!token(calendar.sessionId))return 'hold';
 if(calendar.state==='closed'||calendar.state==='extended'&&calendar.extendedEligible!==true)return 'defer';
 const fresh=q?.market===s.market&&q.symbol===s.symbol&&q.currency===s.currency&&q.source===s.quoteSource&&token(s.quoteSource)&&q.sessionId===calendar.sessionId&&q.session===calendar.state&&Number.isFinite(q.price)&&q.price>0&&time(q.observedAt)&&time(q.receivedAt)&&q.observedAt<=q.receivedAt&&q.receivedAt<=now&&now-q.observedAt<freshness.TTL_MS.quotes;
 return !manual&&fresh?'reuse':'refresh-quote';
}
async function decide({scope,now,calendar,history,receipt,revision,quote,manual=false,providerCanRange=false}={}){
 const hold=(reason,q='hold')=>Object.freeze({history:'hold',reason,quote:q,queries:Object.freeze([]),canonical:false});
 if(!identity(scope)||!time(now))return hold('INVALID_SCOPE');
 const q=quoteLane(scope,quote,calendar,now,manual===true);
 if(calendar?.verified!==true||calendar.market!==scope.market||!date(calendar.asOf)||!date(calendar.latestCompletedDay)||calendar.latestCompletedDay>calendar.asOf||!Array.isArray(calendar.expectedDays)||!calendar.expectedDays.length||calendar.expectedDays.at(-1)!==calendar.latestCompletedDay)return hold('CALENDAR_UNVERIFIED',q);
 const expected=Array.from(calendar.expectedDays);
 if(expected.length>1600||expected.some((d,i)=>!date(d)||(i>0&&d<=expected[i-1])))return hold('CALENDAR_UNVERIFIED',q);
 if(!same(history,scope))return hold('HISTORY_SCOPE_UNVERIFIED',q);
 // Capture trusted evidence before asynchronous digest verification.
 const boundScope={...scope},asOf=calendar.latestCompletedDay,proof=archive.safeReceipt(receipt),rev=revision?{...revision}:null,oldDigest=history.digest;
 if(!proof)return hold('HISTORY_BINDING_UNVERIFIED',q);
 // Recompute canonical digest, then bind to the independently trusted receipt.
 const saved=await archive.canonical(history);
 if(!saved||saved.digest!==oldDigest||!same(saved,boundScope)||!archive.choose({current:saved},proof))return hold('HISTORY_BINDING_UNVERIFIED',q);
 if(saved.rows.at(-1).day>asOf)return hold('HISTORY_AFTER_COMPLETED_SESSION',q);
 if(rev?.verified!==true||rev.market!==boundScope.market||rev.symbol!==boundScope.symbol||rev.source!==boundScope.source||rev.baseDigest!==saved.digest||rev.baseRevision!==saved.revision||!Number.isSafeInteger(rev.currentRevision)||rev.currentRevision<0||!['raw','split-adjusted','total-return-adjusted'].includes(rev.basis)||!token(rev.adjustmentVersion))return hold('REVISION_UNVERIFIED',q);
 let status=rev.currentRevision<saved.revision?'regressed':rev.basis!==saved.basis||rev.adjustmentVersion!==saved.adjustmentVersion?'basis-changed':rev.currentRevision===saved.revision?'same':'advance';
 // Manual means check the source revision, not a forced full history download.
 if(manual===true&&rev.manualChecked!==true)return Object.freeze({...hold('MANUAL_REVISION_CHECK_REQUIRED',q),history:'check-revision'});
 const p=planner.plan({market:boundScope.market,symbol:boundScope.symbol,asOf,knownDays:saved.rows.map(r=>r.day),expectedDays:expected,marketConfirmed:true,historyBound:true,revisionStatus:status,providerCanRange});
 return Object.freeze({history:p.action,reason:p.reason,quote:q,queries:Object.freeze(p.queries.map(Object.freeze)),canonical:false});
}
const api=Object.freeze({decide});if(cjs)module.exports=api;else root.MYInvestConfirmedHistoryQuoteLanesV1=api;
})(globalThis);
