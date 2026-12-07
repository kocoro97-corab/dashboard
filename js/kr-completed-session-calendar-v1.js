/* Offline KRX schedule adapter. Authentication of the schedule is the caller's
 * responsibility; this module cannot establish exchange or price finality. */
(function(root){'use strict';
const DAY=86400000,ZONE='Asia/Seoul';
const epoch=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d?Date.parse(d+'T00:00:00Z'):NaN;
const clock=t=>Number.isSafeInteger(t)&&t>0&&t<8640000000000000-9*3600000;
const minute=m=>Number.isInteger(m)&&m>=0&&m<1440;
const dayAt=t=>new Date(t+9*3600000).toISOString().slice(0,10);
const instant=(d,m)=>epoch(d)+(m-540)*60000;
function build({now,schedule,requiredFrom,closeDelayMinutes=5}={}){
 const hold=reason=>Object.freeze({status:'hold',reason,calendar:null});
 if(!clock(now)||!Number.isInteger(closeDelayMinutes)||closeDelayMinutes<0||closeDelayMinutes>120)return hold('INVALID_CLOCK');
 const today=dayAt(now),from=epoch(requiredFrom),start=epoch(schedule?.from),end=epoch(schedule?.through);
 if(schedule?.verified!==true||schedule.market!=='KR'||schedule.zone!==ZONE||schedule.venue!=='KRX'||typeof schedule.version!=='string'||!schedule.version.trim()||!clock(schedule.observedAt)||!clock(schedule.validUntil)||schedule.observedAt>now||now>=schedule.validUntil)return hold('SCHEDULE_UNVERIFIED');
 if(!Number.isFinite(from)||!Number.isFinite(start)||!Number.isFinite(end)||from<start||epoch(today)<from||epoch(today)>end||end<start||end-start>2400*DAY||!Array.isArray(schedule.days)||schedule.days.length!==(end-start)/DAY+1)return hold('COVERAGE_UNVERIFIED');
 const completed=[];let state='closed',sessionId=null;
 for(let i=0;i<schedule.days.length;i++){
  const entry=schedule.days[i],d=new Date(start+i*DAY).toISOString().slice(0,10);
  if(entry?.day!==d||!['closed','regular'].includes(entry.status))return hold('INVALID_SCHEDULE_DAY');
  if(entry.status==='closed'){
   if(entry.openMinute!=null||entry.closeMinute!=null)return hold('INVALID_CLOSED_DAY');
  }else{
   if(!minute(entry.openMinute)||!minute(entry.closeMinute)||entry.openMinute>=entry.closeMinute||entry.closeMinute+closeDelayMinutes>=1440)return hold('INVALID_SESSION_WINDOW');
   if(d>=requiredFrom&&now>=instant(d,entry.closeMinute+closeDelayMinutes))completed.push(d);
  }
  if(d===today){
   if(entry.status==='regular'&&now>=instant(d,entry.openMinute)&&now<instant(d,entry.closeMinute))state='regular';
   sessionId='KR-'+d+'-'+(state==='regular'?'core':'closed');
  }
 }
 if(!completed.length||completed.length>1600)return hold('COMPLETED_COVERAGE_UNAVAILABLE');
 // Schedule completion is NOT a provider receipt or revision verification.
 return Object.freeze({status:'ready',calendar:Object.freeze({verified:true,market:'KR',asOf:today,state,sessionId,latestCompletedDay:completed.at(-1),expectedDays:Object.freeze(completed),scheduleVersion:schedule.version,extendedEligible:false}),priceFinalityVerified:false});
}
// The Open API publishes each session on the following verified KRX business day.
function lastOfficialPublication({now,schedule,requiredFrom}={}){
 const checked=build({now,schedule,requiredFrom,closeDelayMinutes:0});
 if(checked.status!=='ready')return null;
 const regular=schedule.days.filter(x=>x.status==='regular');
 let result=null;
 for(let i=0;i+1<regular.length;i++){
  const day=regular[i].day,availableAt=instant(regular[i+1].day,8*60);
  if(availableAt>now)break;
  if(day>=requiredFrom&&availableAt>instant(day,regular[i].closeMinute))
   result=Object.freeze({tradingDay:day,availableAt,scheduleVersion:schedule.version});
 }
 return result;
}
const api=Object.freeze({build,lastOfficialPublication});if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestKrCompletedSessionCalendarV1=api;
})(globalThis);
