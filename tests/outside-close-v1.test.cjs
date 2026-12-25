'use strict';
// 선택 목록을 바깥을 누르면 닫기: 떠 있는 목록은 누르는 순간, 화면 안 목록은 누름이 끝난 뒤. 가짜 문서로만 시험한다.
const test=require('node:test'),assert=require('node:assert/strict'),{webcrypto,createHash}=require('node:crypto');
const O=require('../js/outside-close-v1.js');
class N{constructor(t,doc){this.tag=t;this.ownerDocument=doc;this.children=[];this.attrs={};this.on={};this.textContent='';this.hidden=false;this.parent=null;this.style={}}
 append(...x){for(const c of x){if(c&&typeof c==='object')c.parent=this;this.children.push(c)}}
 replaceChildren(...x){for(const c of this.children)if(c&&typeof c==='object')c.parent=null;this.children=[];this.append(...x)}
 setAttribute(k,v){this.attrs[k]=String(v)}addEventListener(k,f){(this.on[k]??=[]).push(f)}removeEventListener(){}
 contains(n){for(let x=n;x;x=x.parent)if(x===this)return true;return false}click(){for(const f of this.on.click||[])f({target:this})}}
function world(){
 const on=new Map(),timers=new Map();let id=0;
 const doc={addEventListener(k,f){(on.get(k)||on.set(k,new Set()).get(k)).add(f)},removeEventListener(k,f){on.get(k)?.delete(f)}};doc.createElement=t=>new N(t,doc);
 const fire=(k,target,x={})=>{for(const f of [...(on.get(k)||[])])f({target,clientX:0,clientY:0,isPrimary:true,...x})};
 const run=()=>{const w=[...timers.values()];timers.clear();w.forEach(t=>t.f())};
 const tap=(target,x)=>{fire('pointerdown',target,x);fire('pointerup',target,x);fire('click',target,x);target.click?.();run()};
 return {doc,fire,run,tap,timers,count:()=>[...on.values()].reduce((n,s)=>n+s.size,0),o:O.create(doc,{setTimer:(f,ms)=>{timers.set(++id,{f,ms});return id},clearTimer:i=>timers.delete(i)})};
}
const list=(w,extra={})=>{const box=w.doc.createElement('span'),item=w.doc.createElement('button');box.append(item);const s={open:true,closed:0,box,item};s.off=w.o.watch({inside:box,isOpen:()=>s.open,close:()=>{s.open=false;s.closed++},...extra});return s};
test('떠 있는 목록: 바깥은 누르는 순간 닫고, 안쪽은 그대로, 닫혀 있으면 아무 일 없음',()=>{
 const w=world(),a=list(w),out=w.doc.createElement('div');
 w.fire('pointerdown',a.item);assert.equal(a.open,true,'목록 안');
 w.fire('pointerdown',out);assert.equal(a.open,false);w.fire('pointerdown',out);assert.equal(a.closed,1);
 a.open=true;w.fire('pointerdown',out,{isPrimary:false});assert.equal(a.open,true,'두 번째 손가락은 무시');
});
test('목록이 둘이면 누른 목록만 남기고 닫는다',()=>{const w=world(),a=list(w),b=list(w);w.fire('pointerdown',b.item);assert.equal(a.open,false);assert.equal(b.open,true)});
test('화면 안 목록: 눌린 단추의 처리가 끝난 뒤 닫고, 화면을 밀 때는 닫지 않는다',()=>{
 const w=world(),a=list(w,{inline:true}),out=w.doc.createElement('button');let during=null;out.addEventListener('click',()=>{during=a.open});
 w.tap(out);assert.equal(during,true,'누른 단추가 처리될 때 화면이 움직이지 않음');assert.equal(a.open,false);
 a.open=true;w.fire('pointerdown',out);w.fire('pointerup',out,{clientY:60});w.run();assert.equal(a.open,true,'밀기');
 w.fire('pointerdown',out);w.fire('pointercancel',out);w.run();assert.equal(a.open,true,'브라우저가 밀기로 처리');
 w.fire('pointerdown',out);w.fire('pointerup',out);assert.equal(a.open,true);w.run();assert.equal(a.open,false,'click이 오지 않는 폰 빈 곳도 닫힘');
});
test('누르는 사이 새로 연 목록은 닫지 않는다',()=>{
 const w=world(),a=list(w,{inline:true});a.open=false;const out=w.doc.createElement('button');out.addEventListener('click',()=>{a.open=true});
 w.tap(out);assert.equal(a.open,true);
});
test('등록이 없으면 문서 감시도 없고, 한 목록의 오류가 다른 목록을 막지 않는다',()=>{
 const w=world();assert.equal(w.count(),0);const bad=w.o.watch({inside:()=>{throw Error('x')},isOpen:()=>true,close(){}}),a=list(w);assert.equal(w.count(),4);
 w.fire('pointerdown',w.doc.createElement('i'));assert.equal(a.open,false);bad();a.off();assert.equal(w.count(),0);assert.throws(()=>w.o.watch({}));
});
// ── 실제 화면 모듈과 함께 ──
const hash=t=>createHash('sha256').update(t).digest('hex');
function news(w){
 globalThis.MYInvestOutsideCloseV1={watch:w.o.watch};
 const rec=(id,date,at)=>({id,date,kind:'intraday',generatedAt:at,status:'VERIFIED',savedAt:at,utf8Bytes:Buffer.byteLength('글 '+id),sha256:hash('글 '+id),partCount:1});
 const A='a6f1b502-4690-462b-9af2-f1ad9064df89',B='b6f1b502-4690-462b-9af2-f1ad9064df89',records=[rec(B,'2026-12-11','2026-12-11T07:30:00Z'),rec(A,'2026-12-11','2026-12-11T06:46:00Z')];
 const host=w.doc.createElement('host'),{mount}=require('../js/briefing-browser-v2.js');
 const m=mount(host,{scope:()=>'s',crypto:webcrypto,TextEncoder,now:()=>Date.parse('2026-12-11T08:00:00Z'),request:async q=>{const r=records.find(x=>x.id===(q.id||B));return {success:true,schemaVersion:2,private:true,cacheable:false,records,latestId:B,report:{...r,content:'글 '+r.id,format:'verbatim-text',origin:'scheduled-task-archive-unverified'}}}},{renderOriginal:(d,t)=>{const n=d.createElement('p');n.textContent=t;return n}});
 delete globalThis.MYInvestOutsideCloseV1;
 const panel=host.children[0],[dw,tw]=panel.children[1].children[1].children[0].children;
 return {m,panel,dateBtn:dw.children[0],datePop:dw.children[1],timeBtn:tw.children[0],timePop:tw.children[1],body:panel.children.at(-1)};
}
test('AI 뉴스 날짜·시간 목록: 본문을 누르면 닫히고 고르기는 그대로 된다',async()=>{
 const w=world(),x=news(w);assert.equal((await x.m.refresh()).ok,true);
 w.tap(x.dateBtn);assert.equal(x.datePop.hidden,false,'여는 단추');w.tap(x.body);assert.equal(x.datePop.hidden,true);assert.equal(x.dateBtn.attrs['aria-expanded'],'false');
 w.tap(x.dateBtn);w.tap(x.dateBtn);assert.equal(x.datePop.hidden,true,'단추를 다시 누르면 닫힘');
 w.tap(x.dateBtn);w.tap(x.datePop.children[0]);assert.equal(x.datePop.hidden,true);assert.equal(x.timePop.hidden,false,'날짜를 고르면 이어지는 시간 목록은 열린 채');
 w.tap(x.timePop.children[0]);await new Promise(r=>setTimeout(r,30));assert.equal(x.timePop.hidden,true);assert.match(x.body.children[0].textContent,/a6f1b502/);
 w.tap(x.timeBtn);w.tap(w.doc.createElement('nav'));assert.equal(x.timePop.hidden,true);
 x.m.destroy();assert.equal(w.count(),0,'화면을 떠나면 감시도 풀림');
});
test('index.html은 공용 처리를 메뉴 단추 코드보다 먼저 싣는다',()=>{
 const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
 const at=s=>{const i=html.indexOf('src="js/'+s);assert.ok(i>0,s);return i};
 assert.ok(at('outside-close-v1.js')<at('dashboard-presentation.js'));assert.ok(at('move-reasons-v1.js')>at('stock-peek-v1.js'));
});
