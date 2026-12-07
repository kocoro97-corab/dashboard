'use strict';
// Trusted host projection only. No HTTP, storage writes, timers, provider calls,
// authentication bypass or claims about an unconnected Cloudflare runtime.
const markets=['KR','US'],phases=['REGULAR_CLOSE','AFTER_CHECKPOINT','AFTER_CLOSE'];
const laneNames=new Set([...markets.flatMap(m=>['close','quote','index','fxFutures','sector','link','candidate','strategy'].map(k=>k+m)), 'evaluation','resources','newsRetention']);
const statuses=['running','complete','failed','interrupted','recovered'];
const int=(v)=>Number.isSafeInteger(v)&&v>=0;
const time=(v,at)=>int(v)&&v>0&&v<=at?v:null;
const count=v=>int(v)?v:null;
const day=v=>typeof v==='string'&&/^20\d\d-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString().slice(0,10)===v;
const jobOK=j=>markets.includes(j?.market)&&day(j.day)&&phases.includes(j.phase)&&j.key===`${j.market}:${j.day}:${j.phase}`&&int(j.target)&&int(j.eligibleAt)&&j.eligibleAt>=j.target&&j.historyLane===(j.phase==='REGULAR_CLOSE'?'regular-only':'read-only');
const isRecord=x=>x&&typeof x==='object'&&!Array.isArray(x);
function closeView(job,r,at){
 const base={market:job.market,day:job.day,phase:job.phase,target:job.target,eligibleAt:job.eligibleAt,trigger:null,startedAt:null,completedAt:null,attempt:null,publicationVerified:null,d1Persisted:null};
 if(!r)return {...base,status:'NOT_OBSERVED'};
 if(!isRecord(r)||r.target!==job.target||r.phase!==job.phase||!['running','failed','complete'].includes(r.status)||!int(r.attempt)||r.attempt<1)return {...base,status:'INVALID_EVIDENCE'};
 const a={...base,attempt:r.attempt};
 if(r.status==='complete'){
  if(!time(r.completedAt,at)||r.completedAt<job.eligibleAt||r.artifact?.cutoff!==job.target||r.artifact?.historyLane!==job.historyLane||typeof r.artifact?.ref!=='string'||!/^[a-f0-9]{64}$/.test(r.artifact.ref))return {...a,status:'INVALID_EVIDENCE'};
  return {...a,status:'LEDGER_COMPLETE',completedAt:r.completedAt};
 }
 return {...a,status:r.status==='running'?'LEDGER_RUNNING':'LEDGER_FAILED'};
}
function project({at=Date.now(),hostView=null,inspection=null,closeJobs=[],closeRecords=[],pipelineSample=null}={}){
 if(!int(at)||at===0||!Array.isArray(closeJobs)||closeJobs.length>24||closeJobs.some(j=>!jobOK(j))||new Set(closeJobs.map(j=>j.key)).size!==closeJobs.length||!Array.isArray(closeRecords)||closeRecords.length!==closeJobs.length)throw Error('EVIDENCE_SCOPE');
 const lanes=[];
 for(const name of laneNames){const live=hostView?.lanes?.[name],durable=inspection?.lanes?.[name];if(!live&&!durable)continue;
  const observed=durable&&statuses.includes(durable.status)&&time(durable.startedAt,at)!==null;
  lanes.push({name,active:typeof live?.running==='boolean'?live.running:null,ledgerStatus:observed?durable.status:'NOT_OBSERVED',startedAt:observed?durable.startedAt:null,nextAt:observed&&int(durable.nextAt)&&durable.nextAt>=durable.startedAt?durable.nextAt:null,elapsedMs:observed?count(durable.elapsedMs):null,lastPollAt:time(live?.last?.at,at),lastPollStatus:['complete','cooldown','busy','failed','interrupted','recovered','window-hold','window-conflict','policy-conflict','time-budget-hold','dependency-hold','state-unavailable','cancelled'].includes(live?.last?.status)?live.last.status:null});
 }
 // Personal coach and hashed news lane names are never exported. A host tick or
 // saved result read does not prove a particular Cron trigger or cache reuse.
 const b=inspection?.budget;const budget=isRecord(b)&&int(b.start)&&int(b.end)&&b.start<b.end&&int(b.limitMs)&&int(b.used)&&b.used<=b.limitMs&&int(b.closeReserveMs)&&b.closeReserveMs<=b.limitMs?{basis:'LOCAL_RESERVED_EXECUTION_MS',start:b.start,end:b.end,limitMs:b.limitMs,usedMs:b.used,remainingMs:b.limitMs-b.used,closeReserveMs:b.closeReserveMs,current:at>=b.start&&at<b.end}:null;
 let analysis=null;
 if(pipelineSample?.result?.canonical===false&&time(pipelineSample.at,at)&&Array.isArray(pipelineSample.result.derived?.results)&&pipelineSample.result.derived.results.length<=24){
  const d=pipelineSample.result.derived,allowed=new Set(closeJobs.map(j=>j.key));
  if(d.results.every(r=>allowed.has(r?.key)&&Array.isArray(r.strategies)&&r.strategies.length<=500)&&new Set(d.results.map(r=>r.key)).size===d.results.length){
   const rows=d.results;const c=[d.attempts,d.stockRuns,d.groupRuns,d.strategyRuns];
   if(c.every(int))analysis={basis:'PIPELINE_RETURN_VALUE',sampledAt:pipelineSample.at,attempts:c[0],stockRuns:c[1],groupRuns:c[2],strategyRuns:c[3],archiveReused:rows.filter(r=>r.archive==='reused').length,strategyReused:rows.reduce((n,r)=>n+r.strategies.filter(s=>s?.status==='reused').length,0),inputFingerprint:null};
  }
 }
 return {schemaVersion:1,scope:'TRUSTED_HOST_EXISTING_EVIDENCE',observedAt:at,hostRunning:typeof hostView?.running==='boolean'?hostView.running:null,lanes,budget,close:closeJobs.map((j,i)=>closeView(j,closeRecords[i],at)),analysis,cron:{trigger:null,startedAt:null,completedAt:null},cloudflare:{workerUsage:null,d1Usage:null},limitations:['HOST_STATE_NOT_CRON_PROOF','LEDGER_COMPLETE_NOT_D1_READBACK','PIPELINE_COUNTS_NOT_FINGERPRINT','LOCAL_BUDGET_NOT_OFFICIAL_QUOTA']};
}
// Optional bounded read of existing durable close metadata. Only trusted host
// planned jobs; no external request parameters and no provider or write capability.
async function readCloseRecords(storage,jobs){
 if(typeof storage?.transaction!=='function'||!Array.isArray(jobs)||jobs.length>24||jobs.some(j=>!jobOK(j))||new Set(jobs.map(j=>j.key)).size!==jobs.length)throw Error('EVIDENCE_SCOPE');
 return storage.transaction(async tx=>Promise.all(jobs.map(j=>tx.get('market-close-v1:'+j.key))));
}
module.exports=Object.freeze({project,readCloseRecords});
