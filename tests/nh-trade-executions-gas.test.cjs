'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
// Synthetic fixtures only: fake account numbers and orders.
function service(responses,clock=Date.UTC(2026,11,11,9)){
 const ctx=vm.createContext({});vm.runInContext(fs.readFileSync(path.join(__dirname,'../gas/NhTradeExecutionsV2.gs'),'utf8'),ctx);
 const calls=[];
 const io={call:(p,i,o)=>{calls.push({p,i,o});const r=responses(i,o,calls.length);return r},assert:r=>{if(!r||r.http!==200||!/^0+$|^00218$/.test(String(r.body.rsp_cd||'0')))throw Error('NH_RSP')},clock:()=>clock,hash:t=>crypto.createHash('sha256').update(t).digest('hex')};
 return {S:ctx.createNhTradeExecutionsV2_(io),calls};
}
const row=(no,side,qty,price,extra={})=>({itg_orr_no:String(no).padStart(10,'0'),iem_cd:'A005930',iem_nm:'가상종목',sby_dit_cd_nm:side,orr_qty:String(qty),tot_cns_qty:String(qty),ny_cns_qty:'0',cns_avg_uit_pr:String(price),...extra});

test('reads only the documented inquiry path per weekday and keeps filled rows',()=>{
 const {S,calls}=service(i=>({http:200,body:{rsp_cd:'00000',Output_0:i.orr_dt==='20261210'?[row(12,'매수',10,70000,{cns_tm:'093512'}),row(13,'매도',0,0),row(14,'매도',3,71000,{cns_amt:'213000'})]:[]}}));
 const r=S.read(['99990000001'],'2026-12-05','2026-12-11');
 assert.equal(r.days,5);assert.equal(calls.length,5);
 assert.ok(calls.every(c=>c.p==='/krstock/inquiry/v1/dailyOrderExecution'&&c.i.orr_mkt_cd==='00'&&c.i.ost_cns_dit==='0'&&!/order\/v1/.test(c.p)));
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
 assert.equal(r.rows.length,2);assert.equal(calls.length,3);assert.equal(calls[2].o.cts,'NEXT');assert.equal(r.partial,false);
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
