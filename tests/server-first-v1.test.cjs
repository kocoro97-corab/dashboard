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
test('보유 종목 서버 현재가: 빠진 종목만, 장이 끝난 뒤에도 그날 5분 기록을 함께 묻고 같은 구성은 다시 안 읽음',async()=>{
 let t=Date.parse('2026-12-14T08:30:00Z');const calls=[];
 const inst=H.create({now:()=>t,daily:()=>null,post:async(a,b)=>{calls.push(a);return a==='krxStockDaily'?{success:true,tradingDay:'2026-12-14',rows:[['005930','삼성','KOSPI',71000]]}:{}}});
 const r=await inst.fill({missing:['005930']});assert.equal(r.count,1);assert.deepEqual(calls,['krxDayTop','krxStockDaily'],'그날 값은 다음 영업일 아침까지 5분 기록에만 있음');
 assert.equal(inst.prices()['005930'].price,71000);assert.equal((await inst.fill({missing:['005930']})).status,'fresh');
 t+=21*3600000;assert.equal(inst.prices()['005930'],undefined,'오래된 종가는 버림');
});
const F=['code','name','venue','price','rate','value','hi','t'],tick=(code,price,rate,t='1535',value=1e9)=>[code,'가상','KOSPI',price,rate,value,price,t];
const kdaily=(day,rows)=>({success:true,tradingDay:day,rows:rows.map(([c,close,rate,volume=1000])=>[c,'가상','KOSPI',close,0,rate,close,close,close,volume,1,1])});
const kst=s=>Date.parse(s+'+09:00');
test('오늘 등락률: 장이 끝난 뒤에도 그날 5분 기록의 등락률을 쓰고, 다음 날 아침 확정 종가로 바뀐다',async()=>{
 let t=kst('2026-12-14T16:22:00'),day={day:'2026-12-14',fields:F,rows:[tick('900010',1050,5),tick('900020',500,0,'1535',0),tick('900030',900,-1.5)]},daily=kdaily('2026-12-11',[['900010',1000,2],['900020',500,1],['900040',700,-3],['900050',800,0,0]]),calls=0;
 const inst=H.create({now:()=>t,daily:()=>null,post:async a=>{calls++;return a==='krxDayTop'?day:daily}}),codes=['900010','900020','900030','900040','900050'],fill=()=>inst.fill({missing:codes});
 await fill();assert.equal(inst.lastDay(),'2026-12-14');
 assert.deepEqual([inst.rate('900010').rate,inst.rate('900010').day],[5,'2026-12-14']);assert.equal(inst.prices()['900010'].price,1050,'전 영업일 종가가 아니라 그날 마지막 값');
 assert.deepEqual([inst.rate('900020').rate,inst.rate('900020').idle],[null,true],'거래가 없던 종목은 0%가 아니라 모름');
 assert.deepEqual([inst.rate('900040').rate,inst.rate('900040').day],[-3,'2026-12-11'],'5분 기록이 없으면 확정 종가와 그 날짜');
 assert.equal(inst.rate('900050').rate,null,'거래량 0인 종가도 모름');assert.equal(inst.rate('999990'),null);
 // 같은 구간에서는 한 시간 동안 다시 묻지 않고, 밤새 그날 값이 유지된다.
 t+=50*60000;assert.equal((await fill()).status,'fresh');t+=11*60000;await fill();assert.equal(calls,4);t=kst('2026-12-15T07:00:00');assert.equal(inst.prices()['900010'].price,1050);assert.match(inst.prices()['900010'].source,/12\/14 15:35/,'하루 지나면 날짜를 붙임');
 // 다음 날 08시가 지나면 구간이 바뀌어 다시 묻고, 같은 날이면 확정 종가가 우선.
 daily=kdaily('2026-12-14',[['900010',1049,4.9]]);t=kst('2026-12-15T08:05:00');assert.equal((await fill()).status,'ok');assert.equal(inst.prices()['900010'].price,1049);assert.equal(inst.rate('900010').rate,4.9);
 // 다음 날 장중에는 새 기록으로 바뀌고, 10분 넘게 못 받으면 전날 종가로 되돌리지 않고 비운다(기존과 같음).
 day={day:'2026-12-15',fields:F,rows:[tick('900010',1100,4.86,'0905')]};t=kst('2026-12-15T09:06:00');await fill();assert.equal(inst.prices()['900010'].price,1100);t+=11*60000;assert.equal(inst.prices()['900010'],undefined);assert.equal(inst.rate('900010').day,'2026-12-15');
});
test('오늘 등락률: 하나라도 못 받으면 1분 뒤 다시 묻고, 받은 쪽은 쓴다. 그날 기록만 공용 현재가에 내놓는다',async()=>{
 let t=kst('2026-12-14T16:22:00'),fail=true;const offered=[],old=globalThis.MYInvestQuoteHubV1;globalThis.MYInvestQuoteHubV1={offer:(c,o)=>offered.push([c,o.price,o.rate])};
 try{
  const day={day:'2026-12-14',fields:F,rows:[tick('900010',1050,5),tick('900020',500,0,'1535',0)]},inst=H.create({now:()=>t,daily:()=>null,post:async a=>{if(a!=='krxDayTop')return kdaily('2026-12-11',[['900010',1000,2]]);if(fail)throw Error('혼잡');return day}}),fill=()=>inst.fill({missing:['900010','900020']});
  await fill();assert.equal(inst.prices()['900010'].price,1000);assert.equal((await fill()).status,'fresh');t+=61000;fail=false;await fill();assert.equal(inst.prices()['900010'].price,1050);
  assert.deepEqual(offered,[['900010',1050,5],['900020',500,null]]);
  offered.length=0;t=kst('2026-12-15T08:05:00');await fill();assert.deepEqual(offered,[],'전날 기록은 현재가로 내놓지 않음');
 }finally{globalThis.MYInvestQuoteHubV1=old}
});
test('미국 보유 종목: 종목코드만 기존 시세 경로로 묻고, 장중 5분·그 밖에는 구간마다 한 번, 방금 받은 종목과 다른 읽기 중에는 묻지 않는다',async()=>{
 let t=Date.parse('2026-12-14T15:00:00Z'),idle=false;const asked=[],keep=[globalThis.MYInvestQuoteHubV1,globalThis.MYInvestLiveRefreshV1];
 globalThis.MYInvestLiveRefreshV1={transportIdle:()=>idle};globalThis.MYInvestQuoteHubV1={fresh:c=>c==='TSTB',read:()=>({rate:1})};
 try{
  const inst=H.create({now:()=>t,usFill:async c=>{asked.push(c)}});assert.equal((await inst.fillUs()).status,'skipped','종목이 없으면 묻지 않음');
  assert.equal(inst.holdUs(['TSTA','TSTB','tst','900010',null,'TST.B']),2);assert.equal((await inst.fillUs()).status,'later');assert.equal(asked.length,0);
  idle=true;await inst.fillUs();assert.deepEqual(asked,[['TSTA']]);t+=60000;assert.equal((await inst.fillUs()).status,'fresh');t+=4*60000;await inst.fillUs();assert.equal(asked.length,2);
  t=Date.parse('2026-12-14T21:30:00Z');await inst.fillUs();t+=3600000;assert.equal((await inst.fillUs()).status,'fresh','장이 끝난 뒤에는 한 번만');assert.equal(asked.length,3);
  assert.equal(inst.holdUs(Array.from({length:40},(_,i)=>'A'+String.fromCharCode(65+i%26)+String.fromCharCode(65+(i/26|0)))),20,'한 번에 20종목까지');
 }finally{[globalThis.MYInvestQuoteHubV1,globalThis.MYInvestLiveRefreshV1]=keep}
});
// 화면이 켜진 상태(start)를 흉내 낸다: 예약된 일을 손으로 돌리고, 1분 주기는 돌리지 않는다.
async function usLab(run){
 const names=['MYInvestQuoteHubV1','MYInvestLiveRefreshV1','DashboardTransport','location','addEventListener','dispatchEvent','setInterval','CustomEvent'],keep=names.map(n=>Object.getOwnPropertyDescriptor(globalThis,n));
 const set=(n,value)=>Object.defineProperty(globalThis,n,{value,configurable:true,writable:true});
 const L={t:Date.parse('2026-12-14T15:00:00Z'),idle:true,relay:true,rates:{},asked:[],jobs:[],events:[],on:null,usFill:async()=>{}};
 set('location',{hash:'#/accounts/overview'});set('addEventListener',(n,fn)=>{if(n==='myinvest:page-refreshed')L.on=fn});set('dispatchEvent',e=>L.events.push(e.detail));set('setInterval',()=>0);set('CustomEvent',class{constructor(n,o){this.type=n;this.detail=o?.detail}});
 set('DashboardTransport',{isRelay:()=>L.relay,readState:()=>({generation:1})});set('MYInvestLiveRefreshV1',{transportIdle:()=>L.idle});set('MYInvestQuoteHubV1',{fresh:c=>c in L.rates,read:c=>c in L.rates?{rate:L.rates[c]}:null});
 L.step=async()=>{const [fn,ms]=L.jobs.shift();L.t+=ms;fn();for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r))};
 L.inst=H.create({now:()=>L.t,post:async()=>null,daily:()=>null,delay:(fn,ms)=>L.jobs.push([fn,ms]),usFill:c=>{L.asked.push(c);return L.usFill(c)}});L.inst.start();
 try{await run(L)}finally{names.forEach((n,i)=>keep[i]?Object.defineProperty(globalThis,n,keep[i]):delete globalThis[n])}
}
test('미국 보유 종목: 화면이 새 종목을 알려 주면 1분 주기를 기다리지 않고 곧 묻고, 다른 읽기 중이면 5초마다 다시 보되 2분에서 그친다',()=>usLab(async L=>{
 L.inst.holdUs(['TSTA']);assert.equal(L.jobs.length,1,'곧 물을 일을 예약');assert.equal(L.inst.usState('TSTA'),'wait');
 L.idle=false;await L.step();assert.equal(L.asked.length,0);assert.deepEqual(L.jobs.map(j=>j[1]),[5000]);
 L.idle=true;L.usFill=async()=>{assert.equal(L.inst.usState('TSTA'),'busy');L.rates.TSTA=1};await L.step();assert.deepEqual(L.asked,[['TSTA']]);assert.equal(L.jobs.length,0);
 L.inst.holdUs(['TSTA']);assert.equal(L.jobs.length,0,'같은 종목이면 다시 예약하지 않음');
 L.idle=false;L.inst.holdUs(['TSTA','TSTB']);let n=0;while(L.jobs.length&&n<100){await L.step();n++}assert.ok(n>20&&n<30,'2분 뒤에는 1분 주기에 맡김: '+n);assert.equal(L.asked.length,1);
}));
test('미국 보유 종목: 받는 도중 메뉴를 옮겨 끊기면 5분을 기다리지 않고 다시 묻고, 못 받으면 failed, 계좌 화면이 아니면 묻지 않는다',()=>usLab(async L=>{
 L.usFill=async()=>{globalThis.location.hash='#/accounts/holdings'};L.inst.holdUs(['TSTA']);await L.step();
 assert.equal(L.asked.length,1);assert.equal(L.inst.usState('TSTA'),'wait','끊긴 것은 실패로 치지 않음');assert.equal(L.jobs.length,1);
 L.usFill=async()=>{};await L.step();assert.equal(L.asked.length,2);assert.equal(L.inst.usState('TSTA'),'failed');assert.equal(L.events.length,2,'못 받아도 까닭을 다시 그리게 알림');assert.equal(L.jobs.length,0);
 assert.equal(L.inst.usState('TST.B'),'none');L.relay=false;assert.equal(L.inst.usState('TSTA'),'off');L.relay=true;
 globalThis.location.hash='#/home';L.inst.holdUs(['TSTC']);await L.step();assert.equal(L.asked.length,2);assert.equal(L.jobs.length,0);
 globalThis.location.hash='#/accounts/holdings';L.on({detail:{page:'accounts'}});await L.step();assert.deepEqual(L.asked[2],['TSTC'],'계좌로 돌아오면 묻음');
 L.usFill=async()=>{throw Error('끊김')};L.inst.holdUs(['TSTD']);await L.step();assert.equal(L.inst.usState('TSTD'),'failed');
}));
test('미국 보유 종목: 장 밖에서 다시 물을 차례가 남았으면 failed, 다 물었으면 다음 장까지 rest, 장중에는 늘 failed',()=>usLab(async L=>{
 L.t=Date.parse('2026-12-14T22:00:00Z');L.inst.holdUs(['TSTA']);await L.step();assert.equal(L.inst.usState('TSTA'),'failed','5분 뒤 한 번 더 물음');
 for(let i=0;i<2;i++){L.t+=5*60000;await L.inst.fillUs()}
 assert.equal(L.asked.length,3);assert.equal(L.inst.usState('TSTA'),'rest');
 L.t=Date.parse('2026-12-15T15:00:00Z');assert.equal(L.inst.usState('TSTA'),'failed','장이 열리면 곧 다시 물음');await L.inst.fillUs();assert.equal(L.inst.usState('TSTA'),'failed');
}));
test('미국 보유 종목: 장 밖에서 등락률을 못 받은 종목이 남으면 5분 간격으로 두 번까지만 더 묻고, 받으면 그친다',async()=>{
 let t=Date.parse('2026-12-14T22:00:00Z'),got=false;const asked=[],keep=[globalThis.MYInvestQuoteHubV1,globalThis.MYInvestLiveRefreshV1];
 globalThis.MYInvestLiveRefreshV1=undefined;globalThis.MYInvestQuoteHubV1={fresh:()=>got,read:()=>got?{rate:1}:{rate:null}};
 try{
  const run=async usFill=>{const inst=H.create({now:()=>t,usFill});inst.holdUs(['TSTA']);const out=[];for(let i=0;i<20;i++){out.push((await inst.fillUs()).status);t+=60000}return [out,inst]};
  const [a,inst]=await run(async c=>{asked.push(c)});assert.equal(asked.length,3,'처음 한 번과 다시 두 번');assert.deepEqual([a[0],a[4],a[5],a[10],a[15]],['ok','fresh','ok','ok','fresh']);
  t=Date.parse('2026-12-15T10:00:00Z');await inst.fillUs();assert.equal(asked.length,4,'구간이 바뀌면 다시 처음부터');
  const [b]=await run(async()=>{throw Error('끊김')});assert.equal(b.filter(x=>x==='failed').length,3,'오류가 나도 세 번까지');
  let n=0;const [c]=await run(async()=>{if(++n===2)got=true});assert.equal(n,2,'받으면 더 묻지 않음');assert.equal(c.at(-1),'fresh');
 }finally{[globalThis.MYInvestQuoteHubV1,globalThis.MYInvestLiveRefreshV1]=keep}
});
test('미국 보유 종목이 바뀔 때만 일봉 저장 대상을 맞추고, 실패해도 시세 조회와 무관하다',()=>{
 const old=globalThis.MYInvestStockStoreV1;let n=0;globalThis.MYInvestStockStoreV1={shared:{syncUs:()=>{n++;return n===2?Promise.reject(Error('끊김')):n===3?undefined:Promise.resolve()}}};
 try{const inst=H.create({now:()=>0,usFill:async()=>{}});assert.deepEqual(inst.usCodes(),[]);
  inst.holdUs(['TSTB','TSTA']);assert.deepEqual(inst.usCodes(),['TSTA','TSTB']);assert.equal(n,1);inst.holdUs(['TSTA','TSTB']);assert.equal(n,1);inst.holdUs([]);assert.equal(n,1);
  inst.holdUs(['TSTC']);inst.holdUs(['TSTD']);assert.equal(n,3);inst.usCodes().push('X');assert.deepEqual(inst.usCodes(),['TSTD']);
 }finally{if(old===undefined)delete globalThis.MYInvestStockStoreV1;else globalThis.MYInvestStockStoreV1=old}
});
