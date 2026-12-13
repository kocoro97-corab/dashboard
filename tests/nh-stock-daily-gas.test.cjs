'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
// Synthetic fixtures only.
function service(reply,admin=true){
 const calls=[];
 const ctx=vm.createContext({
  verifyAdmin:t=>admin&&t==='T',
  jsonResponse:x=>x,
  nhRspCode_:v=>['0','0000','00000','00166','00218','PARSE'].indexOf(v)>=0?v:v?'UNRECOGNIZED':null,
  nhCall_:(p,i)=>{calls.push({p,i});return reply(p,i)},
  Utilities:{formatDate:(d,z,f)=>f==='yyyyMMdd'?'20261211':'2026-12-11 16:00:00'}
 });
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../gas/NhStockDailyV2.gs'),'utf8'),ctx);
 return {run:(...a)=>ctx.handleNhStockDailyV2_(...a),calls};
}
const bar=(d,c,extra={})=>({bsop_date:d,stck_oprc:String(c-10),stck_hgpr:String(c+20),stck_lwpr:String(c-30),stck_prpr:String(c),tr_pbmn:'1000000',...extra});
test('reads only the documented period inquiry path and returns sorted day rows',()=>{
 const {run,calls}=service(()=>({http:200,body:{rsp_cd:'00000',Output_1:[bar('20261211',1000),bar('20261210',990),bar('20261210',990),bar('bad',1),bar('20261209',0)]}}));
 const r=run('T',['005930'],130);
 assert.equal(r.success,true);assert.equal(calls.length,1);
 assert.equal(calls[0].p,'/krstock/quote/v1/period');assert.ok(!/order/.test(calls[0].p));
 assert.equal(calls[0].i.gubun,'1');assert.equal(calls[0].i.array_cnt,'0130');assert.equal(calls[0].i.edate,'20261211');assert.equal(calls[0].i.view_main_yn,'Y');assert.equal(calls[0].i.iem_cd,'005930');
 assert.deepEqual(JSON.parse(JSON.stringify(r.series['005930'])),[['2026-12-10',980,1010,960,990,null,1000000],['2026-12-11',990,1020,970,1000,null,1000000]]);
 assert.deepEqual([...r.fields],['day','open','high','low','close','rate','value']);
});
test('owner only, code and size limits, upstream failures are classified per code',()=>{
 assert.equal(service(()=>({})).run('X',['005930']).code,'NH_DAILY_OWNER_ONLY');
 assert.equal(service(()=>({}),false).run('T',['005930']).code,'NH_DAILY_OWNER_ONLY');
 const s=service(()=>({}));
 for(const bad of [[],['5930'],['005930','000660','035720','035420','051910','068270'],[5930],null])assert.equal(s.run('T',bad).code,'INVALID_CODES');
 assert.equal(s.calls.length,0);
 const {run}=service((p,i)=>i.iem_cd==='000660'?{http:500,body:{}}:i.iem_cd==='035720'?{http:200,body:{rsp_cd:'99999'}}:i.iem_cd==='035420'?(()=>{throw Error('oauth token https://x?appkey=SECRET')})():{http:200,body:{rsp_cd:'00000'}});
 const r=run('T',['000660','035720','035420','051910'],999);
 assert.deepEqual(JSON.parse(JSON.stringify(r.errors)),{'000660':'NH_HTTP','035720':'NH_RSP','035420':'GAS_TOKEN','051910':'NH_NO_ROWS'});
 assert.ok(!JSON.stringify(r).includes('SECRET'));
});
test('gateway allows the period route as inquiry and Security dispatches nhStockDaily',()=>{
 const gw=fs.readFileSync(path.join(__dirname,'../gas/NhGatewayV2.gs'),'utf8'),sec=fs.readFileSync(path.join(__dirname,'../gas/Security.gs'),'utf8');
 assert.ok(gw.includes("[api,'/krstock/quote/v1/period','post','inquiry'],"));
 assert.ok(sec.includes("if(action==='nhStockDaily')return typeof handleNhStockDailyV2_==='function'?handleNhStockDailyV2_(body.token,body.codes,body.days)"));
});
