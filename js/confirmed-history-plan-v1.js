/* Isolated design contract. No transport calls, grants, provider proof, or deployment. */
(function(root){
'use strict';
const DAY=86400000,MAX_RANGE=31,MAX_TASKS=4,MAX_HISTORY=1600;
const DAY_RE=/^\d{4}-\d\d-\d\d$/;
function epoch(date){
 if(typeof date!=='string'||!DAY_RE.test(date))return null;
 const time=Date.parse(date+'T00:00:00Z');
 return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===date?time:null;
}
function symbolValid(market,id){
 return typeof id==='string'&&(market==='KR'?/^(?:[0-9]{6}\.(?:KS|KQ)|\^KS11|\^KQ11)$/.test(id):
  market==='US'?/^[A-Z][A-Z0-9.-]{0,14}$/.test(id):false);
}
function range({market,symbol,start,end}={},asOf){
 const s=epoch(start),e=epoch(end),now=epoch(asOf);
 if(!symbolValid(market,symbol)||s===null||e===null||now===null||
  s<Date.UTC(1990,0,1)||s>e||e>now||(e-s)/DAY>=MAX_RANGE)return null;
 return Object.freeze({market,symbol,start,end});
}
const dateList=x=>Array.isArray(x)&&x.length<=MAX_HISTORY&&Array.from(x).every((d,i)=>epoch(d)!==null&&(!i||d>x[i-1]));
function plan(input={}){
 const {market,symbol,asOf,knownDays,expectedDays,marketConfirmed,historyBound,
  revisionStatus,providerCanRange}=input;
 const result=(action,reason,queries=[])=>({action,reason,queries});
 if(!symbolValid(market,symbol)||epoch(asOf)===null||
  marketConfirmed!==true||!dateList(knownDays)||!dateList(expectedDays)||
  !expectedDays.length||expectedDays.at(-1)>asOf||knownDays.at(-1)>asOf)return result('hold','UNVERIFIED_CALENDAR_OR_SCOPE');
 if(!['same','advance','unknown','regressed','basis-changed'].includes(revisionStatus))
  return result('hold','UNVERIFIED_REVISION');
 if(revisionStatus==='regressed')return result('hold','SOURCE_REVISION_REGRESSION');
 if(revisionStatus==='basis-changed')return result('review','CONFIRMED_FULL_REBUILD_REQUIRED');
 if(historyBound!==true)return result('review','BOOTSTRAP_OR_RECOVERY_REQUIRES_BINDING');
 const want=new Set(knownDays),missing=expectedDays.filter(d=>!want.has(d));
 if(!missing.length){
  return revisionStatus==='same'?result('reuse','CONFIRMED_HISTORY_UNCHANGED'):
   result('review','CORRECTION_SCOPE_UNVERIFIED');
 }
 if(providerCanRange!==true)return result('hold','PROVIDER_RANGE_UNAVAILABLE');
 // Exact missing runs, never bridge a day already stored. Non-trading gaps
 // are safe inside a run only because expected trading dates are supplied.
 const chunks=[];
 for(let i=0;i<expectedDays.length;i++){
  if(want.has(expectedDays[i]))continue;
  const start=expectedDays[i];let end=start;
  while(i+1<expectedDays.length&&!want.has(expectedDays[i+1])&&epoch(expectedDays[i+1])-epoch(start)<MAX_RANGE*DAY)
   end=expectedDays[++i];
  const q=range({market,symbol,start,end},asOf);
  if(!q||chunks.length>=MAX_TASKS)return result('review','BOUNDED_DELTA_BUDGET_EXCEEDED');
  chunks.push(q);
 }
 return result('delta',revisionStatus==='same'?'MISSING_SESSIONS':'NATIVE_DELTA_NEEDS_INDEPENDENT_BINDING',chunks);
}
// End-date/count brokers cannot be treated as generic arbitrary ranges.
// The real caller must supply a verified endpoint ceiling and date contract.
function endCountPlan(input,contract){
 const planned=plan(input);
 const result=(action,reason,queries=[])=>Object.freeze({action,reason,queries:Object.freeze(queries)});
 if(planned.action!=='delta')return result(planned.action,planned.reason);
 const cap=contract?.maxCount;
 if(contract?.verifiedEndInclusive!==true||!Number.isSafeInteger(cap)||cap<1||cap>400)
  return result('hold','END_COUNT_CONTRACT_UNVERIFIED');
 const requests=[];
 const exact=new Set(input.knownDays);
 for(const q of planned.queries){
  const days=input.expectedDays.filter(d=>d>=q.start&&d<=q.end&&!exact.has(d));
  for(let i=0;i<days.length;i+=cap){
   const expected=Object.freeze(days.slice(i,i+cap));
   if(requests.length>=MAX_TASKS)return result('review','END_COUNT_BUDGET_EXCEEDED');
   requests.push(Object.freeze({market:q.market,symbol:q.symbol,end:expected.at(-1),count:expected.length,expected}));
  }
 }
 return result('delta',planned.reason,requests);
}
// No network writes and no attestation. This design contract checks that the
// eventual authenticated response contains exactly the planned missing dates;
// trusted provider revision/basis/digest proof is still checked by the archive.
function matchEndCountDates(query,received){
 if(!Array.isArray(query?.expected)||!Array.isArray(received)||query.count!==query.expected.length||
    received.length!==query.count||query.end!==query.expected.at(-1)||!dateList(query.expected))
  return false;
 return Array.from(received).every((day,i)=>day===query.expected[i]);
}
// Offline validator for normalized broker history pages. The integrating
// adapter must bind scope/cadence and map continuation headers separately;
// successful matching does not prove the source, prices, or revision.
function matchEndCountPages(query,pages,sourceProfile){
 const limit=query?.count;
 const allowed=query?.market==='KR'?['NH-KRX-CORE','NH-UNT-CORE']:query?.market==='US'?['NH-US-CORE']:[];
 if(!allowed.includes(sourceProfile)||!symbolValid(query.market,query.symbol)||
    !Number.isSafeInteger(limit)||limit<1||limit>400||
    !Array.isArray(pages)||!pages.length||pages.length>MAX_TASKS)return false;
 const expected=query.expected;
 if(!Array.isArray(expected)||!matchEndCountDates(query,expected))return false;
 const desc=[],seen=new Set();
 let next=null;
 for(let i=0;i<pages.length;i++){
  const page=pages[i];
  if(!page||page.market!==query.market||page.symbol!==query.symbol||
     page.sourceProfile!==sourceProfile||page.session!=='core'||page.cadence!=='day'||page.requestCursor!==next||
     typeof page.hasMore!=='boolean'||!Array.isArray(page.newestFirst)||
     !page.newestFirst.length||page.newestFirst.length>limit-desc.length)return false;
  for(const day of page.newestFirst){
   if(day!==expected[limit-1-desc.length])return false;
   desc.push(day);
  }
  if(!page.hasMore){
   if(page.nextCursor!==null||i+1!==pages.length)return false;
   next=null;
  }else{
   const cursor=page.nextCursor;
   if(typeof cursor!=='string'||!cursor.trim()||cursor.length>256||seen.has(cursor))return false;
   seen.add(cursor);next=cursor;
  }
  // Once the exact planned window is covered, do not spend a call on older
  // rows. A valid continuation flag need not mean the planned run is short.
  if(desc.length===limit)return i+1===pages.length;
 }
 return false;
}
// A compatible alternative remains a separately attributed observation.
// This planner cannot provide source authority, promote a record, or route a
// request. Trusted provider contracts and corporate-action proof are inputs.
function fallbackComparison(query,primary,alternate,reason){
 const result=(status,reason)=>Object.freeze({status,reason});
 if(!['MISSING_SESSIONS','SOURCE_UNAVAILABLE','SOURCE_PARTIAL'].includes(reason))
  return result('preserve','PRIMARY_FAILURE_NOT_ELIGIBLE');
 const keys=['open','high','low','close','volume'];
 const safeLabel=s=>typeof s==='string'&&/^[A-Za-z0-9:._-]{1,96}$/.test(s);
 function scope(p){
  return !!(p?.bindingVerified===true&&p.calendarVerified===true&&p.basisVerified===true&&
   p.market===query?.market&&p.symbol===query?.symbol&&symbolValid(p.market,p.symbol)&&
   p.currency===(p.market==='KR'?'KRW':'USD')&&p.session==='core'&&p.cadence==='1d'&&
   safeLabel(p.provider)&&safeLabel(p.listing)&&safeLabel(p.venue)&&safeLabel(p.adjustmentVersion)&&
   ['raw','split-adjusted','total-return-adjusted'].includes(p.basis));
 }
 if(!scope(primary)||!scope(alternate)||primary.provider===alternate.provider||
    ['listing','venue','currency','basis','adjustmentVersion'].some(k=>primary[k]!==alternate[k]))
  return result('preserve','CROSS_SOURCE_SCOPE_UNVERIFIED');
 if(!Array.isArray(query.expected)||!query.expected.length||query.expected.length>MAX_RANGE||
    query.end!==query.expected.at(-1)||!dateList(query.expected)||
    !range({market:query.market,symbol:query.symbol,start:query.expected[0],end:query.end},query.asOf))
  return result('preserve','WINDOW_UNVERIFIED');
 function rowsOf(p,bound){
  const rows=p.rows;
  if(!Array.isArray(rows)||!rows.length||rows.length>MAX_HISTORY||
     !dateList(Array.from(rows,r=>r?.day))||rows.at(-1).day>bound)return null;
  if(rows.some(r=>keys.some(k=>!Number.isFinite(r[k])||(k==='volume'?r[k]<0:r[k]<=0))||
     r.high<Math.max(r.open,r.close,r.low)||r.low>Math.min(r.open,r.close,r.high)))return null;
  return new Map(rows.map(r=>[r.day,r]));
 }
 const old=rowsOf(primary,query.asOf),sample=rowsOf(alternate,query.end);
 if(!old||!sample)return result('preserve','INVALID_BAR');
 const expected=new Set(query.expected);
 if(query.expected.some(d=>old.has(d)||!sample.has(d)))
  return result('preserve','INCOMPLETE_OR_OVERLAPPING_DELTA');
 let anchors=0;
 for(const [day,row] of sample){
  if(expected.has(day))continue;
  const saved=old.get(day);
  if(!saved||day>=query.expected[0]||keys.some(k=>row[k]!==saved[k]))
   return result('preserve','OVERLAP_DISAGREES');
  anchors++;
 }
 if(anchors<2)return result('preserve','INSUFFICIENT_OVERLAP');
 return result('comparison-only','ALTERNATE_EVIDENCE_NOT_CANONICAL');
}
const api=Object.freeze({range,plan,endCountPlan,matchEndCountDates,matchEndCountPages,fallbackComparison,MAX_RANGE,MAX_TASKS});
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestConfirmedHistoryPlanV1=api;
})(globalThis);
