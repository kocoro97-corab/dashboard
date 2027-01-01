'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const load=s=>fs.readFileSync(path.join(__dirname,'..','js',s),'utf8');
const policy=load('home-market-policy.js'),home=load('page-home.js'),adapter=load('page-adapter.js');
class Node{
 constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.parent=null;this.attrs={};this.dataset={};this.listeners={};this.className='';this.textContent='';this.classList={add:(x)=>{this.className=[this.className,x].filter(Boolean).join(' ')}};}
 append(...items){for(const el of items){if(el instanceof Node)el.parent=this;this.children.push(el)}}
 replaceChildren(...items){this.children=[];this.append(...items)}
 removeChild(el){this.children.splice(this.children.indexOf(el),1);el.parent=null}
 insertBefore(el,next){if(el.parent)el.parent.removeChild(el);this.children.splice(next===null?this.children.length:this.children.indexOf(next),0,el);el.parent=this}
 getAttribute(k){return this.attrs[k]??null}
 setAttribute(k,v){this.attrs[k]=String(v)}
 addEventListener(k,fn){this.listeners[k]=fn}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this)}
 click(){this.listeners.click?.()}
 querySelector(query){return descendants(this).find(x=>query.startsWith('.')&&x.className.split(' ').includes(query.slice(1)))||null}
 querySelectorAll(query){if(query==='.homev4-switch button')return descendants(this).filter(x=>x.tagName==='BUTTON'&&x.parent?.className.includes('homev4-switch'));return []}
}
function descendants(n){return [n,...n.children.flatMap(x=>x instanceof Node?descendants(x):[])]}
const text=n=>descendants(n).map(x=>x.textContent||'').join(' | ');
function setup(savedState={},quoteOverrides={},globals={}){
 const store=new Map(Object.entries(savedState));
 const localStorage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v))};
 const root={location:{hash:''},...globals},pages={};
 new Function('window',policy)(root);
 const Q={'^KS11':{p:102,prev:100},'^KQ11':{p:103,prev:100},'^GSPC':{p:104,prev:100},'^IXIC':{p:105,prev:100},'^DJI':{p:106,prev:100},'^SOX':{p:107,prev:100},'KRW=X':{p:1336,prev:1338},'^VIX':{p:28.52,prev:27},'k3':{p:1100,prev:1080,contractVerified:true}},SRC={},QT={};
 Object.assign(Q,quoteOverrides);
 for(const k of Object.keys(Q)){SRC[k]='N';QT[k]=Date.now()}
 const node=(tag,t,cls)=>{const n=new Node(tag);if(t!=null)n.textContent=t;if(cls)n.className=cls;return n};
 new Function('globalThis',adapter)(root);
 const DashboardPages={
  ...root.DashboardPages,node,
  register:(id,fn)=>{pages[id]=fn},
  legacy:({build,update,refresh})=>{
   let view=null,ctx=null;
   return{
    mount(container,c){ctx=c;view=node('section');build(view);container.append(view);update(view,ctx)},
    async refresh(c,force){await refresh(c,force);update(view,c)},
    unmount(){view.remove()},
    getStatus:()=>({status:'mounted'})
   };
  }
 };
 const scheduled=[];let clock=0;
 new Function('window','DashboardPages','Q','SRC','QT','setTimeout','clearTimeout','localStorage',home)(root,DashboardPages,Q,SRC,QT,(fn,delay)=>{scheduled.push({fn,delay});return ++clock},()=>{},localStorage);
 const ctx={market:async(force,ids,options)=>{ctx.calls.push({force,ids,options})},calls:[],snapshot:()=>({knownSubtotal:17727973,complete:false})};
 const container=node('main'),instance=pages.home();instance.mount(container,ctx);
 return{container,instance,ctx,root,store,storage:localStorage,policy:root.HomeMarketPolicy,findButton:t=>descendants(container).find(x=>x.tagName==='BUTTON'&&x.textContent===t),find:cls=>descendants(container).find(x=>x.className.split(' ').includes(cls))};
}
test('home renders market-specific priorities, actual changes, partial asset label and regime',()=>{
 const x=setup(),mode=x.instance.getStatus().market;
 const cards=x.find('homev4-main').children;
 assert.equal(cards.length,mode==='KR'?7:6);
 assert.equal(cards[0].children[0].textContent,mode==='KR'?'KOSPI':'S&P 500');
 assert.match(text(x.container),/조회 자산/);
 assert.match(text(x.container),/부분 조회/);
 assert.match(text(x.container),/시장국면/);
 assert.match(text(x.container),/주요 지수 동반 상승/);
});
test('home controls switch markets without changing account settings',async()=>{
 // 밤 9시~아침 7시(KST)에는 자동 선택이 이미 미국이라 '미국'을 눌러도 새 요청이 없다: 한국을 먼저 고른다.
 const x=setup();x.findButton('한국').click();x.findButton('미국').click();
 assert.equal(x.instance.getStatus().market,'US');
 assert.equal(x.find('homev4-main').children[0].children[0].textContent,'S&P 500');
 await Promise.resolve();await Promise.resolve();
 assert.ok(x.ctx.calls.some(v=>v.force===false&&v.ids.includes('^GSPC')&&v.options?.homeOnly===true));
 const count=x.ctx.calls.length;
 await x.instance.refresh(x.ctx,true);
 assert.equal(x.ctx.calls.length,count+1);
 assert.ok(x.ctx.calls.at(-1).force===true&&x.ctx.calls.at(-1).ids.includes('^GSPC')&&x.ctx.calls.at(-1).options.homeOnly===true,'explicit refresh still bypasses in-memory reuse');
 x.findButton('한국').click();assert.equal(x.instance.getStatus().market,'KR');
 assert.equal(x.find('homev4-main').children[0].children[0].textContent,'KOSPI');
 x.findButton('자동').click();
 assert.equal(x.instance.getStatus().market,x.policy.regionAt(new Date()));
 x.instance.unmount();
});
test('home primary KOSDAQ150 card remains visible and explicitly missing without fabricated quote',()=>{
 const x=setup();x.findButton('한국').click();
 const main=x.find('homev4-main');
 const cards=main.children.filter(n=>n.children[0]?.textContent==='KOSDAQ 150 선물');
 assert.equal(cards.length,1);
 assert.equal(cards[0].children[1].textContent,'미수신');
 assert.match(cards[0].children[3].textContent,/NH 코스닥150 선물 계약\/시세 확인 필요/);
 x.instance.unmount();
});

