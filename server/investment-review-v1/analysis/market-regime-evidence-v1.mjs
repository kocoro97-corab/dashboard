'use strict';
// Local candidate: public saved evidence only. No I/O or new investment rule.
// Trusted host owns calendar, identity, provenance, usage rights and expiry proof.
const CORE=Object.freeze({KR:['^KS11','^KQ11'],US:['^GSPC','^IXIC']});
const SPECS=Object.freeze({
 '^SOX':['US','points','index'], '^VIX':['US','points','index'], 'KRW=X':['KR','price','fx'],
 US2Y:['US','percent','yield'],US10Y:['US','percent','yield'],KR3Y:['KR','percent','yield'],KR10Y:['KR','percent','yield'],
 DXY:['US','points','index'], 'ES=F':['US','points','future'],'NQ=F':['US','points','future'],'YM=F':['US','points','future'],
 K200F:['KR','points','future'],KQ150F:['KR','points','future'], WTI:['US','price','future'],
 TICK:['US','count','tick']
});
const time=x=>Number.isSafeInteger(x)&&x>0;
const day=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString().slice(0,10)===x;
const token=x=>typeof x==='string'&&x.length>0&&x.length<=128&&!/[\x00-\x1f]/.test(x);
const positive=x=>Number.isFinite(x)&&x>0;
const validNumber=(x,kind)=>Number.isFinite(x)&&(kind==='yield'||kind==='tick'||positive(x));
const clone=structuredClone;
const zone={KR:'Asia/Seoul',US:'America/New_York'};
function localDay(t,m){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:zone[m],year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(t);const x=Object.fromEntries(parts.map(p=>[p.type,p.value]));return `${x.year}-${x.month}-${x.day}`;}
function validSchedule(s,now){return s&&Object.hasOwn(CORE,s.market)&&day(s.day)&&day(s.previousDay)&&s.previousDay<s.day&&['REGULAR_LIVE','REGULAR_CLOSE'].includes(s.session)&&time(s.openAt)&&time(s.closeAt)&&s.openAt<s.closeAt&&localDay(s.openAt,s.market)===s.day&&localDay(s.closeAt,s.market)===s.day&&s.openAt<=now&&(s.session==='REGULAR_LIVE'?now<s.closeAt:now>=s.closeAt)&&token(s.calendarRevision)&&Array.isArray(s.historyDays)&&s.historyDays.length>=(s.session==='REGULAR_CLOSE'?2:1)&&s.historyDays.length<=500&&s.historyDays.every((d,i,a)=>day(d)&&(!i||a[i-1]<d))&&s.historyDays.at(-1)===(s.session==='REGULAR_LIVE'?s.previousDay:s.day)&&(s.session==='REGULAR_LIVE'||s.historyDays.at(-2)===s.previousDay);}
function createMarketEvidence({verify,assess,now=Date.now}={}){
 if(typeof verify!=='function'||typeof assess!=='function'||typeof now!=='function')throw Error('MARKET_EVIDENCE_CONFIG');
 async function prepare(input,{signal}={}){
  const t=now();if(!time(t)||!input||!validSchedule(input.schedule,t))throw Error('MARKET_EVIDENCE_SCHEDULE');
  input=clone(input);
  const s=input.schedule, quotes=input.quotes??{}, histories=input.histories??{}, macro=input.macro??{};
  const observations={}, safeHistory={}, supplemental={}, missing=[];let expiresAt=Infinity;
  function retain(r){expiresAt=Math.min(expiresAt,r.validUntil??Infinity,r.freshUntil??Infinity);}
  const authorized=async(kind,id,record)=>{if(signal?.aborted)return false;try{return await verify({kind,id,record:clone(record),schedule:clone(s),asOf:t},{signal})===true&&!signal?.aborted;}catch{return false;}};
  if(!await authorized('calendar',s.market,s))throw Error('MARKET_EVIDENCE_CALENDAR_PROOF');
  function base(r,id,market,unit,kind){return r&&r.id===id&&r.market===market&&r.unit===unit&&r.kind===kind&&token(r.source)&&token(r.rightsRef)&&token(r.revision)&&token(r.basis)&&time(r.observedAt)&&time(r.receivedAt)&&r.observedAt<=r.receivedAt&&r.receivedAt<=t&&time(r.validUntil)&&r.validUntil>t&&time(r.freshUntil)&&r.freshUntil>t&&validNumber(r.value,kind);}
  function prior(r,kind){return r.previousVerified===true&&validNumber(r.previous,kind)&&day(r.previousDay)&&day(r.day)&&r.previousDay<r.day&&r.previousBasis===r.basis;}
  for(const id of CORE[s.market]){
   const r=quotes[id];const sessionOK=r?.day===s.day&&r.session===s.session&&(s.session==='REGULAR_CLOSE'?r.final===true&&r.observedAt===s.closeAt:r.observedAt>=s.openAt&&r.observedAt<s.closeAt&&r.final!==true);
   if(!base(r,id,s.market,'points','index')||!sessionOK||!prior(r,'index')||r.previousDay!==s.previousDay||!await authorized('quote',id,r)){missing.push({id,reason:'CORE_EVIDENCE_UNVERIFIED'});continue;}
   retain(r);observations[id]={symbol:id,value:r.value,previous:r.previous,observedAt:r.observedAt,receivedAt:r.receivedAt,source:r.source,contractVerified:true};
   const h=histories[id];const bars=h?.bars;
   const historyOK=h?.id===id&&h.market===s.market&&h.basis===r.basis&&token(h.source)&&token(h.rightsRef)&&token(h.revision)&&time(h.validUntil)&&h.validUntil>t&&Array.isArray(bars)&&bars.length===s.historyDays.length&&bars.every((b,i)=>b?.date===s.historyDays[i]&&positive(b.close)&&b.final===true)&&bars.at(-1)?.close===(s.session==='REGULAR_CLOSE'?r.value:r.previous)&&(s.session!=='REGULAR_CLOSE'||bars.at(-2)?.close===r.previous);
   if(historyOK&&await authorized('history',id,h)){retain(h);safeHistory[id]=bars.map(b=>({date:b.date,close:b.close}));}else missing.push({id,reason:'HISTORY_SEQUENCE_UNVERIFIED'});
  }
  for(const [id,[market,unit,kind]] of Object.entries(SPECS)){
   const r=macro[id];if(!r)continue;
   // Independent foreign market/FX/futures schedules are attested by host;
   // never force their trade day to match the domestic cash session.
   if(!base(r,id,market,unit,kind)||!day(r.day)||!token(r.session)||!await authorized('macro',id,r)){missing.push({id,reason:'MACRO_EVIDENCE_UNVERIFIED'});continue;}
   if(kind==='tick'){ // Existing engine deliberately withholds TICK; do not activate new signal policy here.
    supplemental[id]={status:'withheld-policy',reason:'EXISTING_TICK_POLICY'};continue;
   }
   retain(r);const compared=prior(r,kind), delta=compared?r.value-r.previous:null;
   const changePct=compared&&kind!=='yield'&&positive(r.previous)?(r.value/r.previous-1)*100:null;
   const changeBp=compared&&kind==='yield'?Number((delta*100).toFixed(8)):null;
   supplemental[id]={status:'verified-reference',market,unit,kind,value:r.value,changePct,changeBp,day:r.day,session:r.session,observedAt:r.observedAt,receivedAt:r.receivedAt,source:r.source,revision:r.revision,basis:r.basis};
   if(['^SOX','^VIX','KRW=X'].includes(id)&&(id==='^VIX'||compared))observations[id]={symbol:id,value:r.value,previous:compared?r.previous:null,observedAt:r.observedAt,receivedAt:r.receivedAt,source:r.source,contractVerified:true};
  }
  let eventRisk=null;const e=input.eventRisk;
  if(e&&typeof e.incomplete==='boolean'&&typeof e.hasConfirmedCritical==='boolean'&&await authorized('events',s.market,e))eventRisk={incomplete:e.incomplete,hasConfirmedCritical:e.hasConfirmedCritical};
  else eventRisk={incomplete:true,hasConfirmedCritical:false};
  if(signal?.aborted)throw Error('MARKET_EVIDENCE_CANCELLED');
  const end=now();if(!time(end)||end<t||end>=expiresAt||!validSchedule(s,end))throw Error('MARKET_EVIDENCE_EXPIRED');
  return {engineInput:{region:s.market,observations,histories:safeHistory,now:t,eventRisk},supplemental,missing,context:{market:s.market,day:s.day,session:s.session,calendarRevision:s.calendarRevision,asOf:t,classification:s.session==='REGULAR_CLOSE'?'historical-reference':'regular-session-reference'}};
 }
 async function evaluate(input,options){const p=await prepare(input,options);if(options?.signal?.aborted)throw Error('MARKET_EVIDENCE_CANCELLED');const regime=assess(p.engineInput);if(!regime||typeof regime.then==='function')throw Error('MARKET_EVIDENCE_ENGINE');return {regime,supplemental:p.supplemental,missing:p.missing,context:p.context};}
 return Object.freeze({prepare,evaluate});
}
export {createMarketEvidence};
