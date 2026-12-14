'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const L=require('../js/live-refresh-v1.js');
// 2026-12-14(월) KST 시각을 UTC 밀리초로
const kst=(h,m=0,d=14)=>Date.UTC(2026,11,d,h-9,m);
const base={loggedIn:true,visible:true,lastAt:0,fails:0,finalDone:{}};
test('국내 정규장: 단타 종목 30초, 스윙 5분, 순위·테마 1분',()=>{
 const now=kst(10);
 let d=L.decide({...base,page:'stocks',status:{symbol:'005930',mode:'day'},now});
 assert.equal(d.run,true);assert.equal(d.every,30000);assert.equal(d.force,true);
 d=L.decide({...base,page:'stocks',status:{symbol:'005930',mode:'swing'},now,lastAt:now-60000});
 assert.equal(d.run,false);assert.equal(d.every,300000);
 assert.equal(L.decide({...base,page:'leaders',status:{market:'KR'},now}).every,60000);
 const s=L.decide({...base,page:'sectors',status:{market:'KR',mode:'day'},now});assert.equal(s.every,60000);assert.equal(s.force,false);
});
test('로그인 안 했거나 화면이 안 보이면 돌지 않는다',()=>{
 const now=kst(10);
 assert.equal(L.decide({...base,loggedIn:false,page:'market',now}).reason,'login');
 assert.equal(L.decide({...base,visible:false,page:'market',now}).run,false);
 assert.equal(L.decide({...base,page:'accounts',now}).run,false);
 assert.equal(L.decide({...base,page:'news',now}).run,false);
});
test('마감 뒤 1시간 안에 확정치 한 번, 그 다음엔 멈춤',()=>{
 const now=kst(15,40),d=L.decide({...base,page:'leaders',status:{market:'KR'},now,lastAt:now-1000});
 assert.equal(d.run,true);assert.equal(d.final,true);
 const done={[d.finalKey]:true};
 assert.equal(L.decide({...base,page:'leaders',status:{market:'KR'},now,finalDone:done}).reason,'closed');
 assert.equal(L.decide({...base,page:'leaders',status:{market:'KR'},now:kst(17)}).reason,'closed');
});
test('주말은 멈추고, 미국 종목은 한국 밤(뉴욕 정규장)에만',()=>{
 assert.equal(L.decide({...base,page:'stocks',status:{symbol:'005930',mode:'day'},now:kst(10,0,13)}).reason,'closed');
 assert.equal(L.decide({...base,page:'stocks',status:{symbol:'NVDA',mode:'day'},now:kst(10)}).reason,'closed');
 assert.equal(L.decide({...base,page:'stocks',status:{symbol:'NVDA',mode:'day'},now:kst(23,40)}).reason,'open');
 assert.equal(L.decide({...base,page:'market',now:kst(23,40)}).market,'US');
});
test('조회 실패가 이어지면 주기를 늘리고 10분을 넘기지 않는다',()=>{
 const now=kst(10);
 assert.equal(L.decide({...base,page:'stocks',status:{symbol:'005930',mode:'day'},now,fails:2}).every,120000);
 assert.equal(L.decide({...base,page:'sectors',status:{mode:'swing'},now,fails:4}).every,600000);
 const d=L.decide({...base,page:'stocks',status:{symbol:'005930',mode:'day'},now,fails:1});
 assert.match(L.label(d,now),/마지막 갱신 \d\d:\d\d:\d\d · 장중 1분 \(조회 지연으로 늘림\) 주기/);
});
