(function(root){'use strict';
/* In-memory, anonymous UI latency measurement. Never sends or stores data. */
const FUTURE_TARGETS=Object.freeze({nh:['k3','k4'],daum:['k3'],yahoo:['ES=F','NQ=F','YM=F','GC=F','CL=F','BZ=F']});
const ALLOWED=new Set(['home','market','leaders','sectors','stocks','strategy','news','accounts','settings','diagnostics','coach','performance']);
let now=()=>root.performance?.now?.()??Date.now();
let serial=0,results=[],pending=new Map(),dataRows=[],marketRows=[],futureRows=[],dataEpoch=0;
const dataUseKinds=Object.freeze({
 chart:['restore_hit','refresh_needed'],
 stock:['restore_hit','raw_restored','refresh_needed','unchanged_analysis','changed_input'],
 sector:['restore_hit','refresh_needed','unchanged_analysis','dated_reference'],
 shared:['memory_hit','pending_join']
});
const dataUseCounts=new Map();
function dataUse(kind,outcome){
 if(!Object.hasOwn(dataUseKinds,kind)||!dataUseKinds[kind].includes(outcome))return false;
 const key=kind+':'+outcome;
 dataUseCounts.set(key,Math.min(1000000,(dataUseCounts.get(key)??0)+1));return true;
}
const durableIndexIds=['^KS11','^KQ11','^GSPC','^IXIC','^DJI','^SOX','^VIX'];
let marketRestores=[],marketMounts=0;
function marketRestore(page){
 if(!['home','market'].includes(page))return null;
 const boot=root.performance?.getEntriesByType?.('navigation')?.[0]?.type;
 const entry=marketMounts++>0?'menu_reentry':boot==='reload'?'reload':boot==='navigate'?'first_entry':'unknown_document_entry';
 const start=now(),epoch=dataEpoch;
 let sample=null;
 const elapsed=()=>Math.max(0,Math.min(86400000,Math.round(now()-start)));
 function obtain(){
  if(epoch!==dataEpoch)return null;
  if(!sample){sample={page,entry,outcome:'not_observed',restoredMs:null,firstStoredDisplayMs:null,firstCurrentCardMs:null};
   marketRestores.push(sample);if(marketRestores.length>24)marketRestores.shift();}
  return sample;
 }
 return Object.freeze({
  finish(outcome,targets=[],hits=[]){if(!['hit','miss'].includes(outcome))return;
   const row=obtain();if(row?.outcome==='not_observed'){row.outcome=outcome;row.restoredMs=elapsed();
    if(Array.isArray(targets)&&Array.isArray(hits))row.targets=durableIndexIds.filter(id=>targets.includes(id))
     .map(id=>({id,outcome:hits.includes(id)?'hit':'miss',firstDisplayMs:null}));}},
  shown(id){if(epoch!==dataEpoch||sample?.outcome!=='hit')return;
   const at=elapsed();if(sample.firstStoredDisplayMs===null)sample.firstStoredDisplayMs=at;
   const target=sample.targets?.find(t=>t.id===id&&t.outcome==='hit');
   if(target?.firstDisplayMs===null)target.firstDisplayMs=at;},
  currentShown(){const row=obtain();if(row&&row.firstCurrentCardMs===null)row.firstCurrentCardMs=elapsed();}
 });
}
function marketRestoreSnapshot(){return marketRestores.map(row=>({...row,...(row.targets?{targets:row.targets.map(t=>({...t}))}:{})}));}
function dataUseSnapshot(){
 return Object.entries(dataUseKinds).flatMap(([kind,outcomes])=>outcomes
  .filter(outcome=>dataUseCounts.has(kind+':'+outcome))
  .map(outcome=>({kind,outcome,count:dataUseCounts.get(kind+':'+outcome)})));
}
function begin(page,phase='navigation'){
 if(!ALLOWED.has(page)||!['navigation','refresh','mount','saved_lookup'].includes(phase)||(phase==='saved_lookup'&&!['home','market'].includes(page)))return null;
 const token=++serial;
 pending.set(token,{page,phase,started:now()});
 if(pending.size>12)pending.delete(pending.keys().next().value);
 return token;
}
function finish(token,result='ready',{cacheHit=false}={}){
 if(!Number.isSafeInteger(token)||!pending.has(token))return false;
 const item=pending.get(token);pending.delete(token);
 if(!['ready','partial','failed','cancelled'].includes(result)&&!(['coach','performance'].includes(item.page)&&result==='unavailable')&&!(item.phase==='saved_lookup'&&result==='missing'))result='failed';
 const ms=now()-item.started;
 if(!Number.isFinite(ms)||ms<0||ms>86400000)return false;
 results.push(Object.freeze({page:item.page,phase:item.phase,result,
  elapsedMs:Math.round(ms),atMs:Math.round(now()),sampleId:token,...(item.phase==='saved_lookup'&&cacheHit===true?{cacheHit:true}:{})}));
 if(results.length>50)results=results.slice(-50);
 return true;
}
function snapshot(){
 const items=results.map(({page,phase,result,elapsedMs,sampleId,cacheHit})=>({page,phase,result,elapsedMs,...(cacheHit===true?{cacheHit:true}:{}),...(phase!=='mount'&&['home','market'].includes(page)?{sampleId}:{})}));
 const summary={},mountSummary={};
 for(const page of ALLOWED){
  const pageItems=items.filter(x=>x.page===page&&['navigation','refresh'].includes(x.phase));
  const mountTimes=items.filter(x=>x.page===page&&x.phase==='mount'&&x.result==='ready').map(x=>x.elapsedMs).sort((a,b)=>a-b);
  if(mountTimes.length)mountSummary[page]={count:mountTimes.length,medianMs:mountTimes[Math.floor((mountTimes.length-1)/2)],maxMs:mountTimes.at(-1)};
  if(!pageItems.length)continue;
  const durations=pageItems.filter(x=>x.result==='ready').map(x=>x.elapsedMs).sort((a,b)=>a-b);
  const cancelled=pageItems.filter(x=>x.result==='cancelled').map(x=>x.elapsedMs);
  const failed=pageItems.filter(x=>x.result==='failed');
  const partial=pageItems.filter(x=>x.result==='partial');
  summary[page]={count:durations.length,
   medianMs:durations.length?durations[Math.floor((durations.length-1)/2)]:null,
   maxMs:durations.at(-1)??null,
   cancelledCount:cancelled.length,cancelledMaxMs:cancelled.length?Math.max(...cancelled):null,
   failedCount:failed.length,...(['coach','performance'].includes(page)?{unavailableCount:pageItems.filter(x=>x.result==='unavailable').length}:{}),partialCount:partial.length,partialMaxMs:partial.length?Math.max(...partial.map(x=>x.elapsedMs)):null};
 }
 return {schemaVersion:1,scope:'UI route and DOM mount elapsed time, not API breakdown',samples:items,summary,mountSummary,marketReads:marketRows.map(row=>({...row,...(row.futuresTargets?{futuresTargets:[...row.futuresTargets]}:{})})),
  ...(futureRows.length?{futuresValidation:futureRows.map(row=>({...row}))}:{}),memoryOnly:true,networkCalls:0,containsPrivateFields:false};
}
// Navigation/Resource Timing provides local-browser evidence without exposing
// resource URLs, query parameters, account state or any request payload.
function browserSnapshot(){
 const perf=root.performance;
 const entries=type=>{try{const rows=perf?.getEntriesByType?.(type);return Array.isArray(rows)?rows:[]}catch{return []}};
 const nav=entries('navigation')[0],paint=entries('paint').find(x=>x.name==='first-contentful-paint');
 const resources=entries('resource');
 const ms=value=>Number.isFinite(value)&&value>0?Math.round(value):null;
 return {
  schemaVersion:1,scope:'CURRENT_BROWSER_DOCUMENT_SYNTHETIC_OR_REAL_UNLABELLED',
  navigation:{domContentLoadedMs:ms(nav?.domContentLoadedEventEnd),loadEventMs:ms(nav?.loadEventEnd),firstContentfulPaintMs:ms(paint?.startTime)},
  resourceCounts:{total:resources.length,firstPartyScripts:resources.filter(x=>typeof x.name==='string'&&x.name.includes('/js/')).length,
   ocrScripts:resources.filter(x=>typeof x.name==='string'&&x.name.includes('tesseract.min.js')).length,
   usInstrumentCatalog:resources.filter(x=>typeof x.name==='string'&&x.name.includes('/data/us-instruments.json')).length},
  resourceTimingAvailable:typeof perf?.getEntriesByType==='function',
  memoryOnly:true,networkCalls:0,containsPrivateFields:false
 };
}
function dataStart(view,market,mode,options){
 const eligible=['sectors','themes','stocks','strategy','accounts'].includes(view)&&['KR','US','MIX','ANY'].includes(market)&&['day','swing','general'].includes(mode);
 const detailed=eligible&&['sectors','themes','strategy'].includes(view)&&[1,5,20,60].includes(options?.period);
 const start=now(),epoch=dataEpoch;let first=null,complete=null,dom=null,ended=false;
 const analysisId=detailed?++serial:null;
 const earlier=options?.requestedAt;
 const requestedAt=detailed&&Number.isFinite(earlier)&&earlier>=0&&earlier<=start?earlier:start;
 const elapsed=()=>Math.max(0,Math.min(86400000,Math.round(now()-start)));
 const current=()=>eligible&&epoch===dataEpoch&&!ended;
 return Object.freeze({
  analysisId,
  first(){if(current()&&first===null)first=elapsed()},
  complete(){if(current()&&detailed&&complete===null)complete=elapsed()},
  finalDom(){if(current()&&detailed&&complete!==null&&dom===null)dom=elapsed()},
  end(status,detail){if(!current())return;ended=true;
   const stage=['setup','membership','benchmark','constituents'].includes(detail?.stage)?detail.stage:null;
   const reasons=['MEMBERSHIP_UNAVAILABLE','INDUSTRY_UNAVAILABLE','BENCHMARK_HISTORY_MISSING','NO_VERIFIED_SAMPLE',
    'PUBLIC_DATA_UNAVAILABLE','INVALID_CHART_IDENTITY','CHART_CURRENCY_MISMATCH','CHART_OBSERVATION_REGRESSION',
    'READ_COOLDOWN','READ_QUEUE_FULL','RELAY_BUSY','RELAY_RATE_LIMIT','RELAY_PUBLIC_FAILED','RELAY_PUBLIC_URL_DENIED','RELAY_UPSTREAM_NETWORK','AUTH_REQUIRED'];
   const reason=status==='failed'&&stage?(reasons.includes(detail?.reason)?detail.reason:'UNCLASSIFIED_FAILURE'):null;
   dataRows.push({view,market,mode,firstMs:first,totalMs:elapsed(),status:['ready','partial','failed','stale','cancelled'].includes(status)?status:'failed',
    ...(detailed?{analysisId,period:options.period,existingValid:options.existingValid===true,
     refreshRequestedAtMs:Math.round(requestedAt),analysisStartedAtMs:Math.round(start),
     firstNewValidMs:first,analysisCompleteMs:complete,finalDomMs:dom,...(stage?{terminalStage:stage}:{}),...(reason?{failureReason:reason}:{})}:{})});
   if(dataRows.length>50)dataRows.shift();
  }
 });
}
// Optional diagnostics only: no request URL, source code, headers or payload is accepted.
function marketRead(page,kind,savedSampleId,meta){
 if(!['home','market'].includes(page)||!['public_read','nh_quote','krx_saved_close'].includes(kind))return null;
 const selected=pending.get(savedSampleId);
 const route=kind==='krx_saved_close'
  ?(selected?.page===page&&selected.phase==='saved_lookup'?[savedSampleId,selected]:null)
  :[...pending].reverse().find(([,sample])=>sample.page===page&&['navigation','refresh'].includes(sample.phase));
 if(!route)return null;
 const routeSampleId=route[0],epoch=dataEpoch,enqueued=now();
 const allowed=Object.hasOwn(FUTURE_TARGETS,meta?.source)?FUTURE_TARGETS[meta.source]:null;
 const scoped=allowed&&Array.isArray(meta.targets)&&meta.targets.length>0&&meta.targets.length<=allowed.length&&new Set(meta.targets).size===meta.targets.length&&meta.targets.every(id=>allowed.includes(id))&&
  ((meta.source==='nh')===(kind==='nh_quote'))&&kind!=='krx_saved_close';
 const future=scoped?{futuresSource:meta.source,futuresTargets:[...meta.targets],relayHeadersMs:null,relayHttp:null,consumerCancelMs:null}:null;
 let dispatched=null,done=false;
 const ms=(end,start)=>Math.max(0,Math.min(86400000,Math.round(end-start)));
 return Object.freeze({
  dispatch(){if(!done&&epoch===dataEpoch&&dispatched===null)dispatched=now()},
  headers(status){if(future&&!done&&epoch===dataEpoch&&dispatched!==null&&future.relayHttp===null&&Number.isInteger(status)&&status>=100&&status<=599){future.relayHttp=status;future.relayHeadersMs=ms(now(),dispatched)}},
  consumeCancel(){if(future&&!done&&epoch===dataEpoch&&future.consumerCancelMs===null)future.consumerCancelMs=ms(now(),enqueued)},
  finish(outcome,reason){
   if(done||epoch!==dataEpoch)return;
   done=true;
   if(!['response','http_error','transport_error','cancelled','deferred'].includes(outcome))return;
   const end=now();
   marketRows.push({routeSampleId,page,kind,outcome,queueMs:ms(dispatched??end,enqueued),physicalMs:dispatched===null?null:ms(end,dispatched),...(future??{}),
     ...(outcome==='cancelled'?{cancelReason:['consumer_abort','route_change','scope_invalidated'].includes(reason)?reason:'unclassified'}:{})});
   if(marketRows.length>50)marketRows.shift();
  }
 });
}
function futureValidation(page,source,target,outcome){
 if(!['home','market'].includes(page)||!Object.hasOwn(FUTURE_TARGETS,source)||!FUTURE_TARGETS[source].includes(target)||
    !['unverified_response','auth_denied','relay_deferred','relay_http_error','transport_error','malformed_response','missing_payload','identity_mismatch','invalid_quote','invalid_contract','invalid_observation','validated','applied_memory','older_observation','display_only'].includes(outcome))return;
 const route=[...pending].reverse().find(([,r])=>r.page===page&&['navigation','refresh'].includes(r.phase));
 if(!route)return;
 futureRows.push({routeSampleId:route[0],page,source,target,outcome});
 if(futureRows.length>32)futureRows.shift();
}
function reportStart(view,kind){
 if(!['coach','performance'].includes(view)||!['local-snapshot','saved-review'].includes(kind))return null;
 const started=now(),epoch=dataEpoch,stages={firstDisplayMs:null,savedSnapshotMs:null,newReceiptMs:null,analysisCompleteMs:null,finalDomMs:null};
 let done=false;
 const valid=()=>!done&&epoch===dataEpoch;
 const elapsed=()=>Math.max(0,Math.min(86400000,Math.round(now()-started)));
 function mark(stage){if(valid()&&Object.hasOwn(stages,stage)&&stages[stage]===null)stages[stage]=elapsed();}
 return Object.freeze({mark,end(status){
  if(!valid())return;
  done=true;
  dataRows.push({view,market:'ANY',mode:'general',kind,firstMs:stages.firstDisplayMs,totalMs:elapsed(),
   status:['ready','partial','unavailable','failed','cancelled'].includes(status)?status:'failed',...stages});
  if(dataRows.length>50)dataRows.shift();
 }});
}
function dataSnapshot(){return dataRows.map(row=>({...row}))}
function clear(){pending.clear();results=[];dataRows=[];marketRows=[];futureRows=[];dataUseCounts.clear();marketRestores=[];marketMounts=0;dataEpoch++}
const api=Object.freeze({begin,finish,snapshot,browserSnapshot,dataStart,dataSnapshot,reportStart,marketRead,futureValidation,dataUse,dataUseSnapshot,marketRestore,marketRestoreSnapshot,clear});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestWebPerformance=api;
})(globalThis);
