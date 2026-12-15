'use strict';
// 정리 3건: 공용 현재가 변경 종목 알림, 공용 일봉에 외부 확정 일봉 넣기, 계좌 목록 즉시 다시 그리기.
// 시험 자료는 모두 형식만 같은 가짜 값이다.
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const src=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const tick=()=>new Promise(setImmediate);
const DS=require('../js/daily-series-v1.js');

function hubContext(events){
 const ctx={Q:{},SRC:{},QT:{},Date,Promise,Number,Object,Math,String,Array,Map,Set,JSON,console,CustomEvent:class{constructor(t,o){this.type=t;this.detail=o?.detail}},dispatchEvent(e){events.push(e)}};
 ctx.window=ctx;ctx.globalThis=ctx;vm.createContext(ctx);
 vm.runInContext('var Q=globalThis.Q,SRC=globalThis.SRC,QT=globalThis.QT;',ctx);
 vm.runInContext(src('js/quote-hub-v1.js'),ctx);
 return ctx;
}

test('공용 현재가: 한 번에 바뀐 종목 코드를 묶어 알린다',async()=>{
 const events=[],c=hubContext(events),h=c.MYInvestQuoteHubV1,got=[];
 h.subscribe((seq,keys)=>got.push(keys));
 h.offer('900001',{price:1000,observedAt:'2026-12-14T10:00:00',source:'N'});
 h.offer('900002',{price:2000,observedAt:'2026-12-14T10:00:00',source:'N'});
 // 바뀌지 않은 값은 알림에 넣지 않는다
 h.offer('900001',{price:990,observedAt:'2026-12-14T09:00:00',source:'S'});
 await tick();
 assert.equal(got.length,1);assert.deepEqual([...got[0]].sort(),['900001','900002']);
 assert.deepEqual([...events[0].detail.keys].sort(),['900001','900002']);
 h.offer('900003',{price:3000,observedAt:'2026-12-14T10:00:00',source:'N'});await tick();
 assert.deepEqual([...got[1]],['900003']);
});

test('공용 현재가: 너무 많이 바뀌면 전체 갱신(keys=null)으로 알린다',async()=>{
 const events=[],c=hubContext(events),h=c.MYInvestQuoteHubV1,got=[];h.subscribe((s,k)=>got.push(k));
 for(let i=0;i<520;i++)h.offer(String(900000+i),{price:100+i,observedAt:'2026-12-14T10:00:00',source:'N'});
 await tick();assert.equal(got[0],null);
 h.offer('900001',{price:5,observedAt:'2026-12-14T11:00:00',source:'N'});await tick();assert.deepEqual([...got[1]],['900001']);
});

test('공용 일봉: 외부 확정 일봉은 서버에 먼저 물어본 종목에만, 없는 날만 더한다',async()=>{
 let calls=0;
 const s=DS.create({post:async()=>{calls++;return {success:true,series:{'900010':[['2026-12-10',9,11,8,10,0,0,'K'],['2026-12-11',10,12,9,11,0,0,'K']]}}},wait:fn=>setTimeout(fn,0)});
 // 서버에 묻기 전에는 넣지 않는다(서버의 시가·고가 일봉을 가로막지 않게)
 assert.equal(s.put('900010',[['2026-12-12',null,null,null,12]]),0);
 await s.get('900010',{days:130});assert.equal(calls,1);
 // 이미 있는 날은 서버 값을 그대로 두고, 새 날만 더한다. 형식이 틀린 행은 버린다.
 assert.equal(s.put('900010',[['2026-12-11',null,null,null,99],['2026-12-12',null,null,null,12],['bad',0,0,0,1],['2026-12-13',null,null,null,-1]]),1);
 const list=await s.get('900010',{days:130});assert.equal(calls,1);
 assert.deepEqual(list.map(r=>[r[0],r[4]]),[['2026-12-10',10],['2026-12-11',11],['2026-12-12',12]]);
 assert.equal(list[1][1],10);
 // 기간 지표도 같은 일봉으로 계산된다
 assert.equal(DS.periods(list).last,12);
 // 서버가 비어 있던 종목은 외부 일봉으로 채워 다음 화면이 다시 묻지 않는다
 const e=DS.create({post:async()=>({success:true,series:{}}),wait:fn=>setTimeout(fn,0)});
 assert.equal(await e.get('900020',{days:130}),null);
 assert.equal(e.put('900020',[['2026-12-11',null,null,null,5],['2026-12-12',null,null,null,6]]),2);
 assert.deepEqual((await e.get('900020',{days:2})).map(r=>r[4]),[5,6]);
 assert.equal(s.put('ABC',[['2026-12-12',0,0,0,1]]),0);
});

