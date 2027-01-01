/* Reuse a completed public observation, not a pending request or entitlement. */
(function(root){
'use strict';
const observations=new Map(),indexObservations=new Map(),LIMIT=32,PREFIX='https://query1.finance.yahoo.com/v8/finance/chart/';
let generation=0,sequence=0;
const sharedIndexes=new Set(['^KS11','^KQ11','^GSPC','^IXIC','^SOX']);
const indexPeriods=new Set(['interval=1wk&range=2y','interval=1mo&range=max']);
function identify(url){
 if(typeof url!=='string'||!url.startsWith(PREFIX))return null;
 const [encoded,period,extra]=url.slice(PREFIX.length).split('?');
 if(extra!==undefined||!encoded)return null;
 if(period==='interval=1d&range=1y')return {encoded,index:false};
 if(!indexPeriods.has(period))return null;
 let symbol;try{symbol=decodeURIComponent(encoded)}catch{return null}
 return sharedIndexes.has(symbol)&&encodeURIComponent(symbol)===encoded?{encoded,index:true}:null;
}
function completeDailyUrl(url){
 const key=identify(url);if(!key||key.index)return false;
 let symbol;try{symbol=decodeURIComponent(key.encoded)}catch{return false}
 return /^[A-Z0-9^][A-Z0-9.=-]{0,31}$/.test(symbol)&&encodeURIComponent(symbol)===key.encoded;
}
function validIndexHistory(item,at){
 const ts=item?.timestamp,q=item?.indicators?.quote?.[0];
 if(!Array.isArray(ts)||ts.length<2||ts.length>1800||
   !['open','high','low','close'].every(k=>Array.isArray(q?.[k])&&q[k].length===ts.length))return false;
 let last=0;
 for(let i=0;i<ts.length;i++){
  const t=ts[i],o=q.open[i],h=q.high[i],l=q.low[i],c=q.close[i];
  if(!Number.isSafeInteger(t)||t<=last||t>at/1000+300||
    ![o,h,l,c].every(n=>Number.isFinite(n)&&n>0)||h<Math.max(o,l,c)||l>Math.min(o,h,c))return false;
  last=t;
 }
 return true;
}
function scope(withBuckets=false){
 const config=root.MYINVEST_TRANSPORT_CONFIG,app=root.DashboardShell?.getStatus();
 if(config?.devSession!==true||app?.authenticated!==true||app?.publicConnected!==true)return null;
 const epoch=root.DashboardTransport?.readState?.().generation;
 // Scope never stores a login token or account information.
 const now=Date.now(),policy=root.MYInvestDataFreshnessPolicyV1;
 return {config,endpoint:config.endpoint,epoch,generation,route:root.location?.hash,
  ...(withBuckets?{buckets:{KR:policy?.observationScope('KR',now),US:policy?.observationScope('US',now)}}:{})};
}
const begin=()=>{const binding=scope(true);return binding?{...binding,sequence:++sequence}:null};
const same=(a,b)=>a?.config===b?.config&&a?.endpoint===b?.endpoint&&a?.generation===b?.generation;
function waitUntilReady(){
 const config=root.MYINVEST_TRANSPORT_CONFIG;
 if(config?.devSession!==true||config?.publicMarket===true||!config.connectionPending)return null;
 // Existing appVersion negotiation; do not issue any new access request.
 return new Promise(resolve=>{
  const event='myinvest:development-connection-settled';
  const done=()=>{root.clearTimeout(timer);root.removeEventListener(event,done);resolve()};
  const timer=root.setTimeout(done,1500);
  root.addEventListener(event,done,{once:true});
  if(!config.connectionPending)done();
 });
}
function current(request){const now=scope();return Boolean(request&&now&&same(request,now)&&request.epoch===now.epoch&&request.route===now.route)}
function read(url,now=Date.now()){
 const entry=observations.get(url)??indexObservations.get(url),live=scope();
 if(!entry||!live||!same(entry,live)||
    root.MYInvestDataFreshnessPolicyV1?.ageExpired(entry.at,300000,now)!==false||
    root.MYInvestDataFreshnessPolicyV1?.observationScope(entry.market,now)!==entry.bucket)return null;
 return {raw:entry.raw,at:entry.at};
}
// OHLC consumers must not treat a close-only receipt as a full chart.
// The original receipt remains available to its compatible consumers.
function readCompleteDaily(url,now=Date.now(),{requireVolume=false}={}){
 if(!completeDailyUrl(url))return null;
 const receipt=read(url,now);if(!receipt)return null;
 try{
  const chart=JSON.parse(receipt.raw)?.chart,item=chart?.result?.[0];
  if(chart?.error||!validIndexHistory(item,receipt.at)||item.timestamp.length<21)return null;
  const volume=item.indicators.quote[0].volume;
  if(requireVolume&&(!Array.isArray(volume)||volume.length!==item.timestamp.length||
    !Array.from(volume).every(v=>Number.isFinite(v)&&v>=0)))return null;
  return receipt;
 }catch{return null}
}
function rememberCompleteDaily(url,raw,request,at){
 if(!completeDailyUrl(url)||typeof raw!=='string'||raw.length>98304)return false;
 let chart;try{chart=JSON.parse(raw)?.chart}catch{return false}
 const item=chart?.result?.[0];
 if(chart?.error||!validIndexHistory(item,at)||item.timestamp.length<21)return false;
 return remember(url,raw,request,at);
}
function remember(url,raw,request,at){
 const key=identify(url),live=scope(true),store=key?.index?indexObservations:observations, prior=store.get(url);
 if(!live||!request||!same(request,live)||request.epoch!==live.epoch||request.route!==live.route||!key||
   typeof raw!=='string'||raw.length>98304||!Number.isSafeInteger(at)||at>Date.now()||
   (same(prior,live)&&(prior.at>=at||prior.sequence>request.sequence)))return false;
 // 원천 대신 서버 저장본이 준 지난 본문은 새로 받은 자료로 나눠 쓰지 않는다.
 if(typeof isSavedCopy==='function'&&isSavedCopy(url,raw))return false;
 let chart;try{chart=JSON.parse(raw)?.chart}catch{return false}
 const item=chart?.result?.[0];
 let expected;try{expected=decodeURIComponent(key.encoded)}catch{return false}
 if(key.index&&(chart?.error||!validIndexHistory(item,at)))return false;
 const region=/\.(KS|KQ)$|^\^K[QS]11$/.test(expected)?'KR':'US';
 if(item?.meta?.symbol!==expected||item.meta.currency!==(region==='KR'?'KRW':'USD'))return false;
 const bucket=root.MYInvestDataFreshnessPolicyV1?.observationScope(region,at);if(!bucket||request.buckets?.[region]!==bucket||live.buckets?.[region]!==bucket)return false;
 store.delete(url);store.set(url,{raw,at,market:region,bucket,generation,sequence:request.sequence,config:live.config,endpoint:live.endpoint});
 if(!key.index&&store.size>LIMIT)store.delete(store.keys().next().value);
 return true;
}
// Publish only exact equity/index histories obtained by the macro consumer.
// FX, rates, commodities and futures have independent session policies.
const macroDailySymbols=new Set([...sharedIndexes,'^DJI','^RUT','XLK','XLF','XLE','XLY','XLP','XLV','XLI','XLU','XLC','XLB','XLRE']);
async function readMacroDailyThrough(url,readText,active){
 const key=identify(url);
 let symbol;try{symbol=decodeURIComponent(key?.encoded??'')}catch{}
 const binding=key&&!key.index&&macroDailySymbols.has(symbol)&&completeDailyUrl(url)&&active()?begin():null;
 const started=Date.now();
 const raw=await readText(url);
 if(binding&&active()&&current(binding)){
  // Never overwrite a receipt published by another request while this read was in flight.
  const existing=observations.get(url);
  if(!same(existing,binding)||existing.at<started)
   rememberCompleteDaily(url,raw,binding,Date.now());
 }
 return raw;
}
// Only the same exact configured daily history request may share a raw in-flight
// response. Each consumer keeps its own validation and cancellation boundary.
const dailyPending=new Map();
function readDailyCoalesced(url,request,{signal,force=false,loader}={}){
 if(typeof loader!=='function')return Promise.reject(Error('READ_UNAVAILABLE'));
 const abort=()=>Error('READ_CANCELLED');
 if(signal?.aborted)return Promise.reject(abort());
 if(force||!request||!completeDailyUrl(url))return Promise.resolve().then(()=>loader(signal));
 const symbol=decodeURIComponent(identify(url).encoded),market=/\.(KS|KQ)$|^\^K[QS]11$/.test(symbol)?'KR':'US';
 const valid=b=>current(b)&&b.buckets?.[market]&&b.buckets[market]===root.MYInvestDataFreshnessPolicyV1?.observationScope(market,Date.now());
 if(!valid(request))return Promise.reject(abort());
 // The isolated relay already shares the physical flight. Give it each actual
 // route consumer rather than serializing route handover behind an obsolete
 // logical loader. The old route must still never publish or render.
 if(root.DashboardTransport?.managesDailyPublicRead?.(url)===true)
  return Promise.resolve().then(()=>{
   if(signal?.aborted||!valid(request))throw abort();
   return loader(signal);
  }).then(raw=>{
   if(signal?.aborted||!valid(request))throw abort();
   return raw;
  });
 let e=dailyPending.get(url);
 if(e&&(!valid(e.request)||e.controller.signal.aborted)){
  // Do not attach to a revoked flight. Wait for the previous logical loader;
  // the original transport still owns and bounds its physical slot.
  return new Promise((resolve,reject)=>{
   let waiting=true;
   const detach=()=>{waiting=false;signal?.removeEventListener('abort',cancel);};
   const cancel=()=>{if(waiting){detach();reject(abort());}};
   const resume=()=>{
    if(!waiting)return;
    if(signal?.aborted){cancel();return;}
    detach();readDailyCoalesced(url,request,{signal,loader}).then(resolve,reject);
   };
   if(signal?.aborted){cancel();return;}
   signal?.addEventListener('abort',cancel,{once:true});
   e.job.then(resume,resume);
  });
 }
 if(!e){
  if(dailyPending.size>=LIMIT)return Promise.reject(Error('READ_UNAVAILABLE'));
  e={request,controller:new AbortController(),users:0,settled:false,job:null};
  dailyPending.set(url,e);
  e.job=Promise.resolve().then(()=>{
   if(e.controller.signal.aborted||!valid(e.request))throw abort();
   return loader(e.controller.signal);
  }).finally(()=>{
   e.settled=true;
   if(dailyPending.get(url)===e)dailyPending.delete(url);
  });
 }
 const active=e;e.users++;
 return new Promise((resolve,reject)=>{
  let live=true;
  const finish=(ok,v)=>{
   if(!live)return;
   live=false;signal?.removeEventListener('abort',cancel);active.users--;
   if(!active.users&&!active.settled)active.controller.abort();
   if(ok&&valid(request)&&!signal?.aborted)resolve(v);
   else reject(ok?abort():v);
  };
  const cancel=()=>finish(false,abort());
  if(signal?.aborted)cancel();else signal?.addEventListener('abort',cancel,{once:true});
  active.job.then(v=>finish(true,v),e=>finish(false,e));
 });
}
root.MYInvestPublicOhlcvReceiptsV1=Object.freeze({read,readCompleteDaily,readDailyCoalesced,readMacroDailyThrough,completeDailyUrl,rememberCompleteDaily,supportsIndexChart:url=>identify(url)?.index===true,begin,waitUntilReady,current,remember,clear(){generation++;observations.clear();indexObservations.clear();for(const e of dailyPending.values())e.controller.abort()}});
})(globalThis);
