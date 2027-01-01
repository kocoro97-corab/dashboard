// 장중 5분 수집: 합성 네이버 응답, 실제 SQLite.
import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteD1} from './helpers/sqlite-d1.mjs';
import {createIntradayCollector,intradaySlot,parseNaverStock,priorHighs,mergeSummary} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/krx-intraday-collect.mjs';
const at=s=>Date.parse(s);
const STAT='CREATE TABLE krx_stat_v1 (code TEXT PRIMARY KEY, day TEXT NOT NULL, close INTEGER NOT NULL, rate REAL NOT NULL, value INTEGER NOT NULL, high20 INTEGER, high60 INTEGER, value20 INTEGER, days INTEGER NOT NULL, new20 INTEGER NOT NULL, new60 INTEGER NOT NULL, big INTEGER NOT NULL)';
function naver(day='2026-12-14',calls=[]){return {calls,f:async url=>{const codes=url.split('/').pop().split(',');calls.push(codes.length);
 return new Response(JSON.stringify({datas:codes.map((c,i)=>({itemCode:c,closePrice:'10,'+String(100+i).slice(-3),fluctuationsRatio:'2.50',compareToPreviousPrice:{code:i%2?'5':'2'},accumulatedTradingValue:'1,234',accumulatedTradingVolume:'5,000',localTradedAt:day+'T10:00:00+09:00'}))}),{status:200,headers:{'content-type':'application/json'}})}}}
