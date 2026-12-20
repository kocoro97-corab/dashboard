'use strict';
// 진단 화면 '서버 자동 수집': 중계 krxBackfillStatus 응답을 이름 붙은 값만 옮기고, 멈춤·한도·건너뛴 날을 알린다.
const test=require('node:test'),assert=require('node:assert/strict');
const {project,rows,mount}=require('../js/collection-status-v1.js');
const now=Date.parse('2026-12-21T10:00:00+09:00');
const resp=(o={})=>({success:true,storedDays:101,keepDays:250,oldest:'2026-07-23',latest:'2026-12-17',todayRows:23450,rowCap:50000,rowUnit:'d1-writes',
 etf:{days:50,keepDays:250,latest:'2026-12-18',oldest:'2026-10-12',skipped:[],key:'ok'},
 runs:{store:{v:{status:'backfill',day:'2026-07-22',etf:'held',alerts:null},at:now-5*60000,okAt:now-5*60000},pending:{v:'2026-12-18',at:now-60*60000,okAt:null}},
 calls:{krx:12,etf:8},secret:'버림',...o});
test('정상 응답은 날짜·건수·상태·시각만 옮기고 경고가 없다',()=>{
 const v=project(resp(),now);
 assert.deepEqual(v.warnings,[]);assert.equal(v.stock.days,101);assert.equal(v.etf.days,50);assert.equal(v.store.status,'backfill');assert.equal(v.pending.day,'2026-12-18');
 assert.ok(!JSON.stringify(v).includes('버림'));
 const r=Object.fromEntries(rows(v));
 assert.equal(r['국내 일봉'],'101/250영업일 (2026-07-23 ~ 2026-12-17)');
 assert.equal(r['오늘 채우기 D1 쓰기'],'23,450 / 50,000');assert.equal(r['ETF 일별'],'50/250일 (최신 2026-12-18)');
 assert.match(r['마지막 자동 실행'],/과거 일봉 하루치 저장 · 2026-07-22/);assert.equal(r['오늘 KRX 호출'],'주식 12/72 · ETF 8/24');
 assert.match(r['미뤄 둔 날'],/^2026-12-18 /);
});
test('실행 기록이 45분 넘게 없거나 한도·키 거부·건너뛴 날이 있으면 알린다',()=>{
 const v=project(resp({todayRows:50000,etf:{days:50,keepDays:250,skipped:['2026-10-09','bad'],key:'denied'},runs:{store:{v:{status:'budget'},at:now-90*60000,okAt:now-200*60000}}}),now);
 assert.equal(v.warnings.length,4);assert.match(v.warnings[0],/90분 전/);assert.match(v.warnings[3],/2026-10-09$/);
 assert.deepEqual(v.etf.skipped,['2026-10-09']);assert.equal(v.pending,null);
 assert.match(project(resp({runs:{}}),now).warnings[0],/아직 없습니다/);
});
test('형식이 다른 값은 미확인, 실패 응답은 null',()=>{
 assert.equal(project({success:false},now),null);assert.equal(project(null,now),null);
 const v=project(resp({storedDays:-1,oldest:'2026-13-01',runs:{store:{v:{status:'<b>x</b>'},at:now+86400000}},calls:{krx:'12'}}),now);
 assert.equal(v.stock.days,null);assert.equal(v.stock.oldest,null);assert.equal(v.store.status,null);assert.equal(v.store.at,null);assert.equal(v.calls.krx,null);
 assert.equal(Object.fromEntries(rows(v))['국내 일봉'],'미확인');
});
function fakeDoc(){
 const el=tag=>{const e={tag,children:[],textContent:'',className:'',disabled:false,attrs:{},listeners:{},
  append(...c){this.children.push(...c)},replaceChildren(...c){this.children=c},setAttribute(k,v){this.attrs[k]=v},addEventListener(k,f){this.listeners[k]=f}};return e};
 return {createElement:el};
}
test('펼칠 때 한 번 조회하고, 버튼으로 다시 조회한다',async()=>{
 const g=globalThis;g.document=fakeDoc();const host=g.document.createElement('div');const calls=[];
 try{
  const p=mount(host,{post:async(a,b)=>{calls.push([a,b]);return resp()},now:()=>now});
  await p.load();assert.deepEqual(calls,[['krxBackfillStatus',{}]]);
  const body=host.children[2],table=body.children[0];assert.equal(table.tag,'table');assert.equal(table.children.length,7);
  await host.children[0].listeners.click();assert.equal(calls.length,2);
  p.destroy();await p.load();assert.equal(calls.length,2,'닫힌 뒤에는 부르지 않음');
  const q=mount(host,{post:async()=>{throw Error('x')},now:()=>now});await q.load();assert.match(host.children[4].textContent,/실패/);
 }finally{delete g.document}
});