test('home index editor can reorder, remove and add allowlisted quotes without altering US',async()=>{
 const x=setup();x.findButton('한국').click();x.findButton('지수 편집').click();
 const initial=x.find('homev4-editor-rows');assert.equal(initial.children.length,7);
 const old=x.find('homev4-main').children.map(c=>c.children[0].textContent);
 assert.deepEqual(old.slice(0,3),['KOSPI','KOSDAQ','KOSPI 200 선물']);
 const kosdaq=initial.children[1];kosdaq.children.find(b=>b.attrs['aria-label']==='KOSDAQ ▲').click();
 assert.deepEqual(x.find('homev4-editor-rows').children.slice(0,2).map(r=>r.children[0].textContent),['1. KOSDAQ','2. KOSPI']);
 const now=x.find('homev4-editor-rows');now.children.find(r=>r.children[0].textContent.includes('KOSPI 200 선물')).children.find(b=>b.textContent==='제외').click();
 x.find('homev4-editor-add').children.find(b=>b.textContent==='+ VIX').click();
 x.findButton('저장').click();
 const saved=JSON.parse(x.store.get(x.policy.STORAGE_KEY));
 assert.deepEqual(saved.KR.slice(0,3),['^KQ11','^KS11','k4']);
 assert.ok(saved.KR.includes('^VIX')&&!saved.KR.includes('k3'));
 assert.deepEqual(saved.US,x.policy.MAIN.US.map(c=>c[0]));
 assert.equal(x.find('homev4-main').children[0].children[0].textContent,'KOSDAQ');
 await Promise.resolve();await Promise.resolve();
 assert.ok(x.ctx.calls.some(call=>call.ids.includes('^VIX')&&!call.ids.includes('k4')));
 const restored=setup(Object.fromEntries(x.store));restored.findButton('한국').click();
 assert.equal(restored.find('homev4-main').children[0].children[0].textContent,'KOSDAQ');
});
test('home editor cancellation never saves and corrupted symbol IDs are ignored',()=>{
 const x=setup({myinvest_home_priorities_v1:JSON.stringify({KR:['BAD<script>','^VIX','^VIX','k4'],US:['^DJI']})});
 x.findButton('한국').click();
 assert.deepEqual(x.find('homev4-main').children.map(r=>r.children[0].textContent),['VIX','KOSDAQ 150 선물']);
 x.findButton('지수 편집').click();
 x.find('homev4-editor-rows').children[0].children.find(b=>b.textContent==='제외').click();
 x.findButton('취소').click();
 assert.deepEqual(x.find('homev4-main').children.map(r=>r.children[0].textContent),['VIX','KOSDAQ 150 선물']);
 assert.equal(JSON.parse(x.store.get(x.policy.STORAGE_KEY)).KR[0],'BAD<script>');
});