function seed(db,n=120){db.raw.exec(STAT);const st=db.raw.prepare("INSERT INTO krx_stat_v1 VALUES (?, '2026-12-11', 1000, 1, ?, 0,0,0,60,0,0,0)");for(let i=0;i<n;i++)st.run(String(200000+i),1e12-i)}
test('장중 슬롯: 평일 09:00~15:35 KST, 5분 단위',()=>{
 assert.deepEqual(intradaySlot(at('2026-12-14T09:02:10+09:00')),{day:'2026-12-14',t:'0900'});
 assert.deepEqual(intradaySlot(at('2026-12-14T15:35:00+09:00')),{day:'2026-12-14',t:'1535'});
 assert.equal(intradaySlot(at('2026-12-14T08:59:00+09:00')),null);assert.equal(intradaySlot(at('2026-12-14T15:40:00+09:00')),null);
 assert.equal(intradaySlot(at('2026-12-13T10:00:00+09:00')),null,'일요일');
});
test('네이버 행 해석: 하락 부호, 백만원 단위, 지난 날짜 시세는 버림',()=>{
 const o={itemCode:'005930',closePrice:'70,100',fluctuationsRatio:'1.5',compareToPreviousPrice:{code:'5'},accumulatedTradingValue:'1,234',accumulatedTradingVolume:'10',localTradedAt:'2026-12-14T10:00:00+09:00'};
 assert.deepEqual(parseNaverStock(o,'2026-12-14'),['005930',70100,-1.5,1234e6,10,null]);
 assert.equal(parseNaverStock({...o,highPrice:'71,500'},'2026-12-14')[5],71500,'오늘 고가');for(const bad of ['70,000','0','-','999,999'])assert.equal(parseNaverStock({...o,highPrice:bad},'2026-12-14')[5],null,'말이 안 되는 고가는 모름: '+bad);
 assert.deepEqual(parseNaverStock({...o,accumulatedTradingValueRaw:'1234567890'},'2026-12-14')[3],1234567890);
 assert.equal(parseNaverStock(o,'2026-12-15'),null);
});
test('상위 100 + 관심 + 고정 종목을 5분 슬롯에 기록, 같은 슬롯은 한 번만',async()=>{
 const db=sqliteD1();seed(db);const n=naver(),c=createIntradayCollector({db,fetchImpl:n.f,now:()=>at('2026-12-14T10:01:00+09:00')});
 assert.equal((await c.watch(['300000','200000'])).codes.length,2);await c.pin('2026-12-14',['400000']);
 const r=await c.collect(at('2026-12-14T10:01:00+09:00'));assert.equal(r.status,'ok');assert.equal(r.t,'1000');assert.equal(r.count,102,'상위100+관심1(겹침 제외)+고정1');
 assert.ok(n.calls.every(x=>x<=20));
 await c.collect(at('2026-12-14T10:03:00+09:00'));assert.equal(db.raw.prepare('SELECT COUNT(*) c FROM krx_tick_v1').get().c,102);
 await c.collect(at('2026-12-14T10:06:00+09:00'));
 const s=await c.series(['200000']);assert.equal(s.day,'2026-12-14');assert.deepEqual(s.series['200000'].map(x=>x[0]),['1000','1005']);
 assert.equal((await c.collect(at('2026-12-14T16:00:00+09:00'))).status,'closed');
});
test('휴장일(시세 날짜가 오늘이 아님)은 기록하지 않음',async()=>{
 const db=sqliteD1();seed(db,5);const c=createIntradayCollector({db,fetchImpl:naver('2026-12-11').f});
 assert.equal((await c.collect(at('2026-12-14T10:00:00+09:00'))).status,'empty');
});
test('평일 휴장일: 대상도 시세도 읽지 않는다. 10시 개장인 1월 4일과 달력에 없는 날은 평소처럼',async()=>{
 const db=sqliteD1();seed(db,5);let reads=0;const spy={...db,prepare:q=>{reads++;return db.prepare(q)},batch:(...a)=>db.batch(...a)};
 const go=async(when,day)=>{const n=naver(day),c=createIntradayCollector({db:spy,fetchImpl:n.f,now:()=>at(when)});reads=0;return {r:await c.collect(at(when)),asked:n.calls.length,reads}};
 for(const d of ['2027-01-01','2027-02-09','2026-12-31'])assert.deepEqual(await go(d+'T10:00:00+09:00',d),{r:{status:'holiday',day:d,t:'1000'},asked:0,reads:0});
 for(const [when,day] of [['2027-01-04T09:30:00+09:00','2027-01-04'],['2027-01-04T10:05:00+09:00','2027-01-04'],['2028-03-01T10:00:00+09:00','2028-03-01']]){const x=await go(when,day);assert.equal(x.r.status,'ok',when);assert.ok(x.asked>0)}
 assert.equal((await go('2027-01-04T09:30:00+09:00','2026-12-30')).r.status,'empty','개장 전에 온 지난 날짜 값은 지금처럼 버린다');
});
test('20영업일 지나면 지우고, 고정한 매매일 기록은 남김',async()=>{
 const db=sqliteD1();seed(db,3);let now=0;const days=[];
 for(let d=new Date('2026-11-02T00:00:00Z');days.length<22;d=new Date(+d+864e5)){const w=d.getUTCDay();if(w>0&&w<6)days.push(d.toISOString().slice(0,10))}
 const c=createIntradayCollector({db,fetchImpl:async u=>naver(days.find(x=>x===cur)).f(u),now:()=>now});let cur;
 await c.pin(days[0],['200001']);
 for(const d of days){cur=d;now=at(d+'T09:01:00+09:00');await c.collect(now)}
 const kept=db.raw.prepare('SELECT DISTINCT day FROM krx_tick_v1 ORDER BY day').all().map(x=>x.day);
 assert.equal(kept.length,21,'최근 20일 + 고정한 날');assert.equal(kept[0],days[0]);
 assert.equal(db.raw.prepare('SELECT COUNT(*) c FROM krx_tick_v1 WHERE day=?').get(days[0]).c,1,'고정한 종목만');
 assert.equal((await c.watch(['bad'])).status,'invalid');assert.equal((await c.pin('x',['200000'])).status,'invalid');
 assert.equal((await c.watch([])).codes.length,0);
});
test('오늘 고가: 5분 사이에 찍고 내려온 값까지 요약에 남고, 늦게 온 앞 슬롯도 고가만 보탠다',()=>{
 let m=mergeSummary(null,[['200000',100,1,1,1,120]],'1000');assert.equal(m['200000'][5],120);m=mergeSummary(m,[['200000',110,1,1,1,null]],'1005');assert.deepEqual([m['200000'][0],m['200000'][5]],[110,120]);
 m=mergeSummary(m,[['200000',90,1,1,1,130]],'0955');assert.deepEqual([m['200000'][0],m['200000'][4],m['200000'][5]],[110,'1005',130]);
});
test('앞선 19거래일 최고가: 오늘과 20일째는 빼고, 하루 한 번만 읽고, 일봉이 하루 늦으면 그날 5분 기록으로 메운다',async()=>{
 const make=async n=>{const db=sqliteD1();await createIntradayCollector({db,fetchImpl:naver().f}).watch([]);
  db.raw.exec('CREATE TABLE krx_bar_day_v1 (day TEXT PRIMARY KEY, n INTEGER, at INTEGER);CREATE TABLE krx_bar_v1 (day TEXT, code TEXT, open INTEGER, high INTEGER, low INTEGER, close INTEGER, rate REAL, value INTEGER, PRIMARY KEY(day,code)) WITHOUT ROWID;CREATE INDEX krx_bar_code_v1 ON krx_bar_v1(code,day)');
  const days=[];for(let d=Date.parse('2026-12-14T00:00:00Z');days.length<n+1;d-=864e5){const w=new Date(d).getUTCDay();if(w%6)days.push(new Date(d).toISOString().slice(0,10))}
  const bar=(d,c,h)=>db.raw.prepare('INSERT INTO krx_bar_v1 VALUES (?,?,1,?,1,1,0,1)').run(d,c,h),day=d=>db.raw.prepare('INSERT INTO krx_bar_day_v1 VALUES (?,1,1)').run(d);let q=0;
  return {db:{prepare:s=>{q++;return db.prepare(s)},batch:l=>db.batch(l)},raw:db.raw,days,bar,day,get q(){return q}}};
 const a=await make(25);a.days.forEach((d,i)=>{a.day(d);a.bar(d,'200000',i===0?9999:i===19?700:i===20?8888:500+i%3);if(i<12)a.bar(d,'200001',300)});
 assert.deepEqual([...await priorHighs(a.db,['200000','200001','200000'],'2026-12-14')],[['200000',700]],'오늘·20일 앞은 빼고, 19일이 안 되는 새 종목은 모름');
 const n=a.q;assert.deepEqual([...await priorHighs(a.db,['200000'],'2026-12-14')],[['200000',700]]);assert.equal(a.q,n,'같은 날 다시 읽지 않음');
 // 어제(12-11) 일봉이 아직 없음 → 어제 5분 기록의 고가로.
 const b=await make(25);b.days.slice(2).forEach(d=>{b.day(d);b.bar(d,'200000',500);b.bar(d,'200002',500)});const tick=d=>b.raw.prepare('INSERT INTO krx_tick_day_v1 VALUES (?,1)').run(d);tick(b.days[1]);
 b.raw.prepare('INSERT INTO krx_tick_sum_v1 (day,t,last) VALUES (?,?,?)').run(b.days[1],'1535',JSON.stringify({200000:[600,1,1,1,'1535',777]}));
 assert.deepEqual([...await priorHighs(b.db,['200000','200002'],'2026-12-14')],[['200000',777]],'어제 값을 모르는 종목은 모름');
 // 이틀이 비면 세지 않는다.
 const c=await make(25);c.days.slice(3).forEach(d=>{c.day(d);c.bar(d,'200000',500)});for(const d of [c.days[1],c.days[2]])c.raw.prepare('INSERT INTO krx_tick_day_v1 VALUES (?,1)').run(d);
 assert.equal((await priorHighs(c.db,['200000'],'2026-12-14')).size,0);
});
test('장중 거래대금 순위: 가장 최근 슬롯만 거래대금 순, 개수 검사',async()=>{
 const db=sqliteD1();seed(db,30);const c=createIntradayCollector({db,fetchImpl:naver().f});
 assert.equal((await c.top(20)).status,'empty');
 await c.collect(at('2026-12-14T10:01:00+09:00'));await c.collect(at('2026-12-14T10:06:00+09:00'));
 const s0=await c.top(5);assert.equal(s0.t,'1005');assert.equal(s0.rows.length,5);
 // 5분 기록을 직접 고치면 요약을 지워 다시 만들게 한다(요약이 없을 때 한 번 다시 만드는 경로).
 db.raw.prepare("UPDATE krx_tick_v1 SET value=? WHERE code='200007' AND t='1005'").run(9e12);db.raw.prepare('DELETE FROM krx_tick_sum_v1').run();
 const r=await c.top(5);assert.equal(r.status,'ok');assert.equal(r.day,'2026-12-14');assert.equal(r.t,'1005');
 assert.equal(r.rows.length,5);assert.equal(r.rows[0][0],'200007');assert.deepEqual(r.fields,['code','price','rate','value','volume']);
 for(const bad of [0,151,1.5,'20'])assert.equal((await c.top(bad)).status,'invalid');
});

test('하루 요약: 슬롯마다 한 줄만 갱신, 최고가는 하루 최대, 같은 슬롯 재실행은 그대로',async()=>{
 const {mergeSummary}=await import('../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/krx-intraday-collect.mjs');
 let m=mergeSummary({},[['005930',100,1,10,5]],'0900');m=mergeSummary(m,[['005930',120,2,20,6]],'0905');m=mergeSummary(m,[['005930',110,1.5,30,7]],'0910');
 assert.deepEqual(m['005930'],[110,1.5,30,7,'0910',120]);
 assert.deepEqual(mergeSummary(m,[['005930',90,0,5,1]],'0905')['005930'],[110,1.5,30,7,'0910',120],'늦게 온 이전 슬롯은 마지막 값을 바꾸지 않음');
 assert.deepEqual(mergeSummary(m,[['bad',1,1,1,1]],'0915'),m);
});
