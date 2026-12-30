// KRX Data Marketplace reply 2026-12-02: daily final values are released
// on the next KRX business day at 08:00 KST; no separate revision feed.
// Scheduling readiness is not confirmation that a response was received.
import calendarModule from '../js/kr-completed-session-calendar-v1.mjs';
const {build}=calendarModule;
const DAY=86400000, KST=9*3600000;
// ★ 이용기간 갱신: 사용자가 KRX에서 연장된 끝 날을 확인해 준 뒤에만 이 값 하나를 바꾼다. 쓸 수 있는 마지막 날의 '다음 날 0시'를 적는다(이 시각부터 멈춤).
// 2026-12-30 사용자 확인: 지수·종목·ETF 모두 2027-12-13까지 → 2027-12-14 0시. 다음 갱신은 2027-12-13 전에 해야 끊기지 않는다.
// 바꾸면 새 기한, 2027년 일정, 저장값 읽기 권한, 멈춘 동안 빠진 종가(2026-12-30 값부터) 채우기가 함께 따라온다.
export const krxRightsRenewedUntil=Date.parse('2027-12-14T00:00:00+09:00');
const FIRST_UNTIL=Date.parse('2027-01-01T00:00:00+09:00');
export const krxPilotNewReadExpiresAt=Math.max(FIRST_UNTIL,krxRightsRenewedUntil??0);
// 보통은 공개 뒤 하루 안에만 묻는다. 기한이 끊겨 못 받은 2026-12-30 값부터는 45일까지 늦게라도 채운다.
const CATCH_UP_FROM='2026-12-30';
export const krxCollectUntil=x=>x.dueAt+(x.tradingDay>=CATCH_UP_FROM?45:1)*DAY;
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
