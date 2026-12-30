// 기간별 지표 재계산: 읽기를 줄인 새 문장이 예전 문장(순번을 매기는 방식)과 똑같은 값을 내는지, 실패했을 때 쉬었다가 다시 하는지. 모두 지어낸 자료.
import {test} from 'node:test';import assert from 'node:assert/strict';
import {sqliteD1} from './helpers/sqlite-d1.mjs';
import {createKrxStockHistory,stat2Sql} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/krx-stock-history.mjs';
import {runStockStore} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/krx-pilot-entry-candidate.mjs';
// 2026-12-30까지 쓰던 문장 그대로.
const OLD=`INSERT INTO krx_stat2_v1 (code,day,name,venue,close,rate,value,high,mcap,ma5,ma20,ma60,ma120,c5,c20,c60,h20p,h60p,h250,l250,v20,v5,v5p,upv20,dnv20,n)
    SELECT a.code,?2,nm.name,nm.venue,a.close,a.rate,a.value,a.high,m.mcap,a.ma5,a.ma20,a.ma60,a.ma120,a.c5,a.c20,a.c60,a.h20p,a.h60p,a.h250,a.l250,a.v20,a.v5,a.v5p,a.upv20,a.dnv20,a.n FROM (
     SELECT code,MAX(CASE WHEN rn=1 THEN day END) AS d1,MAX(CASE WHEN rn=1 THEN close END) AS close,MAX(CASE WHEN rn=1 THEN rate END) AS rate,MAX(CASE WHEN rn=1 THEN value END) AS value,MAX(CASE WHEN rn=1 THEN high END) AS high,
      AVG(CASE WHEN rn<=5 THEN close END) AS ma5,AVG(CASE WHEN rn<=20 THEN close END) AS ma20,AVG(CASE WHEN rn<=60 THEN close END) AS ma60,AVG(CASE WHEN rn<=120 THEN close END) AS ma120,
      MAX(CASE WHEN rn=6 THEN close END) AS c5,MAX(CASE WHEN rn=21 THEN close END) AS c20,MAX(CASE WHEN rn=61 THEN close END) AS c60,
      MAX(CASE WHEN rn BETWEEN 2 AND 21 THEN high END) AS h20p,MAX(CASE WHEN rn BETWEEN 2 AND 61 THEN high END) AS h60p,MAX(high) AS h250,MIN(CASE WHEN low>0 THEN low END) AS l250,
      AVG(CASE WHEN rn BETWEEN 2 AND 21 THEN value END) AS v20,AVG(CASE WHEN rn<=5 THEN value END) AS v5,AVG(CASE WHEN rn BETWEEN 6 AND 10 THEN value END) AS v5p,
      SUM(CASE WHEN rn<=20 AND rate>0 THEN value ELSE 0 END) AS upv20,SUM(CASE WHEN rn<=20 AND rate<0 THEN value ELSE 0 END) AS dnv20,COUNT(*) AS n
     FROM (SELECT code,day,high,low,close,rate,value,ROW_NUMBER() OVER (PARTITION BY code ORDER BY day DESC) AS rn FROM krx_bar_v1 WHERE day>=?1 AND day<=?2) GROUP BY code) a
    LEFT JOIN krx_name_v1 nm ON nm.code=a.code
    LEFT JOIN krx_mcap_v1 m ON m.code=a.code
    WHERE a.d1=?2`;