test('home support cards preserve missing and unknown-delta observations across market switches',()=>{
 const supportValue=(x,label)=>x.find('homev4-support').children.find(n=>n.children[0]?.textContent===label).children[1];
 const missing=setup();
 for(const region of ['한국','미국']){missing.findButton(region).click();const value=supportValue(missing,'미국 10년물');assert.equal(value.textContent,'미수신');assert.equal(value.className,'market-flat');}
 missing.instance.unmount();
 const unknown=setup({}, {'^TNX':{p:4.1}});
 for(const region of ['한국','미국']){unknown.findButton(region).click();const value=supportValue(unknown,'미국 10년물');assert.match(value.textContent,/4\.1.*등락률 미확인/);assert.equal(value.className,'market-flat');}
 unknown.instance.unmount();
});

test('same home market and priority-only edits leave the collection queue alone',async()=>{
 const x=setup();x.findButton('한국').click();
 await Promise.resolve();await Promise.resolve();
 const before=x.ctx.calls.length;
 x.findButton('한국').click();
 x.findButton('지수 편집').click();
 x.find('homev4-editor-rows').children[1].children.find(b=>b.attrs['aria-label']==='KOSDAQ ▲').click();
 x.findButton('저장').click();
 assert.equal(x.ctx.calls.length,before);
 assert.equal(x.find('homev4-main').children[0].children[0].textContent,'KOSDAQ');
 assert.match(x.find('homev4-coverage').textContent,/수신 유효 \d+ · 마감\/이전 참고 \d+ · 미수신 \d+/);
 x.instance.unmount();
});

test('home puts today watch above the index cards and keeps the agenda inside it',()=>{
 const x=setup(),view=descendants(x.container).find(n=>n.className.includes('homev4-today ')||n.className.includes('homev4-today tdw'));
 assert.ok(view);assert.match(text(view),/오늘 볼 것/);assert.match(text(view),/오늘·내일 일정/);
 const order=view.parent.children;assert.ok(order.indexOf(view)<order.findIndex(n=>n.className==='homev4-session'));
 assert.equal(descendants(x.container).filter(n=>n.className.includes('homev4-agenda-list')).length,1);
 // 손절선 점검은 '오늘 볼 것'이 아니라 '조회 자산' 카드 안, 자산 요약 밑에 있다(사용자 요청 2026-12-23).
 const assets=descendants(x.container).find(n=>/homev4-assets(?: |$)/.test(n.className));
 assert.deepEqual(assets.children.map(n=>n.className),['homev4-assets-sum','homev4-today-hold tdw','homev4-today-dividend tdw']);assert.match(text(assets.children[0]),/조회 자산/);
 assert.equal(descendants(view).filter(n=>n.className.includes('homev4-today-hold')).length,0);
 x.instance.unmount();
});

