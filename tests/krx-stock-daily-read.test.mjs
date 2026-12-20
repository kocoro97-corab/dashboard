// KRX 전 종목 일별 시세 읽기: 합성 응답·메모리 D1만 사용.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createKrxStockDailyRead,compactKrxRows,krxLatestCandidate} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/krx-stock-daily-read.mjs';

export function fakeD1(){
 const rows=new Map(),meter=new Map();
 const stmt=(sql,args=[])=>({bind:(...a)=>stmt(sql,a),
  async all(){if(sql.startsWith('SELECT venue'))return {success:true,results:[...rows.values()].filter(r=>r.day===args[0])};throw Error(sql)},
  async first(){if(sql.startsWith('INSERT INTO krx_stock_daily_meter_v1')){const cur=meter.get(args[0])||0;if(cur&&args.length>1&&cur>=args[1])return null;const c=cur+1;meter.set(args[0],c);return {calls:c}}throw Error(sql)},
  async run(){if(sql.startsWith('INSERT OR IGNORE INTO krx_stock_daily_v1')){const none=sql.includes("'NONE'"),[day,venue,...rest]=args,k=day+':'+(none?'NONE':venue);
    if(!rows.has(k))rows.set(k,none?{day,venue:'NONE',rows:'[]',count:0,stored_at:args[1]}:{day,venue,rows:rest[0],count:rest[1],stored_at:rest[2]});return {success:true}}
   if(sql.startsWith('CREATE'))return {success:true};throw Error(sql)}});
 return {rows,meter,prepare:sql=>stmt(sql),batch:async list=>Promise.all(list.map(s=>s.run()))};
}
const krxRow=(i,basDd,venue)=>({BAS_DD:basDd,ISU_CD:String(100000+i).slice(0,6),ISU_NM:venue+' 종목'+i,MKT_NM:venue,TDD_CLSPRC:String(1000+i),CMPPREVDD_PRC:String(i%7-3),FLUC_RT:((i%7-3)/10).toFixed(2),
 TDD_OPNPRC:String(1000+i),TDD_HGPRC:String(1010+i),TDD_LWPRC:String(990+i),ACC_TRDVOL:String(i*100),ACC_TRDVAL:String(i*1000000),MKTCAP:String(i*1e9),LIST_SHRS:'1000'});
export function fakeKrx({empty=new Set(),count=400}={}){
 const calls=[];
 const f=async(url,opts)=>{const u=new URL(url);calls.push({path:u.pathname,day:u.searchParams.get('basDd'),key:opts.headers.AUTH_KEY});
  const venue=u.pathname.endsWith('stk_bydd_trd')?'KOSPI':'KOSDAQ',d=u.searchParams.get('basDd');
  const list=empty.has(d)?[]:Array.from({length:count},(_,i)=>krxRow(venue==='KOSPI'?i+1:i+5001,d,venue));
  return new Response(JSON.stringify({OutBlock_1:list}),{status:200,headers:{'content-type':'application/json; charset=utf-8'}})};
 return {f,calls};
}
const at=(s)=>Date.parse(s);

test('최근 공개일 계산: 다음 영업일 오전 8시 이후',()=>{
 assert.equal(krxLatestCandidate(at('2026-12-11T09:00:00+09:00')),'2026-12-10');
 assert.equal(krxLatestCandidate(at('2026-12-11T07:00:00+09:00')),'2026-12-09');
 assert.equal(krxLatestCandidate(at('2026-12-13T12:00:00+09:00')),'2026-12-11'); // 일요일
 assert.equal(krxLatestCandidate(at('2026-12-14T09:00:00+09:00')),'2026-12-11'); // 월요일 오전
 // 금요일 자료는 토요일 오전 8시 이후 공개: 주말·월요일 새벽에 아직 공개 안 된 날을 고르지 않음(일요일 멈춤 원인).
 assert.equal(krxLatestCandidate(at('2026-12-19T10:00:00+09:00')),'2026-12-18'); // 토요일
 assert.equal(krxLatestCandidate(at('2026-12-20T12:00:00+09:00')),'2026-12-18'); // 일요일
 assert.equal(krxLatestCandidate(at('2026-12-21T07:00:00+09:00')),'2026-12-18'); // 월요일 새벽
 assert.equal(krxLatestCandidate(at('2026-12-19T07:00:00+09:00')),'2026-12-17'); // 토요일 새벽
});

