'use strict';
const {plan}=require('./market-close-jobs-v1.cjs');
// Invocable by a future trusted scheduled runtime, independently of login.
// collect stages an immutable artifact only; verify must authenticate source,
// exact cutoff, session, universe and dependency revisions outside this module.
// No account input, canonical history writes, or provider credentials here.
async function tick(input,{ledger,collect,verify,now=Date.now,limit=6,timeoutMs=30000,signal}={}){
 if(!ledger||typeof collect!=='function'||typeof verify!=='function'||typeof now!=='function'||!Number.isInteger(limit)||limit<1||limit>24||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>60000)throw Error('RUNNER_CONFIG_INVALID');
 const schedule=plan({...input,now:now()}),results=[];let attempted=0;
 for(const job of schedule.jobs){
  if(signal?.aborted||attempted>=limit)break;
  const claim=await ledger.claim(job);
  if(claim.status!=='claimed'){results.push({key:job.key,status:claim.status});continue;}
  attempted++;
  let status='held';
  const controller=new AbortController();let timer,stop;
  const interrupted=new Promise(resolve=>{stop=resolve;});
  const onAbort=()=>{controller.abort();stop(null);};
  signal?.addEventListener('abort',onAbort,{once:true});
  if(signal?.aborted)onAbort();
  timer=setTimeout(onAbort,timeoutMs);
  try{
   // Historical checkpoint must be reconstructed from exact as-of evidence;
   // a current quote cannot fill a missed 18:00 snapshot.
   const work=(async()=>{
    if(controller.signal.aborted)return null;
    const artifact=await collect(job,{signal:controller.signal,fence:claim.fence});
    if(controller.signal.aborted||!artifact||artifact.key!==job.key||artifact.cutoff!==job.target||artifact.historyLane!==job.historyLane||await verify(job,artifact,{signal:controller.signal})!==true||controller.signal.aborted)return null;
    return artifact;
   })();
   const artifact=await Promise.race([work,interrupted]);
   if(!artifact||controller.signal.aborted)throw Error('EVIDENCE_HOLD');
   status=await ledger.finish(job,claim.fence,artifact)?'complete':'lease-lost';
  }catch{status=signal?.aborted?'cancelled':'held';}
  finally{clearTimeout(timer);signal?.removeEventListener('abort',onAbort);}
  if(status==='held'||status==='cancelled')await ledger.fail(job,claim.fence);
  results.push({key:job.key,status});
 }
 return {scheduleStatus:schedule.status,held:schedule.held??[],attempted,results,canonical:false};
}
module.exports=Object.freeze({tick});
