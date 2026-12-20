// KRX ETF 일별: 합성 응답과 실제 SQLite로 하루치 채우기·키 거부 쉼·기간 순위(순자산·괴리율 거르기) 확인.
import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteD1} from './helpers/sqlite-d1.mjs';
import {createKrxEtfDaily,compactEtfRows,etfKind} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/krx-etf-daily.mjs';
const T0=Date.parse('2026-12-14T03:00:00Z');// 12:00 KST
const item=(bas,code,name,close,nav,net,{rate=1,value=5e9}={})=>({BAS_DD:bas,ISU_CD:code,ISU_NM:name,TDD_CLSPRC:String(close),FLUC_RT:String(rate),NAV:String(nav),ACC_TRDVAL:String(value),INVSTASST_NETASST_TOTAMT:String(net)});
function universe(bas,k){
 const out=[item(bas,'069500','KODEX 200',10000+k*10,10000+k*10,6e12),item(bas,'122630','KODEX 레버리지',20000+k*60,20000+k*60,2e12),
  item(bas,'114800','KODEX 인버스',5000-k*5,5000-k*5,1e12),item(bas,'111110','작은ETF',10000+k*200,10000+k*200,1e10),
  item(bas,'222220','괴리큰ETF',10300,10000,1e12)];
 for(let i=0;i<120;i++)out.push(item(bas,String(300000+i),'채움'+i,10000,10000,1e11));
 return out;
}
function fakeFetch(calls,{deny=false}={}){
 let k=0;
 return async(url)=>{const bas=url.searchParams.get('basDd');calls.push(bas);
  if(deny)return new Response('{}',{status:403,headers:{'content-type':'application/json'}});
  return new Response(JSON.stringify({OutBlock_1:universe(bas,100-(k++))}),{status:200,headers:{'content-type':'application/json'}})};
}
test('ETF 이름으로 레버리지·인버스 구분, 형식 이상 응답은 버린다',()=>{
 assert.equal(etfKind('KODEX 레버리지'),'lev');assert.equal(etfKind('KODEX 200선물인버스2X'),'inv2');assert.equal(etfKind('TIGER 인버스'),'inv');assert.equal(etfKind('KODEX 200'),'');
 assert.equal(compactEtfRows({OutBlock_1:[{BAS_DD:'20261211',ISU_CD:'x'}].concat(Array(20).fill({}))},'20261211'),null);
 assert.deepEqual(compactEtfRows({OutBlock_1:[]},'20261211'),[]);
});
test('하루치씩 채우고, 키 거부면 6시간 쉬며, 순위는 순자산·괴리율로 거른다',async()=>{
 const db=sqliteD1();let t=T0;const calls=[];
 const denied=createKrxEtfDaily({db,fetchImpl:fakeFetch(calls,{deny:true}),now:()=>t});
 assert.equal((await denied.backfillOne('k','2026-12-11')).status,'key-denied');
 assert.equal((await denied.backfillOne('k','2026-12-11')).status,'key-denied');assert.equal(calls.length,1,'거부 뒤엔 다시 묻지 않음');
 assert.equal((await denied.top({period:'5d'})).key,'denied');
 t+=7*3600000;calls.length=0;
 const etf=createKrxEtfDaily({db,fetchImpl:fakeFetch(calls),now:()=>t});
 for(let i=0;i<8;i++)assert.equal((await etf.backfillOne('k','2026-12-11')).status,'backfill');
 assert.deepEqual(calls.slice(0,6),['20261211','20261210','20261209','20261208','20261207','20261204'],'최근 영업일부터 거꾸로, 주말 건너뜀');
 const s=await etf.status();assert.equal(s.days,8);assert.equal(s.key,'ok');
 const r=await etf.top({period:'5d'});assert.equal(r.status,'ok');assert.equal(r.day,'2026-12-11');assert.equal(r.base,'2026-12-04');
 const codes=r.rows.map(x=>x.code);
 assert.equal(codes[0],'122630','레버리지가 5일 수익률 1위');assert.equal(r.rows[0].kind,'lev');
 assert.ok(!codes.includes('111110'),'순자산 500억 미만 제외');assert.ok(!codes.includes('222220'),'괴리율 ±1% 밖 제외');
 assert.ok(r.rows[0].excess>0&&typeof r.rows[0].netGrowth==='number');
 assert.equal((await etf.top({period:'1y'})).status,'invalid');assert.equal((await etf.top({maxGap:50})).status,'invalid');
});

