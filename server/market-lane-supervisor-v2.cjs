'use strict';
// Trusted host only. Independent durable lane claims; shared execution budget.
// A non-cooperative callback retains only its own lane claim until confirmed stopped.
const {randomUUID}=require('node:crypto');
const {performance}=require('node:perf_hooks');
const integer=(n,min=0)=>Number.isSafeInteger(n)&&n>=min;
const nameOk=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,48}$/.test(s);
const stateKey='market-lane-supervisor-v2:budget';
const laneKey=s=>'market-lane-supervisor-v2:lane:'+s;
function createLaneSupervisor(storage,{lanes,now=Date.now}={}){
 if(typeof storage?.transaction!=='function'||typeof now!=='function'||!lanes||!Object.keys(lanes).length||Object.keys(lanes).length>32)throw Error('LANE_CONFIG');
 const config=new Map(Object.entries(lanes));for(const [name,c] of config)if(!nameOk(name)||!['close','ordinary'].includes(c?.kind)||typeof c.run!=='function'||!integer(c.maxMs,1)||c.maxMs>300000||!integer(c.gapMs,1)||!integer(c.failureMs,c.gapMs))throw Error('LANE_CONFIG');
 const clock=()=>{const t=now();if(!integer(t))throw Error('LANE_CLOCK');return t;};
 function checkWindow(w){if(!w||!integer(w.start)||!integer(w.end)||w.end<=w.start||!integer(w.limitMs,1)||!integer(w.closeReserveMs)||w.closeReserveMs>w.limitMs)throw Error('LANE_WINDOW');}
 async function claim(name,w){checkWindow(w);const c=config.get(name);return storage.transaction(async tx=>{const t=clock(),r=await tx.get(laneKey(name)),prior=await tx.get(stateKey);if(r&&(!['running','complete','failed','interrupted','recovered'].includes(r.status)||!integer(r.nextAt)||!integer(r.startedAt)||typeof r.id!=='string'))throw Error('LANE_STATE');if(r?.status==='running')return {status:'busy'};if(r&&t<r.nextAt)return {status:'cooldown'};if(t<w.start||t>=w.end||c.maxMs>w.end-t)return {status:'window-hold'};if(prior){checkWindow(prior);if(!integer(prior.used)||prior.used>prior.limitMs)throw Error('LANE_STATE');}const same=prior?.start===w.start&&prior?.end===w.end;if(prior&&!same&&w.start<prior.end)return {status:'window-conflict'};if(same&&(prior.limitMs!==w.limitMs||prior.closeReserveMs!==w.closeReserveMs))return {status:'policy-conflict'};const used=same?prior.used:0,cap=c.kind==='close'?w.limitMs:w.limitMs-w.closeReserveMs;if(c.maxMs>cap-used)return {status:'time-budget-hold'};const id=randomUUID();await tx.put(stateKey,{...w,used:used+c.maxMs});await tx.put(laneKey(name),{id,status:'running',startedAt:t,nextAt:t+c.gapMs,windowStart:w.start,windowEnd:w.end,reserved:c.maxMs});return {status:'claimed',id};});}
 async function finish(name,id,status,elapsed){const c=config.get(name);return storage.transaction(async tx=>{const r=await tx.get(laneKey(name));if(r?.id!==id||r.status!=='running')return false;const t=clock(),b=await tx.get(stateKey); // Refund only measured, normally completed work, not interrupted/ambiguous work.
 if(status==='complete'&&b?.start===r.windowStart&&b?.end===r.windowEnd&&integer(elapsed,1)&&elapsed<=r.reserved){const used=b.used-(r.reserved-elapsed);if(!integer(used))throw Error('LANE_STATE');await tx.put(stateKey,{...b,used});}
 await tx.put(laneKey(name),{...r,status,elapsedMs:elapsed??null,nextAt:Math.max(r.nextAt,t+(status==='complete'?c.gapMs:c.failureMs))});return true;});}
 async function run(name,w,{signal}={}){const c=config.get(name);if(!c)throw Error('LANE_UNKNOWN');if(signal?.aborted)return {status:'cancelled'};const a=await claim(name,structuredClone(w));if(a.status!=='claimed')return a;const ctrl=new AbortController(),start=performance.now();let resolve;const stopped=new Promise(r=>resolve=r);const abort=()=>{ctrl.abort();resolve({status:'interrupted'});};signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();const timer=setTimeout(abort,c.maxMs);
 const work=(async()=>{let status='failed',settled=false;try{if(ctrl.signal.aborted)return {status:status='interrupted'};const result=await c.run({signal:ctrl.signal,runId:a.id});if(ctrl.signal.aborted||performance.now()-start>=c.maxMs)return {status:status='interrupted'};settled=result?.settled===true;const p=result?.projectionReport;
 const report=p&&['recorded','unconfirmed','failed','not-run'].includes(p.receiptRecording)&&
 [p.storeConfirmed,p.storeUnconfirmed].every(x=>Number.isInteger(x)&&x>=0&&x<=12)&&typeof p.projectionUnverified==='boolean'?
 {receiptRecording:p.receiptRecording,storeConfirmed:p.storeConfirmed,storeUnconfirmed:p.storeUnconfirmed,projectionUnverified:p.projectionUnverified}:null;
 return {status:status=result?.complete===true?'complete':'failed',...(report?{projectionReport:report}:{})};}catch{return {status:status=ctrl.signal.aborted?'interrupted':'failed'};}finally{const elapsed=Math.max(1,Math.ceil(performance.now()-start));if(!await finish(name,a.id,status,settled?elapsed:null))throw Error('LANE_LOST');}})().catch(()=>({status:'state-unavailable'}));
 try{return await Promise.race([work,stopped]);}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}}
 async function tick(w,{signal}={}){checkWindow(w); // close claims entered first, not awaited before ordinary lane starts.
 const ordered=[...config.keys()].sort((a,b)=>Number(config.get(a).kind!=='close')-Number(config.get(b).kind!=='close'));return Object.fromEntries(await Promise.all(ordered.map(async n=>[n,await run(n,w,{signal})])));}
 async function inspect(){return storage.transaction(async tx=>({budget:await tx.get(stateKey),lanes:Object.fromEntries(await Promise.all([...config.keys()].map(async n=>[n,await tx.get(laneKey(n))])))}));}
 async function recover(name,id,{confirmStopped}={}){if(!config.has(name)||typeof confirmStopped!=='function')return false;const r=await storage.transaction(tx=>tx.get(laneKey(name)));if(r?.id!==id||r.status!=='running'||await confirmStopped(name,id)!==true)return false;return finish(name,id,'recovered');}
 return Object.freeze({tick,run,inspect,recover});
}
module.exports=Object.freeze({createLaneSupervisor});
