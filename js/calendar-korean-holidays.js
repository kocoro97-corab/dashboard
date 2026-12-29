(function(root){'use strict';
// 2026-2027 Korean public holiday calendar and KRX equity market closures.
// Sources: KASA 2026 almanac, Korean public-holiday statute and KRX holiday schedule.
// Date-only KST values. Static verified snapshot, NOT a live calendar API.
// https://astro.kasi.re.kr/kor/life/post/almanac?search_year=2026
// https://www.law.go.kr/lsInfoP.do?ancYnChk=0&lsId=014112
// https://kind.krx.co.kr/ (exchange notices); verify ad-hoc closures separately.
const public2026=[
['01-01','신정'],['02-16','설 연휴'],['02-17','설날'],['02-18','설 연휴'],
['03-01','삼일절'],['03-02','삼일절 대체공휴일'],
['05-01','노동절'],['05-05','어린이날'],['05-24','부처님오신날'],['05-25','부처님오신날 대체공휴일'],
['06-03','전국동시지방선거'],['06-06','현충일'],['07-17','제헌절'],
['08-15','광복절'],['08-17','광복절 대체공휴일'],
['09-24','추석 연휴'],['09-25','추석'],['09-26','추석 연휴'],
['10-03','개천절'],['10-05','개천절 대체공휴일'],['10-09','한글날'],['12-25','성탄절']
];
// KRX 2026 weekday sessions closed; public holiday and exchange-only dates
// stay distinct. Weekend closures are displayed as weekend, not duplicated.
const krx2026=[
['01-01','신정'],['02-16','설 연휴'],['02-17','설날'],['02-18','설 연휴'],
['03-02','삼일절 대체공휴일'],['05-01','노동절'],['05-05','어린이날'],
['05-25','부처님오신날 대체공휴일'],['06-03','전국동시지방선거'],
['07-17','제헌절'],['08-17','광복절 대체공휴일'],
['09-24','추석 연휴'],['09-25','추석'],
['10-05','개천절 대체공휴일'],['10-09','한글날'],
['12-25','성탄절'],['12-31','연말 휴장']
];
// 2027년 공휴일은 한국천문연구원 월력요항. 임시공휴일이 새로 정해지면 아래 두 목록과 krxClosed2027을 함께 고친다.
const public2027=[
['01-01','신정'],['02-06','설 연휴'],['02-07','설날'],['02-08','설 연휴'],['02-09','설날 대체공휴일'],
['03-01','삼일절'],['05-01','노동절'],['05-03','노동절 대체공휴일'],['05-05','어린이날'],['05-13','부처님오신날'],
['06-06','현충일'],['07-17','제헌절'],['07-19','제헌절 대체공휴일'],['08-15','광복절'],['08-16','광복절 대체공휴일'],
['09-14','추석 연휴'],['09-15','추석'],['09-16','추석 연휴'],['10-03','개천절'],['10-04','개천절 대체공휴일'],
['10-09','한글날'],['10-11','한글날 대체공휴일'],['12-25','성탄절'],['12-27','성탄절 대체공휴일']
];
// KRX는 2027년 휴장일 목록을 아직 따로 알리지 않았다. 거래소 규정(관공서 공휴일, 노동절, 토·일요일, 연말 마지막 평일은 쉼)으로 뽑은 날이라
// verified:false, basis:'krx-rule'로 두고 화면에 '거래소 공지 확인 전'이라고 적는다. 공지가 나오면 맞춰 보고 verified로 바꾼다.
const krx2027=[...public2027.filter(([d])=>![0,6].includes(new Date('2027-'+d+'T00:00:00Z').getUTCDay())),['12-31','연말 휴장']];
const YEARS={
 2026:{pub:public2026,krx:krx2026,close:{verified:true,source:'KRX 일정표'},note:''},
 2027:{pub:public2027,krx:krx2027,close:{verified:false,basis:'krx-rule',source:'KRX 휴장 규정'},note:' (거래소 공지 확인 전)'}
};
function list(year){const y=Object.hasOwn(YEARS,year)?YEARS[year]:null;if(!y)return [];
 const normal=y.pub.map(([day,title])=>({id:'kr-public-'+year+'-'+day,date:year+'-'+day,title:'공휴일 · '+title,category:'holidayKR',verified:true,source:'KASA·법령',sourceUrl:'https://astro.kasi.re.kr/kor/life/post/almanac?search_year='+year}));
 const close=y.krx.map(([day,title])=>({id:'krx-close-'+year+'-'+day,date:year+'-'+day,title:'KRX 휴장 · '+title+y.note,category:'closeKRX',...y.close,sourceUrl:'https://kind.krx.co.kr/'}));
 return [...normal,...close].sort((a,b)=>a.date.localeCompare(b.date)||a.category.localeCompare(b.category));
}
const api=Object.freeze({list,coverage:Object.freeze([2026,2027]),market:'XKRX',timezone:'Asia/Seoul'});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestKoreanHolidays=api;
})(globalThis);
