// KRX 일봉 보관·주도주 지표: 합성 시세만 사용, 실제 SQLite로 SQL까지 확인.
import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteD1} from './helpers/sqlite-d1.mjs';
import {createKrxStockHistory} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/krx-stock-history.mjs';
const weekdays=(end,n)=>{const out=[];let d=end;while(out.length<n){const w=new Date(d+'T00:00:00Z').getUTCDay();if(w>0&&w<6)out.unshift(d);d=new Date(Date.parse(d+'T00:00:00Z')-864e5).toISOString().slice(0,10)}return out};
// [code,name,venue,close,diff,rate,open,high,low,volume,value,marketCap]
const DAILY='CREATE TABLE IF NOT EXISTS krx_stock_daily_v1 (day TEXT NOT NULL, venue TEXT NOT NULL, rows TEXT NOT NULL, count INTEGER NOT NULL, stored_at INTEGER NOT NULL, PRIMARY KEY(day, venue))';
// krxStockDaily가 저장한 것처럼 하루치를 넣고 막대로 옮긴다.
async function put(db,h,day,rows,opt){db.raw.exec(DAILY);const k=rows.filter(r=>r[2]==='KOSPI'),q=rows.filter(r=>r[2]==='KOSDAQ');
 for(const [v,list] of [['KOSPI',k],['KOSDAQ',q]])if(list.length)db.raw.prepare('INSERT OR REPLACE INTO krx_stock_daily_v1 VALUES (?,?,?,?,?)').run(day,v,JSON.stringify(list),list.length,1);
 return h.ingest(day,opt)}
const row=(code,close,{rate=1,high=close,value=200e9}={})=>[code,'예시'+code,'KOSPI',close,10,rate,close-10,high,close-20,1000,value,1e12];
test('60일 쌓이면 신고가·장대양봉·20일 평균 거래대금을 계산',async()=>{
 const db=sqliteD1(),h=createKrxStockHistory({db,now:()=>1});const ds=weekdays('2026-12-11',61);
 for(const [i,d] of ds.entries()){
  const last=i===ds.length-1;
  await put(db,h,d,[row('000001',1000+i,{high:1000+i}),row('000002',last?900:1500,{high:last?950:1500,rate:last?12:0}),Object.assign(row('000003',500,{value:50e9}),{2:'KOSDAQ'})]);
 }
 const r=await h.leaders({minValue:100e9});
 assert.equal(r.status,'ok');assert.equal(r.day,'2026-12-11');assert.equal(r.storedDays,61);
 const a=r.rows.find(x=>x[0]==='000001'),b=r.rows.find(x=>x[0]==='000002');
 assert.deepEqual([a[10],a[11],a[12]],[true,true,false],'계속 오른 종목은 20·60일 신고가');
 assert.deepEqual([b[10],b[11],b[12]],[false,false,true],'급등했지만 예전 고가 아래면 신고가 아님, 장대양봉은 표시');
 assert.equal(r.rows.some(x=>x[0]==='000003'),false,'거래대금 1천억 미만 제외');
 assert.equal(a[8],200e9);
 assert.deepEqual((await h.leaders({filter:'big'})).rows.map(x=>x[0]),['000002']);
});
test('20일 미만이면 신고가로 표시하지 않음',async()=>{
 const db=sqliteD1(),h=createKrxStockHistory({db});
 for(const d of weekdays('2026-12-11',5))await put(db,h,d,[row('000001',1000)]);
 const r=await h.leaders({minValue:0});assert.equal(r.rows[0][10],false);assert.equal(r.rows[0][9],5);
});
test('250영업일 넘으면 오래된 날을 지운다',async()=>{
 const db=sqliteD1(),h=createKrxStockHistory({db});const ds=weekdays('2026-12-11',253);
 for(const d of ds)await put(db,h,d,[row('000001',1000)],{refresh:false});
 const all=await h.days(400);assert.equal(all.length,250);assert.equal(all.at(-1),ds[3]);
 const n=db.raw.prepare('SELECT COUNT(*) c FROM krx_bar_v1').get().c;assert.equal(n,250);
});
test('종목별 일봉과 과거 채우기 대상',async()=>{
 const db=sqliteD1(),h=createKrxStockHistory({db});const ds=weekdays('2026-12-11',10);
 for(const d of ds.slice(5))await put(db,h,d,[row('000001',1000),row('000002',2000)]);
 db.raw.prepare("INSERT INTO krx_stock_daily_v1 VALUES (?, 'NONE','[]',0,1)").run(ds[4]);
 const s=await h.series(['000001'],{days:3});assert.equal(s.series['000001'].length,3);assert.equal(s.series['000001'][2][0],'2026-12-11');
 assert.deepEqual(await h.missing('2026-12-11',{limit:2}),[ds[3],ds[2]],'휴장일 기록은 건너뜀');
 assert.equal((await h.series(['bad'])).status,'invalid');assert.equal((await h.leaders({filter:'x'})).status,'invalid');
});
test('전 종목 하루치 저장은 D1 안에서 처리(Worker가 행을 만들지 않음)',async()=>{
 const db=sqliteD1(),h=createKrxStockHistory({db});const seen=[];
 const orig=db.prepare;db.prepare=sql=>{seen.push(sql);return orig(sql)};
 const rows=Array.from({length:2700},(_,i)=>{const r=row(String(100000+i),1000+i);if(i%2)r[2]='KOSDAQ';return r});
 const r=await put(db,h,'2026-12-11',rows);assert.equal(r.count,2700);
 assert.ok(seen.every(q=>!/VALUES \(\?,\?,\?,\?,\?,\?,\?,\?\)/.test(q)),'행 단위 VALUES 문장 없음');
 assert.equal(db.raw.prepare("SELECT venue FROM krx_name_v1 WHERE code='100001'").get().venue,'KOSDAQ');
 const before=db.raw.prepare('SELECT COUNT(*) c FROM krx_name_v1').get().c;await h.ingest('2026-12-11');
 assert.equal(db.raw.prepare('SELECT COUNT(*) c FROM krx_name_v1').get().c,before);
});
