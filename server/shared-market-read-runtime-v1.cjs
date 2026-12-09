'use strict';
// Private, trusted composition. No credentials, network URLs or HTTP action.
// Each registered adapter performs ONE physical read attempt, no internal retry,
// token refresh, redirect or pagination. All additional reads need a new claim.
const {createHash}=require('node:crypto');
const {gate}=require('./collection-budget-gate-v1.cjs');
const {createPipeline}=require('./market-close-pipeline-v1.cjs');
const quote=require('./priority-quote-runner-v1.cjs');
const routed=require('./routed-quote-collection-v1.cjs');
const macro=require('./routed-macro-collection-v1.cjs');
const news=require('./public-news-collection-v1.cjs');
const history=require('./nh-history-workflow-v1.cjs');
const kinds=Object.freeze({scheduleEvidence:'close',closeObservation:'close',closeEvidence:'close',nhKrPeriod:'close',nhUsPeriod:'close',dailyEvidence:'close',strategyEvidence:'quote',quoteEvidence:'quote',priorityQuote:'quote',newsFeed:'quote',newsArchivePage:'quote'});
const stages=Object.freeze({authenticateSchedule:['scheduleEvidence'],collectClose:['closeObservation'],authenticateClose:['closeEvidence'],loadDaily:['nhKrPeriod','nhUsPeriod','dailyEvidence'],authenticateDaily:['dailyEvidence'],loadStrategy:['strategyEvidence'],authenticateStrategy:['strategyEvidence'],verifyQuote:['quoteEvidence']});
const routes=Object.freeze({'/krstock/quote/v1/period':'nhKrPeriod','/gbstock/quote/v1/period':'nhUsPeriod'});
const has=(o,k)=>Object.hasOwn(o,k);
function normalize(x,depth=0){if(depth>12)throw Error('READ_INPUT');if(x===null||typeof x==='boolean'||typeof x==='string'||typeof x==='number'&&Number.isFinite(x))return x;if(Array.isArray(x))return x.map(v=>normalize(v,depth+1));if(!x||Object.getPrototypeOf(x)!==Object.prototype)throw Error('READ_INPUT');return Object.fromEntries(Object.keys(x).sort().map(k=>[k,normalize(x[k],depth+1)]));}
function payload(input){const value=normalize(input),wire=JSON.stringify(value);if(Buffer.byteLength(wire)>65536)throw Error('READ_INPUT_SIZE');return {value,wire};}
function createRuntime(storage,{adapters,windowsFor,now=Date.now,timeoutMs=10000,readPool,providerFor,quoteParallelism=1,providerMetrics,classifyObservation,routedQuotes,archiveTargets}={}){
 if(typeof storage?.transaction!=='function'||!adapters||typeof windowsFor!=='function'||typeof now!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>20000)throw Error('READ_RUNTIME_CONFIG');
 if((readPool!==undefined&&(typeof readPool.run!=='function'||typeof providerFor!=='function'))||!Number.isInteger(quoteParallelism)||quoteParallelism<1||quoteParallelism>64)throw Error('READ_POOL_CONFIG');
 if(providerMetrics!==undefined&&(typeof providerMetrics.begin!=='function'||typeof providerFor!=='function'||(classifyObservation!==undefined&&typeof classifyObservation!=='function')))throw Error('READ_METRICS_CONFIG');
 if(routedQuotes!==undefined&&(typeof routedQuotes?.router?.readMany!=='function'||typeof routedQuotes?.resolveListing!=='function'))throw Error('READ_ROUTED_CONFIG');
 if(archiveTargets!==undefined&&(!readPool||typeof adapters.newsArchivePage!=='function'))throw Error('ARCHIVE_CONFIG');
 const handlers=Object.create(null);for(const [k,v] of Object.entries(adapters)){if(!has(kinds,k)||typeof v!=='function')throw Error('READ_OPERATION');handlers[k]=v;}
 // providerFor must be a trusted, stable mapping to the physical adapter.
 // Metrics are optional and never grant access or alter the result or budget.
 const physical=async(op,input,signal)=>{let finish;try{if(providerMetrics)finish=providerMetrics.begin(providerFor(op,input),op);}catch{}let failed=true,quality;try{const result=await handlers[op](structuredClone(input),{signal});failed=false;if(finish&&classifyObservation&&!signal?.aborted)try{quality=classifyObservation(op,structuredClone(input),structuredClone(result));}catch{}return result;}finally{try{finish?.({quality:quality?.quality,verifiedObservation:quality?.verifiedObservation,observedAt:quality?.observedAt,failed,cancelled:!!signal?.aborted});}catch{}}};
 const archive=archiveTargets===undefined?null:require('./news-disclosure-archive-runtime-v1.cjs').createArchiveRuntime(storage,{targets:archiveTargets,now,read:(q,options)=>read('newsArchivePage',q,options)});
 if(archive){const raw=handlers.newsArchivePage;handlers.newsArchivePage=(q,{signal})=>archive.readPage(q,{signal,request:raw});}
 const g=gate(storage,{now});
 const policy=async(op,input)=>{if(!has(handlers,op))throw Error('READ_OPERATION');const w=structuredClone(await windowsFor(op,structuredClone(input)));if(!Array.isArray(w)||!w.length||w.some(x=>x?.cost!==1))throw Error('READ_POLICY');return w;};
 async function read(op,input,{signal,dispatchGuard}={}){
  if(op==='priorityQuote'||!has(handlers,op))throw Error('READ_OPERATION');if(signal?.aborted)throw Error('READ_CANCELLED');
  if(dispatchGuard!==undefined&&(typeof dispatchGuard!=='function'||!['nhKrPeriod','nhUsPeriod'].includes(op)))throw Error('READ_STAGE_SCOPE');
  const guarded=async (inner,until)=>!inner.aborted&&now()<until&&await dispatchGuard({signal:inner})===true&& !inner.aborted&&now()<until;
  const {value,wire}=payload(input);
  const requestKey=createHash('sha256').update(JSON.stringify(['market-read-v1',op,wire])).digest('hex');
  // For pooled reads reserve quota only when the physical slot is available.
  if(readPool){const c=new AbortController(),abort=()=>c.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();const timer=setTimeout(abort,timeoutMs);try{return await readPool.run(providerFor(op,value),async (inner,markDispatch)=>{const windows=await policy(op,value);if(inner.aborted)throw Error('READ_CANCELLED');const claim=await g.reserve({requestKey,kind:kinds[op],sessionEnd:Math.min(...windows.map(w=>w.end)),windows});if(claim.status!=='reserved')throw Error('READ_HELD');try{if(inner.aborted||now()>=claim.until||dispatchGuard&& !await guarded(inner,claim.until)||inner.aborted||now()>=claim.until)throw Error('READ_CANCELLED');markDispatch();const out=await physical(op,value,inner);if(inner.aborted||now()>=claim.until)throw Error('READ_CANCELLED');return out;}finally{await g.settle(requestKey,claim.fence);}},{signal:c.signal,requestKey,trackPhysical:true,priority:kinds[op]==='close'?2:1});}catch{throw Error('READ_FAILED');}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}}
  const windows=await policy(op,value);if(signal?.aborted)throw Error('READ_CANCELLED');
  const claim=await g.reserve({requestKey,kind:kinds[op],sessionEnd:Math.min(...windows.map(w=>w.end)),windows});if(claim.status!=='reserved')throw Error('READ_'+claim.status.toUpperCase().replaceAll('-','_'));
  const controller=new AbortController();let stop,timer;const interrupted=new Promise((_,reject)=>{stop=()=>reject(Error('READ_INTERRUPTED'));});const abort=()=>{controller.abort();stop();};
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();timer=setTimeout(abort,Math.max(0,Math.min(timeoutMs,claim.until-now())));
  try{const work=Promise.resolve().then(async()=>{if(controller.signal.aborted||now()>=claim.until||dispatchGuard&& !await guarded(controller.signal,claim.until)||controller.signal.aborted||now()>=claim.until)throw Error('READ_INTERRUPTED');return physical(op,value,controller.signal);});const out=await Promise.race([work,interrupted]);if(controller.signal.aborted||now()>=claim.until)throw Error('READ_INTERRUPTED');return out;}
  catch{throw Error('READ_FAILED');}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);await g.settle(requestKey,claim.fence);}
 }
 function capability(allowed,signal){return (op,input)=>{if(!allowed.includes(op))throw Error('READ_STAGE_SCOPE');return read(op,input,{signal});};}
 function pipeline(deps){const bound={now};for(const name of Object.keys(stages).filter(k=>k!=='verifyQuote')){if(typeof deps?.[name]!=='function')throw Error('READ_PIPELINE_CONFIG');bound[name]=(...args)=>{const {signal}=args.pop();return deps[name](...args,{signal,request:capability(stages[name],signal)});};}return createPipeline(storage,bound);}
 function quoteTick(input,{verify,signal,limit}={}){if([...input.candidates,...input.sessions].some(x=>x?.source===routed.SOURCE)){if(!routedQuotes)throw Error('READ_ROUTED_DISABLED');return routed.tick(input,{storage,now,signal,limit,timeoutMs,verify,router:routedQuotes.router,resolveListing:routedQuotes.resolveListing});}if(typeof verify!=='function'||!has(handlers,'priorityQuote'))throw Error('READ_QUOTE_CONFIG');return quote.tick(input,{storage,now,signal,limit,timeoutMs,parallelism:quoteParallelism,windowsFor:row=>policy('priorityQuote',row),// existing quote runner already reserves and fences this ONE attempt
  withSlot:readPool?(row,fn,signal)=>readPool.run(providerFor('priorityQuote',row),fn,{signal,requestKey:row.requestKey,trackPhysical:true}):undefined,collect:(row,{signal})=>physical('priorityQuote',row,signal),verify:(row,raw,{signal})=>verify(row,raw,{signal,request:capability(stages.verifyQuote,signal)})});}
 function nhHistory(input,{isCurrent,signal,dispatchGuard}={}){return history.run(input,{isCurrent,signal,timeoutMs,read:(path,params,abortSignal)=>{if(!has(routes,path))throw Error('READ_OPERATION');return read(routes[path],params,{signal:abortSignal,dispatchGuard});}});}
 function macroTick(input,{signal,limit}={}){if(!routedQuotes)throw Error('READ_ROUTED_DISABLED');return macro.tick(input,{storage,router:routedQuotes.router,now,signal,limit});}
 async function sweepNewsFeeds(targets){if(!Array.isArray(targets)||targets.length>20||new Set(targets.map(t=>JSON.stringify(news.scope(t)))).size!==targets.length)throw Error('NEWS_SCOPE');for(const target of targets)await news.readSaved(storage,target,{now,persistExpiry:true});return {status:'swept'};}
 function newsTick(target,{signal,foreground}={}){return news.tick(target,{storage,now,signal,foreground,read:(input,options)=>read('newsFeed',input,options)});}
 return Object.freeze({pipeline,quoteTick,nhHistory,macroTick,newsTick,sweepNewsFeeds,...(archive?{newsArchiveScan:archive.scan,readNewsArchive:archive.readArchive,sweepNewsArchive:archive.sweepExpired}:{})});
}
module.exports=Object.freeze({createRuntime});