// 12-16~21 멈춤 재현: 10-09(한글날) 같은 휴장일·계속 실패하는 날·아직 안 나온 최신일에서 멈추지 않아야 한다.
function scriptedFetch(calls,plan){
 return async(url)=>{const bas=url.searchParams.get('basDd');calls.push(bas);const p=plan(bas);
  if(p==='fail')return new Response('{}',{status:500,headers:{'content-type':'application/json'}});
  const list=p==='empty'?[]:universe(bas,1);
  return new Response(JSON.stringify({OutBlock_1:list}),{status:200,headers:{'content-type':'application/json'}})};
}
const kst=s=>Date.parse(s+'+09:00');
test('주식이 휴장으로 확정한 날은 ETF를 부르지 않고 빈 날로 남긴다',async()=>{
 const db=sqliteD1(),calls=[];
 db.raw.exec("CREATE TABLE krx_stock_daily_v1 (day TEXT NOT NULL, venue TEXT NOT NULL, rows TEXT NOT NULL, count INTEGER NOT NULL, stored_at INTEGER NOT NULL, PRIMARY KEY(day, venue))");
 db.raw.exec("INSERT INTO krx_stock_daily_v1 VALUES ('2026-12-09','NONE','[]',0,1)");
 const etf=createKrxEtfDaily({db,fetchImpl:scriptedFetch(calls,()=>'ok'),now:()=>kst('2026-12-14T12:00:00')});
 assert.equal((await etf.backfillOne('k','2026-12-11')).status,'backfill');
 assert.equal((await etf.backfillOne('k','2026-12-11')).status,'backfill');
 const h=await etf.backfillOne('k','2026-12-11');assert.equal(h.status,'holiday');assert.equal(h.day,'2026-12-09');
 assert.equal((await etf.backfillOne('k','2026-12-11')).day,'2026-12-08');
 assert.deepEqual(calls,['20261211','20261210','20261208'],'휴장일은 묻지 않음');
 const s=await etf.status();assert.equal(s.days,3);assert.equal(s.keepDays,250);assert.deepEqual(s.skipped,[]);
});
test('계속 실패하는 날은 1시간 동안 앞 날을 채우고, 서로 다른 6시간 실패 뒤 받지 못한 날로, 7일 뒤 한 번 더',async()=>{
 const db=sqliteD1(),calls=[];let t=kst('2026-12-14T12:00:00');
 const etf=createKrxEtfDaily({db,fetchImpl:scriptedFetch(calls,b=>b==='20261210'?'fail':'ok'),now:()=>t});
 assert.equal((await etf.backfillOne('k','2026-12-11')).status,'backfill');
 assert.equal((await etf.backfillOne('k','2026-12-11')).status,'upstream');
 const next=await etf.backfillOne('k','2026-12-11');assert.equal(next.day,'2026-12-09','1시간 안에는 실패한 날을 건너뛰고 앞 날');
 for(let i=0;i<4;i++){t+=3600000+1;const r=await etf.backfillOne('k','2026-12-11');assert.equal(r.day,'2026-12-10');assert.equal(r.status,'upstream')}
 assert.equal(db.raw.prepare("SELECT v FROM krx_etf_state_v1 WHERE k='fail:2026-12-10'").get().v,'5');
 t+=3600000+1;
 const s6=await etf.backfillOne('k','2026-12-11');assert.equal(s6.status,'skipped');assert.equal(s6.day,'2026-12-10');
 assert.equal((await etf.backfillOne('k','2026-12-11')).day,'2026-12-08');
 const s=await etf.status();assert.deepEqual(s.skipped,['2026-12-10']);assert.equal(s.days,3);
 t+=7*86400000+1;calls.length=0;
 const again=await etf.backfillOne('k','2026-12-11');assert.equal(again.day,'2026-12-10','7일 뒤 다시 시도');assert.equal(again.status,'skipped','또 실패하면 곧바로 다시 건너뜀');
});
test('최신일이 실패하면 앞 날을 먼저 채우고, 상한에 닿으면 계량기도 더 쓰지 않는다',async()=>{
 const db=sqliteD1(),calls=[];
 const etf=createKrxEtfDaily({db,fetchImpl:scriptedFetch(calls,()=>'fail'),now:()=>kst('2026-12-14T12:00:00')});
 for(let i=0;i<24;i++)assert.equal((await etf.backfillOne('k','2026-12-11')).status,'upstream');
 assert.equal(calls[0],'20261211');assert.ok(calls.slice(1).every(d=>d!=='20261211'),'최신일 실패 뒤 2시간은 앞 날을 채움');
 assert.deepEqual((await etf.status()).skipped,[],'한 시간 안 실패로는 건너뛰지 않음');
 assert.equal((await etf.backfillOne('k','2026-12-11')).status,'budget');
 assert.equal(calls.length,24);
 assert.equal(db.raw.prepare("SELECT calls FROM krx_etf_meter_v1").get().calls,24);
 const w=db.stats().writes;await etf.backfillOne('k','2026-12-11');assert.equal(db.stats().writes,w,'상한 뒤 쓰기 없음');
});
test('아직 안 나온 최신일은 2시간 기다리는 동안 앞 날을 채우고, 다음 영업일 10시 뒤에도 비면 휴장으로 기록',async()=>{
 const db=sqliteD1(),calls=[];let t=kst('2026-12-12T10:00:00');// 토요일
 const etf=createKrxEtfDaily({db,fetchImpl:scriptedFetch(calls,b=>b==='20261211'?'empty':'ok'),now:()=>t});
 assert.equal((await etf.backfillOne('k','2026-12-11')).status,'empty');
 const r=await etf.backfillOne('k','2026-12-11');assert.equal(r.status,'backfill');assert.equal(r.day,'2026-12-10');
 t+=2*3600000+1;
 assert.equal((await etf.backfillOne('k','2026-12-11')).status,'empty','2시간 뒤 다시 확인');
 t=kst('2026-12-14T10:30:00');
 const h=await etf.backfillOne('k','2026-12-11');assert.equal(h.status,'backfill');assert.equal(h.count,0);
 assert.equal((await etf.status()).latest,'2026-12-10','빈 날은 보유일로 세지 않음');
});
