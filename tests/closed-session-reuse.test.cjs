'use strict';
// 장 마감 뒤 받은 일봉은 다음 장이 열릴 때까지 다시 묻지 않는다. 확인되지 않은 값은 평소처럼 5분마다 다시 묻는다.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const load=(extra={},files=['js/data-freshness-policy-v1.js'])=>{const c=vm.createContext({Intl,Date,...extra});c.window=c;for(const f of files)vm.runInContext(fs.readFileSync(f,'utf8'),c);return c};
const calendars={MYInvestMarketHolidays:require('../js/calendar-market-holidays.js'),MYInvestKoreanHolidays:require('../js/calendar-korean-holidays.js')};
const P=load(calendars).MYInvestDataFreshnessPolicyV1;
const kst=t=>Date.parse(t+':00+09:00'),ny=t=>Date.parse(t+':00-05:00');
const row=(symbol,at,last,open=[])=>{const dates=[...new Set(['2026-12-01',last,...open])];return {symbol,receivedAt:at,sessionProof:{status:'ready',
 zone:/^\d/.test(symbol)?'Asia/Seoul':'America/New_York',dates,closedDates:dates.filter(d=>!open.includes(d)),openDates:open}}};
const iso=ms=>ms?new Date(ms).toISOString():0;

test('국내: 17시 뒤 받은 마감 봉은 다음 거래일 9시까지, 그 앞에 받은 것은 5분',()=>{
 assert.equal(P.settledUntil(row('005930',kst('2026-12-28T17:00'),'2026-12-28')),kst('2026-12-29T09:00'));
 assert.equal(P.settledUntil(row('005930',kst('2026-12-28T15:40'),'2026-12-28')),0);
 assert.equal(P.settledUntil(row('005930',kst('2026-12-28T11:00'),'2026-12-24',['2026-12-28'])),0);
 // 새벽에 받은 전날 봉은 그날 아침 9시까지.
 assert.equal(P.settledUntil(row('005930',kst('2026-12-29T06:30'),'2026-12-28')),kst('2026-12-29T09:00'));
 const short=row('005930',kst('2026-12-28T15:40'),'2026-12-28');assert.equal(P.analysisUntil(short),short.receivedAt+300000);
});
test('국내: 마지막 봉이 아직 오지 않았거나 진행 중이면 굳히지 않는다',()=>{
 assert.equal(P.settledUntil(row('005930',kst('2026-12-28T18:00'),'2026-12-24')),0,'오늘 봉이 빠진 답');
 assert.equal(P.settledUntil(row('005930',kst('2026-12-28T18:00'),'2026-12-24',['2026-12-28'])),0,'오늘 봉이 마감으로 확인되지 않은 답');
 const none=row('005930',kst('2026-12-28T18:00'),'2026-12-28');none.sessionProof={status:'unavailable'};assert.equal(P.settledUntil(none),0);
 assert.equal(P.settledUntil({}),0);assert.equal(P.settledUntil(null),0);
});
test('국내: 주말과 달력에 있는 휴장일은 건너뛰고, 달력에 없는 휴일은 5분으로 돌아간다',()=>{
 // 12-31 연말 휴장과 2027-01-01, 주말을 건너 1월 4일까지. 규정으로 뽑은 2027년 휴장일도 센다.
 assert.equal(iso(P.settledUntil(row('005930',kst('2026-12-30T18:00'),'2026-12-30'))),iso(kst('2027-01-04T09:00')));
 assert.equal(P.settledUntil(row('005930',kst('2027-01-01T18:00'),'2026-12-30')),kst('2027-01-04T09:00'));
 assert.equal(P.settledUntil(row('005930',kst('2027-09-13T18:00'),'2027-09-13')),kst('2027-09-17T09:00'),'추석 연휴');
 // 달력에 없는 해(2028)의 새해 첫날은 거래일로 본다 → 그날에 받은 답은 굳지 않는다. 확인 안 된 다른 행은 휴장으로 세지 않는다.
 assert.equal(P.settledUntil(row('005930',kst('2028-01-03T18:00'),'2027-12-30')),0);
 assert.equal(P.settledUntil(row('005930',kst('2026-12-26T10:00'),'2026-12-24')),kst('2026-12-28T09:00'));
});
test('미국: 뉴욕 17시 뒤, 휴장일과 조기 폐장일, 서머타임을 지킨다',()=>{
 assert.equal(P.settledUntil(row('AAPL',ny('2026-12-28T17:00'),'2026-12-28')),ny('2026-12-29T09:30'));
 assert.equal(P.settledUntil(row('AAPL',ny('2026-12-28T16:10'),'2026-12-28')),0);
 // 12-24 조기 폐장(13시): 13시 반에는 아직, 17시 뒤에는 성탄절·주말을 건너 월요일까지.
 assert.equal(P.settledUntil(row('AAPL',ny('2026-12-24T13:30'),'2026-12-24')),0);
 assert.equal(P.settledUntil(row('AAPL',ny('2026-12-24T17:30'),'2026-12-24')),ny('2026-12-28T09:30'));
 assert.equal(P.settledUntil(row('AAPL',ny('2026-12-25T12:00'),'2026-12-24')),ny('2026-12-28T09:30'));
 // 서머타임이 시작되는 주말(2027-03-14): 월요일 9시 반은 UTC-4.
 assert.equal(iso(P.settledUntil(row('AAPL',ny('2027-03-12T18:00'),'2027-03-12'))),'2027-03-15T13:30:00.000Z');
});
test('달력이 없어도 옛 값이 굳지 않는다',()=>{
 const bare=load().MYInvestDataFreshnessPolicyV1;
 assert.equal(bare.settledUntil(row('AAPL',ny('2026-12-25T12:00'),'2026-12-24')),0);
 assert.equal(bare.settledUntil(row('AAPL',ny('2026-12-24T17:30'),'2026-12-24')),ny('2026-12-25T09:30'));
});
test('저장된 일봉: 받을 수 있는 마지막 날까지 왔으면 다음 아침 8시까지',()=>{
 assert.equal(P.savedSeriesUntil('2026-12-28',kst('2026-12-29T10:00')),kst('2026-12-30T08:00'));
 assert.equal(P.savedSeriesUntil('2026-12-24',kst('2026-12-29T08:05')),0,'아침 저장이 아직 안 된 때');
 assert.equal(P.savedSeriesUntil('2026-12-24',kst('2026-12-29T07:00')),kst('2026-12-29T08:00'));
 assert.equal(P.savedSeriesUntil(undefined,kst('2026-12-29T10:00')),0);
});
test('저장된 일봉: 금요일 봉은 토요일 아침 8시에 나오므로 금요일에 받은 것은 그때까지만 쓰고, 다 받았으면 화요일 아침까지',()=>{
 assert.equal(P.savedSeriesUntil('2027-01-07',kst('2027-01-08T14:00')),kst('2027-01-09T08:00'));
 assert.equal(P.savedSeriesUntil('2027-01-07',kst('2027-01-09T10:00')),0,'토요일에 아직 목요일까지면 다시 묻는다');
 assert.equal(P.savedSeriesUntil('2027-01-08',kst('2027-01-09T10:00')),kst('2027-01-12T08:00'));
 assert.equal(P.savedSeriesUntil('2027-01-08',kst('2027-01-11T14:00')),kst('2027-01-12T08:00'));
});
test('금요일 장중에 받고 토요일에 열면 금요일 봉까지 보이고, 금요일 저녁에 더한 봉도 받아 준다',async()=>{
 const c=load(calendars,['js/data-freshness-policy-v1.js','js/daily-series-v1.js']);let at=kst('2027-01-08T14:00'),calls=0;
 const bar=d=>[d,1,1,1,1],store=c.MYInvestDailySeriesV1.create({now:()=>at,wait:fn=>setTimeout(fn,0),post:async(_,b)=>{calls++;const list=[bar('2027-01-06'),bar('2027-01-07')];if(at>=kst('2027-01-09T08:00'))list.push(bar('2027-01-08'));return {success:true,series:Object.fromEntries(b.codes.map(k=>[k,list]))}}});
 const last=async()=>(await store.get('005930',{days:2})).at(-1)[0];
 assert.equal(await last(),'2027-01-07');
 at=kst('2027-01-08T17:02');assert.equal(store.put('005930',[bar('2027-01-08')]),1,'10분이 지났어도 더한다');assert.equal(await last(),'2027-01-08');assert.equal(calls,1);
 at=kst('2027-01-09T10:00');assert.equal(await last(),'2027-01-08');assert.equal(calls,2,'토요일 아침에는 서버가 준 금요일 봉으로 바꾼다');
 at=kst('2027-01-10T20:00');assert.equal(await last(),'2027-01-08');assert.equal(calls,2,'주말 내내 다시 묻지 않는다');
});
test('종목 분석: 마감 뒤에는 화면을 몇 번 오가도 한 번만 묻고, 다시 확인과 다음 장 시작에는 다시 묻는다',async()=>{
 let at=kst('2026-12-28T17:30'),calls=0;
 const c=load({...calendars,Date:class extends Date{static now(){return at}},Event,AbortController,dispatchEvent(){}},['js/data-freshness-policy-v1.js','js/invest-workflow.js']);
 const api=c.InvestWorkflow;
 api.registerAnalyzer(async symbol=>{calls++;return {...row(symbol,at,'2026-12-28'),bars:Array.from({length:80},()=>({c:100})),metrics:{}}});
 await api.ensure({symbol:'005930'});
 for(const t of ['2026-12-28T17:40','2026-12-28T20:30','2026-12-29T00:10','2026-12-29T08:59']){at=kst(t);await api.ensure({symbol:'005930'})}
 assert.equal(calls,1);
 await api.ensure({symbol:'005930'},true);assert.equal(calls,2,'직접 다시 확인');
 at=kst('2026-12-29T09:00');await api.ensure({symbol:'005930'});assert.equal(calls,3,'다음 장 시작');
 at+=300000;await api.ensure({symbol:'005930'});assert.equal(calls,4,'장중에는 5분');
});
test('국내 일봉 저장소: 다 받은 일봉은 10분이 지나도 서버에 다시 묻지 않고, 모자란 것은 다시 묻는다',async()=>{
 const c=load(calendars,['js/data-freshness-policy-v1.js','js/daily-series-v1.js']);
 const run=async last=>{let at=kst('2026-12-29T10:00'),calls=0;
  const store=c.MYInvestDailySeriesV1.create({now:()=>at,wait:fn=>setTimeout(fn,0),post:async(_,b)=>{calls++;return {success:true,series:Object.fromEntries(b.codes.map(k=>[k,[[last,1,1,1,1]]]))}}});
  await store.get('005930');at+=3*3600000;await store.get('005930');const kept=calls;at=kst('2026-12-30T08:00');await store.get('005930');return [kept,calls]};
 assert.deepEqual(await run('2026-12-28'),[1,2]);assert.deepEqual(await run('2026-12-24'),[2,3]);
});
