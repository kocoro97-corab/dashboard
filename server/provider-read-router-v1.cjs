'use strict';
// Trusted server composition only. No URLs, credentials, account operations,
// implicit permissions or network adapters. Each adapter is ONE physical read.
const {createHash}=require('node:crypto');
const {createRecovery}=require('./provider-recovery-v1.cjs');
const {gate}=require('./collection-budget-gate-v1.cjs');
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,96}$/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,48}$/.test(x);
const int=x=>Number.isSafeInteger(x)&&x>=0;
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const day=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const keys=['market','venue','listing','currency','session','basis'];
const operations=['publicQuote','publicDaily'];
// Bounded, disjoint batch-size bands; no single-quote samples are reused as batch evidence.
const batchBands=['publicQuoteBatch2to5','publicQuoteBatch6to20','publicQuoteBatch21to100'];
const batchBand=n=>batchBands[n<=5?0:n<=20?1:2];
const bandMin=[2,6,21];
const profileKeys=['operation','market','venue','currency','session','basis'];
const profileKey=r=>profileKeys.map(k=>r[k]).join('|');
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function request(input){
 if(!input||!operations.includes(input.operation)||!keys.every(k=>token(input[k]))||!['KR','US'].includes(input.market))throw Error('ROUTER_INPUT');
 const r={operation:input.operation,...Object.fromEntries(keys.map(k=>[k,input[k]]))};
 if(r.operation==='publicQuote'){if(!int(input.maxAgeMs)||input.maxAgeMs<1||input.maxAgeMs>86400000)throw Error('ROUTER_INPUT');r.maxAgeMs=input.maxAgeMs;if(input.notBefore!==undefined){if(!int(input.notBefore))throw Error('ROUTER_INPUT');r.notBefore=input.notBefore;}if(input.previousCloseAt!==undefined){if(!int(input.previousCloseAt)||input.previousCloseAt===0||!int(r.notBefore)||input.previousCloseAt>=r.notBefore||! /^(?:EQUITY:raw|INDEX:[A-Za-z0-9._-]+|FX:spot:[A-Z]{3}:[A-Z]{3}|FUTURE:continuous:[A-Za-z0-9._-]+|FUTURE:contract:\d{4}(?:0[1-9]|1[0-2]))$/.test(r.basis))throw Error("ROUTER_INPUT");r.previousCloseAt=input.previousCloseAt;}}
 else{if(!Array.isArray(input.days)||!input.days.length||input.days.length>1600||input.days.some((d,i)=>!day(d)||i>0&&d<=input.days[i-1]))throw Error('ROUTER_INPUT');r.days=[...input.days];}
 return r;
}
function valid(r,v,now){
 if(!v||!keys.every(k=>v[k]===r[k])||v.operation!==r.operation)return false;
 if(r.operation==='publicQuote')return v.observationVerified===true&&int(v.observedAt)&&v.observedAt<=now&&(r.notBefore===undefined||v.observedAt>=r.notBefore)&&now-v.observedAt<=r.maxAgeMs&&finite(v.price)&&v.price>0;
 // Whole requested series from one provider; never stitch or grant finality.
 return Array.isArray(v.rows)&&v.rows.length===r.days.length&&v.rows.every((b,i)=>b?.day===r.days[i]&&['open','high','low','close'].every(k=>finite(b[k])&&b[k]>0)&&b.high>=Math.max(b.open,b.close,b.low)&&b.low<=Math.min(b.open,b.close)&&finite(b.volume)&&b.volume>=0);
}
// Optional comparison is independently attested by the trusted adapter and exact prior-session schedule.
function quoteValue(r,v){const value={price:v.price,observedAt:v.observedAt};if(r.previousCloseAt!==undefined&&v.previousCloseVerified===true&&v.previousCloseAt===r.previousCloseAt&&finite(v.previousClose)&&v.previousClose>0){Object.assign(value,{previousClose:v.previousClose,previousCloseAt:v.previousCloseAt,previousCloseVerified:true});}return value;}
function rankWindow(summary,minSamples){return ['recent5','recent30','recent60','today','last7','last30'].map(k=>summary?.[k]).find(s=>int(s?.settled)&&s.settled>=minSamples);}
function metricRank(summary,r,minSamples){
 if(!summary||summary.dropped!==0||summary.writeFailures!==0||summary.pending!==0)return null;
 const s=rankWindow(summary,minSamples);
 if(!s||!int(s.settled)||s.settled<minSamples||!int(s.valid)||s.valid>s.settled||!int(s.started)||s.started<s.settled||!finite(s.latencyMeanMs)||s.latencyMeanMs<0)return null;
 const quality=s.valid/s.started,lat=s.latencyP95?.overflow?Math.max(60001,s.latencyMeanMs):s.latencyP95?.upperMs??s.latencyMeanMs;
 if(!finite(lat)||lat<0)return null;
 if(r.operation==='publicQuote'){
  if(s.valid===0)return 1000000+lat; // recent failures cannot be hidden by historic freshness
  if(!int(s.ageSamples)||s.ageSamples<Math.min(minSamples,s.valid)||!finite(s.ageMeanMs)||s.ageMeanMs<0)return null;
  // Histogram overflows are censored, not treated as fast observations.
  const age=s.ageP95?.overflow?Math.max(60001,s.ageMeanMs):s.ageP95?.upperMs??s.ageMeanMs;
  if(!finite(age)||age<0)return null;
  return (1-quality)*1000000+age+lat;
 }
 // Daily completeness/validation first, latency second. Both are empirical,
 // not evidence of official finality or permission.
 return (1-quality)*1000000+lat;
}
function createProviderRouter(storage,{providers,readPool,metrics,now=Date.now,timeoutMs=10000,hedgeMs=null,minSamples=5,profiles=[],evaluationMaxAgeMs=1800000,evaluationIntervalMs=300000,recoveryOptions={},beforePhysical,onPhysical}={}){
 if([beforePhysical,onPhysical].some(f=>f!==undefined&&typeof f!=='function'))throw Error('ROUTER_DISPATCH_HOOK');
 if(typeof storage?.transaction!=='function'||typeof readPool?.run!=='function'||typeof now!=='function'||!int(timeoutMs)||timeoutMs<1||timeoutMs>20000||!(hedgeMs===null||int(hedgeMs)&&hedgeMs>0&&hedgeMs<timeoutMs)||!int(minSamples)||minSamples<1||!providers||Object.keys(providers).length>64||!Array.isArray(profiles)||profiles.length>128||!int(evaluationMaxAgeMs)||evaluationMaxAgeMs<1||evaluationMaxAgeMs>86400000||!int(evaluationIntervalMs)||evaluationIntervalMs<1||evaluationIntervalMs>86400000)throw Error('ROUTER_CONFIG');
 const table=[];for(const [name,p] of Object.entries(providers)){
  if(!id(name)||!p||typeof p.read!=='function'||typeof p.verify!=='function'||typeof p.supports!=='function'||typeof p.windowsFor!=='function'||!int(p.priority)||!Array.isArray(p.operations)||!p.operations.length||p.operations.some(o=>!operations.includes(o)))throw Error('ROUTER_PROVIDER');
  table.push({...p,name,operations:[...p.operations]});
 }
 const budget=gate(storage,{now}),active=new Map(),recovery=createRecovery({...recoveryOptions,now});
 const eligible=(p,r)=>{try{return !/^nh(?:$|[-_])/i.test(p.name)&&p.operations.includes(r.operation)&&p.contract?.readAllowed===true&&p.contract?.automationAllowed===true&&p.contract?.storageAllowed===true&&int(p.contract?.validUntil)&&now()<p.contract.validUntil&&p.supports(structuredClone(r))===true;}catch{return false;}};
 // Configuration is trusted server policy; exact profiles may restrict and
 // prioritize approved providers. No profile can confer permission.
 const byName=new Map(table.map(p=>[p.name,p])),routes=new Map();
 for(const r of profiles){if(!r||!operations.includes(r.operation)||!['KR','US'].includes(r.market)||!profileKeys.every(k=>token(r[k]))||!Array.isArray(r.providers)||!r.providers.length||new Set(r.providers).size!==r.providers.length||r.providers.some(n=>!byName.get(n)?.operations.includes(r.operation))||routes.has(profileKey(r)))throw Error('ROUTER_PROFILE');routes.set(profileKey(r),[...r.providers]);}
 const defaults=Object.fromEntries(operations.map(op=>[op,table.filter(p=>p.operations.includes(op)).sort((a,b)=>a.priority-b.priority||a.name.localeCompare(b.name)).map(p=>p.name)]));
 const signature=hash([3,table.map(p=>[p.name,p.priority,p.operations,batchCapable(p)?p.batchMax:0]),[...routes],minSamples,evaluationMaxAgeMs]);
 const snapshotKey='provider-routing-evaluation-v1:'+signature;
 let snapshot=null,refreshing=null;
 const batchNames=band=>defaults.publicQuote.filter(n=>batchCapable(byName.get(n))&&byName.get(n).batchMax>=bandMin[batchBands.indexOf(band)]);
 const statOk=x=>x&&((x.rank===null&&x.latency===null)||(finite(x.rank)&&x.rank>=0&&finite(x.latency)&&x.latency>=0));
 const listOk=(list,names)=>Array.isArray(list)&&list.length===names.length&&new Set(list.map(x=>x?.name)).size===names.length&&list.every(x=>names.includes(x?.name)&&statOk(x));
 const batchListOk=(list,names)=>listOk(list,names)&&list.every(x=>x.rank===null?x.meanRows===null&&x.throughput===null:finite(x.meanRows)&&x.meanRows>=2&&x.meanRows<=100&&(x.throughput===null||finite(x.throughput)&&x.throughput>0));
 function usable(s){return s?.signature===signature&&int(s.at)&&s.at<=now()&&now()-s.at<=evaluationMaxAgeMs&&operations.every(op=>listOk(s.lists?.[op],defaults[op]))&&[...routes].every(([key,names])=>listOk(s.scoped?.[key],names))&&batchBands.every(b=>batchListOk(s.batch?.[b],batchNames(b)))&&[...routes].filter(([k])=>k.startsWith('publicQuote|')).every(([k,names])=>batchBands.every(b=>batchListOk(s.batchScoped?.[k]?.[b],names.filter(n=>batchNames(b).includes(n)))));}
 // Host calls restore and refresh independently of foreground reads. Failed or
 // stalled evaluation never clears the previous usable snapshot. No probe I/O.
 async function restoreEvaluation(){try{const s=await storage.transaction(tx=>tx.get(snapshotKey));if(!usable(s)||snapshot&&snapshot.at>=s.at)return false;snapshot=structuredClone(s);return true;}catch{return false;}}
 function refreshEvaluation(){if(refreshing)return refreshing;refreshing=(async()=>{try{
  const at=now();if(!int(at))return false;
  async function evaluate(names,op,scope){return Promise.all(names.map(async name=>{
   const summary=scope?await metrics?.inspectScope?.(name,op,scope):await metrics?.inspect(name,op),rank=metricRank(summary,{operation:op},minSamples);let latency=null;
   if(rank!==null){const s=rankWindow(summary,minSamples);latency=s.latencyP95?.overflow?Math.max(60001,s.latencyMeanMs):s.latencyP95?.upperMs??s.latencyMeanMs;}
   return {name,rank,latency};}));}
  const lists=Object.fromEntries(await Promise.all(operations.map(async op=>[op,await evaluate(defaults[op],op)])));
  const scoped={};for(const [key,names] of routes){const scope=Object.fromEntries(profileKeys.map((k,i)=>[k,key.split('|')[i]]));scoped[key]=await evaluate(names,scope.operation,scope);}
  // Optional telemetry pairs may not be provisioned yet. Never substitute single
  // latency or aggregate data for an explicitly scoped batch estimate.
  async function evaluateBatch(names,band,scope){return Promise.all(names.map(async name=>{
   let summary;try{summary=scope?await metrics?.inspectScope?.(name,band,scope):await metrics?.inspect(name,band);}catch{}
   const s=rankWindow(summary,minSamples),rank=metricRank(summary,{operation:'publicQuote'},minSamples);
   const min=bandMin[batchBands.indexOf(band)],max=[5,20,100][batchBands.indexOf(band)];
   const meanRows=s?.requestedRows/s?.settled;
   if(rank===null||!int(s?.requestedRows)||!int(s?.validRows)||s.validRows>s.requestedRows||s.requestedRows<s.settled*min||s.requestedRows>s.settled*max||!finite(meanRows)||meanRows<min||meanRows>max)return {name,rank:null,latency:null,meanRows:null,throughput:null};
   const latency=s.latencyP95?.overflow?Math.max(60001,s.latencyMeanMs):s.latencyP95?.upperMs??s.latencyMeanMs;
   const throughput=s.latencyMeanMs>0&&s.validRows>0?s.validRows*1000/(s.latencyMeanMs*s.settled):null;
   return {name,rank,latency,meanRows,throughput};}));}
  const batch=Object.fromEntries(await Promise.all(batchBands.map(async b=>[b,await evaluateBatch(batchNames(b),b)])));
  const batchScoped={};for(const [key,names] of routes){if(!key.startsWith('publicQuote|'))continue;const scope=Object.fromEntries(profileKeys.map((k,i)=>[k,key.split('|')[i]]));batchScoped[key]=Object.fromEntries(await Promise.all(batchBands.map(async b=>[b,await evaluateBatch(names.filter(n=>batchNames(b).includes(n)),b,scope)])));}
  const candidate={signature,at,lists,scoped,batch,batchScoped};if(!usable(candidate))return false;
  const saved=await storage.transaction(async tx=>{const old=await tx.get(snapshotKey);if(usable(old)&&old.at>at)return old;await tx.put(snapshotKey,candidate);return candidate;});
  if(!usable(saved)||snapshot&&snapshot.at>saved.at)return false;snapshot=structuredClone(saved);return true;
 }catch{return false;}})().finally(()=>{refreshing=null;});return refreshing;}
 // Call from the existing scheduler, never from read().
 function refreshIfDue(){if(snapshot&&snapshot.at<=now()&&now()-snapshot.at<Math.min(evaluationIntervalMs,evaluationMaxAgeMs))return Promise.resolve(false);return refreshEvaluation();}
 function ranked(r,{details=false}={}){
  const order=routes.get(profileKey(r))??defaults[r.operation];
  const fresh=snapshot&&snapshot.at<=now()&&now()-snapshot.at<=evaluationMaxAgeMs;
  const exact=fresh?snapshot.scoped?.[profileKey(r)]:null;
  const stats=exact?.some(x=>x.rank!==null)?exact:fresh?snapshot.lists[r.operation]:[];
  // Evaluation is operation-level evidence, not a fabricated market-specific
  // benchmark. Explicit profiles preserve per-item eligibility and fallback.
  const index=new Map(stats.map(x=>[x.name,x]));
  const candidates=order.filter(n=>eligible(byName.get(n),r)&&recovery.available(n));
  const a=[];for(const name of candidates){const x=index.get(name),p=byName.get(name);let l=null;try{l=readPool.load?.(name);}catch{}
   const known=x?.rank!=null,lat=x?.latency??null;
   const validLoad=l&&int(l.limit)&&l.limit>0&&int(l.active)&&int(l.queued)&&int(l.maxQueue)&&l.maxQueue>0;
   const full=validLoad&&l.queued>=l.maxQueue;
   const waves=validLoad?Math.floor((l.active+l.queued)/l.limit):0;
   // Use measured p95 as an advisory queue cost only when available. Unknown
   // data cannot be promoted as fast. Saturation is considered across operations.
   const score=known?x.rank+waves*lat:null;
   const reservePressure=l?.resource&&finite(l.resource.headroom)&&l.resource.headroom<=0;
   a.push({p,score,full,reservePressure:!!reservePressure,waves,order:order.indexOf(name)});
  }
  const sorted=a.sort((a,b)=>Number(a.full)-Number(b.full)||Number(a.reservePressure)-Number(b.reservePressure)||(a.score!==null&&b.score!==null?a.score-b.score:a.score!==null?-1:b.score!==null?1:a.waves-b.waves)||a.order-b.order);return details?sorted:sorted.map(x=>x.p);
 }
 async function attempt(p,r,signal,{priority=1,probe=false,dispatchGuard}={}){
  const requestKey=hash(['provider-router-v1',p.name,r]);
  return readPool.run(p.name,async(inner,markDispatch)=>{
   if(inner.aborted||!eligible(p,r))throw Error('ROUTER_HELD');
   const windows=structuredClone(await p.windowsFor(structuredClone(r)));
   if(inner.aborted||!eligible(p,r)||!Array.isArray(windows)||!windows.length||windows.some(w=>w?.cost!==1))throw Error('ROUTER_HELD');
   const claim=await budget.reserve({requestKey,kind:'quote',sessionEnd:Math.min(...windows.map(w=>w.end),p.contract.validUntil),windows});
   if(claim.status!=='reserved')throw Error('ROUTER_HELD');
   let finish,health,failed=true,quality='unknown',observedAt,transportFailure=false;
   try{
    if(inner.aborted||now()>=claim.until||!eligible(p,r))throw Error('ROUTER_HELD');
    if(beforePhysical&&await beforePhysical(p.name,[structuredClone(r)],{signal:inner})!==true)throw Error('ROUTER_HELD');
    if(dispatchGuard&&await dispatchGuard({signal:inner})!==true)throw Error('ROUTER_HELD');
    if(inner.aborted||now()>=claim.until||!eligible(p,r))throw Error('ROUTER_HELD');
    health=recovery.begin(p.name,{probe});if(!health)throw Error('ROUTER_RECOVERY_HELD');
    markDispatch();try{onPhysical?.(p.name,1);}catch{}try{finish=metrics?.begin(p.name,r.operation,r);}catch{}
    let raw;try{raw=await p.read(structuredClone(r),{signal:inner});}catch(e){transportFailure=!inner.aborted;throw e;}failed=false;
    if(inner.aborted||now()>=claim.until||!eligible(p,r))throw Error('ROUTER_HELD');
    const verified=await p.verify(structuredClone(r),structuredClone(raw),{signal:inner});
    if(inner.aborted||now()>=claim.until||!eligible(p,r))throw Error('ROUTER_HELD');
    if(verified!==true||!valid(r,raw,now())){quality='invalid';throw Error('ROUTER_INVALID');}
    quality='valid';observedAt=r.operation==='publicQuote'?raw.observedAt:undefined;
    // Canonical envelope only; never expose provider raw extras or claim finality.
    const value=r.operation==='publicQuote'?quoteValue(r,raw): {rows:raw.rows.map(b=>Object.fromEntries(['day','open','high','low','close','volume'].map(k=>[k,b[k]])))};
    return {status:'observation',provider:p.name,request:structuredClone(r),value};
   }finally{health?.(quality==='valid'?'valid':transportFailure?'failure':'neutral');try{finish?.({failed,cancelled:inner.aborted,quality,verifiedObservation:quality==='valid'&&r.operation==='publicQuote',observedAt});}catch{}await budget.settle(requestKey,claim.fence);}
  },{signal,requestKey,trackPhysical:true,priority});
 }
 async function readOne(r,{signal,exclude,only,priority=1,dispatchGuard}={}){
  if(signal?.aborted)return {status:'held'};
  const c=new AbortController();let timer,hedgeTimer;const stop=()=>c.abort();signal?.addEventListener('abort',stop,{once:true});if(signal?.aborted)stop();
  try{return await new Promise(resolve=>{
   let done=false,next=0,inflight=0,candidates=[];
   const finish=v=>{if(done)return;done=true;clearTimeout(hedgeTimer);resolve(v);c.abort();};
   c.signal.addEventListener('abort',()=>finish({status:'held'}),{once:true});if(c.signal.aborted){finish({status:'held'});return;}
   timer=setTimeout(()=>finish({status:'held'}),timeoutMs);
   function launch(){if(done||next>=candidates.length)return;const p=candidates[next++];inflight++;attempt(p,r,c.signal,{priority,dispatchGuard}).then(v=>{if(!done&&!c.signal.aborted)finish(v);},()=>{inflight--;if(done)return;if(next<candidates.length)launch();else if(!inflight)finish({status:'held'});});}
   try{candidates=ranked(r).filter(p=>p.name!==exclude&&(only===undefined||p.name===only)).slice(0,exclude!==undefined||only!==undefined?1:2);if(!candidates.length){finish({status:'held'});return;}launch();if(r.operation==='publicQuote'&&hedgeMs!==null&&candidates.length>1)hedgeTimer=setTimeout(()=>{if(!done&&next===1)launch();},hedgeMs);}catch{finish({status:'held'});}
  });}finally{clearTimeout(timer);clearTimeout(hedgeTimer);signal?.removeEventListener('abort',stop);}
 }
 // Exact in-flight sharing only. Each caller can leave independently; no
 // batching delay is introduced on the foreground read path.
 function entry(r,priority,k=hash(r)){let e=active.get(k);if(e)return [e,false];
  if(active.size>=4096)throw Error('ROUTER_CAPACITY');
  const controller=new AbortController();let resolve;const promise=new Promise(f=>resolve=f);
  e={r,k,priority,controller,promise,subscribers:0,done:false,finish(v){if(e.done)return;e.done=true;e.outcome=v.status;clearTimeout(e.timer);if(active.get(k)===e)active.delete(k);resolve(v);controller.abort();}};
  active.set(k,e);e.timer=setTimeout(()=>e.finish({status:'held'}),timeoutMs);return [e,true];
 }
 function subscribe(e,signal){if(signal?.aborted)return Promise.resolve({status:'held'});e.subscribers++;return new Promise(resolve=>{let done=false;const finish=v=>{if(done)return;done=true;signal?.removeEventListener('abort',cancel);e.subscribers--;resolve(structuredClone(v));if(!e.subscribers&&!e.done)e.finish({status:'held'});};const cancel=()=>finish({status:'held'});signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();else e.promise.then(finish);});}
 function single(e,exclude,only){if(e.done)return;readOne(e.r,{signal:e.controller.signal,exclude,only,priority:e.priority}).then(v=>e.finish(v),()=>e.finish({status:'held'}));}
 function batchCapable(p){return p&&p.contract?.batchAllowed===true&&typeof p.readBatch==='function'&&typeof p.batchWindowsFor==='function'&&int(p.batchMax)&&p.batchMax>=2&&p.batchMax<=100;}
 // Only a trusted, explicitly enabled, one-physical-call batch adapter may
 // group homogeneous quotes. Quota cost is adapter policy (credits may differ
 // from physical requests). Never use batch data to assert daily finality.
 // Only optimize a homogeneous group that fits in one explicitly permitted
 // batch. Larger groups keep the existing capped chunking path. Estimate total
 // completion, not merely per-call latency; do not claim an unmeasured speed.
 function measuredGroup(entries){
  if(entries.length<2||entries.length>100||!snapshot||snapshot.at>now()||now()-snapshot.at>evaluationMaxAgeMs)return null;
  const r=entries[0].r,band=batchBand(entries.length),key=profileKey(r);
  const scoped=routes.has(key),stats=scoped?snapshot.batchScoped[key]?.[band]:snapshot.batch[band];
  const choices=ranked(r,{details:true}),candidates=[];
  for(const x of choices){const p=x.p;if(!entries.every(e=>eligible(p,e.r)))continue;
   const b=stats?.find(s=>s.name===p.name);if(!batchCapable(p)||entries.length>p.batchMax||b?.rank==null)continue;
   // A batch band contains different sizes. Scale up conservatively for a
   // larger request, never assume a smaller group will be faster than p95.
   const latency=Math.max(b.latency*Math.max(1,entries.length/b.meanRows),b.throughput?entries.length*1000/b.throughput:0);
   candidates.push({...x,score:Math.max(0,b.rank-b.latency)+(1+x.waves)*latency,batch:true});
  }
  if(!candidates.length)return null;
  // Compare with the existing best individual route only when all entries
  // would use it and measured single-call latency is available.
  const first=choices[0];if(first?.score!=null&&entries.every(e=>ranked(e.r)[0]?.name===first.p.name)){
   const single= (scoped?snapshot.scoped[key]?.find(x=>x.name===first.p.name):snapshot.lists.publicQuote.find(x=>x.name===first.p.name));
   if(single?.rank!=null){let limit=1;try{const l=readPool.load?.(first.p.name);if(int(l?.limit)&&l.limit>0)limit=l.limit;}catch{}
    candidates.push({...first,score:Math.max(0,single.rank-single.latency)+(first.waves+Math.ceil(entries.length/limit))*single.latency,batch:false});}
  }
  return candidates.sort((a,b)=>Number(a.full)-Number(b.full)||Number(a.reservePressure)-Number(b.reservePressure)||a.score-b.score||a.order-b.order)[0];
 }
 function launchBatch(p,entries){const c=new AbortController();const allDone=()=>{if(entries.every(e=>e.done)&&entries.some(e=>e.outcome==='held'))c.abort();};for(const e of entries)e.controller.signal.addEventListener('abort',allDone,{once:true});
  const requests=entries.map(e=>e.r),requestKey=hash(['provider-router-batch-v1',p.name,requests.map(hash).sort()]);
  const fallback=e=>{if(!e.done)single(e,p.name);};
  readPool.run(p.name,async(inner,markDispatch)=>{
   if(inner.aborted||!batchCapable(p)||entries.some(e=>e.done||!eligible(p,e.r)))throw Error('ROUTER_BATCH_HELD');
   const windows=structuredClone(await p.batchWindowsFor(structuredClone(requests)));
   if(inner.aborted||!batchCapable(p)||entries.some(e=>e.done||!eligible(p,e.r))||!Array.isArray(windows)||!windows.length||windows.some(w=>!int(w?.cost)||w.cost<1))throw Error('ROUTER_BATCH_HELD');
   const claim=await budget.reserve({requestKey,kind:'quote',sessionEnd:Math.min(...windows.map(w=>w.end),p.contract.validUntil),windows});if(claim.status!=='reserved')throw Error('ROUTER_BATCH_HELD');
   let finish,finishBand,health,quality='unknown',failed=true,transportFailure=false,validRows=0,worstObservedAt;
   try{if(inner.aborted||now()>=claim.until||!batchCapable(p)||entries.some(e=>e.done||!eligible(p,e.r)))throw Error('ROUTER_BATCH_HELD');
    if(beforePhysical&&await beforePhysical(p.name,structuredClone(requests),{signal:inner})!==true)throw Error('ROUTER_BATCH_HELD');
    if(inner.aborted||now()>=claim.until||!batchCapable(p)||entries.some(e=>e.done||!eligible(p,e.r)))throw Error('ROUTER_BATCH_HELD');
    health=recovery.begin(p.name);if(!health)throw Error('ROUTER_RECOVERY_HELD');
    markDispatch();try{onPhysical?.(p.name,1);}catch{}try{finish=metrics?.begin(p.name,'publicQuoteBatch',requests[0]);}catch{}try{finishBand=metrics?.begin(p.name,batchBand(requests.length),requests[0]);}catch{}
    let raw;try{raw=await p.readBatch(structuredClone(requests),{signal:inner});}catch(e){transportFailure=!inner.aborted;throw e;}failed=false;
    if(inner.aborted||now()>=claim.until||!Array.isArray(raw)||raw.length>requests.length)throw Error('ROUTER_BATCH_INVALID');
    const index=new Map();for(const v of raw){const match=entries.find(e=>keys.every(k=>e.r[k]===v?.[k])&&v.operation===e.r.operation);if(!match||index.has(match.k))throw Error('ROUTER_BATCH_INVALID');index.set(match.k,v);}
    const checks=await Promise.all(entries.map(async e=>{if(e.done)return false;const v=index.get(e.k);try{if(!v||!valid(e.r,v,now())||!eligible(p,e.r)||await p.verify(structuredClone(e.r),structuredClone(v),{signal:e.controller.signal})!==true||e.done||inner.aborted||now()>=claim.until||!eligible(p,e.r)||!valid(e.r,v,now())){fallback(e);return false;}validRows++;worstObservedAt=worstObservedAt===undefined?v.observedAt:Math.min(worstObservedAt,v.observedAt);e.finish({status:'observation',provider:p.name,request:structuredClone(e.r),value:quoteValue(e.r,v)});return true;}catch{fallback(e);return false;}}));quality=checks.every(Boolean)?'valid':'invalid';
   }finally{health?.(quality==='valid'?'valid':transportFailure?'failure':'neutral');const report={failed,cancelled:inner.aborted&&quality!=='valid',quality,requestedRows:requests.length,validRows,verifiedObservation:quality==='valid',observedAt:worstObservedAt};try{finish?.(report);}catch{}try{finishBand?.(report);}catch{}await budget.settle(requestKey,claim.fence);}
  },{signal:c.signal,requestKey,trackPhysical:true,priority:Math.max(...entries.map(e=>e.priority))}).catch(()=>{for(const e of entries)fallback(e);}).finally(()=>{for(const e of entries)e.controller.signal.removeEventListener('abort',allDone);});
 }
 function readMany(inputs,{signal,priority=1}={}){if(!int(priority)||priority>2||!Array.isArray(inputs)||inputs.length>500)throw Error('ROUTER_BATCH_INPUT');const rs=inputs.map(request);if(signal?.aborted)return Promise.resolve(rs.map(()=>({status:'held'})));const fresh=[],subscriptions=[];
  for(const r of rs){let e,isNew;try{[e,isNew]=entry(r,priority);}catch{subscriptions.push(Promise.resolve({status:'held'}));continue;}subscriptions.push(subscribe(e,signal));if(isNew)fresh.push(e);}
  const homogeneous=new Map(),handled=new Set();for(const e of fresh){if(e.r.operation!=='publicQuote')continue;const k=JSON.stringify([profileKey(e.r),e.r.maxAgeMs,e.r.notBefore??null]);if(!homogeneous.has(k))homogeneous.set(k,[]);homogeneous.get(k).push(e);}
  for(const entries of homogeneous.values()){let choice;try{choice=measuredGroup(entries);}catch{}if(!choice)continue;for(const e of entries)handled.add(e);if(choice.batch)launchBatch(choice.p,entries);else for(const e of entries)single(e);}
  const groups=new Map();for(const e of fresh){if(handled.has(e))continue;let p;try{p=ranked(e.r)[0];}catch{}if(e.r.operation!=='publicQuote'||!batchCapable(p)){single(e);continue;}const k=JSON.stringify([p.name,profileKey(e.r),e.r.maxAgeMs,e.r.notBefore??null]);if(!groups.has(k))groups.set(k,{p,entries:[]});groups.get(k).entries.push(e);}
  for(const {p,entries} of groups.values())for(let i=0;i<entries.length;i+=p.batchMax){const a=entries.slice(i,i+p.batchMax);if(a.length===1)single(a[0]);else launchBatch(p,a);}
  return Promise.all(subscriptions);
 }
 async function read(input,opts){return (await readMany([input],opts))[0];}
 // Host may offer an actual needed public request for a stale or recovering
 // approved provider. No synthetic health endpoint, no automatic extra call.
 async function checkRecovery(input,name,{signal}={}){const r=request(input),p=byName.get(name);if(!p||!eligible(p,r)||!(routes.get(profileKey(r))??defaults[r.operation]).includes(name)||!recovery.due(name)||signal?.aborted)return {status:'held'};
  const l=readPool.load?.(name);if(l&&(l.queued>0||l.active>=l.limit||l.resource?.headroom<=0))return {status:'held'};
  const c=new AbortController(),abort=()=>c.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();let timer;
  try{return await Promise.race([attempt(p,r,c.signal,{priority:0,probe:true}).catch(()=>({status:'held'})),new Promise(resolve=>{timer=setTimeout(()=>{c.abort();resolve({status:'held'});},timeoutMs);})]);}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);c.abort();}}
 // Trusted daily host only. Ranking does not dispatch or authorize storage.
 function rankDaily(input){const r=request(input);if(r.operation!=='publicDaily')throw Error('DAILY_SCOPE');return ranked(r).map(p=>p.name);}
 function readDailyFrom(input,provider,{signal,priority=1,dispatchGuard}={}){
  const r=request(input);if(r.operation!=='publicDaily'||!id(provider)||!int(priority)||priority>2)throw Error('DAILY_SCOPE');
  if(signal?.aborted)return Promise.resolve({status:'held'});
  // A job-specific authority gate may not be shared with another caller.
  // The existing pool/budget still enforce one physical request key.
  if(dispatchGuard!==undefined){
   if(typeof dispatchGuard!=='function')throw Error('DAILY_DISPATCH_GUARD');
   return readOne(r,{signal,only:provider,priority,dispatchGuard});
  }
  // Do not join a generic fallback or a different source's series.
  const [e,fresh]=entry(r,priority,hash(['daily-source-v1',provider,r])),result=subscribe(e,signal);
  if(fresh)single(e,undefined,provider);
  return result;
 }
 return Object.freeze({read,readMany,rankDaily,readDailyFrom,restoreEvaluation,refreshEvaluation,refreshIfDue,checkRecovery});
}
module.exports=Object.freeze({createProviderRouter});
