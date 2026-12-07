'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('js/app-shell.js','utf8');
function fixture(privateReports=false){
 const activity=[];
 const createNode=()=>{
  const node={style:{},children:[],dataset:{},textContent:'',attrs:{},classList:{add(){},remove(){},toggle(){}},
   append(...children){this.children.push(...children)},replaceChildren(...children){this.children=children},
   querySelectorAll(){return this.children.filter(n=>n.dataset.page)},querySelector(){return null},
   setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]},focus(){}};
  return node;
 };
 const app=createNode(),main=createNode();app.style.display='block';app.querySelector=()=>main;
 const windowListener=new Map(),documentListener=new Map(),listeners=map=>({
  addEventListener(k,v){if(!map.has(k))map.set(k,new Set());map.get(k).add(v)},
  removeEventListener(k,v){map.get(k)?.delete(v)}
 });
 let auth='session',authObserver,afterRefresh,clearCalls=0,refreshCalls=0,now=0,pausedUntil=0,timerId=0,sessionRemaining=3600000;const timers=new Map();
 const context=vm.createContext({
  ...(privateReports?{MYInvestIdlePrefetch:{create:({state})=>({cancel(){},clear(){},capacity(){},suspend(){},hold:()=>()=>{},armAccount:()=>activity.push('arm'),schedule:page=>activity.push('schedule:'+page),resume:()=>activity.push('enabled:'+state().enabled)})},MYInvestMarketSavedPanelV1:{mount:(_host,page)=>{activity.push('saved:'+page);return null}},MYInvestCoachSourceV1:{clear:()=>activity.push('clear:coach')},MYInvestStrategyPerformanceSourceV1:{clear:()=>activity.push('clear:performance')}}:{}),
  ...listeners(windowListener),sessionLeftMs:()=>sessionRemaining,
  setTimeout:(fn,ms)=>{const id=++timerId;timers.set(id,{fn,at:now+ms});return id},clearTimeout:id=>timers.delete(id),
  DashboardTransport:{readState:()=>({pausedMs:Math.max(0,pausedUntil-now)})},
  document:{...listeners(documentListener),readyState:'complete',createElement:createNode,hidden:false},
  MutationObserver:class {constructor(cb){authObserver=cb}observe(){}},
  $:id=>id==='appContainer'?app:null,LS:()=>auth,clock(){},startTimers(){},location:{},history:{},
  AppRouter:{routes:privateReports?['home','performance','coach']:['home'],create:({onChange})=>({start:()=>{auth&&onChange({page:'home',path:'/home'})},go:path=>onChange({page:path.slice(1),path}),stop(){}})},
  AppContext:{create:()=>({authenticated:()=>!!auth,development:()=>true,publicConnected:()=>true,clear:()=>clearCalls++,state:()=>({})})},
  DashboardPages:{
   button:createNode,node:(_tag,value)=>Object.assign(createNode(),{textContent:value}),setText:(el,text)=>el.textContent=text,
   setAttr:(el,k,v)=>el.setAttribute(k,v),note:value=>Object.assign(createNode(),{textContent:value}),
   create:name=>({mount(){},unmount(){if(privateReports)activity.push('unmount:'+name)},resume(){if(privateReports)activity.push('resume:'+name)},refresh:()=>{refreshCalls++;return new Promise(r=>afterRefresh=r)},getStatus:()=>({})})
  }
 });
 vm.runInContext('window=globalThis; function manualRefresh(){}',context);
 vm.runInContext(source,context);
 return {context,activity,shell:context.DashboardShell,windowListener,documentListener,main,timers,calls:()=>refreshCalls,expire:()=>{sessionRemaining=0},
  defer:ms=>{pausedUntil=now+ms;for(const fn of windowListener.get('myinvest:public-read-deferred')||[])fn()},
  advance:ms=>{now+=ms;for(const [id,t] of [...timers])if(t.at<=now){timers.delete(id);t.fn()}},logout:()=>{
  auth=null;app.style.display='none';authObserver();
 },login:()=>{auth='new';app.style.display='block'},complete:result=>afterRefresh(result),clears:()=>clearCalls};
}
const tick=()=>new Promise(r=>setImmediate(r));
test('session listeners register once, detach on logout and reattach once on relogin',async()=>{
 const f=fixture(),sum=map=>[...map.values()].reduce((n,s)=>n+s.size,0);
 assert.equal(sum(f.windowListener)+sum(f.documentListener),0);
 f.shell.start();f.shell.start();
 assert.equal(sum(f.windowListener)+sum(f.documentListener),8);
 const region=f.main.children.at(-1),status=f.main.children.at(-2).children.at(-1);
 assert.equal(region.attrs['aria-busy'],'true');
 f.logout();
 assert.equal(sum(f.windowListener)+sum(f.documentListener),0);
 assert.equal(f.clears(),1);
 f.complete({dataState:'degraded'});await tick();
 assert.equal(status.attrs['data-phase'],'loading','logout forbids stale refresh from repainting');
 f.login();f.shell.start();
 assert.equal(sum(f.windowListener)+sum(f.documentListener),8);
 f.complete({dataState:'degraded'});await tick();
 assert.equal(status.attrs['data-phase'],'degraded');
 assert.equal(region.attrs['aria-busy'],'false');
 f.logout();
 assert.equal(sum(f.windowListener)+sum(f.documentListener),0);
});

