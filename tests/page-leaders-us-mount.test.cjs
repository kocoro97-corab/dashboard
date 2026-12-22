'use strict';
// 시장주도 TOP20 화면: 미국 시장일 때 중계 usTop 목록으로 카드를 그리고, 한국용 목록 기준·기간 후보를 숨기며 선정 방식을 미국 설명으로 바꾼다.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function fakeDom(){
 const mk=tag=>{const e={tagName:String(tag).toUpperCase(),children:[],textContent:'',className:'',hidden:false,dataset:{},attrs:{},listeners:{},style:{},value:'',
  append(...c){for(const x of c)this.children.push(typeof x==='string'?{textContent:x,children:[]}:x)},prepend(...c){this.children.unshift(...c)},replaceChildren(...c){this.children=[];this.append(...c)},remove(){},
  setAttribute(k,v){this.attrs[k]=String(v)},getAttribute(k){return this.attrs[k]??null},addEventListener(k,f){this.listeners[k]=f},querySelectorAll(){return []},querySelector(){return null}};return e};
 return {createElement:mk,createElementNS:(ns,t)=>mk(t),getElementById:()=>null,head:mk('head'),body:mk('body')};
}
const walk=(e,out=[])=>{if(!e)return out;out.push(e);for(const c of e.children||[])walk(c,out);return out};
const text=e=>walk(e).map(x=>x.textContent||'').join(' ');
function load(prefs,post){
 const doc=fakeDom(),store=new Map([['myinvest_leaders_top20_v1',JSON.stringify(prefs)]]);let factory=null;
 const node=(tag,t,c)=>{const e=doc.createElement(tag);if(t!=null)e.textContent=String(t);if(c)e.className=c;return e};
 const button=(t,f)=>{const b=node('button',t);b.addEventListener('click',f);return b};
 const ctx={document:doc,localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},location:{hash:'#/leaders'},addEventListener(){},removeEventListener(){},
  DashboardPages:{node,button,register:(n,f)=>{factory=f}},AppRouter:{routes:['leaders']},console};
 ctx.globalThis=ctx;vm.createContext(ctx);
 const us=fs.readFileSync(path.join(__dirname,'../js/us-top-v1.js'),'utf8').replace("const shared=create();","const shared=create({post:globalThis.__post});");
 ctx.__post=post;
 vm.runInContext(us,ctx);vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/page-leaders-v1.js'),'utf8'),ctx);
 return {ctx,factory,store};
}
const payload={status:'ok',at:Date.parse('2026-12-22T15:00:00Z'),session:'open',lists:['most_actives','day_gainers'],stale:false,rows:[
 {s:'NVDA',n:'NVIDIA',p:140,c:3.1,v:2e8,av:1e8,t:'EQ',ex:'NasdaqGS'},{s:'SPY',n:'SPDR S&P 500',p:600,c:0.4,v:4e7,av:6e7,t:'ETF',ex:'NYSEArca'},{s:'ABCD',n:'Abcd Inc',p:3,c:40,v:9e7,av:1e7,t:'EQ',ex:'NasdaqCM'}]};
