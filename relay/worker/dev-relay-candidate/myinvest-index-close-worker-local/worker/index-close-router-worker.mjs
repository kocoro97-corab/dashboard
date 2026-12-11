// Isolated host-only local bridge. No provider endpoints, credentials or scheduler.
import {hash} from './sha256.mjs';
import gateModule from './collection-budget-gate-v1.mjs'; const {gate}=gateModule;
import recoveryModule from './provider-recovery-v1.mjs'; const {createRecovery}=recoveryModule;
const OP='publicIndexClose';
const krxTransportStages=new Set(['signal-setup','http-5xx','deadline','cancelled','body-read','fetch-type-error','fetch-rejected']);
function safeKrxTransport(d) {
 const stage=typeof d?.stage==='string'&&krxTransportStages.has(d.stage)?d.stage:'adapter-error';
 const httpStatus=Number.isInteger(d?.httpStatus)&&d.httpStatus>=500&&d.httpStatus<=599&&stage==='http-5xx'?d.httpStatus:null;
 return {stage:stage==='http-5xx'&&httpStatus===null?'adapter-error':stage,httpStatus};
}
const phases=new Set(['preflight','awaiting-headers','response','reading-body','validating']);
const safeTrace=t=>{if(!phases.has(t?.phase))return null;const num=(v,max)=>Number.isSafeInteger(v)&&v>=0&&v<=max?v:null;return {
 phase:t.phase,startedAt:num(t.startedAt,253402300799999),stoppedAt:num(t.stoppedAt,253402300799999),
 headersMs:num(t.headersMs,60000),bodyMs:num(t.bodyMs,60000),validationMs:num(t.validationMs,60000),
 fetchInvoked:t.fetchInvoked===true,httpStatus:Number.isInteger(t.httpStatus)&&t.httpStatus>=100&&t.httpStatus<=599?t.httpStatus:null,
 bodyComplete:t.bodyComplete===true,validated:t.validated===true,timeout:t.timeout===true};};
