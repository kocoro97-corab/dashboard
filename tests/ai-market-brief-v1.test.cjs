'use strict';
// 화면 'AI 지금 장 요약'. 생성 버튼은 AI 뉴스 날짜·시간 버튼 옆(attach), 성공하면 뉴스 창에, 실패하면 뉴스는 두고 버튼 밑에 이유·코드.
// 가짜 문서·가짜 응답만 쓴다.
const {test}=require('node:test'),assert=require('node:assert/strict');
const AI=require('../js/ai-market-brief-v1.js');
function fakeDoc(){const mk=tag=>{const n={tagName:tag,children:[],dataset:{},style:{},attrs:{},textContent:'',disabled:false,hidden:false,className:'',listeners:{},
  append(...c){this.children.push(...c)},remove(){this.removed=true},setAttribute(k,v){this.attrs[k]=v},addEventListener(t,f){this.listeners[t]=f}};return n};
 return {createElement:mk}}
const all=n=>[n,...n.children.flatMap(all)];
const tick=()=>new Promise(r=>setTimeout(r,0));
const NOW=Date.parse('2026-12-21T10:20:00+09:00');
const brief={text:'지금 장 한 줄\n<b>굵게</b>',model:'gemini-3.5-flash-lite',generatedAt:Date.parse('2026-12-21T10:05:00+09:00'),dataAt:Date.parse('2026-12-21T10:00:00+09:00'),counts:{indices:5,movers:12,news:8}};
function rig(post,extra={}){const doc=fakeDoc(),bar=doc.createElement('div'),under=doc.createElement('div'),shown=[];
 const a=AI.attach({doc,bar,under,show:v=>shown.push(v),post,usable:()=>true,now:()=>NOW,retryMs:0,...extra});
 const gen=bar.children.find(n=>n.tagName==='button');const info=under.children[0],view=under.children[1];return {a,bar,under,shown,gen,info,view}}
const diagErr=(code,http)=>Object.assign(new Error('x'),{diagnostic:{layer:'relay',code,http}});

test('생성 버튼은 날짜·시간 줄(bar)에 붙고, 성공하면 기존 뉴스 창에 글자로 띄운다',async()=>{
  const calls=[];const r=rig(async x=>{calls.push(x);return x.generate?{success:true,status:'ok',ai:true,count:2,max:12,brief}:{success:true,status:'ok',ai:true,count:1,max:12,brief:null}});await tick();
  assert.deepEqual(calls,[{}]);assert.equal(r.gen.textContent,'AI 생성');assert.equal(r.view.hidden,true);
  r.gen.listeners.click();assert.equal(r.gen.disabled,true);assert.equal(r.gen.textContent,'생성 중…');await tick();
  assert.equal(r.shown.length,1);assert.equal(r.shown[0].text,brief.text,'본문은 글자 그대로');
  assert.ok(r.shown[0].meta.startsWith('AI 요약(Gemini · gemini-3.5-flash-lite) · 생성 ')&&r.shown[0].meta.includes('뉴스 제목 8'));
  assert.equal(r.shown[0].label,'AI 10:05');assert.ok(r.info.textContent.includes('오늘 2/12회'));assert.equal(r.gen.disabled,false);
});

test('실패하면 뉴스 창은 건드리지 않고 버튼 밑에 이유와 코드를 적는다',async()=>{
  const r=rig(async x=>x.generate?{success:true,status:'failed',reason:'LOCATION',http:400,gstatus:'FAILED_PRECONDITION',brief,count:3,max:12}:{success:true,status:'ok',ai:true,brief});await tick();
  assert.equal(r.view.hidden,false,'오늘 만든 저장본은 보기 버튼');
  r.gen.listeners.click();await tick();
  assert.equal(r.shown.length,0,'실패 때 저장본으로 뉴스를 바꾸지 않는다');
  assert.equal(r.info.textContent,'요약을 만들지 못했습니다. Gemini가 중계 서버 위치(지역)에서의 사용을 막았습니다. (코드 LOCATION · HTTP 400 · FAILED_PRECONDITION) 오늘 3/12회 사용.');
  r.view.listeners.click();assert.equal(r.shown.length,1);
});

