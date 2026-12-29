(function(root){'use strict';
/* Bank of Korea scheduled MPC base-rate decision meeting DATES, 2026 official + 2027 press.
 * Official BOK monetary policy decision meeting page. Exact announcement
 * hour is unconfirmed: never add an invented startsAt.
 */
const SOURCE='https://www.bok.or.kr/portal/singl/crncyPolicyDrcMtg/listYear.do?menuNo=200755&mtgSe=A&syear=2026';
const DAYS=Object.freeze(['01-15','02-26','04-10','05-28','07-16','08-27','10-22','11-26']);
// 2027년은 언론 보도로 나온 날짜(한국은행 공지 확인 전). 위험 점검에는 쓰지 않고 달력에 표시만 한다.
const DAYS_2027=Object.freeze(['01-14','02-25','04-09','05-27','07-15','08-26','10-15','11-25']);
function list(year){
 if(year===2027)return DAYS_2027.map(day=>Object.freeze({
  id:'bok-MPC-2027-'+day,date:'2027-'+day,title:'한국은행 금통위 · 통화정책방향 결정회의 (한국은행 공지 확인 전)',
  category:'policy',publisher:'BOK',type:'BOK_MPC',priority:'critical',source:'언론 보도',
  sourceUrl:SOURCE.replace('syear=2026','syear=2027'),verified:false,dateBasis:'Asia/Seoul',timeStatus:'unconfirmed',
  releaseStatus:'scheduled',note:'언론 보도 날짜 · 한국은행 공지로 확인 필요'
 }));
 if(year!==2026)return [];
 return DAYS.map(day=>Object.freeze({
  id:'bok-MPC-'+year+'-'+day,date:year+'-'+day,
  title:'한국은행 금통위 · 통화정책방향 결정회의',category:'policy',
  publisher:'BOK',type:'BOK_MPC',priority:'critical',source:'한국은행',
  sourceUrl:SOURCE,verified:true,dateBasis:'Asia/Seoul',timeStatus:'unconfirmed',
  releaseStatus:'scheduled',note:'공식 회의일 · 금리결정 발표시각 별도 확인'
 }));
}
const api=Object.freeze({SOURCE,list,coverage:Object.freeze([2026,2027])});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestBokPolicySchedule=api;
})(globalThis);