const DAILY='CREATE TABLE IF NOT EXISTS krx_stock_daily_v1 (day TEXT NOT NULL, venue TEXT NOT NULL, rows TEXT NOT NULL, count INTEGER NOT NULL, fetched_at INTEGER NOT NULL, PRIMARY KEY(day, venue))';
const lastDays=(end,n)=>{const out=[];for(let d=Date.parse(end+'T00:00:00Z');out.length<n;d-=86400000){const w=new Date(d).getUTCDay();if(w>0&&w<6)out.push(new Date(d).toISOString().slice(0,10))}return out};
let seed=11;const rnd=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648,int=(a,b)=>a+Math.floor(rnd()*(b-a+1));
// 가지가지 모양의 종목: 빠짐없음, 새로 상장, 중간에 빠진 날, 거래정지(거래대금 0), 최신일이 없음, 하루뿐, 목록에 없는 날의 막대.
async function market(n,codes=60,{orphan=false}={}){
 const db=sqliteD1(),h=createKrxStockHistory({db});await h.days();db.raw.exec(DAILY);
 const list=lastDays('2026-12-29',n),bar=db.raw.prepare('INSERT INTO krx_bar_v1 VALUES (?,?,?,?,?,?,?,?)'),shapes={};
 db.raw.exec('BEGIN');
 for(let i=0;i<codes;i++){const code=String(100000+i*10),kind=['full','full','full','new','gap','halt','gone','one','head','tail'][i%10];shapes[kind]=(shapes[kind]||0)+1;
  const born=kind==='new'?int(1,n):kind==='one'?1:n,miss=new Set(kind==='gap'?Array.from({length:int(1,6)},()=>int(1,n-1)):kind==='gone'?[0]:kind==='head'?[1]:kind==='tail'?[Math.min(n-1,[4,5,9,19,20,59,60,119][int(0,7)])]:[]);
  for(let k=0;k<born;k++){if(miss.has(k))continue;const c=int(900,90000),halt=kind==='halt'&&k%7<3;bar.run(list[k],code,c,halt?0:c+int(0,900),halt?0:c-int(0,800),c,halt?0:int(-3000,3000)/100,halt?0:int(1,9e11))}
  if(orphan&&i%4===0)bar.run('2026-12-26',code,1000,int(1e5,2e5),1,1000,1,5);   // 토요일(목록에 없는 날)
  db.raw.prepare('INSERT INTO krx_name_v1 VALUES (?,?,?)').run(code,'가상'+i,'KOSPI')}
 for(const d of list)db.raw.prepare('INSERT INTO krx_bar_day_v1 VALUES (?,?,1)').run(d,codes);
 db.raw.prepare('INSERT INTO krx_stock_daily_v1 VALUES (?,?,?,1,1)').run(list[0],'KOSPI',JSON.stringify(Array.from({length:codes},(_,i)=>[String(100000+i*10),'가상'+i,'KOSPI',0,0,0,0,0,0,0,0,int(1e10,9e13)])));
 db.raw.exec('COMMIT');return {db,h,list,shapes};
}
const table=db=>db.raw.prepare('SELECT * FROM krx_stat2_v1 ORDER BY code').all().map(x=>({...x}));
test('같은 값: 일수와 종목 모양을 바꿔 가며 예전 문장과 모든 칸을 견준다',async()=>{
 for(const n of [1,4,5,6,9,10,19,20,21,22,59,60,61,62,119,120,121,250])for(const orphan of [false,true]){
  if(orphan&&n<3)continue;
  const {db,h,list,shapes}=await market(n,60,{orphan});if(n>1)assert.equal(Object.keys(shapes).length,8);
  assert.equal((await h.recompute2()).days,n);const now=table(db);
  db.raw.exec('DELETE FROM krx_stat2_v1');db.raw.prepare(OLD).run(list.at(-1),list[0]);const old=table(db);
  assert.ok(old.length>=40,String(old.length));assert.deepEqual(now,old,n+'일'+(orphan?' (목록에 없는 날 포함)':''));
 }
});
test('읽는 길: 큰 표는 한 번만 훑고 순번을 매기지 않으며, 빠진 날이 있는 종목만 색인으로 따로 읽는다',async()=>{
 const {db,h,list}=await market(130);await h.recompute2();const S=stat2Sql(),plan=(q,...a)=>db.raw.prepare('EXPLAIN QUERY PLAN '+q).all(...a).map(x=>x.detail);
 const fast=plan(S.fast,list.at(-1),list[0],...Array(8).fill(list[0])),gaps=plan(S.gaps,list.at(-1),list[0]);
 assert.equal(fast.filter(x=>/krx_bar_v1/.test(x)).length,1);assert.ok(fast.some(x=>/krx_bar_v1 USING PRIMARY KEY/.test(x)),fast.join('|'));assert.ok(!/ROW_NUMBER/.test(S.fast));
 assert.ok(gaps.some(x=>/krx_bar_v1 USING INDEX krx_bar_code_v1 \(code=\? AND day/.test(x)),gaps.join('|'));
});
const failing=db=>{const w={reads:0,on:true,next:false},real=db.batch.bind(db);return Object.assign(w,{db:{prepare:s=>{if(s.includes(' AS even'))w.next=true;return db.prepare(s)},batch:async st=>{const heavy=w.next;w.next=false;if(heavy)w.reads++;if(w.on&&heavy)throw Error('D1_ERROR: daily limit');return real(st)}}})};
test('다시 하기: 실패하면 1시간을 쉬고 같은 날 두 번까지만, 09:00 KST에 날이 바뀌면 바로 다시 한다',async()=>{
 const {db}=await market(30);let t=Date.parse('2026-12-30T07:00:00+09:00');const f=failing(db),h=createKrxStockHistory({db:f.db,now:()=>t});
 await assert.rejects(h.refreshStats());assert.equal(f.reads,1);
 t+=300000;assert.equal((await h.refreshStats()).status,'resting');t+=3600000;await assert.rejects(h.refreshStats());assert.equal(f.reads,2);
 t=Date.parse('2026-12-30T08:59:00+09:00');assert.equal((await h.refreshStats()).status,'resting');assert.equal(f.reads,2);
 f.on=false;t=Date.parse('2026-12-30T09:05:00+09:00');assert.equal((await h.refreshStats({newDayOnly:true})).status,'ok');assert.equal(f.reads,3);
 t+=300000;assert.equal((await h.refreshStats()).status,'fresh');assert.equal((await h.refreshStats({newDayOnly:true})).status,'fresh');assert.equal(f.reads,3);
});
test('다시 하기: 쓰기 한도에 막혔으면 큰 읽기를 시작하지 않는다',async()=>{
 const {db}=await market(30),f=failing(db);let t=Date.parse('2026-12-30T07:00:00+09:00');
 const shut={batch:f.db.batch,prepare:s=>/^\s*INSERT INTO krx_run_v1/.test(s)?{bind:()=>({run:async()=>{throw Error('D1_ERROR: write limit')}})}:db.prepare(s)},h=createKrxStockHistory({db:shut,now:()=>t});
 for(let i=0;i<5;i++){await assert.rejects(h.refreshStats());t+=300000}assert.equal(f.reads,0);
});
test('예약 실행: 새 거래일 지표가 밤에 막혔으면 장중 첫 실행에서 한 번 더 하고, 5분마다 되풀이하지 않는다',async()=>{
 const {db}=await market(30),f=failing(db),env={MYINVEST_KRX_DISPLAY_ENABLED:'true',MARKET_D1:f.db,KRX_API_KEY:'SYNTHETIC'};
 const naver=async url=>new Response(JSON.stringify({datas:url.split('/').pop().split(',').map(c=>({itemCode:c,closePrice:'1000',fluctuationsRatio:'1',accumulatedTradingValue:'10',localTradedAt:'2026-12-30T09:05:00+09:00'}))}),{status:200,headers:{'content-type':'application/json'}});
 const run=async s=>{const t=Date.parse('2026-12-30T'+s+':00+09:00');return runStockStore({cron:'*/5 * * * *',scheduledTime:t},env,{now:()=>t,fetchImpl:naver})};
 const a=await run('09:05');assert.equal(a.stat,'failed');assert.equal((await run('09:10')).stat,'resting');assert.equal((await run('09:15')).stat,'resting');assert.equal(f.reads,1);
 f.on=false;assert.equal((await run('10:10')).stat,'ok');assert.equal(f.reads,2);assert.equal((await run('10:15')).stat,undefined);assert.equal(f.reads,2);
 assert.equal((await createKrxStockHistory({db}).stat2Meta()).day,'2026-12-29');
});
