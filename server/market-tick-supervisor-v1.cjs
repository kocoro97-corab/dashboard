'use strict';
// Private host entrypoint. No timer, network, credentials or public route.
// A timeout is cooperative; a running claim is NEVER stolen automatically.
const {randomUUID}=require('node:crypto');
const {performance}=require('node:perf_hooks');
const key='market-tick-supervisor-v1';
const int=(x,min=0)=>Number.isSafeInteger(x)&&x>=min;
const validWindow=w=>w&&int(w.start)&&int(w.end)&&w.end>w.start&&int(w.limitMs,1)&&w.limitMs<=w.end-w.start;
function createSupervisor(storage,{runClose,runQuotes,now=Date.now,maxRunMs=25000,minimumGapMs=60000,failureGapMs=300000}={}){
 if(typeof storage?.transaction!=='function'||typeof runClose!=='function'||typeof runQuotes!=='function'||typeof now!=='function'||!int(maxRunMs,1)||maxRunMs>300000||!int(minimumGapMs,1)||!int(failureGapMs,minimumGapMs))throw Error('TICK_CONFIG');
 function clock(){const t=now();if(!int(t))throw Error('TICK_CLOCK');return t;}
 function check(r){if(r!==undefined&&r!==null&&(!validWindow(r.window)||!int(r.used)||r.used>r.window.limitMs||!int(r.nextAt)||!int(r.startedAt)||!['running','complete','failed','interrupted','recovered'].includes(r.status)||typeof r.id!=='string'||!/^[a-f0-9-]{36}$/.test(r.id)))throw Error('TICK_STATE');return r;}
 async function claim(window){if(!validWindow(window))throw Error('TICK_WINDOW');return storage.transaction(async tx=>{const t=clock(),r=check(await tx.get(key));if(r?.status==='running')return {status:'busy'};if(r&&t<r.startedAt)return {status:'clock-hold'};if(r&&t<r.nextAt)return {status:'cooldown'};if(t<window.start||t>=window.end||maxRunMs>window.end-t)return {status:'window-hold'};const same=r&&r.window.start===window.start&&r.window.end===window.end;if(r&&!same&&window.start<r.window.end)return {status:'window-conflict'};if(same&&r.window.limitMs!==window.limitMs)return {status:'policy-conflict'};const used=same?r.used:0;if(maxRunMs>window.limitMs-used)return {status:'time-budget-hold'};const id=randomUUID();await tx.put(key,{id,status:'running',window:{start:window.start,end:window.end,limitMs:window.limitMs},used:used+maxRunMs,startedAt:t,nextAt:t+minimumGapMs});return {status:'claimed',id,deadline:t+maxRunMs};});}
 async function finish(id,status){return storage.transaction(async tx=>{const r=check(await tx.get(key));if(!r||r.id!==id||r.status!=='running')return false;const t=clock();await tx.put(key,{...r,status,nextAt:Math.max(r.nextAt,t+(status==='complete'?minimumGapMs:failureGapMs))});return true;});}
 async function tick(window,{signal}={}){
  if(signal?.aborted)return {status:'cancelled'};const c=await claim(structuredClone(window));if(c.status!=='claimed')return c;
  const controller=new AbortController();let timer,stop;const interrupted=new Promise(resolve=>{stop=resolve;});const abort=()=>{controller.abort();stop({status:'interrupted'});};
  const monotonicDeadline=performance.now()+Math.max(0,Math.min(maxRunMs,c.deadline-clock()));
  const active=()=>!controller.signal.aborted&&clock()<c.deadline&&performance.now()<monotonicDeadline;
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();timer=setTimeout(abort,Math.max(0,monotonicDeadline-performance.now()));
  // Retain the durable running claim until BOTH callbacks actually settle.
  // Host callbacks must propagate AbortSignal and not spawn detached work.
  const work=(async()=>{let status='failed',stage='close';try{if(!active())return {status:status='interrupted'};const result=await runClose({signal:controller.signal});if(!active())return {status:status='interrupted'};
   // Only an explicit host readiness decision permits discretionary quotes.
   if(result?.allowQuotes!==true)return {status:status='failed',stage:'close'};
   stage='quotes';const quotes=await runQuotes({signal:controller.signal});if(!active())return {status:status='interrupted'};if(quotes?.complete!==true)return {status:status='failed',stage};return {status:status='complete'};
  }catch{return {status:status=controller.signal.aborted?'interrupted':'failed',stage};}finally{if(!await finish(c.id,status))throw Error('TICK_CLAIM_LOST');}})();
  // A storage failure leaves the claim intact and never reports success.
  const safe=work.catch(()=>({status:'state-unavailable'}));
  try{return await Promise.race([safe,interrupted]);}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
 }
 // Read-only, trusted host diagnostics; no provider data or secret fields.
 async function inspect(){return storage.transaction(async tx=>{const r=check(await tx.get(key));return r?{...r}:null;});}
 // No automatic reclaim. Host must independently confirm old process and all
 // detached operations stopped, then explicitly recover the exact claim ID.
 async function recover(id,{confirmStopped}={}){if(typeof id!=='string'||typeof confirmStopped!=='function')return false;const r=await inspect();if(r?.status!=='running'||r.id!==id||await confirmStopped(id)!==true)return false;return finish(id,'recovered');}
 return Object.freeze({tick,inspect,recover});
}
module.exports=Object.freeze({createSupervisor});
