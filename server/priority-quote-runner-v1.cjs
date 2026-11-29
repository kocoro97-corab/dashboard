'use strict';
// Local/trusted entry point only. No HTTP route, authorization, schedule, or
// provider bindings. All inputs and callbacks must be server-owned.
const {createHash}=require('node:crypto');
const {plan}=require('./priority-quote-planner-v1.cjs');
const {gate}=require('./collection-budget-gate-v1.cjs');
const fields=['market','venue','currency','symbol','source'];
const key=t=>'priority-quote-v1:'+createHash('sha256').update(JSON.stringify(fields.map(k=>t[k]))).digest('hex');
const same=(a,b)=>fields.every(k=>a?.[k]===b[k]);
async function readPlan(input,{storage,now=Date.now}={}){
 if(typeof storage?.transaction!=='function'||typeof now!=='function')throw Error('QUOTE_READ_CONFIG');
 const snapshot=structuredClone(input),initial=plan({...snapshot,now:now(),quotes:[]});
 const observations=await storage.transaction(async tx=>{const out=[];for(const row of initial){const q=await tx.get(key(row.target));if(q!==undefined){if(!same(q,row.target))throw Error('QUOTE_STORE_IDENTITY');out.push(q);}}return out;});
 return plan({...snapshot,now:now(),quotes:observations});
}
async function tick(input,{storage,windowsFor,collect,verify,now=Date.now,limit=20,timeoutMs=10000,signal,parallelism=1,withSlot}={}){
 if(typeof storage?.transaction!=='function'||![windowsFor,collect,verify,now].every(f=>typeof f==='function')||(withSlot!==undefined&&typeof withSlot!=='function')||!Number.isInteger(parallelism)||parallelism<1||parallelism>64||!Number.isInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>20000)throw Error('QUOTE_RUNNER_CONFIG');
 const snapshot=structuredClone(input),g=gate(storage,{now});
 // Ignore any caller-supplied quote list: reread the shared persistent store.
 const read=async target=>storage.transaction(async tx=>{const q=await tx.get(key(target));if(q!==undefined&&!same(q,target))throw Error('QUOTE_STORE_IDENTITY');return q;});
 const targets=await readPlan(snapshot,{storage,now});
 const decide=async target=>{const q=await read(target);return plan({...snapshot,now:now(),candidates:snapshot.candidates.filter(c=>same(c,target)),quotes:q===undefined?[]:[q]})[0];};
 let attempted=0,slots=0,cursor=0;const results=[];
 async function one(target,index){
  if(signal?.aborted)return;
  let row=await decide(target);if(row.status!=='due'){results[index]=row;return;}
  if(slots>=limit){results[index]={...row,status:'tick-limit'};return;}
  slots++;
  const requestKey=row.requestKey,controller=new AbortController();let timer,stop,claim,started=false;
  const interrupted=new Promise(resolve=>{stop=resolve;});
  const abort=()=>{controller.abort();stop(null);};
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  timer=setTimeout(abort,timeoutMs);
  let status='held';
  try{
   const collectAttempt=async (inner,markDispatch)=>{
    if(inner.aborted||controller.signal.aborted)return null;
    const windows=await windowsFor(row);if(inner.aborted||controller.signal.aborted)return null;
    const reserved=await g.reserve({requestKey,kind:'quote',sessionEnd:row.sessionEnd,windows});
    if(reserved.status!=='reserved'){status=reserved.status;return null;}
    claim=reserved;attempted++;started=true;
    // If logical caller already timed out, settle the newly reserved attempt here.
    try{
     if(inner.aborted||controller.signal.aborted||now()>=claim.until)return null;
     row=await decide(target);if(row.status!=='due'||row.requestKey!==requestKey){status='reused-after-reserve';return null;}
     if(inner.aborted||controller.signal.aborted||now()>=claim.until)return null;
     markDispatch?.();return structuredClone(await collect(row,{signal:inner}));
    }finally{if(controller.signal.aborted||inner.aborted)await g.settle(requestKey,claim.fence);}
   };
   const raw=await Promise.race([withSlot?withSlot(row,collectAttempt,controller.signal):collectAttempt(controller.signal),interrupted]);
   if(!raw||!claim||controller.signal.aborted||now()>=claim.until||!same(raw,target)||raw.sessionId!==row.sessionId||raw.lane!==row.lane)return;
   const valid=await Promise.race([Promise.resolve().then(()=>verify(row,raw,{signal:controller.signal})),interrupted]);
   if(valid!==true||controller.signal.aborted||now()>=claim.until)return;
   const q={...target,sessionId:raw.sessionId,lane:raw.lane,price:raw.price,observedAt:raw.observedAt,receivedAt:raw.receivedAt,verified:true};
   const evaluated=plan({...snapshot,now:now(),candidates:snapshot.candidates.filter(c=>same(c,target)),quotes:[q]})[0];
   if(evaluated.status!=='reuse')return;
   status=await g.publishQuote(requestKey,claim.fence,async tx=>{
    if(controller.signal.aborted)return false;
    const prior=await tx.get(key(target));
    if(prior!==undefined&&(!same(prior,target)||prior.observedAt>=q.observedAt))return false;
    const evaluated=plan({...snapshot,now:now(),candidates:snapshot.candidates.filter(c=>same(c,target)),quotes:[q]})[0];
    if(evaluated.status!=='reuse'||controller.signal.aborted)return false;
    await tx.put(key(target),q);return true;
   })?'published':'held';
  }catch{status='held';}
  finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);if(claim)await g.settle(requestKey,claim.fence);if(!started&&!controller.signal.aborted)slots--;if(status==='published')row=await decide(target);results[index]={...row,status:signal?.aborted&&status!=='published'?'cancelled':status};}
 }
 const workers=await Promise.allSettled(Array.from({length:Math.min(parallelism,targets.length)},async()=>{while(cursor<targets.length&&!signal?.aborted){const i=cursor++;await one(targets[i].target,i);}}));
 if(workers.some(x=>x.status==='rejected'))throw Error('QUOTE_STATE_UNAVAILABLE');
 return {attempted,results:results.filter(Boolean)};
}
module.exports=Object.freeze({tick,readPlan,quoteKey:key});
