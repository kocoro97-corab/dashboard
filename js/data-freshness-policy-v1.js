/* MY INVEST V2: decisions only. No I/O, timers, storage or account identifiers. */
(function(root){
'use strict';
const SECOND=1000,MINUTE=60*SECOND,DAY=24*60*MINUTE;
const TIMINGS={indices:MINUTE,quotes:30*SECOND,industryDay:MINUTE,
 swing5:10*MINUTE,swing20:20*MINUTE,swing60:30*MINUTE,global:5*MINUTE,strategyAnalysis:5*MINUTE,news:5*MINUTE,
 fxFutures:MINUTE,instrumentMetadata:DAY,accountHoldings:DAY,sectorHistory:10*MINUTE};
const TTL_MS=Object.freeze({...TIMINGS,extendedQuotes:TIMINGS.quotes,fx:TIMINGS.fxFutures,
 futures:TIMINGS.fxFutures,disclosures:TIMINGS.news});
const FINAL=new Set(['finalDaily','finalAnalysis']);
const validTime=t=>Number.isSafeInteger(t)&&t>=0&&t<8640000000000000;
const validId=t=>typeof t==='string'&&/^[A-Za-z0-9._:^=-]{1,128}$/.test(t);
const ttl=category=>Object.hasOwn(TTL_MS,category)?TTL_MS[category]:null;
function level(options={}){
 const {category,now,verifiedAt,integrity,currentScope,storedScope,
  expectedRevision,storedRevision,marketState}=options;
 if((ttl(category)===null&&!FINAL.has(category))||!validTime(now)||!validId(currentScope))return 'unknown';
 if(integrity!==true||storedScope!==currentScope||!validTime(verifiedAt)||verifiedAt>now)return 'unverified';
 if(expectedRevision!==undefined&&(!validId(expectedRevision)||expectedRevision!==storedRevision))return 'changed';
 if(FINAL.has(category))return validId(expectedRevision)&&expectedRevision===storedRevision?'final':'unverified';
 if(category!=='accountHoldings'&&category!=='instrumentMetadata'&&!['regular','extended','closed','unknown'].includes(marketState))return 'unknown';
 // During closure, a prior active snapshot may be shown dated, not as the most
 // recent confirmed close. This never makes the active snapshot final.
 return now-verifiedAt<ttl(category)?'fresh':'expired';
}
// The caller passes independently determined session state for the selected
// region or venue. Equity closure never implies FX/futures/news closure.
function lane(category){
 if(['news','disclosures','instrumentMetadata'].includes(category))return 'continuous';
 if(['fxFutures','fx','futures'].includes(category))return 'own-venue';
 if(category==='extendedQuotes')return 'extended';
 return 'regular';
}
function request(options={}){
 const {category,trigger,authorized,marketState,hasAuthoritativeDelta,ageIndependentProof,
  venueState='unknown',extendedEligible=false}=options;
 const status=level({...options,marketState:marketState??'unknown'});
 if(status==='unknown'||!['entry','automatic','manual','reload'].includes(trigger))return 'blocked';
 if(category==='accountHoldings'&&authorized!==true)return 'blocked';
 if(trigger==='manual')return 'revalidate';
 if(status==='final'&&ageIndependentProof===true&&hasAuthoritativeDelta!==true)return 'reuse';
 if(FINAL.has(category))return 'revalidate';
 if(category==='accountHoldings')return status==='fresh'?'reuse':'revalidate';
 if(hasAuthoritativeDelta===true)return 'revalidate';
 const feed=lane(category);
 if(feed==='extended'&&!(marketState==='extended'&&extendedEligible===true))return 'defer';
 if(feed==='own-venue'&&venueState==='closed')return 'defer';
 if(feed==='regular'&&marketState!=='regular')return 'defer';
 return status==='fresh'?'reuse':'revalidate';
}
function storage({category,verified,versionChanged,publicOnly,finalProof,userScoped}={}){
 if((ttl(category)===null&&!FINAL.has(category))||verified!==true)return 'skip';
 if(category==='accountHoldings')return userScoped===true&&versionChanged===true?'private-only':'skip';
 if(publicOnly!==true||versionChanged!==true||!FINAL.has(category)||finalProof!==true)return 'skip';
 return 'save-confirmed';
}
function analysis({verified,changedInputs=[],affectedKeys=[],impactVerified=false,alreadyComputed=false,
                   sourceHash,previousSourceHash,methodVersion,previousMethodVersion}={}){
 if(verified!==true||!Array.isArray(changedInputs)||!Array.isArray(affectedKeys)||
    !changedInputs.every(validId)||!affectedKeys.every(validId))return 'withhold';
 if(!alreadyComputed)return 'compute';
 const hasHashes=sourceHash!==undefined||previousSourceHash!==undefined;
 const hashOK=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
 if(hasHashes&&(!hashOK(sourceHash)||!hashOK(previousSourceHash)))return 'withhold';
 const hasMethod=methodVersion!==undefined||previousMethodVersion!==undefined;
 if(hasMethod&&(!validId(methodVersion)||!validId(previousMethodVersion)))return 'withhold';
 if(hasMethod&&methodVersion!==previousMethodVersion)return 'compute';
 const changed=changedInputs.length>0||hasHashes&&sourceHash!==previousSourceHash;
 if(!changed)return 'reuse';
 if(affectedKeys.length)return 'recompute-affected';
 return impactVerified===true?'reuse':'withhold';
}
function screen({revision,shownRevision,verified,datedPrevious,waiting,failed}={}){
 if(verified===true&&validId(revision)&&revision!==shownRevision)return 'replace-verified';
 if(verified===true&&validId(revision)&&revision===shownRevision)return 'keep-verified';
 if(datedPrevious===true)return failed===true?'previous-failed':waiting===true?'previous-updating':'previous-only';
 return waiting===true?'loading':'unavailable';
}
function observationScope(market,now=Date.now()){
 if(!['KR','US'].includes(market)||!validTime(now))return null;
 const zone=market==='KR'?'Asia/Seoul':'America/New_York';
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',
  day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]));
 const minute=Number(parts.hour)*60+Number(parts.minute);
 // Clock partition, not an assertion of open/closed status. Avoid using a
 // cache created before a normal close or common US early-close boundary.
 const edges=market==='KR'?[540,930,960,1200]:[570,780,960,1200];
 return market+':'+parts.year+'-'+parts.month+'-'+parts.day+':'+edges.filter(x=>minute>=x).length;
}
function ageExpired(observedAt,maxAge,now=Date.now()){
 return !validTime(observedAt)||observedAt===0||!validTime(now)||now<observedAt||!Number.isFinite(maxAge)||maxAge<=0||now-observedAt>=maxAge;
}
function marketQuoteTtl(id){
 if(id==='k3'||id==='k4'||typeof id==='string'&&id.includes('='))return TTL_MS.fxFutures;
 if(typeof id==='string'&&(id.startsWith('^')||id==='DX-Y.NYB'))return TTL_MS.indices;
 return TTL_MS.quotes;
}
function resumeMarketSymbols(requested,received,now=Date.now(),{publicFutures=false}={}){
 if(!Array.isArray(requested))return [];
 return [...new Set(requested)].filter(id=>typeof id==='string'&&
   (id==='k3'||id==='k4'?publicFutures===true:/^[A-Z0-9^][A-Z0-9.=-]{0,31}$/.test(id)&&id!=='TICK')&&
   ageExpired(received?.[id],marketQuoteTtl(id),now)).slice(0,24);
}
// A dated receipt supports view reuse, not a claim of close/finality.
function marketQuoteRequest({id,category,marketState='unknown',received,usable,force=false,now=Date.now(),finalClose}={}){
 if(!force&&marketState==='closed'&&['indices','quotes'].includes(category)&&
   finalClose?.displayAuthorized===true&&validTime(finalClose.until)&&now<finalClose.until&&
   validId(finalClose.expectedTradingDay)&&finalClose.tradingDay===finalClose.expectedTradingDay&&
   Number.isSafeInteger(finalClose.revision)&&finalClose.revision>0&&
   Number.isSafeInteger(finalClose.expectedRevision)&&finalClose.expectedRevision>0&&
   savedMarketUse({category:'finalDaily',now,observedAt:finalClose.closeAt,receivedAt:finalClose.verifiedAt,
     integrity:finalClose.integrity,scopeMatches:finalClose.scopeMatches,finalRevision:String(finalClose.revision),
     expectedRevision:String(finalClose.expectedRevision),hasAuthoritativeDelta:finalClose.hasAuthoritativeDelta}).refresh==='reuse')
  return 'reuse-final';
 const maxAge=marketQuoteTtl(id);
 if(force||usable!==true||!validTime(received)||received===0||received>now)return 'revalidate';
 if(!['regular','closed','extended'].includes(marketState)||!['indices','quotes'].includes(category))
  return ageExpired(received,maxAge,now)?'revalidate':'reuse';
 const decision=request({category,trigger:'automatic',now,marketState,verifiedAt:received,
   integrity:true,currentScope:'market-quote',storedScope:'market-quote'});
 // Preserve the original per-symbol TTL during an ordinary open session.
 return decision==='defer'?'defer':ageExpired(received,maxAge,now)?'revalidate':'reuse';
}
// Storage cadence describes the collector, never the age of a market value.
function savedMarketUse({category,now,observedAt,receivedAt,storedAt=null,marketState='unknown',venueState='unknown',
 integrity=false,scopeMatches=false,finalRevision,expectedRevision,hasAuthoritativeDelta=false,trigger='automatic',
 purpose='display'}={}){
 const result=(display,refresh,analysis)=>Object.freeze({display,refresh,analysis});
 if(!validTime(now)||!validTime(observedAt)||observedAt===0||!validTime(receivedAt)||observedAt>receivedAt||receivedAt>now||
    storedAt!==null&&(!validTime(storedAt)||storedAt<receivedAt||storedAt>now)||!integrity||!scopeMatches)
  return result('unverified','missing','withhold');
 if(!['display','day','swing'].includes(purpose)||!['entry','automatic','reload','manual'].includes(trigger))
  return result('unverified','missing','withhold');
 const confirmed=FINAL.has(category)&&validId(expectedRevision)&&finalRevision===expectedRevision&&!hasAuthoritativeDelta;
 if(confirmed)return result('final',trigger==='manual'?'revalidate':'reuse',purpose==='swing'?'historical-input':'withhold');
 if(FINAL.has(category))return result('dated','revalidate','withhold');
 const max=category==='quotes'||category==='extendedQuotes'?TTL_MS.quotes:
           ['indices','fx','futures','fxFutures'].includes(category)?ttl(category):null;
 if(max===null)return result('dated','revalidate','withhold');
 const decision=request({category,now,verifiedAt:observedAt,storedScope:'saved-quote',currentScope:'saved-quote',
  integrity:true,marketState,venueState,hasAuthoritativeDelta,trigger,extendedEligible:marketState==='extended'});
 const fresh=!ageExpired(observedAt,max,now)&&decision==='reuse';
 return result(fresh?'live-compatible':'dated',decision==='reuse'&&!fresh?'revalidate':decision,
  fresh&&purpose==='day'?'intraday-input':'withhold');
}
function balanceRefreshDue(received,now=Date.now()){
 if(!validTime(received)||received===0||!validTime(now)||now<received)return false;
 const kst=9*60*60*1000;
 return Math.floor((now+kst)/DAY)>Math.floor((received+kst)/DAY);
}
/* 장이 끝난 뒤 받은 일봉은 다음 정규장이 열릴 때까지 바뀌지 않는다. 그때까지 다시 묻지 않아도 되는 시각을 돌려준다(아니면 0).
 * 조건을 모두 갖춘 것만 인정하고, 하나라도 확인되지 않으면 0이라 평소처럼 5분마다 다시 확인한다.
 *  1) 마지막 봉이 '가장 최근에 끝난 거래일'의 봉이고, 원천이 그 봉을 마감된 봉으로 알려 왔다(진행 중 봉 없음).
 *  2) 받은 때가 장중이 아니고, 그 거래일 당일이면 현지 17시 뒤다(한국 15:30, 미국 16:00 마감 직후의 덜 굳은 값과 조기 폐장·늦은 마감을 피함).
 * 휴장일 달력에 없는 휴일은 거래일로 본다. 그러면 마지막 봉이 맞지 않아 인정되지 않을 뿐, 옛 값이 굳지는 않는다. */
