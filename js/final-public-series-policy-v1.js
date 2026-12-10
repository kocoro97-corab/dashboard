/* Pure eligibility rules. Not wired to a cache or an exchange feed. */
(function(root){
'use strict';
const proof=typeof module==='object'&&module.exports?require('./exchange-session-proof.js'):root.MYInvestExchangeSessionProof;
const ZONES=Object.freeze({KR:'Asia/Seoul',US:'America/New_York'});
const SOURCES=Object.freeze({KR:['KRX'],US:['NYSE','NASDAQ']});
const DAY=/^\d{4}-\d{2}-\d{2}$/;
const validDay=s=>typeof s==='string'&&DAY.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const millis=n=>Number.isSafeInteger(n)&&n>0&&n<8640000000000000;
const rev=s=>typeof s==='string'&&/^[A-Za-z0-9._:-]{1,96}$/.test(s);
const reject=reason=>({status:'miss',reason});
const EXPECTED_CURRENCY={KR:'KRW',US:'USD'};
const positiveSeries=values=>Array.isArray(values)&&Array.from(values).every(v=>Number.isFinite(v)&&v>0);
function matchesExchange(meta,market,symbol){
 const exchange=meta?.exchangeName;
 if(market==='US')return /^(?:NYQ|NMS|NGM|NCM|PCX|ASE|BTS)$/.test(exchange||'')&&
  ['ETF','EQUITY'].includes(meta.instrumentType);
 if(symbol.endsWith('.KQ')||symbol==='^KQ11')return /^(?:KOE|KOSDAQ)$/.test(exchange||'');
 return /^(?:KSC|KOSPI|KRX|SEOUL)$/.test(exchange||'');
}
// Compatibility export; there is one authoritative table.
const freshness=typeof module==='object'&&module.exports?require('./data-freshness-policy-v1.js'):root.MYInvestDataFreshnessPolicyV1;
const TTL_MS=freshness?.TTL_MS;
function officialSession(schedule,market){
 if(!ZONES[market]||schedule?.market!==market||schedule.verified!==true||
    !SOURCES[market].includes(schedule.source)||!validDay(schedule.date))return false;
 if(['Sat','Sun'].includes(new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'short'}).format(new Date(schedule.date))))return false;
 if(schedule.kind==='closed')return schedule.closeAt===null;
 return ['regular','early-close'].includes(schedule.kind)&&millis(schedule.closeAt)&&
  proof.localDay(schedule.closeAt,ZONES[market])===schedule.date;
}
function symbolForMarket(symbol,market){
 return typeof symbol==='string'&&(market==='KR'?/^(?:\^K[QS]11|[0-9][0-9A-Z]{5}\.K[SQ])$/:/^[A-Z][A-Z0-9.-]{0,14}$/).test(symbol);
}
function admit({market,symbol,schedule,receivedAt,meta,timestamps,closes}={}){
 if(!officialSession(schedule,market)||schedule.kind==='closed')return reject('NO_VERIFIED_OPEN_SESSION');
 if(!symbolForMarket(symbol,market)||meta?.symbol!==symbol||
    meta.currency!==EXPECTED_CURRENCY[market]||meta.exchangeTimezoneName!==ZONES[market]||!matchesExchange(meta,market,symbol))
  return reject('SERIES_IDENTITY');
 if(!millis(receivedAt)||!Array.isArray(timestamps)||!Array.isArray(closes)||
    timestamps.length!==closes.length||timestamps.length<2||timestamps.length>400||
    !positiveSeries(closes))return reject('SERIES_VALUES');
 const regular=meta.currentTradingPeriod?.regular;
 if(!Number.isSafeInteger(regular?.start)||!Number.isSafeInteger(regular?.end)||
    regular.start>=regular.end||proof.localDay(regular.start*1000,ZONES[market])!==schedule.date||
    regular.end*1000!==schedule.closeAt)return reject('PROVIDER_CLOSE_CONFLICT');
 const observed=meta.regularMarketTime;
 if(receivedAt<schedule.closeAt+300000||!Number.isSafeInteger(observed)||
    observed*1000>receivedAt||observed<regular.end-900||observed>regular.end+300||
    timestamps.at(-1)>observed)return reject('PROVIDER_CLOSE_UNCONFIRMED');
 const verified=proof.infer({market,meta,timestamps,now:receivedAt});
 if(verified.status!=='ready'||verified.asOf!==schedule.date||
    verified.closedDates.length!==timestamps.length||verified.openDates.length)
  return reject('UNPROVEN_TRADING_DATES');
 return {status:'eligible',sessionDate:schedule.date,
  identity:Object.freeze({market,symbol,currency:meta.currency,provider:'yahoo-chart',interval:'1d'}),
  dates:Object.freeze([...verified.closedDates]),closes:Object.freeze([...closes])};
}
function reuse({record,market,symbol,latestSession,expectedDates,sourceRevision,analysisVersion,
               integrityVerified=false,force=false}={}){
 if(force)return reject('MANUAL_REFRESH');
 if(!officialSession(latestSession,market)||latestSession.kind==='closed')return reject('LATEST_SESSION_UNKNOWN');
 if(integrityVerified!==true)return reject('INTEGRITY_UNVERIFIED');
 if(record?.status!=='eligible'||record.identity?.market!==market||record.identity?.symbol!==symbol||
    record.identity?.currency!==EXPECTED_CURRENCY[market]||record.identity?.provider!=='yahoo-chart'||
    record.identity?.interval!=='1d'||!symbolForMarket(symbol,market))return reject('SERIES_IDENTITY');
 if(record.sessionDate!==latestSession.date)return reject('SESSION_CHANGED');
 if(!rev(sourceRevision)||record.sourceRevision!==sourceRevision)return reject('SOURCE_REVISION_CHANGED');
 if(!rev(analysisVersion)||record.analysisVersion!==analysisVersion)return reject('ANALYSIS_VERSION_CHANGED');
 if(!Array.isArray(expectedDates)||expectedDates.length<2||expectedDates.length>400||
    !Array.isArray(record.dates)||!Array.isArray(record.closes)||record.dates.length!==record.closes.length||
    record.dates.length<expectedDates.length||record.dates.length>400||
    Array.from(record.dates).some((d,i)=>!validDay(d)||(i>0&&d<=record.dates[i-1]))||
    !positiveSeries(record.closes)||
    expectedDates.at(-1)!==latestSession.date||
    Array.from(expectedDates).some((d,i)=>d!==record.dates[record.dates.length-expectedDates.length+i]))
  return reject('COVERAGE_INCOMPLETE');
 return {status:'hit',sessionDate:record.sessionDate};
}
const api=Object.freeze({officialSession,admit,reuse,TTL_MS});
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestFinalPublicSeriesPolicyV1=api;
})(globalThis);
