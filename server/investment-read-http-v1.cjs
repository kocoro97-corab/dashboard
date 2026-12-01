'use strict';
// Isolated read-only endpoint. Host-owned callbacks are mandatory; no network,
// ledger write, order, or scheduler invocation is reachable from this endpoint.
const {createPerformancePublisher}=require('./strategy-review/performance-publisher.cjs');
const {create:coachSession}=require('../js/invest-coach-session-v1.js');
const {normalize,validReviewPolicy}=require('../js/strategy-performance-v1.js');
const {createHash}=require('node:crypto');
const ACTIONS=Object.freeze(['strategyPerformanceV1','personalCoachV1']);
const empty=()=>({schemaVersion:1,status:'unavailable'});
const exact=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const text=(s,n)=>typeof s==='string'&&s.length>0&&s.length<=n&&!/[\x00-\x20\x7f]/.test(s);
const scope=(x,t)=>exact(x,['owner','account','generation','expiresAt'])&&[x.owner,x.account,x.generation].every(v=>text(v,256))&&Number.isSafeInteger(t)&&Number.isSafeInteger(x.expiresAt)&&x.expiresAt>t?Object.freeze({...x}):null;
const same=(a,b)=>a&&b&&a.owner===b.owner&&a.account===b.account&&a.generation===b.generation&&a.expiresAt===b.expiresAt;
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const perfKeys='schemaVersion status source asOf expiresAt records reviewPolicy resultRevision'.split(' ');
const rowKeys='id tradeDate strategy style market industry symbol scope signalAt entryAt exitAt netReturn capitalBasisVerified capitalBasisId capitalReturn comparisonKey regime theme role status failureReason'.split(' ');
const policyKeys='schemaVersion minClosed minDays minSymbols model manifestDigest'.split(' ');
function iso(s){const t=Date.parse(s);return typeof s==='string'&&Number.isFinite(t)&&new Date(t).toISOString()===s?t:NaN;}
function project(action,v,t,allowSynthetic,until){
 if(!Number.isSafeInteger(until)||until<=t)return empty();
 if(v?.status!=='ready')return empty();
 if(action==='personalCoachV1'){
  if(v.source!=='actual'&&!(allowSynthetic&&v.source==='synthetic'))return empty();
  // Reuse the existing allowlisted memory projection (drops raw fills, account IDs, etc.).
  const s=coachSession({currentSession:()=> 'projection',now:()=>t});
  if(!s.accept(s.begin(),v))return empty();
  const result=s.getSnapshot();return {...result,expiresAt:Math.min(result.expiresAt,until)};
 }
 if(!exact(v,perfKeys)||v.schemaVersion!==1||v.source!=='backtest'||!exact(v.reviewPolicy,policyKeys)||!validReviewPolicy(v.reviewPolicy)||!Array.isArray(v.records)||v.records.length>10000)return empty();
 const a=iso(v.asOf),e=iso(v.expiresAt);
 if(!(a<=t&&e>t&&e>a&&e-a<=60000)||v.records.some(r=>!exact(r,rowKeys)||r.capitalBasisVerified!==false||r.capitalBasisId!==null||r.capitalReturn!==null||r.scope!=='new'||!['closed','unfilled'].includes(r.status)||Object.values(r).some(x=>x!==null&&!['string','number','boolean'].includes(typeof x))))return empty();
 const n=normalize(v.records);if(n.rejected||n.rows.some(r=>!r.comparisonKey)||sha({reviewPolicy:v.reviewPolicy,records:v.records})!==v.resultRevision)return empty();
 return {...structuredClone(v),expiresAt:new Date(Math.min(e,until)).toISOString()};
}
async function parse(req,signal,authTransport){
 const len=req.headers.get('content-length');if(len!==null&&(!/^\d+$/.test(len)||Number(len)>4096))throw Error('BODY');
 if(!req.body)throw Error('BODY');const reader=req.body.getReader();let size=0;const parts=[];const cancel=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',cancel,{once:true});if(signal.aborted)cancel();
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){void reader.cancel().catch(()=>{});throw Error('BODY');}parts.push(Buffer.from(value));}}finally{signal.removeEventListener('abort',cancel);reader.releaseLock();}
 const p=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts)));
 if(authTransport==='relay-bearer'){
  const bearer=req.headers.get('Authorization')||'';
  if(!exact(p,['action'])||!ACTIONS.includes(p.action)||!/^Bearer [a-fA-F0-9]{64}$/.test(bearer)||req.headers.get('X-MyInvest-Dev-Client')!=='dashboard-v2-dev')throw Error('BODY');
  return {action:p.action,token:bearer.slice(7)};
 }
 if(req.headers.has('Authorization')||!exact(p,['action','token'])||!ACTIONS.includes(p.action)||!text(p.token,2048))throw Error('BODY');return p;
}
function createInvestmentReadHttp({endpoint,origin,resolveSession,authorize,readPerformance,readCoach,now=Date.now,allowSynthetic=false,maxConcurrent=4,timeoutMs=15000,authTransport='body'}={}){
 const ep=new URL(endpoint),org=new URL(origin);
 if(ep.protocol!=='https:'||ep.username||ep.password||ep.search||ep.hash||ep.pathname!=='/api/investment-read-v1'||org.protocol!=='https:'||org.origin!==origin||![resolveSession,authorize,readPerformance,readCoach,now].every(f=>typeof f==='function')||!['body','relay-bearer'].includes(authTransport)||authTransport==='relay-bearer'&&(allowSynthetic||org.origin!=='https://kocoro97-corab.github.io'||ep.href!=='https://myinvest-v2-dev-relay.kocoro97.workers.dev/api/investment-read-v1')||typeof allowSynthetic!=='boolean'||!Number.isInteger(maxConcurrent)||maxConcurrent<1||maxConcurrent>32||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>29000)throw Error('INVESTMENT_READ_CONFIG');
 const headers={'Access-Control-Allow-Origin':origin,'Vary':'Origin','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','Content-Type':'application/json','X-Content-Type-Options':'nosniff'};
 const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers});
 const fail=(status,code)=>reply(status,{success:false,code});let active=0;
 return async req=>{
  if(req.url!==ep.href||req.headers.get('Origin')!==origin)return fail(403,'ROUTE_DENIED');
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':authTransport==='relay-bearer'?'Content-Type, Authorization, X-MyInvest-Dev-Client':'Content-Type'}});
  if(req.method!=='POST')return fail(405,'METHOD_DENIED');
  if(!/^application\/json(?:;|$)/i.test(req.headers.get('Content-Type')||''))return fail(400,'JSON_REQUIRED');
  if(active>=maxConcurrent)return fail(429,'READ_BUSY');active++;
  const ctrl=new AbortController(),signal=ctrl.signal;const abort=()=>ctrl.abort();
  req.signal.addEventListener('abort',abort,{once:true});if(req.signal.aborted)abort();
  let timer;const work=(async()=>{
  try{
   let p;try{p=await parse(req,signal,authTransport);}catch{return fail(400,'REQUEST_INVALID');}
   if(signal.aborted)return fail(400,'REQUEST_CANCELLED');
   const start=now(),ctx={signal};let initial;
   try{initial=scope(await resolveSession(p.token,ctx),now());}catch{return fail(401,'AUTH_REQUIRED');}
   if(!initial)return fail(401,'AUTH_REQUIRED');
   const allowed=async()=>!signal.aborted&&same(initial,scope(await resolveSession(p.token,ctx),now()))&&await authorize(initial,p.action,ctx)===true&&same(initial,scope(await resolveSession(p.token,ctx),now()))&&!signal.aborted;
   try{
    if(!await allowed())return fail(403,'SCOPE_DENIED');
    const raw=await (p.action==='personalCoachV1'?readCoach:readPerformance)(p.token,ctx);
    if(!await allowed())return fail(403,'SCOPE_DENIED');
    const t=now();if(!Number.isSafeInteger(t)||!Number.isSafeInteger(start)||t<start||t-start>=30000)return fail(503,'READ_EXPIRED');
    const data=project(p.action,raw,t,allowSynthetic,initial.expiresAt),encoded=JSON.stringify({success:true,data});
    if(Buffer.byteLength(encoded)>2*1024*1024)return fail(503,'READ_RESPONSE_LIMIT');
    if(signal.aborted)return fail(400,'REQUEST_CANCELLED');
    return new Response(encoded,{status:200,headers});
   }catch{return fail(503,'READ_UNAVAILABLE');}
  }finally{active--;}
  })();
  try{return await Promise.race([work,new Promise(resolve=>{timer=setTimeout(()=>{ctrl.abort();resolve(fail(503,'READ_TIMEOUT'));},timeoutMs);})]);}
  finally{clearTimeout(timer);req.signal.removeEventListener('abort',abort);}
 };
}
// Compose the real existing publisher with the scheduled coach's read path.
// The browser never supplies owner, account, facts, proof, or a collection command.
function createInvestmentReadHost({performance,coachRefresh,...config}={}){
 if(typeof coachRefresh?.read!=='function'||!performance)throw Error('INVESTMENT_READ_HOST_CONFIG');
 const publish=createPerformancePublisher({...performance,now:config.now??Date.now});
 return createInvestmentReadHttp({...config,readPerformance:session=>publish(session),readCoach:session=>coachRefresh.read(session)});
}
module.exports=Object.freeze({createInvestmentReadHttp,createInvestmentReadHost});