const windows=['recent5','recent30','recent60','today','last7','last30'];
const int=n=>Number.isSafeInteger(n)&&n>=0;
const token=n=>typeof n==='string'&&/^[A-Za-z0-9_-]{1,48}$/.test(n);
const fields=['market','indexId','tradingDay','session','basis','closeAt','scheduleVersion','originalSource'];
const profile=t=>`${t.market}:${t.indexId}`;
const matching=(a,b)=>fields.every(k=>a[k]===b[k]);
const rank=s=>{if(!s||s.pending!==0||s.dropped!==0||s.writeFailures!==0)return null;const w=windows.map(k=>s[k]).find(x=>int(x?.settled)&&x.settled>=5);if(!w||!int(w.started)||w.started<w.settled||!int(w.valid)||w.valid>w.settled||!Number.isFinite(w.latencyMeanMs)||w.latencyMeanMs<0)return null;const lat=w.latencyP95?.overflow?Math.max(60001,w.latencyMeanMs):w.latencyP95?.upperMs??w.latencyMeanMs;return Number.isFinite(lat)&&lat>=0?{rank:(1-w.valid/w.started)*1000000+lat,lat,quality:w.valid/w.started}:null;};
export function createIndexCloseRouter({storage,ledger,metrics,pool,providers,routes,policyFor,authorize,now=Date.now,monotonic=()=>performance.now(),timeoutMs=10000,evaluationMaxAgeMs=1800000,sharedRecovery,admitPhysical}={}){
 if(!storage?.transaction||!ledger?.rebind||!metrics?.begin||!metrics?.inspect||!pool?.run||typeof authorize!=='function'||typeof policyFor!=='function'||!int(timeoutMs)||timeoutMs<1||timeoutMs>20000||!int(evaluationMaxAgeMs)||evaluationMaxAgeMs<1||!providers||!routes)throw Error('CONFIG_INVALID');
 const names=Object.keys(providers);if(!names.length||names.some(n=>!token(n)||/^nh(?:$|[-_])/i.test(n)||typeof providers[n].read!=='function'||typeof providers[n].windowsFor!=='function')||Object.values(routes).some(a=>!Array.isArray(a)||a.length>64||new Set(a).size!==a.length||a.some(n=>!names.includes(n))))throw Error('ROUTES_INVALID');
 const budget=gate(storage,{now}),recovery=createRecovery({now});
 const signature=hash([2,Object.entries(routes).sort(),names.slice().sort()]),snapshotKey='index-close-evaluation-v1:'+signature;
 let snapshot=null,refreshing=null;const active=new Set();
 const allowed=(op,p)=>{try{return authorize(op,structuredClone(p),now())===true;}catch{return false;}};
 const current=p=>p&&p.readAllowed===true&&p.automationAllowed===true&&p.storageAllowed===true&&p.analysisAllowed===true&&int(p.rightsValidUntil)&&p.rightsValidUntil>now()&&int(p.scheduleValidUntil)&&p.scheduleValidUntil>now()&&int(p.dueAt)&&p.dueAt<=now()&&allowed('route',p);
 const viable=(s)=>s?.signature===signature&&int(s.at)&&s.at<=now()&&now()-s.at<=evaluationMaxAgeMs&&names.every(n=>Object.hasOwn(s.ranks??{},n)&&(s.ranks[n]===null||Number.isFinite(s.ranks[n]?.rank)&&s.ranks[n].rank>=0&&Number.isFinite(s.ranks[n]?.lat)&&s.ranks[n].lat>=0&&Number.isFinite(s.ranks[n].quality)&&s.ranks[n].quality>=0&&s.ranks[n].quality<=1))&&Object.keys(routes).every(k=>routes[k].every(n=>{const v=s.publication?.[k]?.[n];return v===null||Number.isFinite(v)&&v>=0;}));
 async function refresh(){if(refreshing)return refreshing;refreshing=(async()=>{try{await metrics.flush?.();const ranks=Object.fromEntries(await Promise.all(names.map(async n=>{try{return [n,rank(await metrics.inspect(n,OP))];}catch{return [n,null];}})));const publication={};for(const [k,ns] of Object.entries(routes)){publication[k]={};for(const n of ns){let v=null;try{const a=await storage.transaction(tx=>tx.get('index-close-observation-v1:'+n+':'+k))??[];const cutoff=now()-30*86400000;const rows=a.filter(r=>Date.parse(r.day)>=cutoff&&Date.parse(r.day)<=now()&&int(r.sourcePublishDelayMs));if(new Set(rows.map(r=>r.day)).size===rows.length&&rows.length>=5)v=rows.reduce((sum,r)=>sum+r.sourcePublishDelayMs,0)/rows.length;}catch{}publication[k][n]=v;}}const s={signature,at:now(),ranks,publication};await storage.transaction(tx=>tx.put(snapshotKey,s));snapshot=s;return true;}catch{return false;}})();try{return await refreshing;}finally{refreshing=null;}}
 async function restore(){try{const s=await storage.transaction(tx=>tx.get(snapshotKey));if(!viable(s))return false;snapshot=s;return true;}catch{return false;}}
 function ranked(target){const order=routes[profile(target)]??[],s=viable(snapshot)?snapshot:null;const candidates=order.flatMap((n,i)=>{let p;try{p=policyFor(n,structuredClone(target));}catch{return [];}if(!p||p.provider!==n||!matching(p,target)||!current(p)||!recovery.available(n))return [];const l=pool.load?.(n),x=s?.ranks[n],waves=l?.limit>0?Math.floor((l.active+l.queued)/l.limit):0;return [{n,p,i,full:!!(l&&l.queued>=l.maxQueue),pressure:!!(l?.resource&&l.resource.headroom<=0),score:x?x.rank+waves*x.lat+(pool.pressure?.(n,x.lat)??0):null,quality:x?.quality??null,publish:s?.publication?.[profile(target)]?.[n]??null,waves}];});const comparePublish=candidates.length>1&&candidates.every(x=>x.publish!==null&&x.quality!==null);return candidates.sort((a,b)=>Number(a.full)-Number(b.full)||Number(a.pressure)-Number(b.pressure)||(comparePublish?(b.quality-a.quality||a.publish-b.publish):0)||(a.score!==null&&b.score!==null?a.score-b.score:a.score!==null?-1:b.score!==null?1:a.waves-b.waves)||a.i-b.i);}
 // No health probes. Cooldown is persisted for explicit Retry-After, separately from process-local breaker.
 async function cooldown(n){const v=await storage.transaction(tx=>tx.get('index-close-retry-v1:'+n));return v===undefined?0:int(v)?v:Infinity;}
 async function setCooldown(n,until){if(!int(until)||until<=now())return;await storage.transaction(async tx=>{const k='index-close-retry-v1:'+n,old=await tx.get(k);if(old!==undefined&&!int(old))throw Error('COOLDOWN_CORRUPT');await tx.put(k,Math.max(old??0,until));});}
 // Separate adapter response duration and first valid publication observation. No raw data or account fields.
 async function amendObservation(n,p,amend) {
  await storage.transaction(async tx=>{
   const k='index-close-observation-v1:'+n+':'+profile(p), a=await tx.get(k)??[];
   if(!Array.isArray(a)||a.length>64)throw Error('OBSERVATION_CORRUPT');
   const rows=a.filter(r=>r.day!==p.tradingDay), old=a.find(r=>r.day===p.tradingDay);
   const row={...(old??{day:p.tradingDay,attempts:0,notPublished:0,transportErrors:0,rateLimited:0,adapterMsTotal:0,firstSeenDelayMs:null,sourcePublishDelayMs:null})};
   amend(row); rows.push(row);
   await tx.put(k,rows.sort((a,b)=>a.day.localeCompare(b.day)).slice(-64));
  });
 }
 async function observe(n,p,outcome,httpMs,raw,diagnostic,trace) {
  await amendObservation(n,p,r=>{
   r.attempts++;
   if(n==='krx'&&trace){
    r.lastAdapterTrace=trace;
    const c={...(r.collectionEvidence??{observedAdapters:0,fetchInvoked:0,httpResponse:0,validatedResponse:0,stored:0,reused:0})};
    c.observedAdapters++;if(trace.fetchInvoked)c.fetchInvoked++;if(trace.httpStatus!==null)c.httpResponse++;if(trace.validated)c.validatedResponse++;
    if(outcome==='valid')c[raw?.reused?'reused':'stored']++;
    r.collectionEvidence=c;
   }
   r.adapterMsTotal+=httpMs;if(outcome==='not-published')r.notPublished++;
   if(outcome==='transport-error'){r.transportErrors++;if(n==='krx')r.lastTransport=safeKrxTransport(diagnostic);}
   if(outcome==='rate-limited')r.rateLimited++;
   if(raw&&r.firstSeenDelayMs===null){r.firstSeenDelayMs=raw.receivedAt-p.closeAt;r.sourcePublishDelayMs=raw.publishedAt===null?null:raw.publishedAt-p.closeAt;}
  });
 }
 const skippable=new Set(['IDENTITY_MISMATCH','TIME_INVALID','VALUE_OR_EVIDENCE_INVALID','REVISION_INVALID']);
 async function run(target,{mode='missing',signal}={}){
  if(!target||!['missing','correction'].includes(mode)||signal?.aborted)return {status:'held',reason:'INPUT_OR_CANCELLED'};
  const t=structuredClone(target),key=hash([t.market,t.indexId,t.tradingDay,t.session]);if(active.has(key))return {status:'busy'};active.add(key);
  let c,p,attempts=[],logicalCancelled=false,committed=false,reused=false,charged=false,blocked=null;
  const evidence={claimed:0,budgetReserved:0,attemptCharged:0,chargeStatus:'not-reached',adapterInvoked:0,fetchInvoked:0,httpResponse:0,validatedResponse:0,stored:0,reused:0};
  const block=(p,stage)=>{if(ledger.chargeDispatch&&p?.provider==='krx')blocked={p,stage};};
  try {
   const outcome=await execute();
   if(!ledger.chargeDispatch)return outcome;
   let blockRecord='not-applicable';
   // Cancellation and a lost charge acknowledgement are not proven pre-dispatch blocks.
   if(blocked&&!logicalCancelled&&evidence.adapterInvoked===0&&evidence.chargeStatus!=='unverified'&&current(blocked.p)){
    try{await amendObservation('krx',blocked.p,row=>{row.lastBlock={stage:blocked.stage,at:now()};});blockRecord='recorded';}
    catch{blockRecord='unverified';}
   }
   return {...outcome,collectionEvidence:{...evidence,gateOutcome:attempts.at(-1)?.status??outcome.status,blockRecord}};
  }finally{active.delete(key);}
  async function execute(){
  try{
   const candidates=ranked(t);let physical=0;const deadline=performance.now()+timeoutMs;
   for(const a of candidates){if(physical>=2||signal?.aborted||performance.now()>=deadline)break;if(!current(a.p))continue;if(await cooldown(a.n)>now()){block(a.p,'provider-cooldown');continue;}
    if(!c){p=a.p;c=await ledger.claim(p,{mode});if(c.status!=='claimed')return {...c,attempts};evidence.claimed++;}
    else{const next=await ledger.rebind(c,p,a.p);if(next.status!=='claimed')return {status:'held',reason:'ROUTE_REBIND_DENIED',attempts};c=next;p=a.p;}
    const ctrl=new AbortController(),abort=()=>ctrl.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)ctrl.abort();const timer=setTimeout(abort,Math.max(0,deadline-performance.now()));
    let result;
    try{result=await pool.run(a.n,async(inner,markDispatch)=>{
     if(inner.aborted||performance.now()>=deadline){block(p,'router-deadline');return {status:'held'};}
     if(!current(p))return {status:'held'};
     if(!recovery.available(a.n)){block(p,'local-breaker');return {status:'held'};}
     if(await cooldown(a.n)>now()){block(p,'provider-cooldown');return {status:'held'};}
     const requestKey=hash([key,a.n,mode]);let reservation;try{reservation=await budget.reserve({requestKey,kind:mode==='missing'?'close':'quote',sessionEnd:Math.min(c.lease,p.rightsValidUntil,p.scheduleValidUntil),windows:providers[a.n].windowsFor(structuredClone(p))});}catch{block(p,'budget-unverified');return {status:'budget-invalid'};}if(reservation.status!=='reserved'){block(p,'budget-gate');return {status:reservation.status};}evidence.budgetReserved++;
     let health,durableHealth,finish,outcome='held',raw=null,httpMs=0,dispatched=false,verified=null,diagnostic,trace;
     try{if(inner.aborted||!current(p)||now()>=reservation.until)return {status:'held'};if(sharedRecovery){durableHealth=await sharedRecovery.begin(a.n);if(!durableHealth){block(p,'shared-breaker');return {status:'busy'};}}health=recovery.begin(a.n);if(!health){block(p,'local-breaker');return {status:'held'};}if(inner.aborted||!current(p)||now()>=reservation.until)return {status:'held'};const deferredCharge=!!ledger.chargeDispatch&&!charged;
     if(!deferredCharge&&ledger.authorizedForDispatch&&!await ledger.authorizedForDispatch(c,p))return {status:'denied'};
     if(admitPhysical&&admitPhysical()!==true){block(p,'platform-gate');return {status:'platform-hold'};}
     if(inner.aborted||performance.now()>=deadline||now()>=reservation.until||!current(p))return {status:'held'};
     if(deferredCharge){
      evidence.chargeStatus='unverified';
      if(!await ledger.chargeDispatch(c,p)){evidence.chargeStatus='not-applied';block(p,'ledger-gate');return {status:'denied'};}
      charged=true;evidence.attemptCharged++;evidence.chargeStatus='confirmed';
     }
     // The write may have committed even when its response is lost or the deadline expires:
     // never refund an ambiguous attempt, nor proceed after cancellation.
     if(inner.aborted||performance.now()>=deadline||now()>=reservation.until||!current(p))return {status:'held'};
     markDispatch();physical++;dispatched=true;evidence.adapterInvoked++;try{finish=metrics.begin(a.n,OP);}catch{}const start=monotonic();let r;
      try{r=await providers[a.n].read(structuredClone(p),inner,a.n==='krx'?t=>{trace=safeTrace(t);}:undefined);}catch{r={status:'transport-error'};}httpMs=Math.max(0,Math.ceil(monotonic()-start));if(trace?.fetchInvoked)evidence.fetchInvoked++;if(trace&&trace.httpStatus!==null)evidence.httpResponse++;if(trace?.validated)evidence.validatedResponse++;
      if(inner.aborted){outcome='cancelled';return {status:'cancelled'};}
      if(!current(p)){outcome='denied';return {status:'denied'};}
      if(r?.status==='rate-limited'){outcome='rate-limited';await setCooldown(a.n,int(r.retryAfterAt)&&r.retryAfterAt>now()?r.retryAfterAt:now()+300000);return {status:outcome};}
      if(['not-published','transport-error','denied','platform-hold'].includes(r?.status)){outcome=r.status;if(a.n==='krx'&&outcome==='transport-error')diagnostic=r.diagnostic;return {status:outcome};}
      if(r?.status!=='observation'){outcome='invalid';return {status:'invalid'};}
      raw=r.raw;const v=await ledger.publish(c,raw,p,{signal:inner});
      if(['published','duplicate'].includes(v.status)){committed=true;reused=v.status==='duplicate';evidence[reused?'reused':'stored']++;outcome='valid';verified=raw;return v;}
      outcome=skippable.has(v.reason)?'invalid':'hold';return {status:outcome,reason:v.reason};
     }finally{health?.(outcome==='valid'?'valid':outcome==='transport-error'?'failure':'neutral');try{await durableHealth?.(outcome==='valid'?'valid':outcome==='transport-error'?'failure':'neutral');}catch{}try{finish?.({failed:outcome==='transport-error',cancelled:outcome==='cancelled'||inner.aborted,quality:outcome==='valid'?'valid':outcome==='invalid'?'invalid':'unknown'});}catch{}try{if(dispatched)await observe(a.n,p,outcome,httpMs,verified?{...verified,reused}:null,diagnostic,trace);}catch{}await budget.settle(requestKey,reservation.fence);}
    },{signal:ctrl.signal,requestKey:hash([key,a.n,mode]),trackPhysical:true,priority:mode==='missing'?2:1});}catch{logicalCancelled=true;return {status:'held',reason:'POOL_OR_TIMEOUT_UNSETTLED',attempts};}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
    attempts.push({provider:a.n,status:result.status});
    if(['published','duplicate'].includes(result.status))return {...result,attempts};
    if(!['transport-error','not-published','rate-limited','invalid','budget-hold','busy','recent-attempt','window-hold'].includes(result.status))return {status:'held',reason:result.reason??result.status,attempts};
   }
   return {status:'held',reason:c?'NO_VALID_CLOSE':'NO_ELIGIBLE_PROVIDER',attempts};
  }catch{return {status:'held',reason:'HOST_OR_STORAGE_FAILURE',attempts};}finally{if(c?.status==='claimed'&&!logicalCancelled&&!committed){try{await ledger.fail(c,p);}catch{}}}
  }
 }
 return Object.freeze({run,refresh,restore,ranked:target=>ranked(target).map(x=>x.n),observationHistory:(n,t)=>storage.transaction(tx=>tx.get('index-close-observation-v1:'+n+':'+profile(t))),recoveryState:n=>recovery.inspect(n)});
}