test('deferred public work resumes once after the real cooldown and never starts a polling loop',async()=>{
 const f=fixture();f.shell.start();f.complete();await tick();assert.equal(f.calls(),1);
 f.defer(60000);f.defer(60000);assert.equal(f.timers.size,1);
 f.advance(60000);assert.equal(f.calls(),1,'must not send before the relay deadline plus timer margin');
 f.advance(25);await tick();assert.equal(f.calls(),2);f.complete();await tick();
 f.defer(60000);assert.equal(f.timers.size,0);f.advance(70000);assert.equal(f.calls(),2);
 f.logout();
});
test('deferred public retry is cancelled by navigation or logout and never refreshes accounts',async()=>{
 const f=fixture();f.shell.start();f.complete();await tick();f.defer(60000);assert.equal(f.timers.size,1);
 f.shell.navigate('/news');assert.equal(f.timers.size,0);f.complete();await tick();
 f.advance(60025);assert.equal(f.calls(),2);f.defer(60000);assert.equal(f.timers.size,1);f.logout();assert.equal(f.timers.size,0);
 f.advance(60025);assert.equal(f.calls(),2);
 const g=fixture();g.shell.start();g.complete();await tick();g.shell.navigate('/accounts');g.complete();await tick();g.defer(60000);assert.equal(g.timers.size,0);g.logout();
});

test('a deferred retry cannot use an expired or replaced session',async()=>{
 for(const invalidate of [f=>f.expire(),f=>f.login()]){
  const f=fixture();f.shell.start();f.complete();await tick();f.defer(60000);invalidate(f);f.advance(60025);await tick();
  assert.equal(f.calls(),1);assert.equal(f.timers.size,0);f.logout();
 }
});

test('private routes do not mount public saved panels, warm an account or re-run shell resume; logout clears both sources',async()=>{
 const f=fixture(true);f.shell.start();f.complete();await tick();
 assert.ok(f.activity.includes('saved:home'));assert.ok(f.activity.includes('schedule:home'));
 for(const name of ['performance','coach']){
  f.activity.length=0;f.shell.navigate('/'+name);f.complete({dataState:'unavailable'});await tick();
  for(const fn of f.windowListener.get('pageshow'))fn({type:'pageshow',persisted:true});await tick();
  f.defer(100);f.advance(200);await tick();
  assert.deepEqual(f.activity.filter(x=>/^(arm|saved:|resume:|schedule:)/.test(x)),[]);
  assert.equal(f.main.children.at(-2).children.at(-1).attrs['data-phase'],'unavailable');
 }
 f.logout();assert.deepEqual(f.activity.slice(-3),['unmount:coach','clear:coach','clear:performance']);
});

test('a failed page mount and throwing status cannot hide the visible error or disable later navigation',async()=>{
 const f=fixture(true),original=f.context.DashboardPages.create;
 f.context.DashboardPages.create=name=>name==='settings'?{
  mount(){throw Error('fixture mount');},refresh(){},unmount(){throw Error('fixture unmount');},getStatus(){throw Error('fixture status');}
 }:original(name);
 // Make foreground release re-enter the same optional page status reader.
 vm.runInContext(`MYInvestIdlePrefetch.create=({state})=>({cancel(){},clear(){},capacity(){},suspend(){},
   hold:()=>()=>state(),armAccount(){},schedule(){}})`,f.context);
 vm.runInContext(source,f.context);
 const shell=f.context.DashboardShell;shell.start();f.complete({dataState:'ready'});await tick();
 shell.navigate('/settings');
 const status=f.main.children.at(-2).children.at(-1);
 assert.equal(status.attrs['data-phase'],'error');assert.match(status.textContent,/이 페이지 처리 실패/);
 shell.navigate('/home');f.complete({dataState:'ready'});await tick();
 assert.equal(shell.getStatus().page,'home');assert.equal(status.attrs['data-phase'],'ready');
});
