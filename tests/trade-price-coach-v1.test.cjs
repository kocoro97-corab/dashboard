'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const C=require('../js/trade-price-coach-v1.js');
// 합성 일봉: 2026-01-01부터 영업일 무시하고 연속 날짜, 종가 10000 근처
const day=i=>new Date(Date.UTC(2026,0,1)+i*86400000).toISOString().slice(0,10);
const at=i=>Date.UTC(2026,0,1)+i*86400000+1*3600000; // KST 10시
function bars(path){return path.map(([o,h,l,c,r],i)=>[day(i),o,h,l,c,r??0,1e9])}
const trade=(id,side,i,price,qty=10,code='111111')=>({id,side,listingId:'KR:'+code,currency:'KRW',at:at(i),quantity:qty,grossMinor:String(price*qty),feeMinor:'0',taxMinor:'0'});

test('매수 위치·돌파·급등을 일봉으로 판정한다',()=>{
 const p=[];for(let i=0;i<25;i++)p.push([10000,10100,9900,10000]);
 p.push([10000,11500,10000,11400,14]); // 25일째 급등, 20봉 고가 10100 돌파
 const a=C.analyze([trade('b1','BUY',25,11450)],{111111:bars(p)});
 assert.equal(a.entries.n,1);assert.equal(a.entries.chase,1);assert.equal(a.entries.surge,1);assert.equal(a.entries.breakout,1);
});

test('손절선을 찍고도 보유, 큰 수익을 놓친 매도, 매도 후 5일 흐름',()=>{
 const p=[[10000,10000,10000,10000],[10000,10000,9200,9300],[9300,9400,9100,9200],[9200,9300,9000,9100],[9100,9200,9000,9100],[9100,9200,9000,9100],[9100,9200,9000,9100],[9100,9200,9000,9100],[9100,9200,9000,9800]];
 const a=C.analyze([trade('b','BUY',0,10000),trade('s','SELL',3,9100)],{111111:bars(p)});
 assert.equal(a.closed.n,1);assert.ok(a.closed.mae<=-7);assert.equal(a.closed.touched,1);assert.equal(a.closed.held,1);
 assert.equal(a.after.n,1);assert.ok(a.after.avg>5);
 assert.ok(C.flags(a).some(f=>f.bad&&f.text.includes('손절 지연')));
 const up=[[10000,10000,10000,10000],[10000,12000,10000,11800],[11800,11900,10200,10300]];
 const b=C.analyze([trade('b','BUY',0,10000),trade('s','SELL',2,10300)],{111111:bars(up)});
 assert.equal(b.closed.missed,1);
});

test('보유 종목은 평균가 대비 최근 종가로 손절선 근접을 경고한다',()=>{
 const p=[[10000,10000,10000,10000],[10000,10000,9300,9400]];
 const a=C.analyze([trade('b','BUY',0,10000)],{111111:bars(p)});
 assert.equal(a.open.length,1);assert.ok(a.open[0].ret<-5);
 assert.ok(C.flags(a).some(f=>f.text.includes('보유 111111')));
});

test('해외·일봉 없는 종목은 건너뛰고, 조회는 국내 코드만 20개씩 보낸다',async()=>{
 const t=[...Array(45)].map((_,i)=>trade('b'+i,'BUY',i,1000,1,String(100000+i))).concat([{...trade('u','BUY',1,10),listingId:'US:AAPL',currency:'USD'}]);
 const calls=[];const r=await C.load(t,{post:async(action,body)=>{calls.push([action,body]);return {success:true,series:{}}}});
 assert.equal(calls.length,3);assert.ok(calls.every(([a,b])=>a==='krxStockSeries'&&b.codes.length<=20&&b.days===250&&!('quantity' in b)));
 assert.equal(r.status,'ok');
 const a=C.analyze(t,{});assert.equal(a.entries.n,0);assert.equal(a.open.length,45);assert.equal(a.open[0].ret,null);
 const off=await C.load(t,{post:async()=>({success:false,code:'KRX_EMPTY'})});assert.equal(off.status,'unavailable');
});
