'use strict';
// Trusted process-only view. No network, permissions, account details or raw requests.
// Refresh is scheduled by the host; foreground readers only clone memory.
const {gate}=require('./collection-budget-gate-v1.cjs');
const DAY=86400000, HOUR=3600000;
const int=n=>Number.isSafeInteger(n)&&n>=0;
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,48}$/.test(x);
function createResourceMonitor(storage,{pool,providers,windowsFor,recovery,now=Date.now,staleMs=300000,processStats=()=>({rssBytes:process.memoryUsage().rss,heapUsedBytes:process.memoryUsage().heapUsed,cpuUserUs:process.cpuUsage().user,cpuSystemUs:process.cpuUsage().system,uptimeSeconds:Math.floor(process.uptime())})}={}){
 if(typeof pool?.inspect!=='function'||typeof pool?.load!=='function'||!Array.isArray(providers)||!providers.length||providers.length>64||providers.some(p=>!id(p))||new Set(providers).size!==providers.length||typeof windowsFor!=='function'||typeof now!=='function'||!int(staleMs)||!staleMs||typeof processStats!=='function')throw Error('RESOURCE_CONFIG');
 const g=gate(storage,{now}),snap=new Map(),pending=new Map();let system=null;
 const forecast=(m,t,n)=>{const day=Math.floor(t/DAY),hour=Math.floor(t/HOUR)%24,rows=m.history.filter(r=>r.day>=day-n&&r.day<day);return {sampleDays:rows.length,remainingPhysicalStarts:rows.length?Math.ceil(rows.reduce((sum,r)=>sum+r.hours.slice(hour).reduce((a,b)=>a+b,0),0)/rows.length):null,includesCurrentHour:true,timezone:'UTC'};};
 async function sample(name){const started=now();try{const w=await windowsFor(name);if(!Array.isArray(w)||w.length>16||new Set(w.map(x=>x.label)).size!==w.length||w.some(x=>!id(x.label)||!['requests','credits','milliseconds','other'].includes(x.unit)||(x.requiredRemaining!==undefined&&!int(x.requiredRemaining))))throw Error('RESOURCE_POLICY');
  const [m,quotas]=await Promise.all([pool.inspect(name),Promise.all(w.map(async x=>{try{const q=await g.inspectDaily(x);return {label:x.label,unit:x.unit,...q,requiredRemaining:x.requiredRemaining??null,headroom:x.requiredRemaining===undefined?null:q.remaining-x.requiredRemaining};}catch{return {label:x.label,unit:x.unit,status:'unknown'};}}))]);
  const t=now();if(!int(t)||t<started||Math.floor(t/DAY)!==Math.floor(started/DAY))throw Error('RESOURCE_CLOCK');
  const row={provider:name,sampledAt:t,physical:{today:m.today.started,settled:m.today.settled,failed:m.today.failed,peak:m.today.peak,hours:m.today.hours,average7:m.average7,average30:m.average30,sampleDays7:m.sampleDays7,sampleDays30:m.sampleDays30,forecast7:forecast(m,t,7),forecast30:forecast(m,t,30)},quotas:quotas.map(q=>q.end!==undefined&&q.end<=t?{label:q.label,unit:q.unit,status:'unknown'}:q)};snap.set(name,{row,error:false});return true;
 }catch{const prev=snap.get(name);snap.set(name,{row:prev?.row??null,error:true});return false;}}
 function refresh(){try{const s=processStats(),t=now(),keys=['rssBytes','heapUsedBytes','cpuUserUs','cpuSystemUs','uptimeSeconds'];if(!int(t)||!keys.every(k=>int(s?.[k])))throw Error('RESOURCE_SYSTEM');system={sampledAt:t,...Object.fromEntries(keys.map(k=>[k,s[k]]))};}catch{}return Promise.all(providers.map(name=>{if(!pending.has(name)){const p=sample(name).finally(()=>pending.delete(name));pending.set(name,p);}return pending.get(name);}));}
 function view(){const t=now();return structuredClone({at:t,system:system?{...system,stale:t-system.sampledAt>=staleMs}:null,providers:providers.map(name=>{const p=snap.get(name),r=p?.row,load=pool.load(name),health=recovery?.inspect(name);return {provider:name,status:!r?'unknown':p.error||t-r.sampledAt>=staleMs?'stale':'ready',refreshing:pending.has(name),sampledAt:r?.sampledAt??null,physical:r?.physical??null,quotas:r?.quotas.map(q=>q.end!==undefined&&q.end<=t?{label:q.label,unit:q.unit,status:'expired'}:q)??[],load:load?{active:load.active,queued:load.queued,limit:load.limit,maxQueue:load.maxQueue,growthAllowed:load.growthAllowed}:null,health:health?{failures:health.failures,until:health.until,probe:health.probe}:null};})});}
 return Object.freeze({refresh,view});
}
module.exports=Object.freeze({createResourceMonitor});
