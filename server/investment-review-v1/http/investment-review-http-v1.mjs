'use strict';
// Isolated, opt-in dev route. No deployment, provider calls, writes or scheduling.
// All session/authorization/revision/evidence callbacks must be host-owned.
import {createInvestmentReviewSnapshot} from './investment-review-snapshot-v1.mjs';
import {equalFlatRecord as equal,joinBytes} from './review-web-primitives.mjs';
const ENDPOINT='https://myinvest-v2-dev-relay.kocoro97.workers.dev/api/investment-review-v1';
const ORIGIN='https://kocoro97-corab.github.io';
const ACTION='investmentReviewV1';
const time=x=>Number.isSafeInteger(x)&&x>0;
const id=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
const exact=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
function scope(x,t){return exact(x,['owner','account','generation','expiresAt'])&&typeof x.owner==='string'&&x.owner.length>0&&x.owner.length<=256&&!/[\x00-\x20\x7f]/.test(x.owner)&&id(x.account)&&id(x.generation)&&time(t)&&time(x.expiresAt)&&x.expiresAt>t?Object.freeze({...x}):null;}
async function parse(req,signal){
 const n=req.headers.get('content-length');if(n!==null&&(!/^\d+$/.test(n)||Number(n)>4096))throw Error('BODY');
 if(!req.body||signal.aborted)throw Error('BODY');const reader=req.body.getReader(),parts=[];let bytes=0;
 const cancel=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',cancel,{once:true});if(signal.aborted)cancel();
 try{while(true){const r=await reader.read();if(signal.aborted)throw Error('BODY');if(r.done)break;bytes+=r.value.byteLength;if(bytes>4096){cancel();throw Error('BODY');}parts.push(new Uint8Array(r.value));}const p=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(joinBytes(parts,bytes)));if(!exact(p,['action'])||p.action!==ACTION)throw Error('BODY');}finally{signal.removeEventListener('abort',cancel);reader.releaseLock();}
}
function createInvestmentReviewHttp({enabled=false,endpoint=ENDPOINT,origin=ORIGIN,resolveSession,authorize,readRevision,readSavedBundle,attestBundle,readHistoricalMarkets,attestHistoricalMarkets,readHistoricalHoldingBundle,attestHistoricalHoldingBundle,now=Date.now,timeoutMs=15000,maxConcurrent=4}={}){
 if(typeof enabled!=='boolean'||endpoint!==ENDPOINT||origin!==ORIGIN||![resolveSession,authorize,readRevision,readSavedBundle,attestBundle,now].every(f=>typeof f==='function')||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>25000||!Number.isInteger(maxConcurrent)||maxConcurrent<1||maxConcurrent>16)throw Error('REVIEW_HTTP_CONFIG');
 if(!((readHistoricalMarkets===undefined&&attestHistoricalMarkets===undefined)||(typeof readHistoricalMarkets==='function'&&typeof attestHistoricalMarkets==='function')))throw Error('REVIEW_HTTP_CONFIG');
 if(!((readHistoricalHoldingBundle===undefined&&attestHistoricalHoldingBundle===undefined)||(typeof readHistoricalMarkets==='function'&&typeof attestHistoricalMarkets==='function'&&typeof readHistoricalHoldingBundle==='function'&&typeof attestHistoricalHoldingBundle==='function')))throw Error('REVIEW_HTTP_CONFIG');
 const headers={'Access-Control-Allow-Origin':origin,'Vary':'Origin','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','Content-Type':'application/json','X-Content-Type-Options':'nosniff'};
 const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers});const fail=(status,code)=>reply(status,{success:false,code});let active=0;
 return async req=>{
  if(!enabled)return fail(404,'ROUTE_DISABLED');
  if(req.url!==endpoint||req.headers.get('Origin')!==origin)return fail(403,'ROUTE_DENIED');
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization, X-MyInvest-Dev-Client'}});
  if(req.method!=='POST')return fail(405,'METHOD_DENIED');
  if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))return fail(400,'JSON_REQUIRED');
  const bearer=req.headers.get('Authorization')||'';
  if(!/^Bearer [a-fA-F0-9]{64}$/.test(bearer)||req.headers.get('X-MyInvest-Dev-Client')!=='dashboard-v2-dev')return fail(401,'AUTH_REQUIRED');
  if(req.signal.aborted)return fail(400,'REQUEST_CANCELLED');if(active>=maxConcurrent)return fail(429,'READ_BUSY');active++;
  const ctrl=new AbortController(),signal=ctrl.signal;const abort=()=>ctrl.abort();req.signal.addEventListener('abort',abort,{once:true});if(req.signal.aborted)abort();
  const ctx=Object.freeze({signal});const token=bearer.slice(7);let timer;
  const work=(async()=>{try{
   try{await parse(req,signal);}catch{return fail(400,'REQUEST_INVALID');}if(signal.aborted)return fail(400,'REQUEST_CANCELLED');
   const start=now();let initial;try{initial=scope(await resolveSession(token,ctx),now());}catch{return fail(401,'AUTH_REQUIRED');}if(!initial)return fail(401,'AUTH_REQUIRED');
   const resolve=async()=>{if(signal.aborted)return null;const s=scope(await resolveSession(token,ctx),now());return !signal.aborted&&equal(s,initial)?s:null;};
   const allowed=async()=>!!await resolve()&&await authorize(initial,ACTION,ctx)===true&&!!await resolve();
   if(!await allowed())return fail(403,'SCOPE_DENIED');
   // The public-facing snapshot receives no browser-controlled owner/account or revision.
   // Storage callbacks receive only server-resolved owner and account; never the token.
   const read=createInvestmentReviewSnapshot({resolveScope:resolve,authorize:async(owner,account)=>!signal.aborted&&owner===initial.owner&&account===initial.account&&await authorize(initial,ACTION,ctx)===true&&!signal.aborted,readRevision,readSavedBundle,attestBundle,readHistoricalMarkets,attestHistoricalMarkets,readHistoricalHoldingBundle,attestHistoricalHoldingBundle,now});
   const result=await read(null,{signal});
   if(!await allowed())return fail(403,'SCOPE_DENIED');const end=now();if(signal.aborted||!time(end)||end<start||end-start>=timeoutMs)return fail(503,'READ_EXPIRED');
   if(!result)return reply(200,{success:true,data:null});
   const expiresAt=Math.min(result.expiresAt,initial.expiresAt,start+30000);if(expiresAt<=end)return fail(503,'READ_EXPIRED');
   const data={...result,expiresAt};if(data.historicalHoldingReview){const until=Math.min(data.historicalHoldingReview.expiresAt,expiresAt);if(until<=end)delete data.historicalHoldingReview;else data.historicalHoldingReview={...data.historicalHoldingReview,expiresAt:until};}
   const encoded=JSON.stringify({success:true,data});if(new TextEncoder().encode(encoded).byteLength>2*1024*1024)return fail(503,'READ_RESPONSE_LIMIT');
   if(signal.aborted)return fail(400,'REQUEST_CANCELLED');return new Response(encoded,{status:200,headers});
  }catch{return fail(503,'READ_UNAVAILABLE');}finally{active--;}})();
  try{return await Promise.race([work,new Promise(resolve=>{timer=setTimeout(()=>{ctrl.abort();resolve(fail(503,'READ_TIMEOUT'));},timeoutMs);})]);}finally{clearTimeout(timer);req.signal.removeEventListener('abort',abort);}
 };
}
export {createInvestmentReviewHttp,ENDPOINT,ORIGIN,ACTION};