test('홈 주도주: 받지 못해도 그리기와 조회가 서로를 끝없이 부르지 않고, 시장을 바꾸면 그 시장 것만 고른다',async()=>{
 const P=require('../js/leader-pick-v1.js'),L=require('../js/leader-radar-v1.js'),calls=[],shown=[],bad=m=>({ok:false,market:m,failed:true,msg:'가상 까닭',received:Date.now()}),held={};
 const shared={peek:m=>held[m]||null,kr:async()=>{calls.push('KR');return held.KR??=bad('KR')},us:async()=>{calls.push('US');return held.US=bad('US')}};
 let lists=0;const value={ok:false,message:'가상 까닭',receivedAt:Date.now()};
 const x=setup({}, {},{MYInvestLeaderPickV1:{...P,shared},MYInvestUsTopV1:{shared:{peek:()=>lists?value:null,load:async()=>{lists++;return value}}},MYInvestLeaderRadarV1:{...L,renderHomeSummary:(h,o)=>{shown.push([!!o.us,o.lead.value?.msg])}}});
 const wait=()=>new Promise(r=>setTimeout(r,20));await wait();
 for(const b of ['한국','미국']){calls.length=0;x.findButton(b).click();await wait();assert.ok(calls.length<=3,b+' '+calls.join());assert.ok(calls.every(c=>c===(b==='한국'?'KR':'US')),b+' '+calls.join())}
 assert.ok(lists<=2);assert.deepEqual(shown.at(-1),[true,'가상 까닭']);
});
test('홈 돈 몰리는 테마: 조회 상태가 바뀌면 까닭도 다시 그린다',async()=>{
 const L=require('../js/leader-radar-v1.js'),shown=[],keep=['THM_STATUS','THM','THM_AT'].map(k=>[k,globalThis[k]]);let answer=false,logged=true;globalThis.THM=[];globalThis.THM_AT=1;globalThis.THM_STATUS=null;
 const hub={need:async id=>id==='themes.day'?answer:true};
 const x=setup({}, {},{MYInvestDataHub:hub,MYInvestLeaderRadarV1:{...L,renderSession(){},renderHomeSummary:(h,o)=>{shown.push(o.themeState)}}});x.ctx.authenticated=()=>logged;
 const go=async()=>{await x.instance.refresh(x.ctx,false);await new Promise(r=>setTimeout(r,5));return shown.at(-1)};
 try{
  assert.equal(shown[0],'loading','아직 아무 답도 없으면 불러오는 중');
  assert.equal(await go(),'failed');const n=shown.length;await go();assert.equal(shown.length,n,'같은 상태면 다시 그리지 않음');
  answer='partial';assert.equal(await go(),'partial');answer='skipped';assert.equal(await go(),null);
  for(const k of ['loading','failed','partial']){globalThis.THM_STATUS={kind:k};assert.equal(await go(),k)}
  globalThis.THM_STATUS={kind:'ready'};assert.equal(await go(),'none');logged=false;assert.equal(await go(),'login');
  globalThis.THM_STATUS={kind:'failed'};await go().catch(()=>{});Node.prototype.style={};globalThis.THM=[{name:'테마가',rate:1,rows:[]}];logged=true;assert.equal(await go(),null,'테마가 있으면 까닭 없음');
 }finally{delete Node.prototype.style;for(const [k,v] of keep)if(v===undefined)delete globalThis[k];else globalThis[k]=v;x.instance.unmount()}
});
