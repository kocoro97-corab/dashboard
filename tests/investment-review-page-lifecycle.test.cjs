'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../js/page-invest-coach-v1.js'),'utf8');
function eventTarget(obj={}){const handlers=new Map();return Object.assign(obj,{addEventListener(n,fn){if(!handlers.has(n))handlers.set(n,new Set());handlers.get(n).add(fn)},removeEventListener(n,fn){handlers.get(n)?.delete(fn)},emit(n,e={}){for(const f of [...(handlers.get(n)||[])])f(e)},count(){return [...handlers.values()].reduce((a,b)=>a+b.size,0)}})}
function fixture(tab){let factory,options,reads=0,invalidations=0,unmounts=0,ready=false,scope='scope-1',authenticated=true,resolve;
 const document=eventTarget({hidden:false,createElement:()=>({})});
 const root=eventTarget({document,DashboardPages:{register(n,f){assert.equal(n,'coach');factory=f}},MYInvestReviewHostV1:{enabled:true,currentScope:()=>scope,readSaved:()=>{reads++;return new Promise(r=>resolve=r)},subscribeInvalidation:()=>()=>{}},MYInvestReviewPanelV1:{mount(node,o){options=o;return {invalidate(){invalidations++;ready=false},refresh(){return o.readSaved({}).then(v=>{ready=v!==null&&o.isCurrent();return ready})},refreshIfNeeded(){return ready||this.refresh()},isReady(){return ready&&o.isCurrent()},unmount(){unmounts++;ready=false}}}}});
 vm.runInContext(src,vm.createContext(root));const page=factory();if(tab)page.setRoute({tab});page.mount({ownerDocument:document,replaceChildren(){}},{authenticated:()=>authenticated});
 return {page,root,document,options,reads:()=>reads,invalidations:()=>invalidations,unmounts:()=>unmounts,finish(v={}){resolve(v)},setScope(s){scope=s},setAuth(a){authenticated=a}};
}
test('review route hides on visibility change and pagehide, resumes without an extra request',async()=>{const f=fixture();const p=f.page.refresh();assert.equal(f.reads(),1);f.finish();assert.equal((await p).dataState,'ready');f.document.hidden=true;f.document.emit('visibilitychange');assert.equal(f.invalidations(),1);assert.equal(f.page.refresh().dataState,'unavailable');assert.equal(f.reads(),1);f.document.hidden=false;f.document.emit('visibilitychange');assert.equal(f.page.resume().dataState,'unavailable');assert.equal(f.reads(),1);const p2=f.page.refresh();f.finish();assert.equal((await p2).dataState,'ready');f.root.emit('pagehide');assert.equal(f.page.getStatus().status,'unavailable');f.root.emit('pageshow');assert.equal(f.page.resume().dataState,'unavailable');assert.equal(f.reads(),2)});
test('pending read is discarded when page is hidden',async()=>{const f=fixture();const p=f.page.refresh();f.root.emit('pagehide');f.finish();assert.equal((await p).dataState,'unavailable');assert.equal(f.page.getStatus().status,'unavailable')});
test('scope and login change suppress old results and unmount removes listeners',async()=>{const f=fixture();const p=f.page.refresh();f.setScope('scope-2');f.finish();assert.equal((await p).dataState,'unavailable');f.root.emit('storage',{key:'invest_session_token'});assert.ok(f.invalidations()>0);f.setAuth(false);assert.equal(f.page.refresh().dataState,'unavailable');assert.equal(f.reads(),1);f.page.unmount();assert.equal(f.root.count(),0);assert.equal(f.document.count(),0);assert.equal(f.unmounts(),1)});

test('pending review refresh settles unavailable after unmount, without dereferencing a removed panel',async()=>{const f=fixture();const pending=f.page.refresh();f.page.unmount();f.finish();assert.equal((await pending).dataState,'unavailable');assert.equal(f.reads(),1);});

