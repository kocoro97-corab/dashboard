'use strict';
// Synthetic trades only.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),vm=require('vm');
const ctx={};ctx.globalThis=ctx;vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/trade-behavior-v1.js'),'utf8'),ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/trade-ledger-v1.js'),'utf8'),ctx);
const B=ctx.MYInvestTradeBehaviorV1,L=ctx.MYInvestTradeLedgerV1;
const D=86400000,T0=Date.parse('2026-03-02T01:00:00Z');let seq=0;
const t=(side,code,at,qty,gross)=>({id:'SYN-'+(++seq),at,listingId:'KR:'+code,currency:'KRW',side,quantity:qty,priceMinor:null,grossMinor:String(gross),feeMinor:'0',taxMinor:'0'});
function sample(){
 seq=0;const out=[];
 // 3 day trades: +5%, +4%, -2%
 out.push(t('BUY','A',T0,10,100000),t('SELL','A',T0+3600000,10,105000));
 out.push(t('BUY','B',T0+D,10,100000),t('SELL','B',T0+D+3600000,10,104000));
 out.push(t('BUY','C',T0+2*D,10,100000),t('SELL','C',T0+2*D+3600000,10,98000));
 // 2 losers held long: -12%, -9% ; 1 swing winner +8%
 out.push(t('BUY','D',T0,10,100000),t('SELL','D',T0+15*D,10,88000));
 out.push(t('BUY','E',T0,10,100000),t('BUY','E',T0+D,10,90000),t('SELL','E',T0+12*D,20,172900));
 out.push(t('BUY','F',T0,10,100000),t('SELL','F',T0+2*D,10,108000));
 out.push(t('SELL','Z',T0,5,50000)); // no buy in ledger
 return out;
}
test('FIFO 보유기간·손익비·손절 지연 계산',()=>{
 const m=B.model(sample(),'KRW');
 assert.equal(m.closed,6);assert.equal(m.wins,3);assert.equal(m.losses,3);assert.equal(m.unmatched,1);
 assert.equal(m.buckets.find(b=>b.key==='day').n,3);assert.equal(m.buckets.find(b=>b.key==='long').n,2);
 assert.equal(m.late.n,2);assert.equal(m.addsBelow,1);
 assert.ok(m.holdLoss>m.holdWin);assert.ok(Math.abs(m.avgWin-(5+4+8)/3)<1e-9);
});
test('경고 문구: 손절 지연·처분효과·물타기',()=>{
 const f=B.flags(B.model(sample(),'KRW')).map(x=>x.text).join('\n');
 assert.match(f,/손절 지연/);assert.match(f,/처분효과/);assert.match(f,/눌림 분할/);
});
test('표본 부족이면 경고 없음, 통화 분리',()=>{
 const m=B.model(sample().slice(0,4),'KRW');assert.equal(m.closed,2);assert.deepEqual([...B.flags(m)],[]);
 assert.equal(B.model(sample(),'USD').trades,0);
});
test('원장 저장 대상: 형식 오류·정정 행 제외',()=>{
 const n={id:'SYN-1',at:1,listingId:'KR:A',currency:'KRW',side:'BUY',quantity:1,priceMinor:null,grossMinor:'100',feeMinor:null,taxMinor:'0',correctionId:null};
 const r=L.savable({items:[{status:'review-required',errors:[],normalized:n},{status:'invalid',errors:['x'],normalized:n},{status:'review-required',errors:[],normalized:{...n,id:'SYN-2',correctionId:'SYN-1'}}]});
 assert.equal(r.rows.length,1);assert.equal(r.invalid,1);assert.equal(r.corrections,1);assert.equal('correctionId' in r.rows[0],false);
});
test('저장은 상태 조회 후 묶음마다 최신 리비전으로 확인 저장',async()=>{
 const calls=[];ctx.LS=()=>'f'.repeat(64);
 ctx.extPost=async(action,extra)=>{calls.push([action,extra]);if(action==='tradeLedgerState')return {revision:'r0',total:0,imports:[]};return {added:extra.trades.length,skipped:0,importId:'imp-'+calls.length,revision:'r'+calls.length}};
 const rows=Array.from({length:L.CHUNK+5},(_,i)=>({id:'SYN-'+i}));
 const r=await L.save(rows);
 assert.equal(r.added,rows.length);assert.equal(calls.length,3);
 assert.equal(calls[1][1].expectedRevision,'r0');assert.equal(calls[2][1].expectedRevision,'r2');assert.equal(calls[1][1].confirmReplace,true);
 ctx.LS=()=>null;await assert.rejects(L.state());
});
