'use strict';
// Explicitly started by a trusted Node host. No URL, credentials, provider
// adapters, permission grants, public endpoints or automatic cloud deployment.
const {createLaneSupervisor}=require('./market-lane-supervisor-v2.cjs');
const {background}=require('./collection-cadence-v1.cjs');
const MIN=60000;
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const markets=['KR','US'];
function createCollectionHost(storage,{runtime,pipelineDeps,loadCloseInput,loadQuoteInput,loadMacroInput,indexProjection,onIndexProjectionReceipt,newsTargets,sectorAnalysis,newsSectorLink,candidateDiscovery,discoveredStrategy,personalCoach,dailyCollection,verifyQuote,router,monitor,windowFor,limits,now=Date.now,pollMs=MIN,allowStart=false}={}){
 if(typeof runtime?.pipeline!=='function'||typeof runtime?.quoteTick!=='function'||typeof loadCloseInput!=='function'||typeof loadQuoteInput!=='function'||typeof verifyQuote!=='function'||typeof router?.refreshEvaluation!=='function'||typeof router?.restoreEvaluation!=='function'||typeof monitor?.refresh!=='function'||typeof windowFor!=='function'||typeof now!=='function'||!int(pollMs,1000,MIN)||typeof allowStart!=='boolean')throw Error('HOST_CONFIG');
 if(loadMacroInput!==undefined&&(typeof loadMacroInput!=='function'||typeof runtime.macroTick!=='function'))throw Error('HOST_MACRO_CONFIG');
 if(indexProjection!==undefined&&(!loadMacroInput||typeof indexProjection?.afterCollection!=='function'||typeof onIndexProjectionReceipt!=='function')||indexProjection===undefined&&onIndexProjectionReceipt!==undefined)throw Error('HOST_INDEX_PROJECTION_CONFIG');
 if(newsTargets!==undefined&&(!Array.isArray(newsTargets)||newsTargets.length>20||typeof runtime.newsTick!=='function'))throw Error('HOST_NEWS_CONFIG');
 if(sectorAnalysis!==undefined&&(typeof sectorAnalysis?.tick!=='function'||typeof sectorAnalysis?.loadInput!=='function'))throw Error('HOST_SECTOR_CONFIG');
 if(newsSectorLink!==undefined&&(typeof newsSectorLink?.tick!=='function'||typeof newsSectorLink?.loadInput!=='function'))throw Error('HOST_LINK_CONFIG');
 if(candidateDiscovery!==undefined&&(typeof candidateDiscovery?.tick!=='function'||typeof candidateDiscovery?.loadInput!=='function'))throw Error('HOST_DISCOVERY_CONFIG');
 if(discoveredStrategy!==undefined&&(typeof discoveredStrategy?.tick!=='function'||typeof discoveredStrategy?.loadInput!=='function'))throw Error('HOST_STRATEGY_CONFIG');
 if(personalCoach!==undefined&&(typeof personalCoach?.tick!=='function'||!int(personalCoach.gapMs,MIN,24*60*MIN)))throw Error('HOST_COACH_CONFIG');
 const dailyEnabled=dailyCollection?.enabled===true;
 if(dailyCollection!==undefined&&(typeof dailyCollection?.enabled!=='boolean'||dailyEnabled&&typeof dailyCollection.loadScheduledEvent!=='function'))throw Error('HOST_DAILY_CONFIG');
 const daily=dailyEnabled?require('./daily-retention/daily-collection-service-v1.cjs').createDailyCollectionService(storage,{...dailyCollection,publicRouter:router,now}):null;
 const retentionTargets=structuredClone(newsTargets??[]);
 const pipeline=runtime.pipeline(pipelineDeps),lanes={},newsByMarket={KR:[],US:[],GLOBAL:[]};let restored=false;
 const lane=(name,kind,gapMs,run)=>{const maxMs=limits?.[name];if(!int(maxMs,1,300000))throw Error('HOST_LIMIT');lanes[name]={kind,gapMs,maxMs,failureMs:Math.max(gapMs,5*MIN),run};};
 for(const market of markets){
  lane('close'+market,'close',MIN,async({signal})=>{const input=await loadCloseInput(market,{signal});if(signal.aborted)return {complete:false};if(input===null)return {complete:true,settled:true};if(!Array.isArray(input?.schedules)||input.schedules.length!==1||input.schedules[0]?.market!==market||!Array.isArray(input.config)||input.config.length!==1||input.config[0]?.market!==market)throw Error('HOST_MARKET_SCOPE');const result=await pipeline.tick(input,{signal});return {complete:!signal.aborted&&result?.scheduleStatus==='ready'};});
  lane('quote'+market,'ordinary',background.priorityQuote,async({signal})=>{const input=await loadQuoteInput(market,{signal});if(signal.aborted)return {complete:false};if(input===null)return {complete:true,settled:true};if(!Array.isArray(input?.candidates)||!Array.isArray(input?.sessions)||input.candidates.some(r=>r?.market!==market)||input.sessions.some(r=>r?.market!==market))throw Error('HOST_MARKET_SCOPE');const result=await runtime.quoteTick(input,{signal,verify:verifyQuote});return {complete:!signal.aborted&&Array.isArray(result?.results)};});
  if(discoveredStrategy)lane('strategy'+market,'ordinary',background.swingCandidate,async({signal})=>{const input=await discoveredStrategy.loadInput(market,{signal});if(signal.aborted)return {complete:false};if(input===null)return {complete:true,settled:true};if(input.sector?.market!==market)throw Error('HOST_MARKET_SCOPE');const result=await discoveredStrategy.tick(input,{signal});return {complete:!signal.aborted&&result.status==='prepared'&&!result.partial,settled:true};});
  if(candidateDiscovery)lane('candidate'+market,'ordinary',background.candidateDiscovery,async({signal})=>{const input=await candidateDiscovery.loadInput(market,{signal});if(signal.aborted)return {complete:false};if(input===null)return {complete:true,settled:true};if(input.sector?.market!==market)throw Error('HOST_MARKET_SCOPE');const result=await candidateDiscovery.tick(input,{signal});return {complete:!signal.aborted&&['prepared','reuse'].includes(result.status),settled:true};});
  if(newsSectorLink)lane('link'+market,'ordinary',background.newsDisclosure,async({signal})=>{const input=await newsSectorLink.loadInput(market,{signal});if(signal.aborted)return {complete:false};if(input===null)return {complete:true,settled:true};if(input.sector?.market!==market)throw Error('HOST_MARKET_SCOPE');const result=await newsSectorLink.tick(input,{signal});return {complete:!signal.aborted&&['prepared','reuse','contract-hold'].includes(result.status),settled:true};});
  if(sectorAnalysis)lane('sector'+market,'ordinary',background.sectorTheme,async({signal})=>{const input=await sectorAnalysis.loadInput(market,{signal});if(signal.aborted)return {complete:false};if(input===null)return {complete:true,settled:true};if(input.market!==market)throw Error('HOST_MARKET_SCOPE');const result=await sectorAnalysis.tick(input,{signal});return {complete:!signal.aborted&&result?.status==='prepared',settled:true};});
  if(loadMacroInput)for(const [group,gap] of [['index',background.marketIndex],['fxFutures',background.fxFutures]])lane(group+market,'ordinary',gap,async({signal,runId})=>{const input=await loadMacroInput(market,group,{signal});if(signal.aborted)return {complete:false};if(input===null)return {complete:true,settled:true};if(input.market!==market||input.group!==group||input.foreground===true)throw Error('HOST_MARKET_SCOPE');const result=await runtime.macroTick(input,{signal});
   let projectionReport;
   if(group==='index'&&indexProjection&&!signal.aborted){
    let receipt;
    try{receipt=await indexProjection.afterCollection(input,{signal,runId,sourceResult:result});}
    catch{receipt={runId,market,mode:'after-collection',projectionState:'UNVERIFIED',authenticatedReadback:'NOT_RUN'};}
    let receiptRecording='not-run';
    if(!signal.aborted)try{receiptRecording=await onIndexProjectionReceipt(receipt,{signal})===true?'recorded':'unconfirmed';}
    catch{receiptRecording='failed';}
    const rows=Array.isArray(receipt.items)?receipt.items:[];
    projectionReport={receiptRecording,storeConfirmed:rows.filter(r=>['published','stored-readback','unchanged'].includes(r.storeState)).length,
     storeUnconfirmed:rows.filter(r=>!['published','stored-readback','unchanged','source-not-ready','source-not-verified'].includes(r.storeState)).length,
     projectionUnverified:receipt.projectionState==='UNVERIFIED'};
   }
   return {complete:!signal.aborted&&Array.isArray(result?.results)&&result.results.every(r=>['published','reuse','session-hold'].includes(r.status)),...(projectionReport?{projectionReport}:{})};});
 }
 if(newsTargets){const {scope}=require('./public-news-collection-v1.cjs');const seen=new Set();for(const target of structuredClone(newsTargets)){const t=scope(target),name='news_'+require('node:crypto').createHash('sha256').update(JSON.stringify(t)).digest('hex').slice(0,24);if(seen.has(name))throw Error('HOST_NEWS_DUPLICATE');seen.add(name);newsByMarket[t.market].push(name);lane(name,'ordinary',background.newsDisclosure,async({signal})=>{const result=await runtime.newsTick(target,{signal});return {complete:!signal.aborted&&['published','reuse','contract-hold'].includes(result.status)};});}}
 // Maintenance uses only saved data. No dependency on collection success or provider permission.
 if(typeof runtime.sweepNewsArchive==='function'||retentionTargets.length&&typeof runtime.sweepNewsFeeds==='function'){
  const gapMs=60*MIN,maxMs=limits?.newsRetention??1000;if(!int(maxMs,1,300000))throw Error('HOST_LIMIT');
  lanes.newsRetention={kind:'ordinary',gapMs,maxMs,failureMs:gapMs,run:async({signal})=>{
   if(signal.aborted)return {complete:false};
   const tasks=[];if(typeof runtime.sweepNewsArchive==='function')tasks.push(Promise.resolve().then(()=>runtime.sweepNewsArchive()));
   if(retentionTargets.length&&typeof runtime.sweepNewsFeeds==='function')tasks.push(Promise.resolve().then(()=>runtime.sweepNewsFeeds(retentionTargets)));
   const results=await Promise.allSettled(tasks);return {complete:!signal.aborted&&results.every(r=>r.status==='fulfilled'&&r.value?.status==='swept'),settled:true};
  }};
 }
 if(personalCoach)lane('personalCoach','ordinary',personalCoach.gapMs,async({signal})=>{const result=await personalCoach.tick({signal});return {complete:!signal.aborted&&['ready','idle'].includes(result?.status),settled:true};});
 if(daily)lane('dailyRetention','ordinary',5*MIN,async({signal})=>{
  const event=await dailyCollection.loadScheduledEvent({signal});
  const result=await daily.tick(event,{signal});
  // A processed tick is not proof that each dataset was saved.
  return {complete:!signal.aborted&&result.status==='processed'&&result.results.every(x=>['stored','reused','correction-no-value-change'].includes(x.status)),settled:true};
 });
 lane('evaluation','ordinary',5*MIN,async({signal})=>{if(!restored){await router.restoreEvaluation();restored=true;}if(signal.aborted)return {complete:false};return {complete:await router.refreshEvaluation()===true,settled:true};});
 lane('resources','ordinary',5*MIN,async({signal})=>{if(signal.aborted)return {complete:false};const result=await monitor.refresh();return {complete:Array.isArray(result)&&result.every(x=>x===true),settled:true};});
 const supervisor=createLaneSupervisor(storage,{lanes,now});let controller=null,timer=null;const active=new Map(),last=new Map();
 const names=Object.keys(lanes).sort((a,b)=>Number(lanes[a].kind!=='close')-Number(lanes[b].kind!=='close'));
 // Same-market dependencies only. Close collection has an independent durable
 // ledger and may run even without a newly due close; analysis validates its
 // exact saved history rather than waiting for every close poll. Preserve all
 // original cadences, provider budgets, and downstream evidence validation.
 const dependencies=new Map();
 for(const m of markets){
  const feed=[...newsByMarket[m],...newsByMarket.GLOBAL];
  for(const [name,parents] of [['link'+m,['sector'+m,...feed]],['candidate'+m,['sector'+m,'link'+m,...feed]],['strategy'+m,['sector'+m,'link'+m,'candidate'+m]]])if(lanes[name])dependencies.set(name,parents.filter(p=>lanes[p]));
 }
 function dispatch(signal){
  if(signal.aborted)return [];let window;try{window=structuredClone(windowFor(now()));}catch{return [];}
  // Keep a per-poll promise even if a fast lane completes before another
  // dependent starts. Cross-poll active entries prevent duplicate waiting work.
  const cycle=new Map();
  function schedule(name){
   if(cycle.has(name))return cycle.get(name);
   if(active.has(name)){const p=active.get(name);cycle.set(name,p);return p;}
   const parents=(dependencies.get(name)??[]).map(schedule);
   const run=()=>supervisor.run(name,window,{signal});
   const work=parents.length?Promise.all(parents).then(results=>{
    if(signal.aborted)return {status:'cancelled'};
    // A cooldown can mean a prior complete or failed attempt. It is NOT proof
    // of readiness: downstream readers still authenticate exact current evidence.
    // Do not consume a dependent's durable cadence while its upstream attempt
    // is busy, interrupted, failed, or held in this poll.
    if(results.some(r=>!['complete','cooldown'].includes(r.status)))return {status:'dependency-hold'};
    return run();
   }):run();
   const p=work.catch(()=>({status:'state-unavailable'})).then(r=>{last.set(name,{status:r.status,at:now()});return r;}).finally(()=>active.delete(name));
   cycle.set(name,p);active.set(name,p);return p;
  }
  return names.map(schedule);
 }
 function start(){if(!allowStart)throw Error('HOST_DISABLED');if(controller||active.size)return false;controller=new AbortController();const current=controller;const loop=()=>{if(current.signal.aborted)return;dispatch(current.signal);timer=setTimeout(loop,pollMs);};loop();return true;}
 async function stop(){if(!controller)return false;const current=controller;current.abort();clearTimeout(timer);timer=null;await Promise.allSettled([...active.values()]);if(controller===current)controller=null;return true;}
 // One-shot local validation; same durable fences as the timer. No hidden auto start.
 async function runOnce({signal}={}){if(!allowStart)throw Error('HOST_DISABLED');if(controller||active.size)throw Error('HOST_RUNNING');const s=signal??new AbortController().signal;return Promise.all(dispatch(s));}
 function view(){return structuredClone({running:!!controller&&!controller.signal.aborted,lanes:Object.fromEntries(names.map(n=>[n,{running:active.has(n),last:last.get(n)??null}]))});}
 return Object.freeze({start,stop,runOnce,view,...(daily?{readSavedDaily:daily.readSaved}:{}),inspect:supervisor.inspect,recover:supervisor.recover});
}
module.exports=Object.freeze({createCollectionHost});
