'use strict';
// 화면 'AI 지금 장 요약'. 생성 버튼은 AI 뉴스 날짜·시간 버튼 옆(attach), 성공하면 뉴스 창에, 실패하면 뉴스는 두고 버튼 밑에 이유·코드.
// 가짜 문서·가짜 응답만 쓴다.
const {test}=require('node:test'),assert=require('node:assert/strict');
const AI=require('../js/ai-market-brief-v1.js');
function fakeDoc(){const mk=tag=>{const n={tagName:tag,children:[],dataset:{},style:{},attrs:{},textContent:'',disabled:false,hidden:false,className:'',listeners:{},
  append(...c){this.children.push(...c)},replaceChildren(...c){this.children=c},remove(){this.removed=true},setAttribute(k,v){this.attrs[k]=v},addEventListener(t,f){this.listeners[t]=f}};return n};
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
  const r=rig(async x=>x.generate?{success:true,status:'failed',reason:'LOCATION',http:400,gstatus:'FAILED_PRECONDITION',egress:'HK-HKG',brief,count:3,max:12}:{success:true,status:'ok',ai:true,brief});await tick();
  assert.equal(r.view.hidden,false,'오늘 만든 저장본은 보기 버튼');
  r.gen.listeners.click();await tick();
  assert.equal(r.shown.length,0,'실패 때 저장본으로 뉴스를 바꾸지 않는다');
  assert.equal(r.info.textContent,'요약을 만들지 못했습니다. Gemini가 중계 서버 위치(지역)에서의 사용을 막았습니다. 하루 횟수는 쓰지 않았습니다. (코드 LOCATION · HTTP 400 · FAILED_PRECONDITION · 나간 지역 HK-HKG) 오늘 3/12회 사용.');
  r.view.listeners.click();assert.equal(r.shown.length,1);
});

test('중계까지 가는 길의 예외도 코드로 보여 주고, 문지기가 바쁘면(생성 시작 전 거절) 두 번까지 다시 한다',async()=>{
  let n=0;const r=rig(async x=>{if(!x.generate)return {success:true,status:'ok',ai:true,brief:null};n++;throw diagErr('RELAY_BUSY',503)});await tick();
  r.gen.listeners.click();for(let i=0;i<12;i++)await tick();
  assert.equal(n,3,'처음 + 다시 2번');assert.equal(r.shown.length,0);assert.equal(r.gen.disabled,false);
  assert.equal(r.info.textContent,'요약을 만들지 못했습니다. 중계 서버가 다른 요청을 처리하느라 바빠 세 번 시도했지만 받지 못했습니다. 횟수는 쓰지 않았습니다. 잠시 뒤 다시 눌러 주세요. (코드 RELAY_BUSY · HTTP 503)');
  // 두 번째에 받아 주면 그 결과를 띄우고, 생성 요청은 받아 준 한 번만 들어간다.
  let m=0;const ok=rig(async x=>{if(!x.generate)return {status:'ok',ai:true};if(++m===1)throw diagErr('RELAY_BUSY',503);return {status:'ok',brief:{...brief,generatedAt:NOW-1000},count:2,max:12}},{retryMs:5});await tick();
  ok.gen.listeners.click();await tick();assert.ok(ok.info.textContent.includes('중계 서버가 바빠 1번째로 다시 시도'));
  await new Promise(res=>setTimeout(res,20));assert.equal(m,2);assert.equal(ok.shown.length,1);assert.ok(ok.info.textContent.includes('오늘 2/12회'));
  // 다른 오류(예: 연결 끊김)는 다시 보내지 않는다(생성이 시작됐을 수 있음).
  let k=0;const once=rig(async x=>{if(!x.generate)return {status:'ok',ai:true};k++;throw diagErr('FRONTEND_NETWORK')});await tick();
  once.gen.listeners.click();for(let i=0;i<6;i++)await tick();assert.equal(k,1);
  const r2=rig(async x=>{if(!x.generate)return {status:'ok',ai:true};throw diagErr('FRONTEND_NETWORK')});await tick();
  r2.gen.listeners.click();await tick();assert.ok(r2.info.textContent.includes('(코드 FRONTEND_NETWORK)'));
  assert.equal(AI.errorCode(Object.assign(new Error('s'),{name:'StaleSession'})),'SESSION_CHANGED');
  assert.equal(AI.errorCode(new Error('로그인이 필요합니다.')),'NO_TOKEN');
  assert.equal(AI.errorCode({diagnostic:{code:'<script>'}}),'CLIENT_ERROR','이상한 코드는 그대로 쓰지 않는다');
});

