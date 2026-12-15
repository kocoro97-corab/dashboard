'use strict';
// 매매 요약표: 세션마다 버전만 확인, 같으면 원장 전체를 다시 읽지 않음. 합성 거래만 사용.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),vm=require('vm');
const ctx={};ctx.globalThis=ctx;vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/trade-behavior-v1.js'),'utf8'),ctx);
const B=ctx.MYInvestTradeBehaviorV1,{create}=require('../js/trade-summary-v1.js');
const D=86400000,T0=Date.parse('2026-03-02T01:00:00Z');
const t=(id,side,code,at,qty,gross)=>({id,at,listingId:'KR:'+code,currency:'KRW',side,quantity:qty,priceMinor:null,grossMinor:String(gross),feeMinor:'0',taxMinor:'0'});
const trades=[t('a','BUY','900001',T0,10,10000),t('b','SELL','900001',T0+D,10,11000),t('c','BUY','900002',T0+40*D,5,10000),t('d','SELL','900002',T0+41*D,5,9000)];
function fixture(){
 const store=new Map(),calls={state:0,trades:0};let rev='r1',tok='s1';
 const ledger={state:async()=>{calls.state++;return {revision:rev,total:trades.length}},trades:async()=>{calls.trades++;return {revision:rev,total:trades.length,truncated:false,trades}}};
 const storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 const S=create({ledger:()=>ledger,behavior:()=>B,storage:()=>storage,token:()=>tok,now:()=>T0});
 return {S,calls,store,setRev:v=>{rev=v},setTok:v=>{tok=v}};
}
test('처음 한 번만 원장 전체를 읽고, 같은 세션·같은 버전이면 서버에 묻지 않음',async()=>{
 const f=fixture();const v=await f.S.get();
 assert.equal(v.source,'server');assert.equal(f.calls.trades,1);
 const m=v.models.KRW;assert.equal(m.realized,0);assert.equal(m.monthly.length,2);assert.equal(m.best[0].listingId,'KR:900001');assert.equal(m.worst[0].listingId,'KR:900002');
 const again=await f.S.get();assert.equal(again.source,'device');assert.equal(f.calls.state,1);assert.equal(f.calls.trades,1);
});
test('새 세션은 버전만 확인하고 같으면 저장 요약 사용, 바뀌면 한 번 다시 계산',async()=>{
 const f=fixture();await f.S.get();f.setTok('s2');
 assert.equal((await f.S.get()).source,'device');assert.equal(f.calls.state,2);assert.equal(f.calls.trades,1);
 f.S.invalidate();f.setRev('r2');assert.equal((await f.S.get()).source,'server');assert.equal(f.calls.trades,2);
});
test('다른 사용자(버전 다름)에게 이전 요약을 보여 주지 않음',async()=>{
 const f=fixture();await f.S.get();f.setTok('other');f.setRev('rX');
 const v=await f.S.get();assert.equal(v.revision,'rX');assert.equal(f.calls.trades,2);
});
