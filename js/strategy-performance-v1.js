/* Pure report adapter. No storage, network, accounts, signals or orders. */
(function(root){
'use strict';
const str=(x,n=96)=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=n&&!/[\x00-\x1f\x7f]/.test(x);
function day(x){
 if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x))return false;
 const t=Date.parse(x);return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===x;
}
function time(x){
 if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(x))return NaN;
 const t=Date.parse(x);
 return Number.isFinite(t)&&new Date(t).toISOString()===(x.length===20?x.slice(0,-1)+'.000Z':x)?t:NaN;
}
const finite=(n)=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=1e6;
const styles=['day','swing'],markets=['KR','US'],scopes=['new','holding'],statuses=['closed','open','unfilled','rejected'];
const reasoned=new Set(['unfilled','rejected']);
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const positiveInt=x=>Number.isInteger(x)&&x>=1&&x<=100000;
const reviewTagged=records=>Array.isArray(records)&&records.some(r=>r!=null&&typeof r==='object'&&Object.hasOwn(r,'comparisonKey'));
function validReviewPolicy(p){return p&&p.schemaVersion===1&&p.model==='simulated-ohlcv'&&hash(p.manifestDigest)&&[p.minClosed,p.minDays,p.minSymbols].every(positiveInt);}

function normalize(records){
 if(!Array.isArray(records))return {rows:[],rejected:0};
 const counts=new Map();
 for(const r of records)if(str(r?.id))counts.set(r.id,(counts.get(r.id)||0)+1);
 const rows=[];
 for(const r of records){
  if(!str(r?.id)||counts.get(r.id)!==1||!day(r.tradeDate)||!str(r.strategy)||!str(r.industry)||
     !str(r.symbol,40)||!styles.includes(r.style)||!markets.includes(r.market)||
     !scopes.includes(r.scope)||!statuses.includes(r.status)||!Number.isFinite(time(r.signalAt)))continue;
  const signal=time(r.signalAt), entry=time(r.entryAt), exit=time(r.exitAt);
  const closed=r.status==='closed';
  if(closed&&(!Number.isFinite(entry)||!Number.isFinite(exit)||!(entry>signal&&exit>=entry)||!finite(r.netReturn)))continue;
  if(!closed&&(r.netReturn!=null||r.capitalReturn!=null||r.exitAt!=null))continue;
  if(r.status==='open'&&(!Number.isFinite(entry)||entry<=signal))continue;
  if(reasoned.has(r.status)&&r.entryAt!=null)continue;
  const basis=closed&&str(r.capitalBasisId)&&r.capitalBasisVerified===true&&finite(r.capitalReturn);
  rows.push({id:r.id,tradeDate:r.tradeDate,strategy:r.strategy,style:r.style,market:r.market,industry:r.industry,
   symbol:r.symbol,scope:r.scope,status:r.status,signalAt:new Date(signal).toISOString(),
   entryAt:Number.isFinite(entry)?new Date(entry).toISOString():null,exitAt:closed?new Date(exit).toISOString():null,
   netReturn:closed?r.netReturn:null,capitalBasisId:basis?r.capitalBasisId:null,
   capitalReturn:basis?r.capitalReturn:null,
   ...(hash(r.comparisonKey)&&['risk-on','neutral','risk-off','unknown'].includes(r.regime)&&str(r.theme)&&['leader','follower','unknown'].includes(r.role)?{comparisonKey:r.comparisonKey,regime:r.regime,theme:r.theme,role:r.role}:{}),
   failureReason:(reasoned.has(r.status)||(closed&&r.netReturn<0))&&str(r.failureReason,160)?r.failureReason:null});
 }
 rows.sort((a,b)=>b.tradeDate.localeCompare(a.tradeDate)||b.signalAt.localeCompare(a.signalAt)||a.id.localeCompare(b.id));
 return {rows,rejected:records.length-rows.length};
}
function stats(rows,policy,unclassified=false){
 const closed=rows.filter(x=>x.status==='closed');
 let wins=0,losses=0,gains=0,loss=0;
 for(const r of closed){
  if(r.netReturn>0){wins++;gains+=r.netReturn;}else if(r.netReturn<0){losses++;loss-=r.netReturn;}
 }
 let realizedMaxDrawdown=null,realizedCapitalReturn=null,drawdownStatus=closed.length?'unverified-capital-basis':'no-closed';
 if(closed.length&&closed.every(r=>r.capitalReturn!==null&&r.capitalBasisId===closed[0].capitalBasisId)){
  const byClose=new Map();
  for(const r of closed)byClose.set(r.exitAt,(byClose.get(r.exitAt)||0)+r.capitalReturn);
  let balance=1,peak=1,max=0,valid=true;
  for(const t of [...byClose.keys()].sort()){
   balance+=byClose.get(t);
   if(balance<0){valid=false;break;}
   peak=Math.max(peak,balance);max=Math.max(max,(peak-balance)/peak);
  }
  if(valid){realizedMaxDrawdown=max;realizedCapitalReturn=balance-1;drawdownStatus='realized-only';}
  else drawdownStatus='invalid-equity';
 }
 const adequate=policy===undefined||validReviewPolicy(policy)&&!unclassified&&rows.every(r=>hash(r.comparisonKey)&&r.scope==='new'&&['closed','unfilled'].includes(r.status))&&new Set(rows.map(r=>r.comparisonKey)).size===1&&closed.length>=policy.minClosed&&new Set(closed.map(r=>r.tradeDate)).size>=policy.minDays&&new Set(closed.map(r=>r.symbol)).size>=policy.minSymbols;
 if(policy!==undefined){realizedMaxDrawdown=null;realizedCapitalReturn=null;drawdownStatus='simulation-no-capital-basis';}
 return {total:rows.length,closed:closed.length,wins,winRate:adequate&&closed.length?wins/closed.length:null,
  avgNetReturn:adequate&&closed.length?(gains-loss)/closed.length:null,
  profitLossRatio:adequate&&wins&&losses?(gains/wins)/(loss/losses):null,realizedMaxDrawdown,realizedCapitalReturn,drawdownStatus,
  ...(policy===undefined?{}:{assessment:adequate?'descriptive-only':'insufficient-or-incomparable'})};
}
function summarize(records,filters={},policy){
 const n=normalize(records), f=filters||{};
 if((policy!==undefined&&n.rejected>0)||(policy===undefined&&reviewTagged(records)))policy=null;
 const invalidFilters=(f.from!=null&&f.from!==''&&!day(f.from))||(f.to!=null&&f.to!==''&&!day(f.to))||
  Boolean(f.from&&f.to&&f.from>f.to)||
  [['style',styles],['market',markets],['scope',scopes]].some(([k,v])=>Boolean(f[k]&&!v.includes(f[k])))||
  Boolean(f.industry&&!str(f.industry));
 const rows=invalidFilters?[]:n.rows.filter(r=>(!f.from||r.tradeDate>=f.from)&&(!f.to||r.tradeDate<=f.to)&&
  ['style','market','industry','scope'].every(k=>!f[k]||r[k]===f[k]));
 const group=k=>{
  const by=new Map();
  for(const r of rows){if(!by.has(r[k]))by.set(r[k],[]);by.get(r[k]).push(r);}
  return Array.from(by,([key,rs])=>({key,...stats(rs,policy,key==='unknown')})).sort((a,b)=>String(a.key).localeCompare(String(b.key),'ko'));
 };
 const counts=new Map();
 for(const r of rows){
  if(!reasoned.has(r.status)&&!(r.status==='closed'&&r.netReturn<0))continue;
  const key=r.failureReason||'사유 미제공';
  counts.set(key,(counts.get(key)||0)+1);
 }
 return {rows,rejected:n.rejected,invalidFilters,...stats(rows,policy),byStrategy:group('strategy'),byStyle:group('style'),
  byMarket:group('market'),byIndustry:group('industry'),...(policy===undefined?{}:{byRegime:group('regime'),byTheme:group('theme'),byRole:group('role')}),failures:Array.from(counts,([key,count])=>({key,count}))
  .sort((a,b)=>b.count-a.count||a.key.localeCompare(b.key,'ko'))};
}
// Session-scoped, memory-only handoff. The host must obtain the snapshot from
// its authenticated server. A local session marker is NOT proof of authorization.
function createSessionSource({currentSession,now=Date.now}={}){
 if(typeof currentSession!=='function'||typeof now!=='function')throw Error('SESSION_SOURCE_CONFIG');
 let generation=0,saved=null,session=null;
 const listeners=new Set();
 function notify(){for(const fn of [...listeners])if(listeners.has(fn)){try{fn()}catch{}}}
 function clear(){const hadSaved=saved!==null;generation++;saved=null;session=null;if(hadSaved)notify();}
 function begin(){
  const hadSaved=saved!==null,ticket=++generation;
  saved=null;session=currentSession();if(hadSaved)notify();
  return session==null?null:ticket;
 }
 function accept(ticket,value){
  if(ticket==null||ticket!==generation||session==null)return false;
  if(currentSession()!==session){clear();return false;}
  const clock=now();
  if(value?.schemaVersion!==1||value.status!=='ready'||value.source!=='backtest'||!validReviewPolicy(value.reviewPolicy)||
     !hash(value.resultRevision)||!Array.isArray(value.records)||value.records.length>10000||
     !Number.isFinite(time(value.asOf))||time(value.asOf)>clock||!(time(value.expiresAt)>clock)){clear();return false;}
  try{saved=structuredClone(value)}catch{clear();return false;}
  generation++;notify();return true;
 }
 function getSnapshot(){
  if(session==null)return null;
  if(currentSession()!==session||saved&&time(saved.expiresAt)<=now()){clear();return null;}
  return saved?structuredClone(saved):null;
 }
 function subscribe(fn){
  if(typeof fn!=='function')throw Error('SESSION_SOURCE_LISTENER');
  listeners.add(fn);return ()=>listeners.delete(fn);
 }
 return Object.freeze({begin,accept,clear,getSnapshot,subscribe});
}
const api=Object.freeze({normalize,summarize,validReviewPolicy,reviewTagged,createSessionSource});
if(typeof module==='object'&&module.exports)module.exports=api;
else root.StrategyPerformanceV1=api;
})(typeof globalThis==='object'?globalThis:this);
