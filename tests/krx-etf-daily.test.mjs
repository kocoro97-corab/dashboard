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
// 2026-12-18·12-24 재현: KRX가 하루치 순자산을 통째로 0으로 준 날. 날짜별 순자산 배수를 정해 넣는다(0이면 그날 전부 0).
async function withNets(nets,{latest='2026-12-11',edit}={}){
 const db=sqliteD1(),days=Object.keys(nets);
 const fetchImpl=async url=>{const bas=url.searchParams.get('basDd'),day=bas.slice(0,4)+'-'+bas.slice(4,6)+'-'+bas.slice(6),k=days.indexOf(day),x=nets[day];
  const list=universe(bas,100-k).map(r=>({...r,INVSTASST_NETASST_TOTAMT:String(Math.round(Number(r.INVSTASST_NETASST_TOTAMT)*x))}));
  return new Response(JSON.stringify({OutBlock_1:edit?edit(list,day):list}),{status:200,headers:{'content-type':'application/json'}})};
 const etf=createKrxEtfDaily({db,fetchImpl,now:()=>T0});for(const _ of days)assert.equal((await etf.backfillOne('k',latest)).status,'backfill');
 return {etf,db};
}
const D=['2026-12-11','2026-12-10','2026-12-09','2026-12-08','2026-12-07','2026-12-04','2026-12-03'],zip=v=>Object.fromEntries(v.map((x,i)=>[D[i],x]));
test('그날 순자산이 전부 0이면 순자산이 온 앞 영업일 값으로 거르고 며칠 값인지 알린다',async()=>{
 const {etf}=await withNets(zip([0,0,1.1,1,1,1,1])),r=await etf.top({period:'5d',minNet:1.05e11,top:60});
 assert.equal(r.day,'2026-12-11');assert.equal(r.netDay,'2026-12-09');assert.equal(r.netBase,'2026-12-04');
 assert.equal(r.rows[0].code,'122630','순위와 수익률은 그날 값 그대로');assert.equal(r.rows[0].net,2.2e12);assert.equal(r.rows[0].netGrowth,10);
 assert.ok(r.rows.length>50);assert.ok(!r.rows.some(x=>x.code==='111110'),'순자산 하한은 그대로 지킴');
 // 고르는 날이 비교하는 날과 같거나 더 앞이면 증가율을 지어내지 않는다.
 const one=await etf.top({period:'1d'});assert.equal(one.netDay,'2026-12-09');assert.equal(one.netBase,null);assert.ok(one.rows.length&&one.rows.every(x=>x.netGrowth===null&&x.net>0));
});
test('비교하는 날의 순자산이 비었으면 더 앞 값과 비교하고 그 날짜를 알린다. 정상인 날은 달라지지 않는다',async()=>{
 const a=await (await withNets(zip([1.2,1,1,1,1,0,1]))).etf.top({period:'5d'});
 assert.equal(a.netDay,a.day);assert.equal(a.base,'2026-12-04');assert.equal(a.netBase,'2026-12-03');assert.equal(a.rows[0].netGrowth,20);
 const {etf,db}=await withNets(zip([1.2,1,1,1,1,1,1])),reads=db.stats().reads,b=await etf.top({period:'5d'});
 assert.equal(b.netDay,b.day);assert.equal(b.netBase,b.base);assert.equal(b.rows[0].netGrowth,20);
 if(Number.isFinite(reads))assert.ok(db.stats().reads-reads<=20);
});
test('여러 날 모두 비었으면 0으로 보지 않고 모름으로 두며, 앞 날에 없던 새 ETF도 지어내지 않는다',async()=>{
 const {etf}=await withNets(zip([0,0,0,0,0,0,0])),r=await etf.top({period:'5d'});assert.equal(r.status,'ok');assert.equal(r.netDay,null);assert.deepEqual(r.rows,[]);
 const all=await etf.top({period:'5d',minNet:0});assert.ok(all.rows.length&&all.rows.every(x=>x.net===null&&x.netGrowth===null));
 const fresh=await withNets(zip([0,1,1]),{edit:(l,d)=>d==='2026-12-11'?[...l,item('20261211','400000','새ETF',10000,10000,0)]:l});
 assert.ok(!(await fresh.etf.top({period:'1d',top:60,sort:'value'})).rows.some(x=>x.code==='400000'));
 const z=(await fresh.etf.top({period:'1d',top:60,minNet:0,sort:'value'})).rows.find(x=>x.code==='400000');if(z)assert.equal(z.net,null);
});