test('중계까지 가는 길의 예외도 코드로 보여 주고, 문지기가 바쁘면 한 번만 다시 한다',async()=>{
  let n=0;const r=rig(async x=>{if(!x.generate)return {success:true,status:'ok',ai:true,brief:null};n++;throw diagErr('RELAY_BUSY',503)});await tick();
  r.gen.listeners.click();await tick();await tick();await tick();
  assert.equal(n,2);assert.equal(r.shown.length,0);
  assert.equal(r.info.textContent,'요약을 만들지 못했습니다. 중계가 다른 요청을 처리하느라 바쁩니다. 잠시 뒤 다시 눌러 주세요. (코드 RELAY_BUSY · HTTP 503)');
  const r2=rig(async x=>{if(!x.generate)return {status:'ok',ai:true};throw diagErr('FRONTEND_NETWORK')});await tick();
  r2.gen.listeners.click();await tick();assert.ok(r2.info.textContent.includes('(코드 FRONTEND_NETWORK)'));
  assert.equal(AI.errorCode(Object.assign(new Error('s'),{name:'StaleSession'})),'SESSION_CHANGED');
  assert.equal(AI.errorCode(new Error('로그인이 필요합니다.')),'NO_TOKEN');
  assert.equal(AI.errorCode({diagnostic:{code:'<script>'}}),'CLIENT_ERROR','이상한 코드는 그대로 쓰지 않는다');
});

test('같은 30분 저장본(CACHED)은 띄우고, 요청 중엔 다시 누르지 못하게 막는다',async()=>{
  let release;const r=rig(async x=>x.generate?new Promise(res=>{release=res}):{status:'ok',ai:true,brief:null});await tick();
  r.gen.listeners.click();r.gen.listeners.click();
  release({status:'skipped',reason:'CACHED',brief,count:1,max:12});await tick();
  assert.equal(r.shown.length,1);assert.ok(r.info.textContent.startsWith('같은 30분 안에 만든 요약'));
  const r2=rig(async x=>x.generate?{status:'skipped',reason:'TOO_SOON',retryAt:Date.parse('2026-12-21T10:08:00+09:00'),brief}:{status:'ok',ai:true});await tick();
  r2.gen.listeners.click();await tick();assert.equal(r2.shown.length,0);assert.ok(r2.info.textContent.includes('너무 빨리')&&r2.info.textContent.includes('10:08 이후 가능합니다'));
});

test('키가 없으면 버튼을 끄고 안내, 연결 전에는 부르지 않는다, 따로 칸(mount)도 동작',async()=>{
  const r=rig(async()=>({status:'ok',ai:false,brief:null}));await tick();
  assert.equal(r.gen.disabled,true);assert.equal(r.info.textContent,'Gemini 키가 아직 설정되지 않았습니다.');
  let called=false;const doc=fakeDoc();const r2=AI.attach({doc,bar:doc.createElement('div'),under:doc.createElement('div'),show(){},usable:()=>false,post:async()=>{called=true}});await tick();assert.equal(called,false);assert.ok(r2);
  assert.equal(AI.attach({}),null);
  const host=fakeDoc().createElement('div');host.ownerDocument=fakeDoc();
  AI.mount(host,{usable:()=>true,retryMs:0,now:()=>NOW,post:async x=>x.generate?{status:'ok',brief}:{status:'ok',ai:true}});await tick();
  all(host).find(n=>n.tagName==='button'&&n.textContent==='AI 생성').listeners.click();await tick();
  assert.ok(all(host).some(n=>n.textContent===brief.text));
  assert.equal(AI.cleanBrief({text:'  '}),null);assert.equal(AI.cleanBrief({text:'x'.repeat(7000)}).text.length,6000);
});
