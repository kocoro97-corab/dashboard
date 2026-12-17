'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const presentation=fs.readFileSync('js/dashboard-presentation.js','utf8');
function harness(visible=false,idleSupported=true){
 const app={style:{display:visible?'block':'none'},querySelector(){return null},querySelectorAll(){return []}};
 const tasks=[],changes=[],seen=[];let loads=0;
 const root={
  InstrumentNames:{load(){loads++;return Promise.resolve(true)}},
  setTimeout(fn,delay){tasks.push(fn);seen.push(['fallback',delay])}
 };
 if(idleSupported)root.requestIdleCallback=(fn,opts)=>{tasks.push(fn);seen.push(['idle',opts.timeout])};
 const document={readyState:'complete',getElementById:id=>id==='appContainer'?app:null};
 class Observer{constructor(callback){changes.push(callback)}observe(target,opts){assert.equal(target,app);assert.deepEqual(opts,{attributes:true,attributeFilter:['style']})}}
 new Function('window','document','MutationObserver',presentation)(root,document,Observer);
 return {app,tasks,changes,seen,loads:()=>loads,notify:()=>changes.forEach(fn=>fn())};
}
test('signed-out screen does not preload the 1.4MB instrument directory',()=>{
 const f=harness();
 assert.equal(f.tasks.length,0);
 f.notify();assert.equal(f.tasks.length,0);
 f.app.style.display='block';f.notify();
 assert.equal(f.tasks.length,1);assert.deepEqual(f.seen[0],['idle',4000]);
 f.notify();assert.equal(f.tasks.length,1,'same session queues once');
 f.tasks.shift()();assert.equal(f.loads(),1);
});
test('queued catalog is not fetched after the user logs out',()=>{
 const f=harness();f.app.style.display='block';f.notify();
 const queued=f.tasks.shift();
 f.app.style.display='none';f.notify();
 queued();assert.equal(f.loads(),0);
 f.app.style.display='block';f.notify();
 assert.equal(f.tasks.length,1);f.tasks.shift()();assert.equal(f.loads(),1);
});
test('already signed-in view uses the timer fallback without blocking paint',()=>{
 const f=harness(true,false);
 assert.equal(f.loads(),0);
 assert.deepEqual(f.seen,[['fallback',1200]]);
 f.tasks.shift()();assert.equal(f.loads(),1);
});

test('native account table skips cell decoration and selected menu scrolls only when necessary',()=>{
 let callback,selection=[],tabReads=0,decorations=0,navWidth=344,scroll=0;
 const financial={querySelectorAll(){throw Error('native table should not be scanned')}};
 const cell={tagName:'TD',textContent:'7,123',dataset:{},classList:{toggle(){decorations++}}};
 const normal={classList:{toggle(){}},querySelector(){return null},querySelectorAll(q){if(q==='thead th')return [{textContent:'정상 표'}];return [{children:[cell]}]}};
 const viewport={get clientWidth(){return navWidth},style:{setProperty(){}},getBoundingClientRect:()=>({top:44}),querySelectorAll(q){
  if(q==='table'){tabReads++;return [financial,normal]}
  if(q==='table:not(.account-row-table):not(.keep-rows)'){tabReads++;return [normal]}
  return [];
 }};
 const nav={get clientWidth(){return navWidth},scrollWidth:650,get scrollLeft(){return scroll},set scrollLeft(n){scroll=n},
  querySelector(){return selection[0]},getBoundingClientRect(){return {left:0,right:navWidth}}};
 const link={getBoundingClientRect(){return {left:480-scroll,right:550-scroll}}};
 selection=[link];
 const app={style:{display:'block'},querySelector(){return null},querySelectorAll(){return []}};
 const ids={appContainer:app,pageViewport:viewport,dashboardNav:nav};
 const document={readyState:'complete',getElementById:id=>ids[id]};
 const handlers={};
 const root={requestIdleCallback:()=>1,addEventListener(key,fn){handlers[key]=fn}};
 class Observer{observe(){}}
 new Function('window','document','MutationObserver','ResizeObserver','requestAnimationFrame','innerWidth',presentation)
  (root,document,Observer,Observer,fn=>{callback=fn;return 1},344);
 callback();
 assert.equal(scroll,206);assert.equal(tabReads,1);assert.equal(decorations,2);
 scroll=100;handlers['myinvest:read-status']();callback();
 assert.equal(scroll,100,'unrelated updates preserve manual scroll position');
 assert.equal(tabReads,1,'status-only changes must not scan table cells');
 navWidth=400;handlers.resize();callback();
 assert.equal(scroll,150,'selected link remains visible after resizing');
 assert.equal(tabReads,1,'width changes within the same breakpoint do not rescan tables');
 navWidth=620;handlers.resize();callback();
 assert.equal(tabReads,2,'crossing the Fold breakpoint reclassifies tables');
 assert.equal(cell.dataset.columnLabel,'정상 표','other table enhancement still runs');
});

