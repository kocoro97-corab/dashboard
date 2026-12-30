// 기간별 후보·과거 채우기 한도·단타 재료·텔레그램 알림: 합성 시세와 실제 SQLite로 SQL까지 확인.
import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteD1} from './helpers/sqlite-d1.mjs';
import {createKrxStockHistory} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/krx-stock-history.mjs';
import {createIntradayCollector} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/krx-intraday-collect.mjs';
import {createAlerts,cleanRules,cleanCfg,judge,validTelegram,storeProblem} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/krx-alerts.mjs';
const weekdays=(end,n)=>{const out=[];let d=end;while(out.length<n){const w=new Date(d+'T00:00:00Z').getUTCDay();if(w>0&&w<6)out.unshift(d);d=new Date(Date.parse(d+'T00:00:00Z')-864e5).toISOString().slice(0,10)}return out};
const DAILY='CREATE TABLE IF NOT EXISTS krx_stock_daily_v1 (day TEXT NOT NULL, venue TEXT NOT NULL, rows TEXT NOT NULL, count INTEGER NOT NULL, stored_at INTEGER NOT NULL, PRIMARY KEY(day, venue))';
async function put(db,h,day,rows,opt){db.raw.exec(DAILY);db.raw.prepare('INSERT OR REPLACE INTO krx_stock_daily_v1 VALUES (?,?,?,?,?)').run(day,'KOSPI',JSON.stringify(rows),rows.length,1);return h.ingest(day,opt)}
// [code,name,venue,close,diff,rate,open,high,low,volume,value,marketCap]
const row=(code,close,{rate=1,value=20e9,cap=1e12,name='예시'+code,prev=close}={})=>[code,name,'KOSPI',close,close-prev,rate,prev,close,Math.min(prev,close),1000,value,cap];
async function build(n=130){
 const db=sqliteD1(),h=createKrxStockHistory({db,now:()=>Date.parse('2026-12-14T00:00:00Z')});const ds=weekdays('2026-12-11',n);
 for(const [i,d] of ds.entries()){
  const up=1000+i*10,flat=1000+(i%2),late=i<n-5?1000:1000+(i-(n-6))*80;
  await put(db,h,d,[row('000010',up,{rate:1,prev:up-10}),row('000020',flat,{rate:i%2?0.1:-0.1,prev:flat}),row('000030',late,{rate:late>1000?8:0,prev:i<n-5?1000:late-80,value:i<n-5?10e9:60e9}),
   row('000035',up,{name:'예시우'}),row('000040',up,{name:'제1호스팩'}),row('000050',up,{cap:5e10})],{refresh:i===n-1});
 }
 return {db,h};
}
test('기간 지표: 보통주·시총 하한·스팩 제외, 20·60일 조건과 상대강도',async()=>{
 const {h}=await build();
 const meta=await h.stat2Meta();assert.equal(meta.days,130);
 const p60=await h.period({period:'60d',rsPct:0.5});assert.equal(p60.status,'ok');
 const codes=p60.rows.map(r=>r[0]);assert.ok(codes.includes('000010'),'꾸준히 오른 정배열 종목');
 for(const c of ['000035','000040','000050'])assert.ok(!codes.includes(c),'우선주·스팩·시총 미달 제외 '+c);
 assert.ok(!codes.includes('000020'),'횡보 종목은 60일 조건 미달');
 assert.deepEqual((await h.period({period:'60d',rsPct:0.2})).rows.map(r=>r[0]),['000030'],'상대강도 상위 20%만');
 const p5=await h.period({period:'5d',top:5});assert.equal(p5.rows[0][0],'000030','최근 5일 급등·거래대금 증가 종목이 5일 1위');
 const F=p5.fields,ret=p5.rows[0][F.indexOf('ret')];assert.ok(ret>0.3);
 assert.equal((await h.period({period:'1y'})).status,'invalid');assert.equal((await h.period({period:'5d',near:2})).status,'invalid');
});
test('과거 채우기: 오늘 쓴 D1 행 수(막대 1행 = 표+색인 2행)가 한도 미만일 때만 더 받고, 진행 상황을 알려 준다',async()=>{
 const {h}=await build(12);
 assert.equal(await h.takeBackfill(200),true);await h.chargeBackfill(80);assert.equal(await h.takeBackfill(200),true);await h.chargeBackfill(30);assert.equal(await h.takeBackfill(200),false);
 const s=await h.backfillStatus();assert.equal(s.storedDays,12);assert.equal(s.keepDays,250);assert.equal(s.todayRows,220);assert.equal(s.rowCap,90000);assert.equal(s.rowUnit,'d1-writes');assert.equal(s.latest,'2026-12-11');
});
test('단타 재료: 오늘 5분 기록 + 오늘 최고가 + 20일 평균 거래대금, 기록 없는 테마 종목은 지표만',async()=>{
 const {db}=await build(30);
 const c=createIntradayCollector({db,now:()=>1});await c.watch([]);
 db.raw.exec("INSERT INTO krx_tick_v1 VALUES ('2026-12-14','000030','0905',1500,5,1e10,1),('2026-12-14','000030','0910',1450,4,2e10,1),('2026-12-14','000030','0915',1480,4.5,7e10,1)");
 db.raw.exec("INSERT INTO krx_tick_day_v1 VALUES ('2026-12-14',3)");
 const r=await c.dayTop(['000010']);assert.equal(r.status,'ok');const F=r.fields,a=r.rows.find(x=>x[0]==='000030'),b=r.rows.find(x=>x[0]==='000010');
 assert.equal(a[F.indexOf('price')],1480);assert.equal(a[F.indexOf('hi')],1500);assert.equal(a[F.indexOf('t')],'0915');assert.ok(a[F.indexOf('v20')]>0);
 assert.equal(b[F.indexOf('price')],null);assert.ok(b[F.indexOf('v20')]>0);
 assert.ok(!F.includes('h19'),'주도주 판정이 아닐 때는 앞선 고점을 읽지 않음');
 const l=await c.dayTop(['000010'],{lead:true}),H=l.fields.indexOf('h19'),want=db.raw.prepare("SELECT MAX(high) h FROM (SELECT high FROM krx_bar_v1 WHERE code='000010' AND day<'2026-12-14' ORDER BY day DESC LIMIT 19)").get().h;
 assert.equal(l.rows.find(x=>x[0]==='000010')[H],want);assert.equal(l.rows.find(x=>x[0]==='000030')[H],null,'거래대금 기준을 못 넘은 종목은 읽지 않음');assert.equal((await c.dayTop([],{lead:1})).status,'invalid');
 assert.equal((await c.dayTop(['bad'])).status,'invalid');
});
test('알림 규칙 검사·판정',()=>{
 assert.equal(cleanRules([{code:'005930',target:80000}])[0].move,true);assert.equal(cleanRules([{code:'x'}]),null);assert.equal(cleanRules([{code:'005930',target:-1}]),null);
 assert.equal(cleanCfg({movePct:0,surgeMult:3,repeatMin:60}),null);assert.deepEqual(cleanCfg(undefined),{movePct:5,surgeMult:3,repeatMin:60});
 const cfg={movePct:5,surgeMult:3,repeatMin:60};
 const k=judge({target:1000,stop:900,move:true,surge:true},{price:1010,rate:6,value:3e10},{v20:2e10},cfg,{elapsed:0.5}).map(x=>x[0]);
 assert.deepEqual(k,['target','up','surge']);
 assert.deepEqual(judge({stop:900,move:true,surge:false},{price:890,rate:-2,value:1},{},cfg).map(x=>x[0]),['stop']);
 assert.equal(validTelegram({TELEGRAM_BOT_TOKEN:'123456:'+'a'.repeat(35),TELEGRAM_CHAT_ID:'-100123'}),true);assert.equal(validTelegram({}),false);
});
test('알림 발송: 조건 맞는 종목만 한 메시지로, 재알림 간격 안에는 다시 안 보냄, 비밀값 없으면 건너뜀',async()=>{
 const {db}=await build(25);let t=Date.parse('2026-12-14T01:30:00Z');const sent=[];
 const fetchImpl=async(url,o)=>{sent.push({url,body:JSON.parse(o.body)});return {status:200}};
 const a=createAlerts({db,fetchImpl,now:()=>t}),env={TELEGRAM_BOT_TOKEN:'123456:'+'a'.repeat(35),TELEGRAM_CHAT_ID:'42'};
 assert.equal((await a.save([{code:'000030',name:'예시',target:1400,stop:null,hold:true},{code:'000010',target:99999}],{movePct:5,surgeMult:3,repeatMin:60})).status,'ok');
 const c=createIntradayCollector({db,now:()=>t});assert.ok((await c.candidates('2026-12-14')).includes('000030'),'알림 종목도 수집 대상');
 db.raw.exec("INSERT INTO krx_tick_v1 VALUES ('2026-12-14','000030','1030',1480,6,1e9,1),('2026-12-14','000010','1030',1200,1,1e9,1)");
 assert.equal((await a.evaluate({},{day:'2026-12-14',t:'1030'})).status,'unset');
 assert.equal((await a.evaluate(env,{day:'2026-12-14',t:'1030'})).status,'sent');
 assert.equal(sent.length,1);assert.match(sent[0].body.text,/\[보유\] 예시\(000030\) 1,480원 · 목표가 1,400 도달/);assert.match(sent[0].body.text,/급등 \+6\.00%/);assert.doesNotMatch(sent[0].body.text,/000010/);
 assert.equal(sent[0].body.chat_id,'42');assert.match(sent[0].url,/^https:\/\/api\.telegram\.org\/bot123456:/);
 t+=10*60000;db.raw.exec("INSERT INTO krx_tick_v1 VALUES ('2026-12-14','000030','1040',1490,6.5,1e9,1)");
 assert.equal((await a.evaluate(env,{day:'2026-12-14',t:'1040'})).status,'quiet','60분 안에는 다시 안 보냄');
 t+=61*60000;db.raw.exec("INSERT INTO krx_tick_v1 VALUES ('2026-12-14','000030','1141',1490,6.5,1e9,1)");
 assert.equal((await a.evaluate(env,{day:'2026-12-14',t:'1141'})).status,'sent');
 assert.equal((await a.test(env)).status,'ok');assert.equal((await a.test(env)).status,'busy');
 assert.equal((await a.test({})).reason,'token-missing');assert.equal((await a.test({...env,TELEGRAM_CHAT_ID:env.TELEGRAM_CHAT_ID+'\n'})).reason,'chat-format');
});
test('저장소가 쓰기를 막아도 읽기·연결 확인은 되고, 원인은 종류로만',async()=>{
 const {db}=await build(1);const env={TELEGRAM_BOT_TOKEN:'123456:'+'a'.repeat(35),TELEGRAM_CHAT_ID:'42'};let sent=0;
 const a=createAlerts({db,fetchImpl:async()=>{sent++;return {status:200}},now:()=>Date.parse('2026-12-14T01:30:00Z')});
 await a.save([{code:'000030',name:'예시',target:1400,stop:null}],{movePct:5,surgeMult:3,repeatMin:60});
 // 표가 있는 상태에서 쓰기가 막힌 D1: 만들기·쓰기 문은 실패, 읽기는 성공
 const ro={prepare:s=>{const p=db.prepare(s);return /^\s*(CREATE|INSERT|UPDATE|DELETE)/i.test(s)?{...p,bind:()=>({run:async()=>{throw Error('D1_ERROR: Exceeded maximum daily rows written')}}),run:async()=>{throw Error('D1_ERROR: Exceeded maximum daily rows written')}}:p},batch:async()=>{throw Error('D1_ERROR: Exceeded maximum daily rows written')}};
 const b=createAlerts({db:ro,fetchImpl:async()=>{sent++;return {status:200}}});
 assert.equal((await b.readAll()).rules[0].code,'000030');
 assert.equal((await b.test(env)).status,'ok');assert.equal(sent,1);
 assert.equal(storeProblem(Error('D1_ERROR: Exceeded maximum daily rows written')),'store-limit');assert.equal(storeProblem(TypeError('ALERT_CONFIG')),'store-missing');
});

