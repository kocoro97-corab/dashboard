// Host-only Worker candidate. No actual provider, Cron registration, migration or HTTP route.
import {hash} from './sha256.mjs';
import {meterQueries} from './query-meter.mjs';
import {createSharedState} from './shared-state.mjs';
import {createSharedRecovery} from './shared-recovery.mjs';
import {createProviderMetrics} from './provider-quality-metrics-v1.mjs';
import {createReadPool} from './adaptive-read-pool-v1.mjs';
import {createIndexCloseRouter} from './index-close-router-worker.mjs';
import {createCloseCadence} from './index-close-cadence-worker.mjs';
import {createD1CloseLedger} from '../index-close-d1-candidate.mjs';
import {createScheduledClose} from '../index-close-scheduled-candidate.mjs';
export function createWorkerClose({host,now=Date.now}={}){
 if(!host||typeof now!=='function'||['authorizeMarket','authorize','authorizeJob','attest','attestCorrection','policyFor','loadDue','platformView','platformWindows','windowsFor'].some(k=>typeof host[k]!=='function')||!host.providers||!host.routes||!host.poolConfig)throw Error('WORKER_HOST_CONFIG');
 const names=Object.keys(host.providers);if(!names.length||names.some(n=>typeof host.providers[n].read!=='function'||typeof host.providers[n].windowsFor!=='function'))throw Error('WORKER_PROVIDER_CONFIG');
 const snapshotKey='close-resource-v1:'+hash([names.slice().sort(),Object.entries(host.routes).sort()]);
 const advisory=(v,t)=>v&&Number.isSafeInteger(v.at)&&v.at<=t&&t-v.at<300000&&Array.isArray(v.view?.providers)&&v.view.providers.length<=names.length&&v.view.providers.every(row=>typeof row?.provider==='string'&&names.includes(row.provider)&&Array.isArray(row.quotas));
 const readResources=async(storage)=>{
  try{const value=await storage.transaction(tx=>tx.get(snapshotKey));return advisory(value,now())?value:null;}catch{return null;}
 };

 function compose(env){
  if(typeof env?.MARKET_D1?.prepare!=='function')throw Error('WORKER_DB');

  const meter=meterQueries(env.MARKET_D1),db=meter.db,storage=createSharedState(db),ledger=createD1CloseLedger(db,{authorize:host.authorize,attest:host.attest,attestCorrection:host.attestCorrection,now,accountAtDispatch:host.krxAccountAtDispatch===true});
  const recovery=createSharedRecovery(storage,{now}),metrics=createProviderMetrics(storage,{pairs:names.map(provider=>({provider,operation:'publicIndexClose'})),now}),pool=createReadPool(storage,{providers:host.poolConfig,now});
  // Mandatory common account windows for every physical attempt. The host supplies verified
  // limits and conservative units. Advisory platform snapshots alone cannot authorize calls.
  const providers=Object.fromEntries(names.map(n=>[n,{read:host.providers[n].read,windowsFor(p){const a=host.providers[n].windowsFor(p),b=host.platformWindows(p,now());if(!Array.isArray(a)||!a.length||!Array.isArray(b)||!b.length||b.some(w=>!w?.scope?.startsWith('platform:'))||a.some(w=>w?.scope?.startsWith('platform:')))throw Error('PLATFORM_WINDOWS_REQUIRED');return [...a,...b];}}]));
  const router=createIndexCloseRouter({storage,ledger,metrics,pool,providers,routes:host.routes,policyFor:host.policyFor,authorize:host.authorize,sharedRecovery:recovery,admitPhysical:meter.admitPhysical,now});
  const makeCadence=advisoryView=>createCloseCadence({storage,router,pool,providers:names,windowsFor:host.windowsFor,authorize:host.authorizeJob,platformView:host.platformView,requestQuotaLabel:host.requestQuotaLabel??{},now,maxPerMarket:host.maxPerMarket??2,advisoryView});
  return {meter,db,storage,metrics,pool,router,makeCadence};
 }
 // Maintenance is separately invocable, not a network probe or a second
 // scheduled fetch. No Cron is registered by this candidate.
 async function refreshEvaluation(env,{lane}={}){
  if(env?.MYINVEST_INDEX_CLOSE_ENABLED!=='true'||!['ranking','resources'].includes(lane))return {status:'disabled'};
  try{
   const {meter,storage,pool,router,makeCadence}=compose(env);
   if(lane==='ranking')return {status:await router.refresh()?'refreshed':'held',queryBudget:meter.view()};
   const {view}=await makeCadence().refresh({ranking:false});
   const at=now(),next={at,view,pressure:pool.capturePressure()};
   if(!advisory(next,at)||!view.providers.some(p=>p.status==='ready')||meter.view().blocked)return {status:'held',queryBudget:meter.view()};
   await storage.transaction(async tx=>{const previous=await tx.get(snapshotKey);if(!advisory(previous,at)||previous.at<=at)await tx.put(snapshotKey,next);});
   return {status:'refreshed',queryBudget:meter.view()};
  }catch{return {status:'held'};}
 }
 async function scheduled(event,env){
  if(env?.MYINVEST_INDEX_CLOSE_ENABLED!=='true')return {status:'disabled',markets:[]};
  if(event?.cron!=='*/5 * * * *'||!Number.isSafeInteger(event.scheduledTime)||event.scheduledTime>now()||now()-event.scheduledTime>=300000||typeof env.MARKET_D1?.prepare!=='function')return {status:'held',markets:[]};
  const {meter,db,storage,metrics,pool,router,makeCadence}=compose(env);
  let cached;
  // No provider/metric enumeration on the collection hot path. Cache is
  // advisory only; an authorized missing task still needs all atomic gates.
  const view=()=>cached?.view??{providers:[]};
  const lanes={KR:makeCadence(view),US:makeCadence(view)};
  // Free pilot: select one due job per invocation, not one per market. Both calendars
  // remain independent; a bad/denied market does not stop the other one.
  const meteredEnv={...env,MARKET_D1:db},lists={},states={};
  for(const m of ['KR','US']){try{if(await host.authorizeMarket(m,meteredEnv)!==true){states[m]='denied';continue;}const max=host.maxPerMarket??2,jobs=await host.loadDue(m,{limit:max,now:now(),db});if(!Array.isArray(jobs)||jobs.length>max||jobs.some(j=>j?.target?.market!==m||!['missing','correction'].includes(j.mode)||!Number.isSafeInteger(j.dueAt)||!Number.isSafeInteger(j.expiresAt)||j.dueAt>now()||j.expiresAt<=now())){states[m]='held';continue;}lists[m]=jobs.filter(j=>host.authorizeJob(j,now())===true);states[m]=lists[m].length?'deferred-capacity':'idle';}catch{states[m]='failed';}}
  const preferred=Math.floor(event.scheduledTime/300000)%2?'US':'KR';
  const selected=Object.values(lists).flat().sort((a,b)=>Number(a.mode==='correction')-Number(b.mode==='correction')||a.dueAt-b.dueAt||Number(b.target.market===preferred)-Number(a.target.market===preferred)||String(a.target.indexId).localeCompare(String(b.target.indexId)))[0];
  if(selected){cached=await readResources(storage);if(cached)pool.restorePressure(cached.pressure);await router.restore();}
  const run=createScheduledClose({now,maxPerMarket:1,authorize:(m,e)=>m===selected?.target.market?host.authorizeMarket(m,e):states[m]!=='denied',loadDue:m=>m===selected?.target.market?[selected]:[],runLane:(m,jobs)=>lanes[m].tick(jobs)});
  // No probing or background work if no authorized due jobs. Ranking refresh happens inside cadence.
  const result=await run(event,meteredEnv);result.markets=result.markets.map(r=>r.market===selected?.target.market?r:{market:r.market,status:states[r.market]});await pool.waitIdle();await metrics.flush();const queryBudget=meter.view();return {...result,status:queryBudget.blocked>0?'held-budget':result.status,queryBudget};
 }
 return Object.assign(scheduled,{refreshEvaluation,readResources});
}
