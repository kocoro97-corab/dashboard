/* Development-only, bounded warming of verified public inputs, and the authorized general-account read. */
(function(root){'use strict';
const routes=new Set(['home','market','sectors','stocks','strategy']);
function targets({page,market,selection}){
 if(!routes.has(page)||!['KR','US'].includes(market))return [];
 const stock=selection?.market===market&&/^(?:\d{6}|[A-Z][A-Z0-9.=-]{0,14})$/.test(selection?.symbol??'');
 const result=[];
 if(page==='sectors'&&stock)result.push({kind:'stock',market,symbol:selection.symbol});
 result.push({kind:'benchmark',market});
 if(['home','market'].includes(page)&&stock)result.push({kind:'stock',market,symbol:selection.symbol});
 if(['home','market'].includes(page))result.push({kind:'market-inputs',market});
 return result;
}
// Extend only the already connected public loaders; no hidden page mounts.
// Shared datasets follow, most used menus first, on every page (not only market routes).
function datasetTargets(s){const hub=root.MYInvestDataHub;if(!hub||typeof hub.order!=='function'||typeof s?.page!=='string')return [];try{return hub.order(s.page).map(id=>({kind:'dataset',id}))}catch{return []}}
function rotationTargets(s,partial){
 const base=targets(s);if(partial)return base.filter(t=>t.kind==='benchmark');
 if(!routes.has(s.page)||!['KR','US'].includes(s.market))return datasetTargets(s);
 const other=s.market==='KR'?'US':'KR',all=[...base,{kind:'market-inputs',market:s.market},{kind:'benchmark',market:other},{kind:'market-inputs',market:other}];
 const keys=new Set();return [...all,...datasetTargets(s)].filter(t=>{const k=JSON.stringify(t);if(keys.has(k))return false;keys.add(k);return true});
}
const COOLDOWN=Object.freeze({benchmark:600000,stock:600000,'market-inputs':300000,dataset:600000});
// Background repeats of a dataset are spaced by at least 10 minutes; foreground reads keep their own TTL.
const cooldown=item=>item.kind==='dataset'?Math.max(600000,root.MYInvestDataHub?.datasets?.[item.id]?.ttl??0):COOLDOWN[item.kind];
function create({state,readState,load,loadAccount,later=(fn,ms)=>setTimeout(fn,ms),clearLater=id=>clearTimeout(id),now=Date.now,idleDelayMs=750,
 freshnessFor=(item,s,t)=>item.kind==='dataset'?'dataset':root.MYInvestDataFreshnessPolicyV1?.observationScope?.(item.market,t)??s.freshness??null,
 closedFor=(item,t)=>item.kind==='dataset'?false:item.market==='KR'?root.MyInvestKrxSavedClosePanel?.sessionState?.(t)==='closed':!!root.MYInvestSectorClosedPreviewV1?.session?.('US',t)}){
 let timer=null,timerDue=null,run=null,ready=null,session=null,accountScope=null,accountJob=null,accountArmed=false,suspended=false;const holds=new Set(),recent=new Map();
 const counters=()=>({scheduled:0,started:0,completed:0,partial:0,unavailable:0,failed:0,cancelled:0,skipped:0,reused:0,recentSkips:0,partialScheduled:0,rateLimited:0,followups:0});
 let observed=counters(),activeMetric=null,terminal=[];
 function outcome(metric,key){
  if(!metric||metric.ended)return;
  metric.ended=true;observed[key]++;
  const elapsedMs=Math.max(0,Math.min(86400000,Math.round(now()-metric.started)));
  terminal.push({kind:metric.kind,market:metric.market,outcome:key,elapsedMs,storage:'not_verified'});
  if(terminal.length>16)terminal.shift();
 }
 const authorized=s=>s?.enabled===true&&s.authenticated===true&&s.publicConnected===true&&!!s.scope;
 const valid=s=>authorized(s)&&s.visible===true;
 const same=(s,t)=>valid(s)&&t&&s.scope===t.scope&&s.page===t.page&&s.revision===t.revision;
 function stopTimer(){if(timer!==null){clearLater(timer);timer=null;timerDue=null}}
 // Do not free the logical slot until the actual loader settles, even on abort.
 function stopWork(){stopTimer();if(run&&!run.signal.aborted){outcome(activeMetric,'cancelled');run.abort()}}
 function cancel(){stopWork();ready=null;holds.clear();accountArmed=false;suspended=false}
 function clear(){cancel();recent.clear();session=null;accountScope=null;observed=counters();terminal=[]}
 const key=item=>JSON.stringify([item.kind,item.market??item.id??null,item.symbol??null]);
 function candidates(s){
  const at=now();
  // Prune expired market windows, never an active window's failure history.
  for(const [k,r] of recent)if(r.window!==freshnessFor(r.item,s,at))recent.delete(k);
  return rotationTargets(s,ready.partial).map((item,index)=>{
   const k=key(item),window=freshnessFor(item,s,at),record=recent.get(k);
   return {item,k,window,index,due:record?.done&&(ready.partial||closedFor(item,at))?Infinity:
     record?.due??(recent.size>=64?Infinity:0),failures:record?.failures??0};
  }).filter(x=>Number.isFinite(x.due)).sort((a,b)=>a.due-b.due||a.index-b.index);
 }
 function arm(delay){const due=now()+Math.max(idleDelayMs,delay);if(timer!==null&&timerDue<=due)return;
  stopTimer();timerDue=due;timer=later(tick,Math.max(idleDelayMs,delay));}
 function queue(){
  const s=state();if(run||accountJob||holds.size||suspended||!same(s,ready))return;
  const next=candidates(s)[0];
  // A cheap local checkpoint detects a new observation scope even if every
  // candidate is held. It never calls a loader before its due time.
  arm(next?Math.min(60000,next.due-now()):60000);
 }
 async function tick(){
  timer=null;timerDue=null;const s=state();
  if(run||accountJob||holds.size||suspended||!same(s,ready))return;
  const r=readState();
  if(!r||r.active!==0||r.queued!==0||r.limit===1||r.backpressureMs!==0){
   if(r?.backpressureMs>0)arm(Math.min(r.backpressureMs+10,30010));
   return; // Existing transport capacity notification resumes busy work.
  }
  const route=ready,next=candidates(s)[0];if(!next||next.due>now()){queue();return}
  const {item,k,window,failures}=next,controller=new AbortController();run=controller;
  const metric={ended:false,kind:item.kind,market:item.market??item.id,started:now()};activeMetric=metric;observed.started++;if(failures>0)observed.followups++;
  const current=()=>{const latest=state();return !controller.signal.aborted&&!suspended&&ready===route&&same(latest,route)&&freshnessFor(item,latest,now())===window&&rotationTargets(latest,route.partial).some(x=>key(x)===k)};
  const remember=v=>recent.set(k,{...v,item,window});
  function failed(kind){
   outcome(metric,kind);
   const attempts=failures+1;
   const delay=(kind==='rateLimited'||attempts>1)?120000:60000;
   remember({failures:attempts,due:attempts>=3?Infinity:now()+delay});
  }
  try{
   let reused=false;const result=await load(item,controller.signal,()=>{reused=true});
   if(current()){
    if(result==='skipped'){outcome(metric,'skipped');remember({failures:0,done:true,due:now()+cooldown(item)})}
    else if(result===true){outcome(metric,reused?'reused':'completed');remember({failures:0,done:true,due:now()+cooldown(item)})}
    else failed(result==='partial'?'partial':result==='rate-limited'?'rateLimited':'unavailable');
   }else outcome(metric,'cancelled');
  }catch(error){if(current())failed(error?.status===429||error?.code==='RELAY_RATE_LIMIT'?'rateLimited':'failed');else outcome(metric,'cancelled')}
  finally{if(run===controller){run=null;activeMetric=null;capacity()}}
 }
 function schedule(page,{partial=false}={}){
  const s=state();if(!authorized(s)||s.page!==page||(!routes.has(page)&&!datasetTargets(s).length))return false;
  if(session!==s.scope){stopWork();recent.clear();observed=counters();terminal=[];session=s.scope}
  else if(ready&&(ready.page!==page||ready.revision!==s.revision||ready.partial!==(partial===true)))stopWork();
  observed.scheduled++;if(partial)observed.partialScheduled++;
  // Retain a live run on identical foreground notifications.
  if(!ready||ready.scope!==s.scope||ready.revision!==s.revision||ready.page!==page||ready.partial!==(partial===true))ready={scope:s.scope,revision:s.revision,page,partial:partial===true};
  if(s.visible!==true)suspended=true;
  capacity();return true;
 }
 function accountCapacity(){
  const s=state();
  if(run||suspended||holds.size||ready?.partial||!accountArmed||!s?.enabled||!s.authenticated||!s.visible||!s.scope||!s.accountAllowed||
    s.page==='accounts'||accountScope===s.scope||accountJob||!loadAccount)return;
  const r=readState();
  if(!r||r.queued!==0||r.backpressureMs!==0||r.active>=(r.limit??1))return;
  // A free slot may be needed by the next wave of a multi-stage visible read.
  // Only an explicitly proven one-request remainder can share before it finishes.
  if(!same(s,ready)&&(r.active===0||s.singleReadConfirmed!==true))return;
  accountScope=s.scope;
  const scope=s.scope,job=Promise.resolve().then(()=>{
   const current=state(),r=readState();
   if(run||suspended||holds.size||ready?.partial||!accountArmed||!current?.enabled||current.scope!==scope||current.page!==s.page||current.revision!==s.revision||!current.authenticated||!current.visible||!current.accountAllowed||current.page==='accounts'||!r||r.queued!==0||r.backpressureMs!==0||r.active>=(r.limit??1)){if(accountScope===scope)accountScope=null;return false;}
   return loadAccount();
  });
  accountJob=job;
  job.catch(()=>{}).finally(()=>{if(accountJob===job){accountJob=null;capacity()}});
 }
 function capacity(){accountCapacity();queue()}
 function armAccount(){accountArmed=true;Promise.resolve().then(capacity)}
 function hold(){
  const id={};holds.add(id);stopWork();
  return ()=>{if(holds.delete(id)&&!holds.size)capacity()};
 }
 return Object.freeze({schedule,hold,cancel,clear,suspend:()=>{suspended=true;stopWork()},resume:()=>{suspended=false;capacity()},armAccount,capacity,publicStats:()=>{const s=state();return s?.authenticated===true&&s.scope===session?{...observed,terminal:terminal.map(x=>({...x}))}:null}});
}
const api=Object.freeze({create,targets,rotationTargets});
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestIdlePrefetch=api;
})(globalThis);