test('주도주 변화: 하루 한 번 기간별 상위 20을 남기고 앞 기록과의 차이만 돌려준다',async()=>{
 const {db,h}=await build(24);
 const first=await h.leaderChange();assert.equal(first.day,'2026-12-11');assert.deepEqual(first.items.map(x=>[x.period,x.prev]),[['5d',null],['20d',null],['60d',null]]);
 // 다음 영업일: 000030 거래대금이 끊겨 5일 목록에서 빠지고 000060이 새로 든다.
 const days=weekdays('2026-12-11',11);
 for(const [i,d] of days.entries())await put(db,h,d,[row('000010',1240+i,{prev:1239+i}),row('000060',1000+i*30,{rate:3,prev:1000+(i-1)*30,value:i>5?60e9:10e9})],{refresh:false});
 await put(db,h,'2026-12-14',[row('000010',900,{rate:-20,prev:1250}),row('000030',800,{rate:-30,prev:1400}),row('000060',1400,{rate:5,prev:1300,value:90e9})]);
 const v=await h.leaderChange();assert.equal(v.day,'2026-12-14');const five=v.items.find(x=>x.period==='5d');
 assert.equal(five.prev,'2026-12-11');assert.equal(five.steady,true);assert.deepEqual(five.in,[['000060','예시000060']]);assert.ok(five.out.some(x=>x[0]==='000030'));assert.ok(!five.in.some(x=>x[0]==='000030'));
 // 같은 날 다시 계산해도 앞 기록은 그대로, 과거 채우기로 보관 일수가 크게 다르면 steady=false.
 await h.recompute2();assert.equal((await h.leaderChange()).items[0].prev,'2026-12-11');
 db.raw.exec("UPDATE krx_lead_v1 SET days=3 WHERE day='2026-12-11'");assert.equal((await h.leaderChange()).items[0].steady,false);
 for(let i=1;i<=14;i++)db.raw.exec("INSERT INTO krx_lead_v1 VALUES ('2026-11-"+String(i).padStart(2,'0')+"','5d',1,'[]')");
 await h.recompute2();assert.equal(db.raw.prepare('SELECT COUNT(DISTINCT day) AS n FROM krx_lead_v1').get().n,10,'10일만 보관');
});
test('주도주 기록 저장이 실패해도 지표 계산은 끝난다',async()=>{
 const {db,h}=await build(12);db.raw.exec('DROP TABLE krx_lead_v1');assert.equal((await h.recompute2()).status,'ok');
});