test('산업·테마: 외부에서 받은 확정 일봉을 공용 일봉에 넣고, 오늘 장중 봉은 넣지 않는다',()=>{
 const code=src('js/page-sectors.js');
 const m=/function shareDaily\(code,provider,value\)\{[\s\S]*?\n\}\n/.exec(code);assert.ok(m,'shareDaily 없음');
 const puts=[];
 const ctx={root:{MYInvestDailySeriesV1:{shared:{put:(c,r)=>puts.push([c,r])}}},kstParts:()=>({day:'2026-12-15',min:10*60}),Number,Array,String};
 vm.createContext(ctx);vm.runInContext(m[0]+';globalThis.shareDaily=shareDaily;',ctx);
 ctx.shareDaily('900030','N',{sessionDates:['2026-12-12','2026-12-14','2026-12-15'],bars:[100,101,102]});
 assert.deepEqual(JSON.parse(JSON.stringify(puts[0][1].map(r=>[r[0],r[4],r[7]]))),[['2026-12-12',100,'N'],['2026-12-14',101,'N']]);
 ctx.shareDaily('900030','KRX',{sessionDates:['2026-12-12'],bars:[1]});
 ctx.shareDaily('900030','Y',{sessionDates:null,bars:[1]});
 assert.equal(puts.length,1);
 assert.match(code,/queueDailySave\(info\.code,provider,out\.value,storedDays\);shareDaily\(info\.code,provider,out\.value\)/);
});

function accountsContext(){
 const listeners={},renders=[],timers=[];
 const tb={contains:n=>n===tb.input,getClientRects:()=>tb.shown?[1]:[],shown:true,input:{tagName:'INPUT'}};
 const doc={hidden:false,body:{},activeElement:null,getElementById:id=>id==='externalAssetRows'?tb:null};
 const ctx={document:doc,setTimeout:(f)=>{timers.push(f);return timers.length},
  addEventListener:(t,f)=>{(listeners[t]||=[]).push(f)},Set,Array,Boolean,
  renderExternalAssets:()=>renders.push(1),EXT_ASSETS:[{code:'900040'}]};
 ctx.window=ctx;vm.createContext(ctx);
 const code=src('js/external_accounts.js'),i=code.lastIndexOf('// 다른 화면(관심 종목');
 vm.runInContext(code.slice(i),ctx);
 const fire=keys=>listeners['myinvest:quote-hub'].forEach(f=>f({detail:{keys}}));
 const run=()=>{const list=timers.splice(0);list.forEach(f=>f())};
 return {ctx,tb,doc,renders,timers,fire,run};
}

test('계좌 목록: 보유 종목 현재가가 바뀌면 묶어서 한 번 다시 그린다',()=>{
 const a=accountsContext();
 a.fire(['900099']);assert.equal(a.timers.length,0,'보유하지 않은 종목은 무시');
 a.fire(['900040']);a.fire(['900040']);assert.equal(a.timers.length,1,'1.5초 안의 변경은 한 번');
 a.run();assert.equal(a.renders.length,1);
 a.fire(null);assert.equal(a.timers.length,1,'전체 갱신 알림도 다시 그림');a.run();assert.equal(a.renders.length,2);
 // 입력 중이면 끝날 때까지 미룬다
 a.doc.activeElement=a.tb.input;a.fire(['900040']);a.run();assert.equal(a.renders.length,2);assert.equal(a.timers.length,1);
 a.doc.activeElement=null;a.run();assert.equal(a.renders.length,3);
 // 화면이 안 보이면 그리지 않는다
 a.tb.shown=false;a.fire(['900040']);assert.equal(a.timers.length,0);
});
