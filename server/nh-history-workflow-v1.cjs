'use strict';
// Server-side orchestration only. Do not expose as an unauthenticated route.
// All evidence/transport/current-generation checks must be owned by the caller.
const {decide}=require('../js/confirmed-history-quote-lanes-v1');
const {execute}=require('../js/nh-confirmed-history-reader-v1');
const {build}=require('../js/kr-completed-session-calendar-v1');
const planner=require('../js/confirmed-history-plan-v1');
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
const sameDays=(a,b)=>a.length===b.length&&a.every((d,i)=>d===b[i]);
async function run(input,{read,isCurrent,signal,timeoutMs=10000}={}){
 let calls=0,quote='hold',generation=null,subject=null;
 const result=(history,reason,rows=[])=>Object.freeze({history,reason,quote,calls,subject,rows:Object.freeze(rows),canonical:false});
 function current(){try{return !signal?.aborted&&typeof isCurrent==='function'&&isCurrent(generation)===true;}catch{return false;}}
 const superseded=()=>{quote='hold';subject=null;return result('cancelled',signal?.aborted?'CANCELLED':'SUPERSEDED');};
 let f;
 try{
  // Do not carry arbitrary request data, headers, secrets, or account fields.
  const {scope,now,calendar,krSchedule,requiredFrom,history,receipt,revision,quote,manual,contract,binding,providerCanRange,requestGeneration}=input??{};
  generation=requestGeneration;
  if(!token(generation))return result('hold','INVALID_GENERATION');
  f=structuredClone({scope,now,calendar,krSchedule,requiredFrom,history,receipt,revision,quote,manual,contract,binding,providerCanRange});
 }catch{return result('hold','INVALID_EVIDENCE');}
 if(!current())return superseded();
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000)return result('hold','INVALID_DEADLINE');
 // This workflow only extends an NH-bound history. Cross-provider fallback
 // is a different, comparison-only operation; never stitch Yahoo and NH.
 if(f.scope?.source!=='NH')return result('hold','NON_NH_HISTORY');
 if(f.scope.market==='KR'){
  const k=build({now:f.now,schedule:f.krSchedule,requiredFrom:f.requiredFrom});
  if(k.status!=='ready')return result('hold',k.reason);
  f.calendar=k.calendar;
 }
 let decision;
 try{decision=await decide(f);}catch{return result('hold','EVIDENCE_CHECK_FAILED');}
 if(!current())return superseded();
 quote=decision.quote;
 if(['reuse','delta','review','check-revision'].includes(decision.history))subject=Object.freeze({market:f.scope.market,symbol:f.scope.symbol,currency:f.scope.currency,source:f.scope.source,baseDigest:f.history.digest,baseRevision:f.history.revision,generation});
 if(decision.history!=='delta')return result(decision.history,decision.reason);
 // Recompute the bounded end/count plan from the same evidence snapshot;
 // verify its exact union against the verified history and decision windows.
 const days=f.calendar.expectedDays,known=f.history.rows.map(r=>r.day),seen=new Set(known);
 const missing=days.filter(d=>!seen.has(d));
 const revisionStatus=f.revision.currentRevision===f.history.revision?'same':'advance';
 const request={market:f.scope.market,symbol:f.scope.symbol,asOf:f.calendar.latestCompletedDay,knownDays:known,expectedDays:days,marketConfirmed:true,historyBound:true,revisionStatus,providerCanRange:f.providerCanRange};
 const approved=decision.queries.flatMap(q=>missing.filter(d=>d>=q.start&&d<=q.end));
 const plan=planner.endCountPlan(request,f.contract);
 if(plan.action!=='delta')return result(plan.action,plan.reason);
 const planned=plan.queries.flatMap(q=>q.expected);
 if(!sameDays(missing,approved)||!sameDays(missing,planned))return result('hold','PLAN_SCOPE_MISMATCH');
 if(typeof read!=='function')return result('hold','TRANSPORT_UNAVAILABLE');
 let response,timer,deadline=false;
 const controller=new AbortController();
 let stop;
 const interrupted=new Promise(resolve=>{stop=resolve;});
 const onAbort=()=>{controller.abort();stop(null);};
 signal?.addEventListener('abort',onAbort,{once:true});
 if(signal?.aborted)onAbort();
 timer=setTimeout(()=>{deadline=true;controller.abort();stop(null);},timeoutMs);
 try{
  const work=execute(request,f.contract,f.binding,async(path,params,abortSignal)=>{
   if(!current()||controller.signal.aborted)throw Error('SUPERSEDED');
   calls++;
   const value=await read(path,params,abortSignal);
   if(!current()||controller.signal.aborted)throw Error('SUPERSEDED');
   return value;
  },{signal:controller.signal});
  response=await Promise.race([work,interrupted]);
 }catch{return current()?result('hold','READ_FAILED'):superseded();}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',onAbort);}
 if(!current())return superseded();
 if(deadline)return result('hold','READ_DEADLINE_EXCEEDED');
 if(!response)return result('hold','READ_INTERRUPTED');
 if(response.status!=='observation-only')return result(response.status,response.reason);
 if(response.market!==f.scope.market||response.symbol!==f.scope.symbol||response.currency!==f.scope.currency||!sameDays(missing,response.rows.map(r=>r.day)))return result('hold','OBSERVATION_SCOPE_MISMATCH');
 // No canonical record, receipt, local write, or publication. A subsequent
 // trusted verification/commit path must establish actual source finality.
 return result('observation-only',response.reason,response.rows);
}
module.exports=Object.freeze({run});
