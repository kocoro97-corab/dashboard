'use strict';
// Trusted local inputs only. No browser-provided membership, account fields,
// external transport, new ranking formula or investment recommendation.
const {createHash}=require('node:crypto');
const insights=require('../js/sector-insights.js');
const news=require('../js/work-personal-news.js');
const {background}=require('./collection-cadence-v1.cjs');
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:^=-]{1,128}$/.test(x);
const marketOK=x=>['KR','US'].includes(x);
const time=x=>Number.isSafeInteger(x)&&x>0;
const symbolOK=(m,s)=>typeof s==='string'&&(m==='KR'?/^\d{6}$/:/^[A-Z][A-Z0-9.-]{0,14}$/).test(s);
const assert=(x,m)=>{if(!x)throw Error(m);};
const key=(m,s)=>m+':'+s;
const identityFields=['market','venue','currency','symbol','source'];
const identity=t=>Object.fromEntries(identityFields.map(k=>[k,t[k]]));
function targetOK(t){return t&&marketOK(t.market)&&symbolOK(t.market,t.symbol)&&token(t.source)&&t.currency===(t.market==='KR'?'KRW':'USD')&&(t.market==='KR'?['KRX','NXT','CONSOLIDATED']:['US_VENUE','CONSOLIDATED']).includes(t.venue);}
function select({now,catalog,permanent=[],groups=[],newsFeed=null}){
 assert(time(now)&&[catalog,permanent,groups].every(Array.isArray),'SELECTION_INPUT');
 const by=new Map(),candidates=[],held=[],seen=new Map();
 for(const t of catalog){assert(targetOK(t)&&typeof t.name==='string'&&t.name.trim(),'CATALOG_INPUT');const k=key(t.market,t.symbol),v=by.get(k)??[];if(!v.some(x=>identityFields.every(f=>x[f]===t[f])))v.push(identity(t));by.set(k,v);}
 function add(t,reason,expiresAt){const k=JSON.stringify([identity(t),reason]);if(seen.has(k)){const row=seen.get(k);if(row.expiresAt!==undefined){if(expiresAt===undefined)delete row.expiresAt;else row.expiresAt=Math.max(row.expiresAt,expiresAt);}return;}const row={...identity(t),reason,...(expiresAt===undefined?{}:{expiresAt})};seen.set(k,row);candidates.push(row);}
 for(const t of permanent){assert(targetOK(t)&&['holding','watch','base','swing'].includes(t.reason)&&(t.expiresAt===undefined||time(t.expiresAt)),'PERMANENT_INPUT');if(!['holding','watch'].includes(t.reason))assert(time(t.expiresAt),'PERMANENT_EXPIRY');add(t,t.reason,t.expiresAt);}
 function resolve(m,s,reason,expiry){const k=key(m,s),v=by.get(k);if(v?.length===1)add(v[0],reason,expiry);else held.push({key:k,reason:!v?'unknown-target':'ambiguous-target'});}
 for(const g of groups){
  // Same observation scopes/60% gate and relative leader class as existing
  // InvestWorkflow / SectorInsights. No turnover-only or ETF inference.
  if(!g||g.verified!==true||!marketOK(g.market)||!['us_theme_sample','kr_industry_sample'].includes(g.dataScope)||g.dataScope!==(g.market==='US'?'us_theme_sample':'kr_industry_sample')||g.benchmark!==(g.market==='US'?'SPY':'^KS11')||!time(g.themeReceivedAt)||g.themeReceivedAt>now||now-g.themeReceivedAt>=background.candidateDiscovery||!time(g.observedAt)||g.observedAt>now||now-g.observedAt>4*86400000||!Number.isFinite(g.coveragePct)||g.coveragePct<60||g.coveragePct>100||!Number.isFinite(g.relativeStrength)||g.relativeStrength<=0||!Array.isArray(g.stocks))continue;
  const expiry=g.themeReceivedAt+background.candidateDiscovery;
  for(const s of g.stocks)if(s?.market===g.market&&symbolOK(g.market,s.symbol)&&insights.leaderClass({change:s.stockReturn,relative:s.stockRelativeStrength})==='기간 상대강세 후보')resolve(g.market,s.symbol,'leader',expiry);
 }
 if(newsFeed?.verified===true&&time(newsFeed.receivedAt)&&newsFeed.receivedAt<=now&&now-newsFeed.receivedAt<background.newsDisclosure&&Array.isArray(newsFeed.articles)){
  // Reuse existing exact-name/ticker matcher. Only approved catalogue symbols,
  // live provenance and existing two-day news-query horizon are eligible.
  const articles=newsFeed.articles.filter(a=>a?.provenance==='live'&&a.d instanceof Date&&time(a.d.getTime())&&a.d.getTime()<=now&&now-a.d.getTime()<2*86400000);
  const classified=news.classify({articles,watchlist:catalog.map(t=>({market:t.market,symbol:t.symbol,name:t.name}))});
  for(const a of classified.news)for(const m of a.matches){const [market,symbol]=m.key.split(':');resolve(market,symbol,'issue',Math.min(newsFeed.receivedAt+background.newsDisclosure,a.publishedAt+2*86400000));}
 }
 return {candidates,held};
}
// In-process cache of actual existing metrics and group summarization. Each
// input is a trusted, regular daily series; no intraday quote is substituted.
function createRecalculator(seed=null){
 let priorStocks=new Map(seed?.stocks??[]),priorGroups=new Map(seed?.groups??[]),priorBase=null;
 const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
 function run({market,source,basis,session,benchmark,series,groups,methodVersion,now}){
  assert(time(now)&&marketOK(market)&&[source,basis,session,methodVersion].every(token)&&Array.isArray(series)&&Array.isArray(groups)&&series.length<=500&&groups.length<=100,'ANALYSIS_INPUT');
  const scope=[market,source,basis,session];
  function clean(r){
   assert(r&&r.verified===true&&r.market===market&&r.source===source&&r.basis===basis&&r.session===session&&token(r.symbol)&&token(r.revision)&&r.lane==='REGULAR'&&r.currency===(market==='KR'?'KRW':'USD'),'SERIES_IDENTITY');
   const {times,bars,volume}=r;assert(Array.isArray(times)&&Array.isArray(bars)&&times.length===bars.length&&times.length>=2&&times.length<=1600&&times.every((v,i)=>time(v)&&v<=Math.floor(now/1000)&&(!i||v>times[i-1]))&&new Set(times.map(v=>new Date(v*1000).toISOString().slice(0,10))).size===times.length&&bars.every(v=>Number.isFinite(v)&&v>0)&&Array.isArray(volume)&&(volume.length===0||volume.length===times.length&&volume.every(v=>v===null||Number.isFinite(v)&&v>=0)),'SERIES_VALUES');
   // Only a verified content-hash contract distinguishes an external revision
   // from a receipt/verification-only change. Legacy revisions stay conservative.
   assert(r.sourceContentHash===undefined||typeof r.sourceContentHash==='string'&&/^[a-f0-9]{64}$/.test(r.sourceContentHash),'SERIES_SOURCE_HASH');
   const rawKey=r.sourceContentHash===undefined?['legacy-revision',r.revision]:['source-hash',r.sourceContentHash];
   const sig=hash([scope,r.symbol,rawKey,times,bars,volume]);return {sig,value:Object.freeze({times:Object.freeze([...times]),bars:Object.freeze([...bars]),volume:Object.freeze([...volume])})};
  }
  assert(benchmark?.symbol===(market==='KR'?'^KS11':'SPY'),'BENCHMARK');const incomingBase=clean(benchmark),base=priorBase?.sig===incomingBase.sig?priorBase:incomingBase,inputs=new Map(),nextStocks=new Map(),nextGroups=new Map(),stocks=[],results=[];let stockRuns=0,groupRuns=0;
  for(const r of series){assert(symbolOK(market,r?.symbol)&&!inputs.has(r.symbol),'SERIES_DUPLICATE');const incoming=clean(r),old=priorStocks.get(r.symbol),v=old?.input?.sig===incoming.sig?old.input:incoming;inputs.set(r.symbol,v);const sig=hash([methodVersion,base.sig,v.sig]);const value=old?.sig===sig?old.value:(stockRuns++,insights.metrics(v.value,base.value));nextStocks.set(r.symbol,{sig,value,input:v});stocks.push({symbol:r.symbol,metrics:value});}
  for(const g of groups){assert(g&&token(g.id)&&!nextGroups.has(g.id)&&Array.isArray(g.members)&&g.members.length>0&&g.members.length<=128&&new Set(g.members).size===g.members.length&&g.members.every(s=>symbolOK(market,s)),'GROUP_INPUT');const members=g.members.map(s=>inputs.get(s));const sig=hash([methodVersion,base.sig,g.members,members.map(v=>v?.sig??null)]),old=priorGroups.get(g.id);let value;
   if(old?.sig===sig)value=old.value;else{groupRuns++;value=members.every(Boolean)?{status:'ready',metrics:insights.summarizeMetrics(g.members.map(s=>nextStocks.get(s).value))}:{status:'incomplete',missing:g.members.filter(s=>!inputs.has(s))};}
   nextGroups.set(g.id,{sig,value});results.push({id:g.id,...value});
  }
  priorStocks=nextStocks;priorGroups=nextGroups;priorBase=base;return structuredClone({stocks,groups:results,stockRuns,groupRuns});
 }
 // Derived cache only: no raw history or account fields are exported.
 function snapshot(){return structuredClone({stocks:[...priorStocks].map(([id,{sig,value}])=>[id,{sig,value}]),groups:[...priorGroups]});}
 return Object.freeze({run,snapshot});
}
// Selection is rebuilt from trusted inputs every invocation. A saved-quote
// read never performs external collection; refresh shares the existing gate.
const quotes=require('./priority-quote-runner-v1.cjs');
async function runSelected(input,deps,{refresh=false}={}){
 assert(typeof deps?.now==='function'&&typeof refresh==='boolean','RUN_SELECTION_CONFIG');
 const {sessions,foreground=false,...selection}=structuredClone(input);
 const {candidates,held}=select({...selection,now:deps.now()});
 const planInput={candidates,sessions,foreground};
 const result=refresh?await quotes.tick(planInput,deps):{attempted:0,results:await quotes.readPlan(planInput,deps)};
 return {...result,selectionHeld:held};
}
module.exports=Object.freeze({select,createRecalculator,runSelected});
