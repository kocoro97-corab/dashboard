'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
// Synthetic fixtures only: fake account numbers and orders.
function service(responses,clock=Date.UTC(2026,11,11,9),overseas=null){
 const ctx=vm.createContext({});vm.runInContext(fs.readFileSync(path.join(__dirname,'../gas/NhTradeExecutionsV2.gs'),'utf8'),ctx);
 const calls=[];
 const io={call:(p,i,o)=>{calls.push({p,i,o});if(p==='/gbstock/inquiry/v1/dailyTransaction')return (overseas||(()=>({http:200,body:{rsp_cd:'13578'}})))(i,o);return responses(i,o,calls.length)},assert:r=>{if(!r||r.http!==200||!/^0+$|^00218$/.test(String(r.body.rsp_cd||'0')))throw Error('NH_RSP')},clock:()=>clock,hash:t=>crypto.createHash('sha256').update(t).digest('hex')};
 return {S:ctx.createNhTradeExecutionsV2_(io),calls};
}
const row=(no,side,qty,price,extra={})=>({itg_orr_no:String(no).padStart(10,'0'),iem_cd:'A005930',iem_nm:'가상종목',sby_dit_cd_nm:side,orr_qty:String(qty),tot_cns_qty:String(qty),ny_cns_qty:'0',cns_avg_uit_pr:String(price),...extra});