test('같은 30분 저장본(CACHED)은 띄우고, 요청 중엔 다시 누르지 못하게 막는다',async()=>{
  let release;const r=rig(async x=>x.generate?new Promise(res=>{release=res}):{status:'ok',ai:true,brief:null});await tick();
  r.gen.listeners.click();r.gen.listeners.click();await tick();
  release({status:'skipped',reason:'CACHED',brief,count:1,max:12});await tick();
  assert.equal(r.shown.length,1);assert.ok(r.info.textContent.startsWith('같은 30분 안에 만든 요약'));
  const r2=rig(async x=>x.generate?{status:'skipped',reason:'TOO_SOON',retryAt:Date.parse('2026-12-21T10:08:00+09:00'),brief}:{status:'ok',ai:true});await tick();
  r2.gen.listeners.click();await tick();assert.equal(r2.shown.length,0);assert.ok(r2.info.textContent.includes('너무 빨리')&&r2.info.textContent.includes('10:08 이후 가능합니다'));
});

test('키가 없으면 버튼을 끄고 안내, 연결 전에는 부르지 않는다, 따로 칸(mount)도 동작',async()=>{
  const r=rig(async()=>({status:'ok',ai:false,brief:null}));await tick();
  assert.equal(r.gen.disabled,true);assert.equal(r.info.textContent,'Gemini 키가 아직 설정되지 않았습니다.');
  let called=false;const doc=fakeDoc();const r2=AI.attach({doc,bar:doc.createElement('div'),under:doc.createElement('div'),show(){},usable:()=>false,post:async()=>{called=true}});await tick();assert.equal(called,false);assert.ok(r2);r2.destroy();
  assert.equal(AI.attach({}),null);
  const host=fakeDoc().createElement('div');host.ownerDocument=fakeDoc();
  AI.mount(host,{usable:()=>true,retryMs:0,now:()=>NOW,post:async x=>x.generate?{status:'ok',brief}:{status:'ok',ai:true}});await tick();
  all(host).find(n=>n.tagName==='button'&&n.textContent==='AI 생성').listeners.click();await tick();
  assert.ok(all(host).some(n=>n.tagName==='h4'&&n.textContent==='지금 장 한 줄')&&all(host).some(n=>n.textContent==='<b>굵게</b>'),'태그도 글자로만');
  assert.equal(AI.cleanBrief({text:'  '}),null);assert.equal(AI.cleanBrief({text:'x'.repeat(7000)}).text.length,6000);
});

