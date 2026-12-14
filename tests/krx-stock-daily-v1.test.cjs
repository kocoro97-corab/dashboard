'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const K=require('../js/krx-stock-daily-v1.js'),SM=require('../js/source-manager-v1.js'),L=require('../js/page-leaders-v1.js');
const reply=(rows)=>({success:true,tradingDay:'2026-12-10',source:'KRX',fields:K.FIELDS,counts:{KOSPI:2,KOSDAQ:1},storedAt:1,rows});
const R=[['005930','삼성전자','KOSPI',70000,500,0.72,69500,70500,69000,1e7,7e11,4e14],['000660','SK하이닉스','KOSPI',200000,-2000,-0.99,1,1,1,1e6,2e11,1e14],['247540','에코프로비엠','KOSDAQ',150000,15000,11.1,1,1,1,2e6,3e11,1e13]];

test('응답을 행 객체로 바꾸고 10분 동안 다시 묻지 않는다',async()=>{
 let t=0,calls=[];const sources=SM.create({now:()=>t,persist:false});
 const svc=K.create({post:async(a,q)=>{calls.push([a,q]);return reply(R)},now:()=>t,sources});
 const a=await svc.load({top:300});
 assert.equal(a.ok,true);assert.equal(a.rows.length,3);assert.equal(a.rows[2].venue,'KOSDAQ');assert.equal(a.rows[0].value,7e11);
 assert.deepEqual(calls,[['krxStockDaily',{top:300}]]);
 t+=60000;await svc.load({top:300});assert.equal(calls.length,1);
 t+=10*60000;await svc.load({top:300});assert.equal(calls.length,2);
 await svc.load({top:300,sort:'rate'});assert.deepEqual(calls.at(-1),['krxStockDaily',{top:300,sort:'rate'}]);
 assert.equal(sources.snapshot().find(x=>x.kind==='krDaily').providers[0].samples,3);
});

test('미배포·키 미설정은 한국어 안내, 조회처 실패로 세지 않는다',async()=>{
 const sources=SM.create({persist:false});
 for(const code of ['RELAY_SCOPE_BLOCKED','KRX_UNCONFIGURED']){
  const svc=K.create({post:async()=>{throw Object.assign(Error('x'),{diagnostic:{code}})},sources});
  const v=await svc.load();assert.equal(v.ok,false);assert.equal(v.message,K.MESSAGES[code]);
 }
 assert.equal(sources.snapshot().find(x=>x.kind==='krDaily').providers[0].samples,0);
 const bad=await K.create({post:async()=>({success:true,tradingDay:'2026-12-10',fields:['x'],rows:[]}),sources}).load();
 assert.equal(bad.ok,false);assert.equal(bad.code,'KRX_FORMAT');
});

test('TOP20 KRX 기준: 거래대금·등락률 순서와 테마 대장주 표시',()=>{
 const rows=K.toRows(reply(R));
 const themes=[{name:'2차전지',rows:[{code:'247540',name:'에코프로비엠',rate:11.1,val:3000}]}];
 const radar={amountWon:r=>r.val*1e8,RULES:{turnover:1e11}};
 const byValue=L.rankKrx(rows,themes,{metric:'turnover',filter:'all'},radar);
 assert.deepEqual(byValue.rows.map(x=>x.code),['005930','247540','000660']);assert.equal(byValue.total,3);
 assert.deepEqual(byValue.rows[1].leaderOf,['2차전지']);assert.deepEqual(byValue.rows[0].themes,['코스피']);
 assert.deepEqual(L.rankKrx(rows,[],{metric:'rate',filter:'up'},radar).rows.map(x=>x.code),['247540','005930']);
 assert.deepEqual(L.rankKrx(rows,themes,{metric:'turnover',filter:'leader'},radar).rows.map(x=>x.code),['247540']);
 assert.equal(L.loadPrefs({getItem:()=>JSON.stringify({basis:'krx'})}).basis,'krx');
 assert.equal(L.loadPrefs({getItem:()=>JSON.stringify({basis:'zz'})}).basis,'theme');
});
test('장중 거래대금 순위: 서버 기록만 읽고 55초 동안 다시 묻지 않으며, 미배포·빈 기록은 이유를 돌려준다',async()=>{
 let t=0,calls=[];const svc=K.create({post:async(a,q)=>{calls.push([a,q]);return {success:true,day:'2026-12-14',t:'1240',fields:['code','price','rate','value','volume'],rows:[['000660',1211000,3.95,9e11,1e6],['bad',1,1,1,1]]}},now:()=>t});
 const v=await svc.loadIntradayTop();assert.equal(v.ok,true);assert.equal(v.t,'1240');assert.deepEqual(v.rows.map(r=>r.code),['000660']);
 t=50000;await svc.loadIntradayTop();assert.equal(calls.length,1);t=60000;await svc.loadIntradayTop();assert.equal(calls.length,2);
 assert.deepEqual(calls[0],['krxIntradayTop',{top:100}]);
 const err=code=>K.create({post:async()=>{throw Object.assign(Error(code),{code})}});
 assert.match((await err('KRX_EMPTY').loadIntradayTop()).message,/장중 기록이 아직/);
 assert.match((await err('RELAY_SCOPE_BLOCKED').loadIntradayTop()).message,/배포되지 않았습니다/);
});
test('장중 순위는 서버 기록 + 그 목록에 없는 오늘 테마 구성종목을 합쳐 거래대금 순으로',()=>{
 const live=[{code:'000660',price:1211000,rate:3.95,value:9e11},{code:'005930',price:70000,rate:-1,value:5e11}];
 const krxRows=[{code:'000660',name:'SK하이닉스',venue:'KOSPI'}];
 const themes=[{name:'로봇',rows:[{code:'277810',name:'레인보우로보틱스',rate:12,price:1,val:1}]}];
 const radar={amountWon:r=>r.code==='277810'?6e11:null,RULES:{turnover:1e11}};
 const r=L.rankLive(live,krxRows,themes,{metric:'turnover',filter:'all'},radar);
 assert.equal(r.added,1);assert.deepEqual(r.rows.map(x=>x.code),['000660','277810','005930']);
 assert.equal(r.rows[0].name,'SK하이닉스');assert.equal(r.rows[2].name,'005930');assert.deepEqual(r.rows[1].leaderOf,['로봇']);
});