test('reads only the documented inquiry path per weekday and keeps filled rows',()=>{
 const {S,calls}=service(i=>({http:200,body:{rsp_cd:'00000',Output_0:i.orr_dt==='20261210'?[row(12,'매수',10,70000,{cns_tm:'093512'}),row(13,'매도',0,0),row(14,'매도',3,71000,{cns_amt:'213000'})]:[]}}));
 const r=S.read(['99990000001'],'2026-12-05','2026-12-11');
 const kr=calls.filter(c=>c.p.startsWith('/krstock'));assert.equal(r.days,5);assert.equal(kr.length,5);assert.equal(calls.length,7);
 assert.ok(kr.every(c=>c.p==='/krstock/inquiry/v1/dailyOrderExecution'&&c.i.orr_mkt_cd==='00'&&c.i.ost_cns_dit==='0'&&!/order\/v1/.test(c.p)));
 assert.equal(r.rows.length,2);assert.equal(r.skipped,1);
 const [b,s]=r.rows;
 assert.match(b.id,/^nh:[a-f0-9]{8}:20261210:12$/);assert.equal(b.listingId,'KR:005930');assert.equal(b.side,'BUY');assert.equal(b.quantity,10);assert.equal(b.grossMinor,'700000');assert.equal(b.priceMinor,'70000');
 assert.equal(b.at,Date.UTC(2026,11,10,0,35,12));
 assert.equal(s.grossMinor,'213000');assert.equal(s.side,'SELL');
 assert.ok(!JSON.stringify(r).includes('99990000001'),'account number never leaves the server');
});
test('empty-day codes are not errors and continuation pages are followed',()=>{
 const {S,calls}=service((i,o)=>i.orr_dt==='20261209'?(o?{http:200,body:{rsp_cd:'00000',Output_0:[row(2,'매수',1,1000)]}}:{http:200,body:{rsp_cd:'00218',Output_0:[row(1,'매수',1,1000)]},cts:'NEXT',cts_flag:'Y'}):{http:200,body:{rsp_cd:'13578'}});
 const r=S.read(['99990000001'],'2026-12-08','2026-12-09');
 const kr=calls.filter(c=>c.p.startsWith('/krstock'));assert.equal(r.rows.length,2);assert.equal(kr.length,3);assert.equal(kr[2].o.cts,'NEXT');assert.equal(r.partial,false);
});
test('range is limited to 31 days ending today (KST) and upstream errors propagate',()=>{
 const {S}=service(()=>({http:200,body:{rsp_cd:'99999'}}));
 for(const [a,b] of [['2026-11-01','2026-12-10'],['2026-12-10','2026-12-09'],['2026-12-11','2026-12-12'],['2026-02-30','2026-03-01'],[null,'2026-12-01']])assert.throws(()=>S.days(a,b),/NH_EXEC_RANGE/);
 assert.equal(S.days('2026-11-11','2026-12-11').length,23);
 assert.throws(()=>S.read(['1'],'2026-12-10','2026-12-10'),/NH_RSP/);
});
test('same order across accounts gets different ids; rows without side/code/qty drop',()=>{
 const {S}=service(()=>({http:200,body:{rsp_cd:'00000',Output_0:[row(5,'매수',2,500),{...row(6,'매수',2,500),iem_cd:'BAD'},{...row(7,'정정',2,500)}]}}));
 const r=S.read(['A1','A2'],'2026-12-10','2026-12-10');
 assert.equal(r.rows.length,2);assert.notEqual(r.rows[0].id,r.rows[1].id);assert.equal(r.skipped,4);
});
test('overseas daily transactions: buy/sell codes, USD cents, fees and taxes; failures stay per market',()=>{
 const tx=(sno,extra={})=>({trd_dt:'20261210',ral_trd_dt:'20261209',trd_sno:sno,iem_cd:'AAPL',iem_krl_nm:'애플',trd_qty:2,trd_uit_pr:190.25,cur_cd_nm:'USD',fc_trd_amt:380.5,ose_fee:0.95,fc_tax_sum:0,...extra});
 const {S,calls}=service(()=>({http:200,body:{rsp_cd:'13578'}}),Date.UTC(2026,11,11,9),i=>({http:200,body:{rsp_cd:'00000',Output_0:i.act_trd_cfc_cd==='05'?[tx(1),tx(2,{trd_qty:0.5}),tx(3,{cur_cd_nm:'HKD'})]:[tx(4,{trd_qty:1,fc_trd_amt:195})]}}));
 const r=S.read(['99990000001'],'2026-12-08','2026-12-10');
 const os=calls.filter(c=>c.p==='/gbstock/inquiry/v1/dailyTransaction');
 assert.deepEqual(os.map(c=>[c.i.act_trd_cfc_cd,c.i.iqr_sta_dt,c.i.iqr_end_dt,c.i.iem_mlf_cd]),[['05','20261208','20261210','00001'],['06','20261208','20261210','00001']]);
 assert.equal(r.overseas,2);assert.equal(r.skipped,2);
 const b=r.rows.find(x=>x.side==='BUY'),s=r.rows.find(x=>x.side==='SELL');
 assert.equal(b.listingId,'US:AAPL');assert.equal(b.currency,'USD');assert.equal(b.grossMinor,'38050');assert.equal(b.priceMinor,'19025');assert.equal(b.feeMinor,'95');assert.equal(b.taxMinor,'0');assert.match(b.id,/^nhus:[a-f0-9]{8}:20261210:1$/);
 assert.equal(s.grossMinor,'19500');
 const bad=service(()=>({http:200,body:{rsp_cd:'00000',Output_0:[row(1,'매수',1,100)]}}),Date.UTC(2026,11,11,9),()=>({http:500,body:{}})).S.read(['A'],'2026-12-10','2026-12-10');
 assert.equal(bad.rows.length,1);assert.deepEqual([...bad.notices],['해외주식 조회 실패']);
});
test('domestic side labels such as 현금매수 map, ambiguous labels drop',()=>{
 const {S}=service(()=>({http:200,body:{rsp_cd:'00000',Output_0:[row(1,'현금매수',1,100),row(2,'현금매도',1,100),row(3,'매수정정',1,100),row(4,'매수매도',1,100)]}}));
 const r=S.read(['A'],'2026-12-10','2026-12-10');assert.deepEqual([...r.rows.map(x=>x.side)],['BUY','SELL','BUY']);
});
