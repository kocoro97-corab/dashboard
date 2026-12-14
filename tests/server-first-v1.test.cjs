'use strict';
// 서버 우선 구조: 공개 시세 저장본 미리 채우기, 보유 종목 서버 현재가(장중 5분·KRX 종가) 합치기.
const test=require('node:test'),assert=require('node:assert/strict');
globalThis.__MYINVEST_TEST_NO_AUTOSTART=true;globalThis.DashboardTransport={isRelay:()=>true};
const S=require('../js/market-snapshot-v1.js'),H=require('../js/holding-quotes-v1.js');
test('저장본 묶음: 기본 목록 주소, 정규장 판단, 한 번 읽어 전송 계층에 채우고 간격 안엔 다시 안 읽음',async()=>{
 assert.equal(S.quoteUrl('^DJI'),'https://query1.finance.yahoo.com/v8/finance/chart/%5EDJI?interval=1d&range=1d');
 assert.ok(S.symbols().length<=40&&S.symbols().includes('DX-Y.NYB'));
 assert.equal(S.sessionOpen(Date.parse('2026-12-14T01:00:00Z')),true,'KST 10시');assert.equal(S.sessionOpen(Date.parse('2026-12-13T03:00:00Z')),false,'일요일');
 let t=Date.parse('2026-12-14T01:00:00Z');const seeded=[],calls=[];
 const transport={isRelay:()=>true,seedPublic:(u,x,at,ttl)=>{seeded.push([u,ttl]);return at>t-ttl},readState:()=>({active:0,queued:0,backpressureMs:0})};
 const inst=S.create({post:async(a,b)=>{calls.push([a,b.urls.length]);return {success:true,items:[{url:S.quoteUrl('^DJI'),text:'{}',at:t-1000},{url:S.quoteUrl('^SOX'),text:'{}',at:t-120000}]}},transport:()=>transport,now:()=>t,token:()=>'a'.repeat(64)});
 const r=await inst.pull();assert.equal(r.status,'ok');assert.equal(r.count,1,'60초 지난 장중 값은 안 씀');assert.equal(seeded[0][1],60000);
 assert.equal((await inst.pull()).status,'fresh');t+=61000;assert.equal((await inst.pull()).status,'ok');assert.equal(calls.length,2);
 assert.equal((await S.create({post:async()=>({}),transport:()=>transport,token:()=>null}).pull()).status,'skipped','로그인 전엔 안 읽음');
});
test('보유 종목 서버 현재가: 장중 기록이 종가보다 우선, 출처·기준 시각 표시',()=>{
 const at=Date.parse('2026-12-14T02:00:00Z');
 const m=H.merge({day:'2026-12-14',fields:['code','name','venue','price','rate','value','hi','t'],rows:[['005930','삼성',null,72000,1,1,1,'1035'],['000660','하이',null,null,null,null,null,null]]},
  {ok:true,tradingDay:'2026-12-11',rows:[{code:'005930',close:70000},{code:'000660',close:180000}]},at);
 assert.equal(m['005930'].price,72000);assert.equal(m['005930'].source,'서버 5분 10:35');assert.equal(m['005930'].observedAt,'2026-12-14T10:35:00+09:00');
 assert.equal(m['000660'].price,180000);assert.equal(m['000660'].source,'KRX 종가 12/11');
 assert.equal(H.krOpen(Date.parse('2026-12-14T01:00:00Z')),true);assert.equal(H.krOpen(Date.parse('2026-12-14T08:00:00Z')),false);
});
test('보유 종목 서버 현재가: 빠진 종목만, 장 밖에선 종가만 읽고 같은 구성은 다시 안 읽음',async()=>{
 let t=Date.parse('2026-12-14T08:30:00Z');const calls=[];
 const inst=H.create({now:()=>t,daily:()=>null,post:async(a,b)=>{calls.push(a);return a==='krxStockDaily'?{success:true,tradingDay:'2026-12-14',rows:[['005930','삼성','KOSPI',71000]]}:{}}});
 const r=await inst.fill({missing:['005930']});assert.equal(r.count,1);assert.deepEqual(calls,['krxStockDaily']);
 assert.equal(inst.prices()['005930'].price,71000);assert.equal((await inst.fill({missing:['005930']})).status,'fresh');
 t+=21*3600000;assert.equal(inst.prices()['005930'],undefined,'오래된 종가는 버림');
});
