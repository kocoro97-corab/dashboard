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
 let sourceId='fixture-session',now=NOW,count=0,current=null,allowed=true,authError=false;
 const pageEvents=new Map(),docEvents=new Map();
 const doc={hidden:false,createElement:t=>new El(t),getElementById:id=>host.all(n=>n.id===id)[0],addEventListener:(n,f)=>docEvents.set(n,f),removeEventListener:n=>docEvents.delete(n)};
 const location={hash:'#/coach',pathname:'/index.html',search:''},target={addEventListener:(n,cb)=>handlers.set(n,cb),removeEventListener:n=>handlers.delete(n)};
 const w=vm.createContext({document:doc,structuredClone,addEventListener:(n,f)=>pageEvents.set(n,f),removeEventListener:n=>pageEvents.delete(n),Date:class extends Date{static now(){return now}},
  setTimeout:(f,t)=>{timers.set(++count,{f,t:now+t});return count},clearTimeout:id=>timers.delete(id),
  fetch(){throw Error('offline')},get localStorage(){throw Error('not allowed')},get sessionStorage(){throw Error('not allowed')}});
 for(const file of ['js/app-router.js','js/page-adapter.js','js/invest-coach-session-v1.js','js/page-invest-coach-v1.js'])vm.runInContext(load(file),w);
 const source=w.MYInvestCoachSessionV1.create({currentSession:()=>sourceId,now:()=>now});
 // Only this test injects a source. No production endpoint is installed.
 w.MYInvestCoachSourceV1=source;
 assert.equal(source.accept(source.begin(),initial),true);
 const router=w.AppRouter.create({location,history:{replaceState(){}},target,onChange(route){
  assert.equal(route.page,'coach');current=w.DashboardPages.create(route.page);
  current.mount(host,{authenticated:()=>{if(authError)throw Error('FIXTURE AUTH CHECK');return allowed}});current.refresh();
 }});
 router.start();
 return {host,source,w,timers,router,find:key=>host.all(n=>n.name===key)[0],read:()=>host.textContent,
  get current(){return current},pageEvents,docEvents,changeSession(){sourceId='other-fixture-session'},checkAuthError(){authError=true},show(hidden){doc.hidden=hidden;docEvents.get('visibilitychange')?.();},receive(v){assert.equal(source.accept(source.begin(),v),true)},
  rotate(){sourceId='fixture-other-session';current.refresh()},logout(){allowed=false;current.unmount();router.stop()},
  advance(dt){now+=dt;for(const [k,x] of [...timers])if(x.t<=now){timers.delete(k);x.f()}}};
}

test('real coach route and strategy entry remain bound to the local read-only session adapter',()=>{
 const h=harness(envelope([plan()]));
 assert.equal(h.router.read().page,'coach');
 assert.match(load('js/page-strategy.js'),/coachLink\.href='#\/coach'/);
 assert.match(load('index.html'),/css\/invest-coach-v1\.css\?v=/);
 assert.match(h.read(),/신규 투자 조건부 매매계획.*KR:KRX:000001/);
 assert.match(h.read(),/조건부 최대 추가 수량\s+10/);
});
test('hide removes sensitive plans before BFCache, wake verifies live session without old content',()=>{
 const h=harness(envelope([plan()]));
 assert.equal(h.timers.size,1);
 h.pageEvents.get('pagehide')?.();
 assert.equal(h.current.getStatus().status,'suspended');assert.equal(h.timers.size,0);
 assert.doesNotMatch(h.read(),/KR:KRX:000001/);
 h.changeSession();
 h.pageEvents.get('pageshow')?.({persisted:true});
 assert.equal(h.current.getStatus().status,'unavailable');assert.doesNotMatch(h.read(),/KR:KRX:000001/);
 h.logout();assert.equal(h.host.children.length,0);assert.equal(h.timers.size,0);
 assert.equal(h.pageEvents.size,0);assert.equal(h.docEvents.size,0);
});
test('mobile visibility discards the DOM, resumes valid output, and does not read while hidden',()=>{
 const h=harness(envelope([plan()]));
 h.show(true);assert.equal(h.current.getStatus().status,'suspended');assert.doesNotMatch(h.read(),/KR:KRX:000001/);
 h.receive(envelope([plan({listingId:'KR:KRX:000002'})]));
 assert.doesNotMatch(h.read(),/KR:KRX:000002/);
 h.show(false);assert.equal(h.current.getStatus().status,'ready');
 assert.match(h.read(),/KR:KRX:000002/);assert.doesNotMatch(h.read(),/KR:KRX:000001/);
});
test('session storage event revokes active display but unrelated local settings are ignored',()=>{
 const h=harness(envelope([plan()]));h.changeSession();
 h.pageEvents.get('storage')?.({key:'unrelated-fixture'});
 assert.match(h.read(),/KR:KRX:000001/);
 h.pageEvents.get('storage')?.({key:'invest_session_token'});
 assert.equal(h.current.getStatus().status,'unavailable');assert.doesNotMatch(h.read(),/KR:KRX:000001/);
});
test('authentication caller error blanks the current coach result rather than retaining it',()=>{
 const h=harness(envelope([plan()]));h.checkAuthError();h.current.refresh();
 assert.equal(h.current.getStatus().status,'auth');assert.doesNotMatch(h.read(),/KR:KRX:000001|FIXTURE AUTH CHECK/);
});
test('missing shared risk basis hides a lone positive limit across multiple entry/add reviews',()=>{
 const second=plan({listingId:'US:XNAS:MOCKQ',currency:'USD',scope:'holding',action:'add-review',quantity:null,plannedCostMinor:null,modeledLossMinor:null});
 const h=harness(envelope([plan(),second]));
 assert.doesNotMatch(h.read(),/조건부 최대 추가 수량\s+10/);
 assert.match(h.read(),/공동 위험 한도를 확인하지 못해/);
 const c=h.find('currency');c.value='KRW';c.fire('change');assert.doesNotMatch(h.read(),/조건부 최대 추가 수량\s+10/);
});
test('distinct, valid shared allocations and independent currency cents remain visible',()=>{
 const second=plan({listingId:'US:XNAS:MOCKQ',currency:'USD',scope:'holding',action:'add-review',quantity:2,plannedCostMinor:50200,modeledLossMinor:3200});
 const h=harness(envelope([plan(),second],{allocationBasis:'shared-conditional'}));
 assert.match(h.read(),/조건부 최대 추가 수량\s+10/);assert.match(h.read(),/조건부 최대 추가 수량\s+2/);
 assert.match(h.read(),/USD\s+502\.00/);assert.doesNotMatch(h.read(),/공동 위험 한도를 확인하지 못해/);
});
test('Fold CSS does not visually reorder selectors; restricted reads keep page-local route',()=>{
 const h=harness(envelope([plan()]));
 assert.deepEqual(h.host.all(n=>n.tag==='select').map(n=>n.name),['kind','period','currency']);
 const css=load('css/invest-coach-v1.css');
 assert.match(css,/@media\(max-width:330px\).*minmax\(0,1fr\)/);
 assert.match(css,/min-height:44px/);assert.doesNotMatch(css,/grid-row:/);
 const shell=load('js/app-shell.js');assert.match(shell,/route.page==='coach'\?null:root\.MYInvestMarketSavedPanel/);
 assert.match(shell,/!privateReport\(route.page\)\)idlePrefetch\?\.armAccount/);
});
