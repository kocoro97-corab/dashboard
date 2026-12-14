'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const W=require('../js/watch-quotes-v1.js'),L=require('../js/live-refresh-v1.js');
const kst=(h,m=0,d=14)=>Date.UTC(2026,11,d,h-9,m);
const base={loggedIn:true,visible:true,lastAt:0,fails:0,readOnce:false,session:L.session};
test('관심 종목: 국내 장중 30초, 산업·테마 스윙 5분, 다른 화면·빈 목록은 없음',()=>{
 const now=kst(10);
 let d=W.decide({...base,page:'home',codes:['005930','NVDA'],now});assert.equal(d.run,true);assert.equal(d.every,30000);assert.deepEqual(d.codes,['005930','NVDA']);assert.deepEqual(W.decide({...base,page:'home',codes:['005930','NVDA'],now,readOnce:true}).codes,['005930']);
 assert.equal(W.decide({...base,page:'sectors',mode:'swing',codes:['005930'],now}).every,300000);
 assert.equal(W.decide({...base,page:'stocks',codes:['005930'],now}).show,false);
 assert.equal(W.decide({...base,page:'home',codes:[],now}).show,false);
 assert.equal(W.decide({...base,page:'home',codes:['005930'],now,lastAt:now-10000}).run,false);
});
test('로그인 안 함·숨김이면 읽지 않고, 장 마감이면 화면 들어올 때 한 번만',()=>{
 assert.equal(W.decide({...base,loggedIn:false,page:'home',codes:['005930'],now:kst(10)}).run,false);
 assert.equal(W.decide({...base,visible:false,page:'home',codes:['005930'],now:kst(10)}).run,false);
 assert.equal(W.decide({...base,page:'market',codes:['005930'],now:kst(18)}).run,true);
 assert.equal(W.decide({...base,page:'market',codes:['005930'],now:kst(18),readOnce:true}).run,false);
 assert.equal(W.decide({...base,page:'market',codes:['NVDA'],now:kst(23,40)}).every,30000);
});
test('실패가 이어지면 간격을 늘리고 10분을 넘지 않음',()=>{
 assert.equal(W.decide({...base,page:'home',codes:['005930'],now:kst(10),fails:2}).every,120000);
 assert.equal(W.decide({...base,page:'sectors',mode:'swing',codes:['005930'],now:kst(10),fails:4}).every,600000);
});
test('관심 목록: 올바른 코드만 최대 12개',()=>{
 const st={getItem:()=>JSON.stringify(['005930','bad code','NVDA',...Array.from({length:20},(_,i)=>String(100000+i))])};
 const l=W.watchList(st);assert.equal(l.length,12);assert.equal(l[0],'005930');assert.equal(l[1],'NVDA');
 assert.deepEqual(W.watchList({getItem:()=>'{'}),[]);
});