for(const idle of [true,false])test('catalog scheduling cancels prior '+(idle?'idle':'timeout')+' on repeated logout',()=>{
 const app={style:{display:'none'},querySelector(){return null}},tasks=new Map(),cancelled=[],changes=[];let serial=0,loads=0;
 const enqueue=fn=>{const id=++serial;tasks.set(id,fn);return id};
 const cancel=id=>{cancelled.push(id);tasks.delete(id)};
 const win={InstrumentNames:{load(){loads++}}, setTimeout:enqueue,clearTimeout:cancel};
 if(idle){win.requestIdleCallback=enqueue;win.cancelIdleCallback=cancel}
 const document={readyState:'complete',getElementById:id=>id==='appContainer'?app:null};
 class Observer{constructor(callback){changes.push(callback)}observe(){}}
 new Function('window','document','MutationObserver',presentation)(win,document,Observer);
 const show=on=>{app.style.display=on?'block':'none';changes.forEach(change=>change())};
 show(true);const old=tasks.get(1);show(false);show(true);show(true);
 assert.deepEqual([...tasks.keys()],[2]);
 old();assert.equal(loads,0,'old raced callback must not load in a new sign-in');
 show(false);assert.deepEqual(cancelled,[1,2]);assert.equal(tasks.size,0);
 show(true);const current=tasks.get(3);tasks.delete(3);current();show(false);
 assert.equal(loads,1);assert.deepEqual(cancelled,[1,2],'completed load has no pending callback');
});

test('presentation: 120 cycles detach observers, listeners, and raced frame callbacks',()=>{
 let serial=0,scans=0,cssWrites=0;
 const app={style:{display:'none'},querySelector:()=>null,querySelectorAll:()=>[]};
 const viewport={clientWidth:344,style:{setProperty(){cssWrites++}},getBoundingClientRect:()=>({top:44}),
  querySelectorAll(q){if(q.startsWith('table'))scans++;return []}};
 const frames=new Map(),idle=new Map(),observers=new Map(),listeners=new Map(),vv=new Map();
 function events(map){return {addEventListener(k,v){if(!map.has(k))map.set(k,new Set());map.get(k).add(v)},
  removeEventListener(k,v){map.get(k)?.delete(v)}}}
 function add(map,callback){map.set(++serial,callback);return serial}
 const root={...events(listeners),visualViewport:events(vv),cancelAnimationFrame:id=>frames.delete(id),
  requestIdleCallback:fn=>add(idle,fn),cancelIdleCallback:id=>idle.delete(id)};
 const document={readyState:'complete',getElementById:k=>({appContainer:app,pageViewport:viewport})[k]};
 class MutationObserver{
  constructor(callback){this.callback=callback}observe(target){observers.set(this,target)}disconnect(){observers.delete(this)}
 }
 let resizeLive=0;
 class ResizeObserver{constructor(){resizeLive++}observe(){}disconnect(){resizeLive--}}
 new Function('window','document','MutationObserver','ResizeObserver','requestAnimationFrame','innerWidth',presentation)
  (root,document,MutationObserver,ResizeObserver,fn=>add(frames,fn),344);
 const emit=(map,key)=>map.get(key)?.forEach(fn=>fn()),sum=m=>[...m.values()].reduce((n,v)=>n+v.size,0);
 const deliver=(target,type)=>[...observers].forEach(([o,t])=>{if(t===target)o.callback([{type}])});
 const show=yes=>{app.style.display=yes?'block':'none';deliver(app,'attributes')};
 const drain=()=>{const [id,fn]=[...frames][0];frames.delete(id);fn()};
 for(let i=0;i<120;i++){
  show(true);show(true);assert.equal(frames.size,1);assert.equal(sum(listeners)+sum(vv),3);
  drain();
  for(let j=0;j<10;j++)emit(listeners,'myinvest:read-status');
  assert.equal(frames.size,1);drain();
  deliver(viewport,'characterData');drain();
  emit(listeners,'resize');const late=[...frames.values()][0];
  show(false);
  assert.deepEqual([frames.size,idle.size,sum(listeners)+sum(vv),observers.size,resizeLive],[0,0,0,1,0]);
  late();assert.equal(frames.size,0);
  assert.equal(scans,(i+1)*2);assert.equal(cssWrites,(i+1)*2);
 }
});