function lazyFixture(){
 let factory,reads=0,mounts=0,authenticated=true,id=0;
 const timers=new Map();
 const appended=[];
 const document=eventTarget({hidden:false,currentScript:{src:'https://dev.test/dashboard/js/page-invest-coach-v1.js?v=1&dev=123456789abc',dataset:{reviewIntegrity:'sha256-'+ 'A'.repeat(43)+'='}},
  head:{appendChild(node){appended.push(node)}},createElement:()=>({remove(){this.removed=true}})});
 const view={ownerDocument:document,replaceChildren(firstChild){this.firstChild=firstChild}};
 const root=eventTarget({URL,document,setTimeout(fn,ms){timers.set(++id,{fn,ms});return id},clearTimeout(id){timers.delete(id)},location:{origin:'https://dev.test'},DashboardPages:{register(n,f){factory=f}},
  MYInvestReviewHostV1:{enabled:true,currentScope:()=>'one',readSaved:async()=>{reads++;return null},subscribeInvalidation:()=>()=>{}}});
 vm.runInContext(src,vm.createContext(root));
 return {appended,view,root,document,timers,reads:()=>reads,mounts:()=>mounts,setAuth(v){authenticated=v},
  open(){const page=factory();page.mount(view,{authenticated:()=>authenticated});return page},
  loaded(){root.MYInvestReviewPanelV1={mount(el,o){mounts++;return {invalidate(){},unmount(){},isReady(){return false},refreshIfNeeded(){return o.readSaved({})}}}};appended.at(-1).onload()}};
}
test('optional review asset is same-origin, integrity-pinned and joins simultaneous first reads',async()=>{
 const f=lazyFixture();assert.equal(f.appended.length,0);const page=f.open();assert.equal(f.appended.length,0);
 const a=page.refresh(),b=page.refresh();assert.equal(a,b);assert.equal(f.appended.length,1);
 assert.equal(f.appended[0].src,'https://dev.test/dashboard/js/investment-review-panel-v1.js?v=2-holding&dev=123456789abc');
 assert.match(f.appended[0].integrity,/^sha256-[A-Za-z0-9+/]{43}=$/);f.loaded();await a;
 assert.equal(f.mounts(),1);assert.equal(f.reads(),1);
});
test('script error is retryable and an unmounted/unauthenticated route cannot mount after retry',async()=>{
 const f=lazyFixture(),page=f.open(),bad=page.refresh();f.appended[0].onerror();
 assert.equal((await bad).dataState,'unavailable');assert.equal(f.reads(),0);assert.equal(f.mounts(),0);
 const retry=page.refresh();assert.equal(f.appended.length,2);f.setAuth(false);page.unmount();f.loaded();
 assert.equal((await retry).dataState,'unavailable');assert.equal(f.reads(),0);assert.equal(f.mounts(),0);
});

test('unresponsive pinned script stops after the watchdog and manual retry can recover',async()=>{
 const f=lazyFixture(),page=f.open();
 const pending=page.refresh(),node=f.appended[0],oldLoad=node.onload;
 const [{fn,ms}]=f.timers.values();assert.equal(ms,8000);
 assert.equal(f.reads(),0);fn();
 assert.equal((await pending).dataState,'unavailable');
 assert.equal(f.timers.size,0);assert.equal(node.removed,true);
 oldLoad();assert.equal(f.reads(),0);assert.equal(f.mounts(),0);
 const retry=page.refresh();assert.equal(f.appended.length,2);f.loaded();await retry;
 assert.equal(f.reads(),1);assert.equal(f.mounts(),1);
});

test('leaving or changing session settles the consumer without waiting for the shared asset',async()=>{
 for(const event of ['leave','hide','session','development-session']){
  const f=lazyFixture(),page=f.open(),p=page.refresh();
  if(event==='leave')page.unmount();
  if(event==='hide')f.root.emit('pagehide');
  if(event==='session'){f.setAuth(false);f.root.emit('storage',{key:'invest_session_token'});}
  if(event==='development-session'){f.setAuth(false);f.root.emit('myinvest:development-session');}
  assert.equal((await p).dataState,'unavailable');
  assert.equal(f.timers.size,1);assert.equal(f.reads(),0);
  f.loaded();await new Promise(r=>setImmediate(r));
  assert.equal(f.timers.size,0);assert.equal(f.mounts(),0);
 }
});

test('an abandoned route cannot prevent an authorized reentry from reusing the pending asset',async()=>{
 const f=lazyFixture(),old=f.open(),p=old.refresh();old.unmount();
 assert.equal((await p).dataState,'unavailable');
 const next=f.open(),q=next.refresh();assert.equal(f.appended.length,1);
 f.loaded();await q;assert.equal(f.mounts(),1);assert.equal(f.reads(),1);
});

test('coach subroute is passed as a presentation-only initial view',async()=>{const f=fixture('holding');assert.equal(f.options.initialView,'holding');assert.equal(f.reads(),0);const p=f.page.refresh();assert.equal(f.reads(),1);f.finish();assert.equal((await p).dataState,'ready');f.page.unmount();});