test('미국 선택: 거래대금 순 카드, 이유 배지, 목록 기준·기간 후보 숨김, 미국 선정 방식',async()=>{
 const calls=[];const {ctx,factory}=load({mv:2,market:'US',metric:'turnover',filter:'all',usFilter:'all',layout:'cards',basis:'theme'},async(a,b)=>{calls.push(a);return payload});
 assert.equal(typeof factory,'function');
 ctx.MYInvestTop20PeriodV1={create:()=>({mount:v=>{const h=ctx.document.createElement('section');h.textContent='기간별';v.prepend(h);return h},refresh(){},unmount(){}})};
 const page=factory(),host=ctx.document.createElement('div');
 page.mount(host,{subscribe:()=>()=>{}});
 await new Promise(r=>setTimeout(r,10));
 const view=host.children[0],all=walk(view);
 assert.deepEqual(calls,['usTop']);
 const cards=all.filter(e=>e.className==='ldt-card');assert.equal(cards.length,3);
 assert.match(cards[0].children[0].textContent,/^1\. NVIDIA \(NVDA\)/);
 assert.match(text(cards[0]),/거래량 평소의 2\.0배/);
 assert.match(text(cards[2]),/\+10%↑ 급등/);
 const period=all.find(e=>e.textContent==='기간별');assert.equal(period.hidden,true);
 const basis=all.find(e=>e.tagName==='LABEL'&&e.textContent==='목록 기준');assert.equal(basis.hidden,true);
 const filter=all.find(e=>e.tagName==='SELECT'&&e.dataset.pref==='filter');assert.ok(walk(filter).some(o=>o.value==='etf'));
 const method=all.find(e=>e.className==='ldt-method');assert.match(text(method),/Yahoo Finance/);
 assert.match(text(view),/미국 전체 순위 아님/);
 assert.equal(page.getStatus().market,'US');
 page.unmount();
});
test('미국 목록 실패: 사유 안내만, 카드 없음',async()=>{
 const {ctx,factory}=load({mv:2,market:'US',metric:'rate',filter:'all',usFilter:'etf',layout:'table',basis:'theme'},async()=>({status:'failed',reason:'FORMAT'}));
 const page=factory(),host=ctx.document.createElement('div');page.mount(host,{subscribe:()=>()=>{}});
 await new Promise(r=>setTimeout(r,10));
 assert.match(text(host),/미국 목록을 받지 못했어요 · 원천 형식이 바뀜/);
 assert.equal(walk(host).filter(e=>e.className==='ldt-card'||e.className==='ldt-row').length,0);
 page.unmount();
});
test('한국 선택: 미국 목록을 부르지 않고 기간 후보·목록 기준을 보이며 한국 선정 방식을 보여 준다',async()=>{
 const calls=[];const {ctx,factory}=load({mv:2,market:'KR',metric:'turnover',filter:'leader',usFilter:'etf',layout:'cards',basis:'theme'},async a=>{calls.push(a);return payload});
 ctx.MYInvestTop20PeriodV1={create:()=>({mount:v=>{const h=ctx.document.createElement('section');h.textContent='기간별';v.prepend(h);return h},refresh(){},unmount(){}})};
 const page=factory(),host=ctx.document.createElement('div');page.mount(host,{subscribe:()=>()=>{},authenticated:()=>true});
 await new Promise(r=>setTimeout(r,10));
 const all=walk(host);
 assert.deepEqual(calls,[]);
 assert.equal(all.find(e=>e.textContent==='기간별').hidden,false);
 assert.equal(all.find(e=>e.tagName==='LABEL'&&e.textContent==='목록 기준').hidden,false);
 const filter=all.find(e=>e.tagName==='SELECT'&&e.dataset.pref==='filter');assert.equal(filter.value,'leader');assert.ok(walk(filter).some(o=>o.value==='new60'));
 assert.match(text(all.find(e=>e.className==='ldt-method')),/오르는 테마 12개.*상위 6개 테마/);
 page.unmount();
});
test('미국: 받은 지 5분 지나면 refresh가 새로 받고, 자동 모드는 1분마다 시장 바뀜을 확인한다',async()=>{
 const calls=[];const {ctx,factory}=load({mv:2,market:'US',metric:'turnover',filter:'all',usFilter:'all',layout:'cards',basis:'theme'},async a=>{calls.push(a);return payload});
 const page=factory(),host=ctx.document.createElement('div');page.mount(host,{subscribe:()=>()=>{}});
 await new Promise(r=>setTimeout(r,10));assert.equal(calls.length,1);
 await page.refresh({},false);assert.equal(calls.length,1,'5분 안이면 다시 받지 않음');
 const base=Date.now();ctx.__t=base+6*60000;vm.runInContext('Date.now=()=>globalThis.__t',ctx);
 await page.refresh({},false);await new Promise(r=>setTimeout(r,10));assert.equal(calls.length,2,'5분 지나면 새로 받음');
 page.unmount();
 const timers=[];const b=load({mv:2,market:'AUTO',metric:'turnover',filter:'all',usFilter:'all',layout:'cards',basis:'theme'},async()=>payload);
 b.ctx.setInterval=(f,ms)=>{timers.push({f,ms});return timers.length};let cleared=0;b.ctx.clearInterval=()=>{cleared++};
 const p2=b.factory(),h2=b.ctx.document.createElement('div');p2.mount(h2,{subscribe:()=>()=>{}});
 assert.ok(timers.some(t=>t.ms===60000),'1분 시장 확인 타이머');
 p2.unmount();assert.ok(cleared>=1,'화면을 떠나면 타이머 정리');
});
