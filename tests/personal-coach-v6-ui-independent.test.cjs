'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const load=p=>fs.readFileSync(path.join(root,p),'utf8');
const NOW=Date.parse('2026-11-27T17:00:00Z');
const plan=(more={})=>({listingId:'KR:KRX:000001',currency:'KRW',scope:'new',horizon:'DAY',strategy:'PULLBACK',marketRegime:'RISK_ON',
 action:'entry-review',observedAt:NOW-2000,validUntil:NOW+16000,entryLowMinor:24000,entryHighMinor:25000,stopMinor:23500,targetMinor:28000,
 condition:'합성 조건',invalidation:'합성 무효화',reason:'합성 근거',preferenceMatch:true,historyN:4,historyReturn:.02,
 quantity:10,plannedCostMinor:251000,modeledLossMinor:16000,...more});
const envelope=(plans,extra={})=>({schemaVersion:1,status:'ready',source:'synthetic',asOf:NOW-1000,expiresAt:NOW+15000,
 report:{periods:[],habits:[],holdings:[],comparisons:[],warnings:[],plans,...extra}});
class El{
 constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.dataset={};this.handlers={};this.value='';this._text='';}
 get textContent(){return [this._text,...this.children.map(c=>c.textContent)].join(' ')}
 set textContent(t){this._text=String(t);this.replaceChildren()}
 setAttribute(k,v){this.attrs[k]=String(v)}
 append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n)}}
 replaceChildren(...nodes){for(const c of this.children)c.parent=null;this.children=[];this.append(...nodes)}
 remove(){if(this.parent){const p=this.parent;this.parent=null;p.children=p.children.filter(c=>c!==this)}}
 all(pred){return this.children.flatMap(n=>[...(pred(n)?[n]:[]),...n.all(pred)])}
 addEventListener(n,f){(this.handlers[n]??=[]).push(f)}
 fire(n){for(const f of this.handlers[n]??[])f()}
 focus(opts){this.focusOpts=opts}
 set innerHTML(_){throw Error('text-only boundary');}
}
function harness(initial){
 const host=new El('main'),timers=new Map(),handlers=new Map();
 let sourceId='fixture-session',now=NOW,count=0,current=null,allowed=true;
 const doc={createElement:t=>new El(t),getElementById:id=>host.all(n=>n.id===id)[0]};
 const location={hash:'#/coach',pathname:'/index.html',search:''},target={addEventListener:(n,cb)=>handlers.set(n,cb),removeEventListener:n=>handlers.delete(n)};
 const w=vm.createContext({document:doc,structuredClone,Date:class extends Date{static now(){return now}},
  setTimeout:(f,t)=>{timers.set(++count,{f,t:now+t});return count},clearTimeout:id=>timers.delete(id),
  fetch(){throw Error('offline')},get localStorage(){throw Error('not allowed')},get sessionStorage(){throw Error('not allowed')}});
 for(const file of ['js/app-router.js','js/page-adapter.js','js/invest-coach-session-v1.js','js/page-invest-coach-v1.js'])vm.runInContext(load(file),w);
 const source=w.MYInvestCoachSessionV1.create({currentSession:()=>sourceId,now:()=>now});
 // Only this test injects a source. No production endpoint is installed.
 w.MYInvestCoachSourceV1=source;
 assert.equal(source.accept(source.begin(),initial),true);
 const router=w.AppRouter.create({location,history:{replaceState(){}},target,onChange(route){
  assert.equal(route.page,'coach');current=w.DashboardPages.create(route.page);
  current.mount(host,{authenticated:()=>allowed});current.refresh();
 }});
 router.start();
 return {host,source,w,timers,router,find:key=>host.all(n=>n.name===key)[0],read:()=>host.textContent,
  get current(){return current},receive(v){assert.equal(source.accept(source.begin(),v),true)},
  rotate(){sourceId='fixture-other-session';current.refresh()},logout(){allowed=false;current.unmount();router.stop()},
  advance(dt){now+=dt;for(const [k,x] of [...timers])if(x.t<=now){timers.delete(k);x.f()}}};
}
test('actual application route, registration and packaged entry points agree',()=>{
 const h=harness(envelope([plan()]));
 assert.equal(h.router.read().page,'coach');
 assert.match(load('js/page-strategy.js'),/coachLink\.href='#\/coach'/);
 assert.match(load('index.html'),/css\/invest-coach-v1\.css\?v=/);
 assert.match(load('index.html'),/invest-coach-session-v1\.js\?v=.*\n<script defer src="js\/page-invest-coach-v1\.js\?v=/);
 assert.match(h.read(),/신규 투자 조건부 매매계획.*KR:KRX:000001/);
 assert.match(h.read(),/조건부 최대 추가 수량\s+10/);
});
test('insufficient, fractional, or unsafe payoff bounds suppress only the size figures',()=>{
 for(const more of [{plannedCostMinor:249999},{modeledLossMinor:15000},{modeledLossMinor:252000},
   {modeledLossMinor:16000.1},{plannedCostMinor:251001},{plannedCostMinor:Number.MAX_SAFE_INTEGER+1},{quantity:0},{quantity:null}]){
  const h=harness(envelope([plan(more)]));
  assert.equal(h.current.getStatus().status,'ready');
  assert.match(h.read(),/수량 및 손실 계산의 일관성을 확인하지 못했습니다/);
  assert.match(h.read(),/조건부 최대 추가 수량\s+미확인/);
  assert.match(h.read(),/합성 조건/);
 }
});
test('multiple positive sizes cannot appear after letting a currency or scope hide the competing plan',()=>{
 const h=harness(envelope([plan(),plan({listingId:'US:XNAS:MOCKQ',currency:'USD',scope:'holding',action:'add-review'})]));
 assert.equal(h.current.getStatus().status,'ready');
 assert.doesNotMatch(h.read(),/조건부 최대 추가 수량\s+10/);
 assert.match(h.read(),/공동 위험 한도를 확인하지 못해/);
 const c=h.find('currency');c.value='USD';c.fire('change');
 assert.doesNotMatch(h.read(),/KR:KRX:000001|조건부 최대 추가 수량\s+10/);
 assert.match(h.read(),/US:XNAS:MOCKQ/);
});
test('USD cents retain exact large safe minor units and negative sub-dollar sign; FIFO remains independent',()=>{
 const qty=[{currency:'USD',sellFills:1,wins:1,losses:0,flat:0,netMinor:Number.MAX_SAFE_INTEGER,matchedCostMinor:201}];
 const h=harness(envelope([],{fillSummary:qty}));
 assert.match(h.read(),/90,071,992,547,409\.91/);
 const v=envelope([],{fillSummary:[{...qty[0],wins:0,losses:1,netMinor:-1}]});
 h.receive(v);assert.match(h.read(),/-USD\s+0\.01/);
});
test('non-sized holding plan stays separate and expired or switched sessions clear plans',()=>{
 const h=harness(envelope([plan(),plan({listingId:'US:XNAS:MOCKQ',currency:'USD',scope:'holding',action:'hold-review',quantity:null,plannedCostMinor:null,modeledLossMinor:null})]));
 assert.match(h.read(),/보유종목 조건부 대응계획.*US:XNAS:MOCKQ.*보유 검토/);
 h.advance(15000);assert.equal(h.current.getStatus().status,'stale');assert.doesNotMatch(h.read(),/US:XNAS:MOCKQ|합성 조건/);
 const other=harness(envelope([plan()]));
 other.rotate();assert.equal(other.current.getStatus().status,'unavailable');assert.doesNotMatch(other.read(),/KR:KRX:000001/);
 other.logout();assert.equal(other.host.children.length,0);assert.equal(other.timers.size,0);
});
test('Fold-width stylesheet aligns visual and DOM control order, preserves targets and avoids fixed widths',()=>{
 const h=harness(envelope([plan()]));
 assert.deepEqual(h.host.all(n=>n.tag==='select').map(n=>n.name),['kind','period','currency']);
 const css=load('css/invest-coach-v1.css');
 assert.match(css,/@media\(max-width:550px\).*repeat\(2,minmax\(0,1fr\)\).*label:last-child\{grid-column:1\/-1\}/);
 assert.match(css,/@media\(max-width:330px\).*minmax\(0,1fr\)/);
 assert.match(css,/min-height:44px/);
 assert.match(css,/overflow-wrap:anywhere/);
 assert.doesNotMatch(css,/grid-row:/);
});
test('paging retains focus without moving the viewport',()=>{
 const stats=Array.from({length:25},(_,i)=>({dimension:'industry',key:'합성'+i,currency:'KRW',n:1,wins:1,winRate:1,weightedReturn:.1,payoff:null,netMinor:100}));
 const h=harness(envelope([],{periods:[{kind:'range',label:'합성',from:'2026-11-26',to:'2026-11-27',stats}]}));
 const next=h.host.all(n=>n.tag==='button'&&n._text==='다음')[0];next.fire('click');
 assert.match(h.read(),/합성24/);
 const focus=h.host.all(n=>n.id==='coach-filter-status')[0].focusOpts;
 assert.equal(focus?.preventScroll,true);
});
test('review priority labels and caution survive actual route, scope and session filters',()=>{
 const h=harness(envelope([plan({reviewPriority:'positive-history',quantity:null,plannedCostMinor:null,modeledLossMinor:null}),plan({listingId:'US:XNAS:MOCKQ',currency:'USD',reviewPriority:'nonpositive-history',historyReturn:-.02,quantity:null,plannedCostMinor:null,modeledLossMinor:null})]));
 assert.match(h.read(),/과거 양의 순손익 · 우선 검토/);assert.match(h.read(),/과거 순손익 0 이하 · 주의/);
 const c=h.find('currency');c.value='USD';c.fire('change');assert.doesNotMatch(h.read(),/과거 양의 순손익 · 우선 검토/);assert.match(h.read(),/과거 순손익 0 이하 · 주의/);
 h.rotate();assert.doesNotMatch(h.read(),/과거 순손익 0 이하 · 주의/);
});
