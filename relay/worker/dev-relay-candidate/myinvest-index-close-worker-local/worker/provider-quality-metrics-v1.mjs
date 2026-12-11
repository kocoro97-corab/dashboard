const readPair=(tx,keys)=>typeof tx.getMany==='function'?tx.getMany(keys):(async()=>[await tx.get(keys[0]),await tx.get(keys[1])])();
'use strict';
// Aggregate only; no symbol, URL, account, credentials, response or error text.
// Optional, bounded, asynchronous instrumentation; quota authority stays in gate.
// Worker global performance
const MINUTE=60000, DAY=86400000, BOUNDS=Object.freeze([50,100,250,500,1000,2000,5000,10000,20000,60000]);
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,48}$/.test(x);
const time=x=>Number.isSafeInteger(x)&&x>=0;
const hist=()=>Array(BOUNDS.length+1).fill(0);
const row=day=>({day,started:0,settled:0,failed:0,cancelled:0,valid:0,invalid:0,unknown:0,latencyTotal:0,latency:hist(),ageCount:0,ageTotal:0,requestedRows:0,validRows:0,age:hist(),hours:Array(24).fill(0)});
const bucket=n=>{const i=BOUNDS.findIndex(b=>n<=b);return i<0?BOUNDS.length:i;};
const scopeFields=['market','venue','currency','session','basis'];
const scopeKey=s=>s&&scopeFields.every(k=>token(s[k]))&&['KR','US'].includes(s.market)?scopeFields.map(k=>s[k]).join('|'):null;
function createProviderMetrics(storage,{pairs,scopes=[],now=Date.now,monotonic=()=>performance.now(),maxPending=512}={}){
 if(typeof storage?.transaction!=='function'||typeof now!=='function'||typeof monotonic!=='function'||!Array.isArray(pairs)||!pairs.length||pairs.length>256||!Number.isInteger(maxPending)||maxPending<1||maxPending>8192)throw Error('PROVIDER_METRICS_CONFIG');
 const allowed=new Set();for(const p of pairs){if(!token(p?.provider)||!token(p?.operation))throw Error('PROVIDER_METRICS_PAIR');allowed.add(`${p.provider}:${p.operation}`);}
 if(!Array.isArray(scopes)||scopes.length>256)throw Error('PROVIDER_METRICS_SCOPES');
 const scoped=new Set();for(const s of scopes){const k=`${s?.provider}:${s?.operation}`,sk=scopeKey(s);if(!allowed.has(k)||!sk)throw Error('PROVIDER_METRICS_SCOPE');scoped.add(`${k}|${sk}`);}
 const prefix='provider-quality-v1:',queue=[];let draining=null,dropped=0,writeFailures=0;
 function push(k,event){if(queue.length>=maxPending){dropped++;return;}queue.push({k,event});if(!draining)draining=Promise.resolve().then(drain);}
 function apply(rows,events,field,keep){
  if(!Array.isArray(rows)||rows.length>keep||rows.some(r=>!time(r?.day)))throw Error('PROVIDER_METRICS_CORRUPT');
  const latest=Math.max(...events.map(e=>e[field]),...rows.map(r=>r.day));rows=rows.filter(r=>r.day>=latest-keep+1);
  for(const e of events){const d=e[field];if(d<latest-keep+1)continue;let r=rows.find(x=>x.day===d);if(!r){r=row(d);rows.push(r);}if(e.start){r.started++;r.hours[e.hour]++;}else{r.settled++;r.requestedRows=(r.requestedRows??0)+(e.requestedRows??0);r.validRows=(r.validRows??0)+(e.validRows??0);r.failed+=Number(e.failed);r.cancelled+=Number(e.cancelled);r.latencyTotal+=e.elapsed;r.latency[bucket(e.elapsed)]++;if(!e.failed&&!e.cancelled){r[e.quality]++;if(e.age!==null){r.ageCount++;r.ageTotal+=e.age;r.age[bucket(e.age)]++;}}}}
  return rows.sort((a,b)=>a.day-b.day);
 }
 async function drain(){try{while(queue.length){const batch=queue.splice(0,64);try{await storage.transaction(async tx=>{const grouped=new Map();for(const {k,event:e} of batch){if(!grouped.has(k))grouped.set(k,[]);grouped.get(k).push(e);}for(const [k,events] of grouped){const keys=[prefix+k,'provider-quality-minute-v1:'+k];const [days,minutes]=await readPair(tx,keys);await tx.put(keys[0],apply(days??[],events,'day',31));await tx.put(keys[1],apply(minutes??[],events,'minute',60));}});}catch{writeFailures++;dropped+=batch.length;}}}finally{draining=null;}}
 function begin(provider,operation,scope){const k=`${provider}:${operation}`,at=now(),started=monotonic();if(!allowed.has(k)||!time(at)||!Number.isFinite(started))throw Error('PROVIDER_METRICS_INPUT');const day=Math.floor(at/DAY),minute=Math.floor(at/MINUTE),sk=scopeKey(scope),scopedKey=`${k}|${sk}`;const emit=e=>{push(k,e);if(sk&&scoped.has(scopedKey))push(scopedKey,e);};emit({day,minute,start:true,hour:Math.floor(at/3600000)%24});let finished=false;
  return ({failed=false,cancelled=false,quality='unknown',verifiedObservation=false,observedAt,requestedRows,validRows}={})=>{if(finished)return;finished=true;const received=now(),elapsed=Math.ceil(monotonic()-started);if(!time(received)||!time(elapsed)){dropped++;return;}const q=['valid','invalid','unknown'].includes(quality)?quality:'unknown';const age=!failed&&!cancelled&&q==='valid'&&verifiedObservation===true&&time(observedAt)&&observedAt<=received?received-observedAt:null;const count=Number.isInteger(requestedRows)&&requestedRows>=2&&requestedRows<=100&&Number.isInteger(validRows)&&validRows>=0&&validRows<=requestedRows;emit({day,minute,start:false,failed:!!failed,cancelled:!!cancelled,quality:q,age,elapsed,requestedRows:count?requestedRows:0,validRows:count?validRows:0});};}
 async function flush(){while(draining)await draining;}
 function summary(rows){const a=row(0);for(const r of rows){for(const k of ['started','settled','failed','cancelled','valid','invalid','unknown','latencyTotal','ageCount','ageTotal','requestedRows','validRows'])a[k]+=r[k]??0;for(const k of ['latency','age','hours'])for(let i=0;i<a[k].length;i++)a[k][i]+=r[k][i];}const percentile=(h,n)=>{if(!n)return null;let s=0;for(let i=0;i<h.length;i++){s+=h[i];if(s>=Math.ceil(n*.95))return i<BOUNDS.length?{upperMs:BOUNDS[i],overflow:false}:{upperMs:null,overflow:true};}return null;};return {started:a.started,settled:a.settled,failed:a.failed,cancelled:a.cancelled,valid:a.valid,invalid:a.invalid,unknown:a.unknown,latencyMeanMs:a.settled?a.latencyTotal/a.settled:null,latencyP95:percentile(a.latency,a.settled),ageSamples:a.ageCount,ageMeanMs:a.ageCount?a.ageTotal/a.ageCount:null,ageP95:percentile(a.age,a.ageCount),hours:a.hours,requestedRows:a.requestedRows,validRows:a.validRows,validRowsPerSecond:a.latencyTotal>0&&a.requestedRows>0?a.validRows*1000/a.latencyTotal:null};}
 async function inspectKey(k){const t=now();if(!time(t))throw Error('PROVIDER_METRICS_CLOCK');const day=Math.floor(t/DAY),minute=Math.floor(t/MINUTE),[rows,recent]=await storage.transaction(async tx=>(await readPair(tx,[prefix+k,'provider-quality-minute-v1:'+k])).map(x=>x??[]));const past=n=>rows.filter(r=>r.day<day&&r.day>=day-n);const window=n=>{const r=past(n);return {...summary(r),sampleDays:r.length,averageStarts:r.length?r.reduce((s,x)=>s+x.started,0)/r.length:null};};const short=n=>summary(recent.filter(r=>r.day<=minute&&r.day>minute-n));return {recent5:short(5),recent30:short(30),recent60:short(60),today:summary(rows.filter(r=>r.day===day)),last7:window(7),last30:window(30),pending:queue.length,dropped,writeFailures};}
 async function inspect(provider,operation){const k=`${provider}:${operation}`;if(!allowed.has(k))throw Error('PROVIDER_METRICS_INPUT');return inspectKey(k);}
 async function inspectScope(provider,operation,scope){const sk=scopeKey(scope),k=`${provider}:${operation}|${sk}`;if(!sk||!scoped.has(k))return null;return inspectKey(k);}
 return Object.freeze({begin,inspect,inspectScope,flush});
}
export {createProviderMetrics,BOUNDS};
export default Object.freeze({createProviderMetrics,BOUNDS});