test('행 압축: 잘못된 행은 빼고, 대부분 잘못되면 형식 변경으로 본다',()=>{
 const good=Array.from({length:50},(_,i)=>krxRow(i+1,'20261210','KOSPI'));
 const rows=compactKrxRows({OutBlock_1:[...good,{...good[0]},{...good[1],ISU_CD:'XX'}]},'KOSPI','20261210');
 assert.equal(rows.length,50);assert.deepEqual(rows[0].slice(0,3),['100001','KOSPI 종목1','KOSPI']);
 assert.equal(compactKrxRows({OutBlock_1:good.map(r=>({...r,BAS_DD:'20261209'}))},'KOSPI','20261210'),null);
 assert.deepEqual(compactKrxRows({OutBlock_1:[]},'KOSPI','20261210'),[]);
});

test('한 번 받은 날은 D1에서 다시 읽고 KRX를 다시 부르지 않는다',async()=>{
 const db=fakeD1(),k=fakeKrx(),now=()=>at('2026-12-11T09:30:00+09:00');
 const read=createKrxStockDailyRead({db,readKey:()=>'SYNTHETIC-KEY',authorizeSession:async t=>t==='ok',fetchImpl:k.f,now});
 const a=await read('ok',{top:5});
 assert.equal(a.status,'ok');assert.equal(a.tradingDay,'2026-12-10');assert.equal(a.rows.length,5);
 assert.deepEqual(a.counts,{KOSPI:400,KOSDAQ:400});assert.equal(a.rows[0][0],'105400'.slice(0,6));
 assert.ok(a.rows.every((r,i,x)=>!i||x[i-1][10]>=r[10]),'거래대금 내림차순');
 assert.equal(k.calls.length,2);assert.ok(k.calls.every(c=>c.key==='SYNTHETIC-KEY'));
 const b=await read('ok',{codes:['100001','105001'],sort:'rate'});
 assert.equal(b.rows.length,2);assert.equal(k.calls.length,2,'두 번째는 저장본');
 assert.equal((await read('nope',{})).status,'denied');
 assert.equal((await read('ok',{top:0})).status,'invalid');
 assert.equal((await read('ok',{tradingDay:'2026-12-12'})).status,'invalid','미래');
 assert.equal((await read('ok',{codes:['abc']})).status,'invalid');
});

test('휴장일은 건너뛰고 확정되면 기록해 다시 묻지 않는다',async()=>{
 const db=fakeD1(),k=fakeKrx({empty:new Set(['20261210'])}),now=()=>at('2026-12-11T11:00:00+09:00');
 const read=createKrxStockDailyRead({db,readKey:()=>'K',authorizeSession:async()=>true,fetchImpl:k.f,now});
 const a=await read('t',{});
 assert.equal(a.tradingDay,'2026-12-09');assert.equal(k.calls.length,3);
 await read('t',{});assert.equal(k.calls.length,3);
 assert.ok(db.rows.has('2026-12-10:NONE'));
});

test('키가 없거나 공개 전이면 부르지 않는다',async()=>{
 const db=fakeD1(),k=fakeKrx();
 const r1=await createKrxStockDailyRead({db,readKey:()=>undefined,authorizeSession:async()=>true,fetchImpl:k.f,now:()=>at('2026-12-11T09:30:00+09:00')})('t',{tradingDay:'2026-12-10'});
 assert.equal(r1.status,'unconfigured');
 const r2=await createKrxStockDailyRead({db,readKey:()=>'K',authorizeSession:async()=>true,fetchImpl:k.f,now:()=>at('2026-12-11T07:30:00+09:00')})('t',{tradingDay:'2026-12-10'});
 assert.equal(r2.status,'not-published');assert.equal(k.calls.length,0);
});

test('하루 호출 상한을 넘으면 멈춘다',async()=>{
 const db=fakeD1(),k=fakeKrx({empty:new Set(['20261210','20261209','20261208','20261207','20261204','20261203','20261202'])}),now=()=>at('2026-12-11T09:30:00+09:00');
 db.meter.set('2026-12-11',72);
 const r=await createKrxStockDailyRead({db,readKey:()=>'K',authorizeSession:async()=>true,fetchImpl:k.f,now})('t',{tradingDay:'2026-12-10'});
 assert.equal(r.status,'budget');assert.equal(k.calls.length,0);
 assert.equal(db.meter.get('2026-12-11'),72,'상한에 닿은 뒤에는 계량기를 더 쓰지 않음');
});

test('KRX가 키를 거부하면 세션 거부가 아닌 key-denied',async()=>{
 const db=fakeD1(),f=async()=>new Response('{}',{status:401,headers:{'content-type':'application/json'}});
 const r=await createKrxStockDailyRead({db,readKey:()=>'K',authorizeSession:async()=>true,fetchImpl:f,now:()=>at('2026-12-11T09:30:00+09:00')})('t',{tradingDay:'2026-12-10'});
 assert.equal(r.status,'key-denied');
});
