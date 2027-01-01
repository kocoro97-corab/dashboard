// 코스피·코스닥 공식 종가 일정(2026-12-03~2027-12-31). 화면 js/krx-saved-close-panel.js의 일정과 같아야 한다(시험에서 비교).
// 2027년 휴장일은 거래소 규정(관공서 공휴일·노동절·연말 마지막 평일)으로 뽑은 날이다. 임시공휴일이나 거래소 공지로 달라지면 함께 고친다.
const CLOSED=new Set('2026-12-25 2026-12-31 2027-01-01 2027-02-08 2027-02-09 2027-03-01 2027-05-03 2027-05-05 2027-05-13 2027-07-19 2027-08-16 2027-09-14 2027-09-15 2027-09-16 2027-10-04 2027-10-11 2027-12-27 2027-12-31'.split(' '));
const LATE_OPEN={'2027-01-04':600};
const FROM='2026-12-03',THROUGH='2027-12-31';
// 평일 휴장일인지. 일정에 없는 날(기간 밖)은 여는 날로 본다(예약 실행이 평소처럼 돈다).
export const krxHoliday=day=>typeof day==='string'&&day>=FROM&&day<=THROUGH&&CLOSED.has(day);
// 정규장이 열리는 시각(분). 늦게 여는 날만 다르다.
export const krxOpenMinute=day=>LATE_OPEN[day]||540;
export function krxSchedule2027(){
 const from=FROM,through=THROUGH,days=[];
 for(let t=Date.parse(from);t<=Date.parse(through);t+=86400000){
  const d=new Date(t),day=d.toISOString().slice(0,10);
  days.push(d.getUTCDay()%6===0||CLOSED.has(day)?{day,status:'closed'}:{day,status:'regular',openMinute:LATE_OPEN[day]||540,closeMinute:930});
 }
 return {verified:true,market:'KR',zone:'Asia/Seoul',venue:'KRX',version:'krx-2027-regular-v1',evidenceRef:'krx-rule-2027',
  observedAt:1796320020000,validUntil:Date.parse('2028-01-01T00:00:00+09:00'),from,through,days};
}