test('성공 뒤에도 보기 버튼으로 방금 요약을 다시 연다(검토 2)',async()=>{
  const fresh={...brief,generatedAt:NOW-60000};
  const r=rig(async x=>x.generate?{status:'ok',brief:fresh,count:2,max:12}:{status:'ok',ai:true,brief:null});await tick();
  assert.equal(r.view.hidden,true);r.gen.listeners.click();await tick();
  assert.equal(r.view.hidden,false);r.view.listeners.click();assert.equal(r.shown.length,2);assert.equal(r.shown[1].text,fresh.text);
});
test('잘린 요약(TRUNCATED)은 띄우지 않고 이유를 적는다',async()=>{
  const r=rig(async x=>x.generate?{status:'failed',reason:'TRUNCATED',http:200,model:'gemini-3.5-flash-lite'}:{status:'ok',ai:true});await tick();
  r.gen.listeners.click();await tick();assert.equal(r.shown.length,0);
  assert.ok(r.info.textContent.includes('출력 한도에서 잘려')&&r.info.textContent.includes('코드 TRUNCATED'));
  assert.match(r.info.textContent,/3분 뒤 다시/,'생성은 3분 간격이라 바로 누르면 거절된다');
});
test('화면 쪽 시간 제한: 응답이 없으면 CLIENT_TIMEOUT으로 끝내고 버튼을 푼다, 늦게 완성되면 보기(검토 8)',async()=>{
  let n=0;const fresh={...brief,generatedAt:NOW-1000};
  const r=rig(async x=>{if(!x.generate)return n++?{status:'ok',ai:true,brief:fresh}:{status:'ok',ai:true,brief:null};return new Promise(()=>{})},{timeoutMs:20});await tick();
  r.gen.listeners.click();await new Promise(res=>setTimeout(res,40));
  assert.ok(r.info.textContent.includes('기다리기를 멈췄습니다')&&r.info.textContent.includes('코드 CLIENT_TIMEOUT'));
  assert.equal(r.gen.disabled,false);assert.equal(r.gen.textContent,'AI 생성');assert.equal(r.shown.length,0);
  r.a.destroy();
});
test('연결 전에 붙었다가 연결되면 버튼이 켜진다(검토 10), 떠나면 다시 보지 않는다',async()=>{
  let ready=false,calls=0;const doc=fakeDoc(),bar=doc.createElement('div'),under=doc.createElement('div');
  const a=AI.attach({doc,bar,under,show(){},usable:()=>ready,post:async()=>{calls++;return {status:'ok',ai:true,brief:null}},pollMs:5,now:()=>NOW});
  const gen=bar.children[0];await tick();assert.equal(gen.disabled,true);assert.equal(calls,0);
  ready=true;await new Promise(res=>setTimeout(res,20));assert.equal(gen.disabled,false);assert.equal(calls,1);
  const b=AI.attach({doc,bar:doc.createElement('div'),under:doc.createElement('div'),show(){},usable:()=>false,post:async()=>{calls++},pollMs:5});
  b.destroy();await new Promise(res=>setTimeout(res,20));assert.equal(calls,1);a.destroy();
});
test('버튼 밑 칸은 줄 폭을 밀지 않고 그 안에서 줄바꿈(검토 12)',async()=>{
  const r=rig(async()=>({status:'ok',ai:true}));await tick();
  assert.match(r.under.attrs.style,/width:0;min-width:100%/);assert.match(r.under.attrs.style,/overflow-wrap:anywhere/);
});
test('늦은 재확인: 멈추기 전과 같은 저장본이면 늦게 완성됐다고 쓰지 않고, 새것일 때만 쓴다',async()=>{
  const nap=ms=>new Promise(res=>setTimeout(res,ms));
  for(const [later,expectLate] of [[brief,false],[{...brief,generatedAt:NOW-1000},true]]){
   let n=0;const r=rig(async x=>x.generate?new Promise(()=>{}):{status:'ok',ai:true,brief:n++?later:brief},{timeoutMs:10,lateMs:10});await tick();
   r.gen.listeners.click();await nap(60);
   assert.equal(r.info.textContent.includes('늦게 완성된 요약'),expectLate);assert.equal(r.view.hidden,false);r.a.destroy();
  }
});
test('늦은 재확인: 그 사이 다시 눌렀으면 생성 중 화면을 덮지 않는다',async()=>{
  const nap=ms=>new Promise(res=>setTimeout(res,ms));let gen=0,reads=0;
  const r=rig(async x=>{if(x.generate){gen++;return new Promise(()=>{})}reads++;return {status:'ok',ai:true,brief:{...brief,generatedAt:NOW-1000*reads}}},{timeoutMs:60,lateMs:20});await tick();
  r.gen.listeners.click();await nap(65);assert.equal(r.gen.disabled,false);r.gen.listeners.click();
  await nap(35);assert.equal(reads,1,'앞 재확인은 조회도 하지 않는다');assert.equal(r.gen.textContent,'생성 중…');assert.equal(r.view.hidden,true);
  assert.ok(!r.info.textContent.includes('늦게 완성된'));r.a.destroy();
});
