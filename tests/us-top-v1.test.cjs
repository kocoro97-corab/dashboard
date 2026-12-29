'use strict';
// 미국 TOP20 화면 재료: 중계 행 검증, 거래대금 추정, 순위·필터, 선정 이유, 실패 사유 문구, 1분 안 재요청 재사용.
const test=require('node:test'),assert=require('node:assert/strict');
const U=require('../js/us-top-v1.js');
const d={status:'ok',at:1,session:'open',rows:[{s:'AAA',n:'A',p:10,c:5,v:1e8,av:2e7,t:'EQ'},{s:'BBB',n:'B',p:500,c:-1,v:1e7,av:1e7,t:'ETF'},{s:'bad sym',p:1,c:1,v:1},{s:'CCC',p:null,c:1,v:1},{s:'DDD',n:'D',p:2,c:30,v:1e6,t:'EQ'}]};
test('잘못된 행은 버리고 거래대금(현재가×거래량)과 평소 대비를 계산한다',()=>{
 const r=U.rows(d);assert.deepEqual(r.map(x=>x.code),['AAA','BBB','DDD']);
 assert.equal(r[0].usd,1e9);assert.equal(r[0].ratio,5);assert.equal(r[2].ratio,null);assert.equal(r[1].etf,true);
});
test('순위 기준·종목 유형',()=>{
 const r=U.rows(d);
 assert.deepEqual(U.rank(r).map(x=>x.code),['BBB','AAA','DDD']);
 assert.deepEqual(U.rank(r,{metric:'rate'}).map(x=>x.code),['DDD','AAA','BBB']);
 assert.deepEqual(U.rank(r,{filter:'etf'}).map(x=>x.code),['BBB']);
 assert.deepEqual(U.rank(r,{filter:'stock'}).map(x=>x.code),['AAA','DDD']);
 assert.deepEqual(U.rank(r,{filter:'up'}).map(x=>x.code),['AAA','DDD']);
 assert.deepEqual(U.rank(r,{filter:'big'}).map(x=>x.code),['BBB','AAA']);
 assert.equal(U.rank(r,{metric:'combined'}).length,3);
 assert.equal(U.rank(Array.from({length:40},(_,i)=>({code:'X'+i,rate:i,usd:i,etf:false}))).length,20);
});
test('선정 이유와 금액 표시',()=>{
 const [a]=U.rows(d);assert.deepEqual(U.why(a,'turnover'),['거래대금 $1.00B','거래량 평소의 5.0배','거래대금 10억 달러↑']);
 assert.equal(U.usd(2.5e6),'$3M');assert.equal(U.usd(NaN),'—');
 assert.equal(U.reasonText('HTTP_429'),'원천이 거절함(429)');assert.equal(U.reasonText('FORMAT'),'원천 형식이 바뀜');
});
test('1분 안 재요청은 다시 쓰고, 중계 미배포·실패는 안내 문구',async()=>{
 let t=0,calls=0;const svc=U.create({post:async()=>{calls++;return d},now:()=>t});
 const a=await svc.load();assert.equal(a.ok,true);assert.equal(a.rows.length,3);await svc.load();assert.equal(calls,1);
 t=61000;await svc.load();assert.equal(calls,2);await svc.load({force:true});assert.equal(calls,3);
 const e=Object.assign(new Error('x'),{code:'SCOPE_BLOCKED'});
 assert.match((await U.create({post:async()=>{throw e}}).load()).message,/아직 배포되지/);
 assert.match((await U.create({post:async()=>({status:'failed',reason:'EMPTY'})}).load()).message,/미국 목록을 받지 못했어요 · 아직 받은 목록 없음/);
});
test('네이버 예비 목록이면 출처를 다르게 말한다',async()=>{
 const svc=U.create({post:async()=>({...d,src:'N'}),now:()=>0}),v=await svc.load();assert.equal(v.src,'N');assert.match(U.sourceText(v),/^네이버 해외주식 목록\(예비/);
 assert.match(U.sourceText({src:'Y'}),/^Yahoo/);assert.match(U.sourceText(null),/^Yahoo/);
});
test('직접 연결(GAS)에서는 요청하지 않고, 중계 연결에서는 요청한다',async()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),code=fs.readFileSync(path.join(__dirname,'../js/us-top-v1.js'),'utf8');
 for(const relay of [false,true]){
  const calls=[],w={extPost:async action=>{calls.push(action);return d},DashboardTransport:{isRelay:()=>relay}};w.window=w;vm.runInContext(code,vm.createContext(w));
  const v=await w.MYInvestUsTopV1.shared.load();
  assert.deepEqual(calls,relay?['usTop']:[]);assert.equal(v.ok,relay);if(!relay)assert.match(v.message,/개발 중계로 연결했을 때만/);
 }
});
test('장 상태는 지금 시각과 달력, 행의 거래 시각으로 다시 본다: 휴장일 밤에 정규장이라 적지 않는다',t=>{
 const U=require('../js/us-top-v1.js');globalThis.MYInvestMarketHolidays=require('../js/calendar-market-holidays.js');t.after(()=>{delete globalThis.MYInvestMarketHolidays});
 const z=x=>Date.parse(x),v=(at,trade=at)=>({ok:true,session:'open',at:z(at),rows:[{at:trade?z(trade):null}]}),say=(x,now)=>{const s=U.marketState(x,z(now));return (s.live?'● ':'')+s.text};
 const day=v('2026-12-29T15:00:00Z');
 assert.equal(say(day,'2026-12-29T15:04:00Z'),'● 정규장');
 assert.equal(say(v('2026-12-29T20:57:00Z'),'2026-12-29T21:30:00Z'),'장 후(마감 전에 받은 값)');
 assert.equal(say(v('2026-12-29T21:30:00Z','2026-12-29T21:00:00Z'),'2026-12-29T21:40:00Z'),'장 후');
 assert.equal(say(day,'2026-12-30T12:00:00Z'),'장 전(지난 정규장 값)');
 assert.equal(say(day,'2026-12-30T15:00:00Z'),'정규장(지난 정규장 값)','받지 못해 묵은 목록');
 assert.equal(say(v('2027-01-01T15:00:00Z','2026-12-31T21:00:00Z'),'2027-01-01T15:00:00Z'),'휴장일 · 신정(지난 정규장 값)');
 assert.equal(say(v('2027-01-02T15:00:00Z','2026-12-31T21:00:00Z'),'2027-01-02T15:00:00Z'),'주말 휴장(지난 정규장 값)');
 assert.equal(say(v('2026-12-24T18:30:00Z','2026-12-24T18:00:00Z'),'2026-12-24T18:30:00Z'),'조기 폐장 뒤');
 assert.equal(say(v('2026-12-29T15:00:00Z',null),'2026-12-29T15:04:00Z'),'● 정규장','시각 없는 예비 목록은 받은 때로');
});

