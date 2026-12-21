'use strict';
// 화면 'AI 지금 장 요약' 칸. 가짜 문서·가짜 응답만 쓴다.
const {test}=require('node:test'),assert=require('node:assert/strict');
const AI=require('../js/ai-market-brief-v1.js');
function fakeDoc(){const mk=tag=>{const n={tagName:tag,children:[],dataset:{},style:{},attrs:{},textContent:'',disabled:false,className:'',listeners:{},
  append(...c){this.children.push(...c)},remove(){this.removed=true},setAttribute(k,v){this.attrs[k]=v},addEventListener(t,f){this.listeners[t]=f}};return n};
 return {createElement:mk}}
const all=n=>[n,...n.children.flatMap(all)];
const tick=()=>new Promise(r=>setTimeout(r,0));
const brief={text:'지금 장 한 줄\n<b>굵게</b>',model:'gemini-2.5-flash',generatedAt:Date.parse('2026-12-21T10:05:00+09:00'),dataAt:Date.parse('2026-12-21T10:00:00+09:00'),counts:{indices:5,movers:12,news:8}};

test('저장본을 글자로만 보여 주고 AI 요약·생성·자료 시각을 적는다',async()=>{
  const host=fakeDoc().createElement('div');host.ownerDocument=fakeDoc();
  const calls=[];AI.mount(host,{usable:()=>true,post:async x=>{calls.push(x);return {success:true,status:'ok',ai:true,count:1,max:12,brief}}});await tick();
  assert.deepEqual(calls,[{}]);
  const texts=all(host).map(n=>n.textContent);
  assert.ok(texts.includes(brief.text),'본문은 textContent 그대로');
  assert.ok(texts.some(t=>t.startsWith('AI 요약(Gemini · gemini-2.5-flash) · 생성 ')&&t.includes('자료 ')&&t.includes('뉴스 제목 8')));
  assert.ok(texts.some(t=>t.includes('오늘 1/12회')));
});

test('생성 버튼: 요청 중엔 막고, 이유를 한국어로 알린다',async()=>{
  const host=fakeDoc().createElement('div');host.ownerDocument=fakeDoc();let release;
  const post=async x=>x.generate?new Promise(r=>{release=r}):{status:'ok',ai:true,brief:null};
  AI.mount(host,{usable:()=>true,post});await tick();
  const gen=all(host).find(n=>n.tagName==='button');
  gen.listeners.click();assert.equal(gen.disabled,true);assert.equal(gen.textContent,'만드는 중…');
  gen.listeners.click();
  release({status:'skipped',reason:'TOO_SOON',retryAt:Date.parse('2026-12-21T10:08:00+09:00'),brief});await tick();
  assert.equal(gen.disabled,false);assert.equal(gen.textContent,'생성');
  assert.ok(all(host).some(n=>n.textContent.startsWith('너무 빨리 다시 눌렀습니다.')&&n.textContent.includes('이후 가능합니다')));
});

test('키가 없으면 버튼을 끄고 안내, 연결 전에는 부르지 않는다',async()=>{
  const host=fakeDoc().createElement('div');host.ownerDocument=fakeDoc();
  AI.mount(host,{usable:()=>true,post:async()=>({status:'ok',ai:false,brief:null})});await tick();
  assert.equal(all(host).find(n=>n.tagName==='button').disabled,true);
  assert.equal(AI.message({status:'off',reason:'KEY_MISSING'}),'Gemini 키가 아직 설정되지 않았습니다.');
  const h2=fakeDoc().createElement('div');h2.ownerDocument=fakeDoc();let called=false;
  AI.mount(h2,{usable:()=>false,post:async()=>{called=true}});await tick();assert.equal(called,false);
  assert.equal(AI.cleanBrief({text:'  '}),null);assert.equal(AI.cleanBrief({text:'x'.repeat(7000)}).text.length,6000);
});
