// 장중 5분 수집: 합성 네이버 응답, 실제 SQLite.
import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteD1} from './helpers/sqlite-d1.mjs';
import {createIntradayCollector,intradaySlot,parseNaverStock} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/krx-intraday-collect.mjs';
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
 assert.deepEqual(parseNaverStock(o,'2026-12-14'),['005930',70100,-1.5,1234e6,10]);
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
