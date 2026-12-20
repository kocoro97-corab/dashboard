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