const ZONES={KR:'Asia/Seoul',US:'America/New_York'},OPEN={KR:540,US:570},SETTLED=1020,PUBLISH=480,clocks={};
const dayText=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v);
function localClock(market,at){
 const f=clocks[market]??=new Intl.DateTimeFormat('en-GB',{timeZone:ZONES[market],year:'numeric',month:'2-digit',
  day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const p=Object.fromEntries(f.formatToParts(at).map(x=>[x.type,x.value]));
 return {day:p.year+'-'+p.month+'-'+p.day,minute:Number(p.hour)*60+Number(p.minute)};
}
const shift=(day,n)=>new Date(Date.parse(day+'T00:00:00Z')+n*DAY).toISOString().slice(0,10);
// 2027년 KRX 휴장일은 거래소 규정으로 뽑은 날(basis:'krx-rule')이라 공지 전이지만 다시 묻기를 아끼는 데에는 쓴다.
const closures=new Map();
function closedDays(market,year){
 const calendar=market==='KR'?root.MYInvestKoreanHolidays:root.MYInvestMarketHolidays,key=market+year,hit=closures.get(key);
 if(hit&&hit.calendar===calendar)return hit.days;
 const kind=market==='KR'?'closeKRX':'holidayUS';let days=new Set();
 try{days=new Set((calendar?.list?.(year)||[]).filter(e=>(e?.verified===true||e?.basis==='krx-rule')&&e.category===kind).map(e=>e.date))}catch{}
 closures.set(key,{calendar,days});return days;
}
function tradingDay(market,day){
 const w=new Date(day+'T00:00:00Z').getUTCDay();
 return w!==0&&w!==6&&!closedDays(market,Number(day.slice(0,4))).has(day);
}
function tradingDayFrom(market,day,step){
 for(let i=0;i<15;i++,day=shift(day,step))if(tradingDay(market,day))return day;
 return null;
}
// 현지 날짜·분을 실제 시각으로. 서머타임은 한 번 되짚어 맞춘다.
function instantOf(market,day,minute){
 const base=Date.parse(day+'T00:00:00Z')+minute*MINUTE;let at=base-(market==='KR'?9:-5)*60*MINUTE;
 const got=localClock(market,at),off=Date.parse(got.day+'T00:00:00Z')+got.minute*MINUTE-base;
 return at-off;
}
function settledUntil(analysis){
 const at=analysis?.receivedAt,p=analysis?.sessionProof;
 const market=/^[0-9][0-9A-Z]{5}$/.test(analysis?.symbol)?'KR':'US',last=p?.closedDates?.at?.(-1);
 if(typeof analysis?.symbol!=='string'||!validTime(at)||at===0||p?.status!=='ready'||p.zone!==ZONES[market]||
   !Array.isArray(p.openDates)||p.openDates.length||!dayText(last)||p.dates?.at?.(-1)!==last)return 0;
 const got=localClock(market,at),trading=tradingDay(market,got.day);
 if(trading&&got.minute>=OPEN[market]&&got.minute<SETTLED)return 0;
 const after=trading&&got.minute>=SETTLED;
 if(last!==(after?got.day:tradingDayFrom(market,shift(got.day,-1),-1)))return 0;
 const next=tradingDayFrom(market,trading&&!after?got.day:shift(got.day,1),1);
 return next?instantOf(market,next,OPEN[market]):0;
}
// 종목 분석을 다시 묻지 않아도 되는 시각: 보통 5분, 위 조건을 갖춘 마감 자료는 다음 장 시작까지.
function analysisUntil(analysis){
 const at=analysis?.receivedAt;if(!validTime(at)||at===0)return 0;
 return Math.max(at+TTL_MS.strategyAnalysis,settledUntil(analysis));
}
// 서버에 저장된 국내 일봉은 거래일 '다음 날' 아침 8시 뒤에 하루치가 더해진다(금요일 봉은 토요일 아침, 휴일 전날 봉은 휴일 아침).
// 지금 있을 수 있는 마지막 날까지 이미 받았으면 그다음 거래일 봉이 더해질 때까지 그대로 쓴다. 모자라면 0.
function savedSeriesUntil(lastDay,at){
 if(!dayText(lastDay)||!validTime(at)||at===0)return 0;
 const got=localClock('KR',at),newest=tradingDayFrom('KR',shift(got.day,got.minute>=PUBLISH?-1:-2),-1);
 if(!newest||lastDay<newest)return 0;
 const next=tradingDayFrom('KR',shift(newest,1),1);
 return next?instantOf('KR',shift(next,1),PUBLISH):0;
}
const api=Object.freeze({settledUntil,analysisUntil,savedSeriesUntil,TTL_MS,level,request,storage,analysis,screen,observationScope,ageExpired,marketQuoteTtl,marketQuoteRequest,resumeMarketSymbols,savedMarketUse,balanceRefreshDue});
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestDataFreshnessPolicyV1=api;
})(globalThis);
