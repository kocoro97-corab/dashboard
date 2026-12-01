'use strict';
// One trusted process shares this pool across all physical adapters. Durable
// telemetry is distinct from the authoritative transactional quota gate.
const {performance}=require('node:perf_hooks');
const dayMs=86400000;
const int=(n,min=0)=>Number.isSafeInteger(n)&&n>=min;
const token=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,48}$/.test(s);
const blank=day=>({day,started:0,settled:0,failed:0,timedOut:0,latencyMs:0,peak:0,hours:Array(24).fill(0)});
function createReadPool(storage,{providers,now=Date.now}={}){
 if(typeof storage?.transaction!=='function'||typeof now!=='function'||!providers||!Object.keys(providers).length)throw Error('POOL_CONFIG');
 const states=new Map();for(const [name,c] of Object.entries(providers)){if(!token(name)||!int(c?.initial,1)||!int(c.max,c.initial)||c.max>64||!int(c.queueMs,1)||c.queueMs>60000||!int(c.sampleSize,1)||c.sampleSize>100||!int(c.targetMs,1)||!int(c.maxQueue,1)||c.maxQueue>1000||(c.agingMs!==undefined&&(!int(c.agingMs,1)||c.agingMs>60000)))throw Error('POOL_CONFIG');states.set(name,{c:{...c},limit:c.initial,active:0,queue:[],samples:[],draining:false,growthAllowed:true,resource:null,keys:new Set()});}
 const key=name=>'adaptive-read-pool-v1:'+name;
 function date(){const t=now();if(!int(t))throw Error('POOL_CLOCK');return {day:Math.floor(t/dayMs),hour:Math.floor(t/3600000)%24};}
 async function record(name,day,hour,event){return storage.transaction(async tx=>{const prev=await tx.get(key(name))??[];if(!Array.isArray(prev)||prev.length>31)throw Error('POOL_METRICS');const latest=Math.max(day,...prev.map(x=>x.day));if(day<latest-30)return;const rows=prev.filter(x=>x.day>=latest-30),r=rows.find(x=>x.day===day)??blank(day);if(!rows.includes(r))rows.push(r);if(event.start){r.started++;r.hours[hour]++;r.peak=Math.max(r.peak,event.active);}else{r.settled++;r.failed+=event.failed?1:0;r.timedOut+=event.timedOut?1:0;r.latencyMs+=event.elapsed;}await tx.put(key(name),rows.sort((a,b)=>a.day-b.day));});}
 function adapt(s,elapsed,bad){s.samples.push({elapsed,bad});if(s.samples.length<s.c.sampleSize)return;const a=s.samples.splice(0),p95=a.map(x=>x.elapsed).sort((x,y)=>x-y)[Math.ceil(a.length*.95)-1];if(a.some(x=>x.bad)||p95>s.c.targetMs)s.limit=Math.max(1,Math.floor(s.limit/2));else if(s.growthAllowed&&s.queue.length&&s.active>=s.limit-1)s.limit=Math.min(s.c.max,s.limit+1);}
 function drain(name,s){if(s.draining)return;s.draining=true;try{while(s.active<s.limit&&s.queue.length){const t=performance.now(),age=s.c.agingMs??5000;let i=0;const score=q=>Math.min(2,q.priority+Math.floor((t-q.enqueued)/age));for(let j=1;j<s.queue.length;j++)if(score(s.queue[j])>score(s.queue[i]))i=j;const [q]=s.queue.splice(i,1);if(q.done)continue;q.start();}}finally{s.draining=false;}}
 function run(name,fn,{signal,requestKey,trackPhysical=false,priority=1}={}){const s=states.get(name);if(!s||typeof fn!=='function'||!int(priority)||priority>2)return Promise.reject(Error('POOL_PROVIDER'));if(signal?.aborted)return Promise.reject(Error('POOL_CANCELLED'));if(s.queue.length>=s.c.maxQueue)return Promise.reject(Error('POOL_QUEUE_FULL'));if(requestKey!==undefined&&(typeof requestKey!=='string'||requestKey.length>128))return Promise.reject(Error('POOL_KEY'));if(requestKey!==undefined&&s.keys.has(requestKey))return Promise.reject(Error('POOL_DUPLICATE'));if(requestKey!==undefined)s.keys.add(requestKey);
 return new Promise((resolve,reject)=>{let started=false,done=false,timer;const ctrl=new AbortController();const q={priority,enqueued:performance.now(),get done(){return done;},start(){if(done)return;started=true;clearTimeout(timer);s.active++;let mark,start,recorded;const markDispatch=()=>{if(mark||ctrl.signal.aborted)throw Error('POOL_DISPATCH');mark=date();start=performance.now();recorded=record(name,mark.day,mark.hour,{start:true,active:s.active}).then(()=>true,()=>false);};(async()=>{let bad=false;try{if(ctrl.signal.aborted)throw Error('POOL_CANCELLED');if(!trackPhysical)markDispatch();const result=await fn(ctrl.signal,markDispatch);if(!done){done=true;resolve(result);}}catch{bad=true;if(!done){done=true;reject(Error('POOL_READ_FAILED'));}}finally{const elapsed=mark?Math.max(1,Math.ceil(performance.now()-start)):0;try{if(mark&&await recorded)await record(name,mark.day,mark.hour,{elapsed,failed:bad||ctrl.signal.aborted,timedOut:ctrl.signal.aborted});}finally{s.active--;s.keys.delete(requestKey);signal?.removeEventListener('abort',abort);if(mark)adapt(s,elapsed,bad||ctrl.signal.aborted);drain(name,s);}}})().catch(()=>{});}};
 const abort=()=>{if(done)return;done=true;ctrl.abort();clearTimeout(timer);signal?.removeEventListener('abort',abort);if(!started){const i=s.queue.indexOf(q);if(i>=0)s.queue.splice(i,1);s.keys.delete(requestKey);}reject(Error(started?'POOL_CANCELLED':'POOL_QUEUE_TIMEOUT'));};
 signal?.addEventListener('abort',abort,{once:true});timer=setTimeout(abort,s.c.queueMs);s.queue.push(q);if(signal?.aborted)abort();drain(name,s);});}
 async function inspect(name){const s=states.get(name);if(!s)throw Error('POOL_PROVIDER');const {day}=date(),rows=await storage.transaction(async tx=>await tx.get(key(name))??[]);const days=n=>rows.filter(r=>r.day>=day-n&&r.day<day);const avg=n=>{const a=days(n);return a.length?a.reduce((sum,r)=>sum+r.started,0)/a.length:null;};return {limit:s.limit,active:s.active,queued:s.queue.length,today:rows.find(r=>r.day===day)??blank(day),average7:avg(7),average30:avg(30),sampleDays7:days(7).length,sampleDays30:days(30).length,history:rows,growthAllowed:s.growthAllowed};}
 // Host passes authoritative quota counters for the matching quota window.
 // Forecast uses only explicitly matching UTC daily windows; unknown history
 // does not masquerade as zero demand. This only controls growth, never bypasses
 // the hard transactional gate or reduces the approved analysis universe.
 async function rebalance(name,{start,end,limit,used,requiredRemaining}={}){
  const s=states.get(name);if(!s||![start,end,limit,used,requiredRemaining].every(x=>int(x))||used>limit||start%dayMs!==0||end-start!==dayMs||now()<start||now()>=end)throw Error('POOL_RESOURCE_WINDOW');
  const m=await inspect(name),{day,hour}=date(),past=m.history.filter(r=>r.day<day&&r.day>=day-7),forecast=past.length?Math.ceil(past.reduce((sum,r)=>sum+r.hours.slice(hour).reduce((a,b)=>a+b,0),0)/past.length):null;
  const remaining=limit-used,headroom=remaining-Math.max(requiredRemaining,forecast??requiredRemaining);
  s.growthAllowed=headroom>0;s.resource={end,remaining,forecast,headroom};return {remaining,forecast,headroom,growthAllowed:s.growthAllowed,sampleDays:past.length};
 }
 // Synchronous advisory load view: no storage or external I/O on the read path.
 function load(name){const s=states.get(name);if(!s)return null;return {limit:s.limit,active:s.active,queued:s.queue.length,maxQueue:s.c.maxQueue,growthAllowed:s.growthAllowed,resource:s.resource&&now()<s.resource.end?{...s.resource}:null};}
 return Object.freeze({run,inspect,rebalance,load});
}
module.exports=Object.freeze({createReadPool});
