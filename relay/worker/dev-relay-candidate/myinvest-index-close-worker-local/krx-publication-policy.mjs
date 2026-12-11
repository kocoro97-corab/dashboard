// KRX Data Marketplace reply 2026-12-02: daily final values are released
// on the next KRX business day at 08:00 KST; no separate revision feed.
// Scheduling readiness is not confirmation that a response was received.
import calendarModule from '../js/kr-completed-session-calendar-v1.mjs';
const {build}=calendarModule;
const DAY=86400000, KST=9*3600000;
export const krxPilotNewReadExpiresAt=Date.parse('2027-01-01T00:00:00+09:00');
const closeIds=Object.freeze(['^KS11','^KQ11']);
const hold=reason=>({status:'hold',reason,eligible:[]});
export function krxPublicationPlan({now,schedule,requiredFrom,rightsUntil=krxPilotNewReadExpiresAt}={}){
 if(!Number.isSafeInteger(now)||!Number.isSafeInteger(rightsUntil)||rightsUntil<=now)return hold('NEW_READ_RIGHTS_EXPIRED_OR_UNVERIFIED');
 const checked=build({now,schedule,requiredFrom,closeDelayMinutes:0});
 if(checked.status!=='ready')return hold(checked.reason);
 const sessions=schedule.days.filter(d=>d.status==='regular');
 const eligible=[];
 for(let i=0;i+1<sessions.length;i++){
  const session=sessions[i], release=sessions[i+1];
  if(session.day<requiredFrom)continue;
  const dueAt=Date.parse(release.day+'T00:00:00Z')-KST+8*3600000;
  if(dueAt>now)break;
  const closeAt=Date.parse(session.day+'T00:00:00Z')-KST+session.closeMinute*60000;
  if(dueAt<=closeAt||closeAt<=0||dueAt-closeAt>30*DAY)return hold('BAD_RELEASE_ORDER');
  for(const indexId of closeIds)eligible.push({market:'KR',indexId,tradingDay:session.day,session:'REGULAR_CLOSE',closeAt,dueAt,scheduleVersion:schedule.version});
 }
 return {status:eligible.length?'ready':'not-yet-published',eligible,priceFinalityVerified:false};
}
