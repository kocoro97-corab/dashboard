'use strict';
// Trusted server composition only. Provider adapters must enforce per-request
// shared budget, independent source proof and cancellation. No HTTP or timer.
const {plan}=require('./market-close-jobs-v1.cjs');
const {ledger}=require('./market-close-ledger-v1.cjs');
const {repository}=require('./market-close-repository-v1.cjs');
const {tick:collectTick}=require('./market-close-runner-v1.cjs');
const {createArchive}=require('./market-close-analysis-archive-v1.cjs');
const {createStrategyPreparation}=require('./market-strategy-preparation-v1.cjs');
const required=['authenticateSchedule','collectClose','authenticateClose','loadDaily','authenticateDaily','loadStrategy','authenticateStrategy'];
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:^=-]{1,128}$/.test(x);
function validateConfig(config){
 if(!Array.isArray(config)||!config.length||config.length>2)throw Error('PIPELINE_SCOPE');const map=new Map();
 for(const c of config){const s=c?.selection;if(!['KR','US'].includes(c?.market)||map.has(c.market)||!s||Object.keys(s).length!==4||!token(s.source)||!token(s.methodVersion)||s.basis!=='unadjusted'||!(c.market==='KR'?['KRX','NXT','CONSOLIDATED']:['US_VENUE','CONSOLIDATED']).includes(s.venue)||!Array.isArray(c.queries)||c.queries.length>500)throw Error('PIPELINE_SCOPE');
 const seen=new Set();for(const q of c.queries){if(!q||Object.keys(q).length!==3||!['day','swing'].includes(q.mode)||!token(q.strategyVersion)||!(c.market==='KR'?/^\d{6}$/:/^[A-Z][A-Z0-9.=-]{0,14}$/).test(q.symbol)||seen.has(JSON.stringify([q.symbol,q.mode,q.strategyVersion])))throw Error('PIPELINE_QUERY');seen.add(JSON.stringify([q.symbol,q.mode,q.strategyVersion]));}map.set(c.market,c);}
 return map;
}
// Abort-bounded evidence reads only. These callbacks may not publish data.
async function evidence(fn,args,signal,timeoutMs){
 if(signal?.aborted)throw Error('PIPELINE_CANCELLED');const controller=new AbortController();let timer,stop;
 const interrupted=new Promise((_,reject)=>{stop=()=>reject(Error('PIPELINE_EVIDENCE_TIMEOUT'));});
 const abort=()=>{controller.abort();stop();};signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();timer=setTimeout(abort,timeoutMs);
 try{return await Promise.race([Promise.resolve().then(()=>{if(controller.signal.aborted)throw Error('PIPELINE_CANCELLED');return fn(...structuredClone(args),{signal:controller.signal});}),interrupted]);}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
function createPipeline(storage,deps){
 if(typeof storage?.transaction!=='function'||!deps||!required.every(k=>typeof deps[k]==='function')||typeof deps.now!=='function')throw Error('PIPELINE_CONFIG');
 const now=deps.now,repo=repository(storage),archive=createArchive(storage),strategy=createStrategyPreparation(storage),journal=ledger(storage,{now});
 async function tick(input,{signal,collectionLimit=6,deriveLimit=24,timeoutMs=10000,refreshStrategies=false}={}){
  if(!integer(collectionLimit,1,24)||!integer(deriveLimit,1,100)||!integer(timeoutMs,1,30000)||typeof refreshStrategies!=='boolean')throw Error('PIPELINE_LIMIT');
  const {schedules,config,lookbackDays=7,delayMinutes=5}=structuredClone(input??{}),scopes=validateConfig(config);if(!Array.isArray(schedules)||schedules.length>2)throw Error('PIPELINE_SCHEDULE');
  const accepted=[],scheduleHeld=[];for(const s of schedules){if(signal?.aborted)break;try{if(!scopes.has(s?.market)||await evidence(deps.authenticateSchedule,[s],signal,timeoutMs)!==true)throw Error('SCHEDULE_PROOF');accepted.push(s);}catch{scheduleHeld.push({market:['KR','US'].includes(s?.market)?s.market:null,status:'schedule-held'});}}
  const scheduling={schedules:accepted,lookbackDays,delayMinutes},schedule=plan({...scheduling,now:now()});
  const raw=signal?.aborted||!schedule.jobs.length?{attempted:0,results:[]} : await collectTick(scheduling,{ledger:journal,now,limit:collectionLimit,timeoutMs,signal,
   collect:async(j,{signal:inner})=>{const x=await deps.collectClose(structuredClone(j),{signal:inner});if(inner.aborted)throw Error('PIPELINE_CANCELLED');return repo.stage(j,x);},
   verify:(j,a,{signal:inner})=>repo.verify(j,a,(job,bundle)=>inner.aborted?false:deps.authenticateClose(job,bundle,{signal:inner}))});
  let attempts=0,stockRuns=0,groupRuns=0,strategyRuns=0;const results=[],ready=[];
  const spend=()=>!signal?.aborted&&attempts<deriveLimit&&(attempts++,true);
  const authenticate=(fn)=>(x)=>evidence(fn,[x],signal,timeoutMs);
  // Newest day first, regular before after. Raw collection has its own ledger;
  // a completed raw job is still eligible for downstream recovery on next tick.
  const jobs=[...schedule.jobs].sort((a,b)=>b.day.localeCompare(a.day)||a.target-b.target||a.key.localeCompare(b.key));
  for(const j of jobs){if(signal?.aborted)break;const {selection,queries}=scopes.get(j.market),rj=j.phase==='REGULAR_CLOSE'?null:jobs.find(x=>x.market===j.market&&x.day===j.day&&x.phase==='REGULAR_CLOSE');const row={key:j.key,archive:'pending',strategies:[]};results.push(row);
   try{if(!await repo.readPublished(j)){row.archive='awaiting-raw';continue;}if(j.phase!=='REGULAR_CLOSE'&&!rj){row.archive='awaiting-regular';continue;}
    let saved=await archive.readSaved(j,selection,{regularJob:rj});
    if(!saved){if(!spend()){row.archive='tick-limit';continue;}const daily=rj?null:await evidence(deps.loadDaily,[j,selection],signal,timeoutMs);if(signal?.aborted)throw Error('PIPELINE_CANCELLED');const x=await archive.publish(j,selection,{regularJob:rj,input:daily,authenticate:authenticate(deps.authenticateDaily)});stockRuns+=x.stockRuns;groupRuns+=x.groupRuns;row.archive=x.status;saved=await archive.readSaved(j,selection,{regularJob:rj});}else row.archive='reused';
    if(!rj&&saved)ready.push({j,selection,queries,row,saved});
   }catch{row.archive=signal?.aborted?'cancelled':'held';}
  }
  // Preserve all close archives before spending the remaining work allowance
  // on candidate strategies. A long candidate list must not delay 18/20h views.
  for(const {j,selection,queries,row,saved} of ready){
   for(const q of queries){if(signal?.aborted)break;const item={symbol:q.symbol,mode:q.mode,status:'pending'};row.strategies.push(item);try{
    if(!saved.data.stocks.some(x=>x.symbol===q.symbol)){item.status='not-covered';continue;}
    const previous=await strategy.readSaved(j,selection,q);if(previous&&!refreshStrategies){item.status='reused';continue;}if(!spend()){item.status='tick-limit';continue;}
    const i=await evidence(deps.loadStrategy,[j,selection,q],signal,timeoutMs);if(signal?.aborted)throw Error('PIPELINE_CANCELLED');const x=await strategy.prepareCandidate(j,selection,q,i,{authenticate:authenticate(deps.authenticateStrategy)});strategyRuns+=x.runs;item.status=x.status;
   }catch{item.status=signal?.aborted?'cancelled':'held';}}
  }
  return {canonical:false,scheduleStatus:schedule.status,scheduleHeld:[...scheduleHeld,...(schedule.held??[])],raw,derived:{attempts,stockRuns,groupRuns,strategyRuns,results}};
 }
 return Object.freeze({tick});
}
module.exports=Object.freeze({createPipeline});
