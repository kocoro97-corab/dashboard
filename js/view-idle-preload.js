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
function create({state,readState,load,loadAccount,later=(fn,ms)=>setTimeout(fn,ms),clearLater=id=>clearTimeout(id),now=Date.now,idleDelayMs=750}){
 let timer=null,run=null,ready=null,retries=0,session=null,accountScope=null,accountJob=null,accountArmed=false;const holds=new Set(),recent=new Map();
 const counters=()=>({scheduled:0,started:0,completed:0,unavailable:0,failed:0,cancelled:0,skipped:0,reused:0,recentSkips:0,partialScheduled:0});
 let observed=counters(),activeMetric=null;
 function outcome(metric,key){if(!metric||metric.ended)return;metric.ended=true;observed[key]++;}
 const valid=s=>s?.enabled===true&&s.authenticated===true&&s.publicConnected===true&&s.visible===true&&!!s.scope;
 const same=(s,t)=>valid(s)&&t&&s.scope===t.scope&&s.page===t.page&&s.revision===t.revision;
 function stopWork(){if(timer!==null){clearLater(timer);timer=null}if(run){outcome(activeMetric,'cancelled');activeMetric=null;run.abort();run=null}}
 function cancel(){stopWork();ready=null;holds.clear();accountArmed=false}
 function clear(){cancel();recent.clear();session=null;accountScope=null;accountJob=null;observed=counters()}
 function queue(){
  if(timer!==null||run||holds.size||!same(state(),ready))return;
  timer=later(tick,idleDelayMs);
 }
 async function tick(){
  timer=null;const s=state();
  if(holds.size||!same(s,ready))return;
  const r=readState();
  if(!r||r.active!==0||r.queued!==0||r.backpressureMs!==0||r.limit===1){
   if(r?.backpressureMs>0&&++retries<3)timer=later(tick,Math.min(r.backpressureMs+10,30010));
   return;
  }
  const route=ready;
  const scopedKey=t=>key(t,s.freshness);
  const next=targets(s).filter(t=>!route.partial||t.kind==='benchmark').filter(t=>!route.attempted.has(scopedKey(t)));
  const item=next.find(t=>(recent.get(scopedKey(t))??-Infinity)<=now());
  for(const cached of next.filter(t=>(recent.get(scopedKey(t))??-Infinity)>now())){
   route.attempted.add(scopedKey(cached));observed.recentSkips++;observed.skipped++;
  }
  if(!item)return;
  route.attempted.add(scopedKey(item));const controller=new AbortController();run=controller;
  const metric={ended:false};activeMetric=metric;observed.started++;
  try{
   let reused=false;
   const result=await load(item,controller.signal,()=>{reused=true;});
   const latest=state();
   if(!controller.signal.aborted&&same(latest,route)&&latest.market===s.market&&latest.freshness===s.freshness){
    const kind=result==='skipped'?'skipped':result===true?(reused?'reused':'completed'):'unavailable';
    outcome(metric,kind);
    // Throttle only a confirmed usable result; this is a policy skip, not cache evidence.
    if(kind==='completed'||kind==='reused'){
     recent.set(scopedKey(item),now()+120000);
     if(recent.size>32)recent.delete(recent.keys().next().value);
    }
   }else outcome(metric,'cancelled');
  }catch{outcome(metric,controller.signal.aborted||!same(state(),route)?'cancelled':'failed')}
  finally{if(run===controller){run=null;activeMetric=null;queue()}}
 }
 const key=(item,freshness)=>JSON.stringify([item.kind,item.market,item.symbol??null,freshness??null]);
 function schedule(page,{partial=false}={}){
  const s=state();
  if(!valid(s)||s.page!==page||!routes.has(page))return false;
  if(session!==s.scope){stopWork();recent.clear();observed=counters();session=s.scope}
  observed.scheduled++;if(partial)observed.partialScheduled++;
  ready={scope:s.scope,revision:s.revision,page,partial:partial===true,attempted:new Set()};retries=0;capacity();return true;
 }
 function accountCapacity(){
  const s=state();
  if(holds.size||ready?.partial||!accountArmed||!s?.enabled||!s.authenticated||!s.visible||!s.scope||!s.accountAllowed||
    s.page==='accounts'||accountScope===s.scope||accountJob||!loadAccount)return;
  const r=readState();
  if(!r||r.queued!==0||r.backpressureMs!==0||r.active>=(r.limit??1))return;
  // A free slot may be needed by the next wave of a multi-stage visible read.
  // Only an explicitly proven one-request remainder can share before it finishes.
  if(!same(s,ready)&&(r.active===0||s.singleReadConfirmed!==true))return;
  accountScope=s.scope;
  const scope=s.scope,job=Promise.resolve().then(()=>{
   const current=state(),r=readState();
   if(holds.size||ready?.partial||!accountArmed||!current?.enabled||current.scope!==scope||current.page!==s.page||current.revision!==s.revision||!current.authenticated||!current.visible||!current.accountAllowed||current.page==='accounts'||!r||r.queued!==0||r.backpressureMs!==0||r.active>=(r.limit??1)){if(accountScope===scope)accountScope=null;return false;}
   return loadAccount();
  });
  accountJob=job;
  job.catch(()=>{}).finally(()=>{if(accountJob===job){accountJob=null;capacity()}});
 }
 function capacity(){accountCapacity();queue()}
 function armAccount(){accountArmed=true;Promise.resolve().then(capacity)}
 function hold(){
  const id={};holds.add(id);stopWork();
  return ()=>{if(holds.delete(id)&&!holds.size){retries=0;capacity()}};
 }
 return Object.freeze({schedule,hold,cancel,clear,suspend:stopWork,resume:capacity,armAccount,capacity,publicStats:()=>{const s=state();return s?.authenticated===true&&s.scope===session?{...observed}:null}});
}
const api=Object.freeze({create,targets});
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestIdlePrefetch=api;
})(globalThis);
