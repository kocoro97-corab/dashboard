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
test('52주 신고가: 보관한 일봉 전체의 최고가를 기준일 고가가 만든 종목만, 일봉이 모자란 종목은 판정하지 않는다',async()=>{
 const db=sqliteD1(),h=createKrxStockHistory({db,now:()=>1});const ds=weekdays('2026-12-11',90);
 for(const [i,d] of ds.entries()){
  const rows=[row('000001',1000+i,{value:300e9}),row('000002',i<10?5000:1000+i,{value:250e9}),row('000004',i===89?1500:1400,{high:1500,value:180e9})];
  if(i>=20)rows.push(row('000003',1000+i,{value:200e9}));   // 20일 늦게 상장
  if(i!==40&&i!==41)rows.push(row('000005',1000+i,{value:150e9})); // 이틀 빠짐
  await put(db,h,d,rows,{refresh:i===89});
 }
 const seen=[],orig=db.prepare;db.prepare=q=>{seen.push(q);return orig(q)};
 const r=await h.leaders({minValue:0}),f=n=>r.fields.indexOf(n),of=c=>r.rows.find(x=>x[0]===c);
 assert.deepEqual(r.rows.map(x=>x[0]),['000001','000002','000003','000004','000005'],'거래대금 순서는 그대로');
 assert.deepEqual(r.fields.slice(0,13),['code','name','venue','close','rate','value','high20','high60','value20','days','new20','new60','big'],'예전 화면이 읽는 자리는 그대로');
 assert.deepEqual(['000001','000002','000003','000004','000005'].map(c=>of(c)[f('new52')]),[true,false,null,true,true]);
 assert.equal(of('000002')[f('new60')],true,'60일 신고가라도 더 앞의 고점 아래면 52주 신고가가 아님');
 assert.equal(of('000002')[f('h250')],5000);assert.equal(of('000003')[f('n250')],70);
 assert.equal(of('000001')[1],'예시000001');
 assert.deepEqual((await h.leaders({minValue:0,top:2})).rows.map(x=>x[0]),['000001','000002']);
 // 읽기 줄이기: 순위로 자른 뒤에 이름·최고가를 붙인다.
 const q=seen.find(x=>/krx_stat2_v1 y/.test(x));assert.match(q,/FROM \(SELECT \* FROM krx_stat_v1 s WHERE[^)]*LIMIT \?\) s LEFT JOIN/);
});
test('52주 신고가: 기간 지표가 다른 날 것이거나 없으면, 보관한 날이 적으면 판정하지 않는다',async()=>{
 const db=sqliteD1(),h=createKrxStockHistory({db,now:()=>1});const ds=weekdays('2026-12-11',61);
 for(const [i,d] of ds.entries())await put(db,h,d,[row('000001',1000+i)],{refresh:i===60});
 const at=async()=>{const {clearHistoryMemo}=await import('../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/krx-stock-history.mjs');clearHistoryMemo();const r=await h.leaders({minValue:0});return r.rows[0][r.fields.indexOf('new52')]};
 assert.equal(await at(),true);db.raw.exec("UPDATE krx_stat2_v1 SET day='2026-12-10'");assert.equal(await at(),null);db.raw.exec('DELETE FROM krx_stat2_v1');assert.equal(await at(),null);
 const db2=sqliteD1(),h2=createKrxStockHistory({db:db2});for(const d of weekdays('2026-12-11',25))await put(db2,h2,d,[row('000001',1000)]);
 const r=await h2.leaders({minValue:0});assert.equal(r.rows[0][r.fields.indexOf('new20')],true);assert.equal(r.rows[0][r.fields.indexOf('new52')],null);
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
test('조회처 일봉 저장: 확정된 평일만, KRX가 우선, 같은 날은 먼저 들어온 값 유지, 하루 상한',async()=>{
 const db=sqliteD1(),now=Date.parse('2026-12-11T08:00:00Z');// KST 17:00 금요일
 const h=createKrxStockHistory({db,now:()=>now});
 const bars=weekdays('2026-12-11',5).map((d,i)=>[d,null,null,null,1000+i,null]);
 assert.equal((await h.saveBars([{code:'000001',src:'N',bars}])).status,'ok');
 assert.equal((await h.saveBars([{code:'000001',src:'D',bars:[[bars[0][0],null,null,null,1,null]]}])).status,'ok');
 await put(db,h,'2026-12-11',[row('000001',2000)]);
 const r=await h.series(['000001'],{days:5});
 assert.equal(r.status,'ok');const s=r.series['000001'];
 assert.equal(s.length,5);assert.deepEqual(s[0].slice(4),[1000,null,null,'N'],'먼저 들어온 네이버 값 유지');
 assert.equal(s.at(-1)[4],2000);assert.equal(s.at(-1)[7],'KRX','KRX 일봉이 우선');
 for(const bad of [
  [{code:'000001',src:'X',bars}],[{code:'1',src:'N',bars}],[{code:'000001',src:'N',bars:[['2026-12-12',null,null,null,1,null]]}],
  [{code:'000001',src:'N',bars:[['2026-12-13',null,null,null,1,null]]}],[{code:'000001',src:'N',bars:[['2026-12-10',null,null,null,0,null]]}],
  [{code:'000001',src:'N',bars:[['2026-12-10',100,90,80,95,null]]}],[{code:'000001',src:'N',bars:[]}]])
  assert.equal((await h.saveBars(bad)).status,'invalid',JSON.stringify(bad));
 const early=createKrxStockHistory({db,now:()=>Date.parse('2026-12-11T05:00:00Z')});// KST 14:00
 assert.equal((await early.saveBars([{code:'000002',src:'Y',bars:[['2026-12-11',null,null,null,5,null]]}])).status,'invalid','장중 당일 봉은 저장하지 않음');
 const big=weekdays('2026-12-11',200).map(d=>[d,null,null,null,10,null]);
 for(let i=0;i<5;i++)assert.equal((await h.saveBars(Array.from({length:10},(_,k)=>({code:String(100000+i*10+k),src:'Y',bars:big})))).status,'ok');
 assert.equal((await h.saveBars(Array.from({length:10},(_,k)=>({code:String(200000+k),src:'Y',bars:big.slice(1)})))).status,'ok');
 assert.equal((await h.saveBars([{code:'999999',src:'Y',bars:big}])).status,'budget','하루 12,000행 넘으면 거절');
});
test('기간 분석 미리보기: 키 형식 고정, 더 최근 것만 덮어씀',async()=>{
 const db=sqliteD1(),h=createKrxStockHistory({db,now:()=>Date.parse('2026-12-11T08:00:00Z')});
 const key='sector-preview:v1:["KR","theme","5d"]',wire=r=>JSON.stringify({body:'{"r":'+r+'}',hash:'a'.repeat(64)});
 assert.equal((await h.readPreview(key)).wire,null);
 assert.equal((await h.savePreview(key,wire(1),100)).status,'ok');
 assert.equal((await h.savePreview(key,wire(0),50)).status,'ok');
 assert.equal((await h.readPreview(key)).wire,wire(1),'오래된 값은 덮어쓰지 않음');
 await h.savePreview(key,wire(2),200);assert.equal((await h.readPreview(key)).received,200);
 for(const [k,w,r] of [['sector-preview:v1:["KR","theme","7d"]',wire(1),1],[key,'x',1],[key,wire(1),0],[key,'{"body":"x","hash":"z"}',1],[key,wire(1).padEnd(9001,' '),1]])
  assert.equal((await h.savePreview(k,w,r)).status,'invalid');
 assert.equal((await h.readPreview('other')).status,'invalid');
});
