'use strict';
// Read-only staging adapter. No scheduler, provider transport, private holdings,
// or production binding. Host supplies independently verified auth + entitlement
// and a server-owned catalogue of eligible jobs and approved candidate queries.
const {createArchive}=require('./market-close-analysis-archive-v1.cjs');
const {createStrategyPreparation}=require('./market-strategy-preparation-v1.cjs');
const maxBody=8192,maxReply=2*1024*1024;
const phases=['REGULAR_CLOSE','AFTER_CHECKPOINT','AFTER_CLOSE'];
const exact=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const date=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString().slice(0,10)===x;
const token=x=>typeof x==='string'&&x.length>0&&x.length<=2048&&!/[\u0000-\u0020\u007f]/.test(x);
const symbol=(x,m)=>typeof x==='string'&&(m==='KR'?/^\d{6}$/:/^[A-Z][A-Z0-9.=-]{0,14}$/).test(x);
function valid(p){const candidate=p?.action==='marketPreparedCandidateV1';return exact(p,candidate?['action','token','market','day','symbol','mode']:['action','token','market','day','phase'])&&(candidate||p.action==='marketPreparedArchiveV1')&&token(p.token)&&['KR','US'].includes(p.market)&&date(p.day)&&(candidate?symbol(p.symbol,p.market)&&['day','swing'].includes(p.mode):phases.includes(p.phase)&&!(p.market==='US'&&p.phase==='AFTER_CHECKPOINT'));}
async function body(req){const len=req.headers.get('content-length');if(len!==null&&(!/^\d+$/.test(len)||Number(len)>maxBody))throw Error('BODY');if(!req.body)throw Error('BODY');const reader=req.body.getReader();let n=0;const chunks=[];try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>maxBody){void reader.cancel().catch(()=>{});throw Error('BODY');}chunks.push(Buffer.from(value));}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));}finally{reader.releaseLock();}}
function createPreparedHttp({storage,endpoint,origin,authenticate,resolveScope,now=Date.now}={}){
 const ep=new URL(endpoint),org=new URL(origin);if(ep.protocol!=='https:'||ep.username||ep.password||ep.search||ep.hash||ep.pathname!=='/api/market-prepared-v1'||org.protocol!=='https:'||org.origin!==origin||typeof storage?.transaction!=='function'||![authenticate,resolveScope,now].every(f=>typeof f==='function'))throw Error('PREPARED_HTTP_CONFIG');
 // Do not pass a writable storage capability to read services.
 const ro={transaction:fn=>storage.transaction(tx=>fn(Object.freeze({get:k=>tx.get(k)})))};
 const archive=createArchive(ro),strategy=createStrategyPreparation(ro);
 const headers={'Access-Control-Allow-Origin':origin,'Vary':'Origin','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','Content-Type':'application/json','X-Content-Type-Options':'nosniff'};
 const reply=(status,output)=>{const text=JSON.stringify(output);return new Response(text,{status,headers});};
 const error=(status,code)=>reply(status,{success:false,code});
 return async request=>{
  if(request.url!==ep.href||request.headers.get('Origin')!==origin)return error(403,'ROUTE_DENIED');
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type'}});
  if(request.method!=='POST')return error(405,'METHOD_DENIED');
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||''))return error(400,'JSON_REQUIRED');
  let p;try{p=await body(request);if(!valid(p))throw Error('BODY');}catch{return error(400,'REQUEST_INVALID');}
  if(request.signal.aborted)return error(400,'REQUEST_CANCELLED');
  let subject;try{subject=await authenticate(p.token,{signal:request.signal});if(typeof subject!=='string'||!subject||subject.length>256)throw Error('AUTH');}catch{return error(401,'AUTH_REQUIRED');}
  // Never send token to catalogue/read services. No client-provided source,
  // timestamps, job keys, universe, storage keys or strategy version accepted.
  const candidate=p.action==='marketPreparedCandidateV1',query=candidate?{market:p.market,day:p.day,phase:'REGULAR_CLOSE',symbol:p.symbol,mode:p.mode}:{market:p.market,day:p.day,phase:p.phase};
  try{
   if(request.signal.aborted)return error(400,'REQUEST_CANCELLED');
   const c=await resolveScope(subject,Object.freeze(query),{signal:request.signal});
   if(c===null)return error(403,'SCOPE_DENIED');
   const {job,selection,regularJob,query:approved}=structuredClone(c);
   const matches=(j,phase)=>j?.market===p.market&&j.day===p.day&&j.phase===phase&&Number.isSafeInteger(j.target)&&j.target<=now();
   if(!matches(job,query.phase)||!selection||(query.phase!=='REGULAR_CLOSE'&&!matches(regularJob,'REGULAR_CLOSE'))||(candidate&&(!approved||approved.symbol!==p.symbol||approved.mode!==p.mode)))throw Error('SCOPE');
   if(request.signal.aborted)return error(400,'REQUEST_CANCELLED');
   const saved=candidate?await strategy.readSaved(job,selection,approved):await archive.readSaved(job,selection,{regularJob:regularJob??null});
   if(request.signal.aborted)return error(400,'REQUEST_CANCELLED');
   if(!saved)return reply(200,{success:true,status:'not-ready',canonical:false,market:p.market,day:p.day,phase:query.phase,data:null});
   // Do not retransmit the complete regular analysis in each after-session
   // response; retain its reference for separately authorized regular reads.
   const view=candidate?{...saved,phase:query.phase}:{...saved,regular:saved.regular?{ref:saved.regular.ref}:null};
   const output={success:true,status:'saved-reference',canonical:false,data:view};
   if(Buffer.byteLength(JSON.stringify(output))>maxReply)return error(503,'SAVED_RESPONSE_LIMIT');
   return reply(200,output);
  }catch{return error(503,'SAVED_DATA_UNAVAILABLE');}
 };
}
module.exports=Object.freeze({createPreparedHttp});
