'use strict';
// Optional authenticated, read-only public market snapshot gateway. No fetch,
// scheduler, NH, order, private account, browser binding or arbitrary key access.
const {readPlan}=require('./priority-quote-runner-v1.cjs');
const {readSaved:readMacro}=require('./routed-macro-collection-v1.cjs');
const {readCombined}=require('./public-news-collection-v1.cjs');
const {createSectorPreanalysis}=require('./sector-preanalysis-runtime-v1.cjs');
const {createNewsSectorLink}=require('./news-sector-link-runtime-v1.cjs');
const {createCandidateDiscovery}=require('./candidate-discovery-runtime-v1.cjs');
const {createDiscoveredStrategy}=require('./discovered-strategy-runtime-v1.cjs');
const {background}=require('./collection-cadence-v1.cjs');
const datasets=['quotes','indices','fxFutures','news','sectors','newsLinks','candidates','strategies'];
const periodic=['candidates','strategies'];
const MAX_BODY=4096,MAX_REPLY=2*1024*1024;
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const ok=(v)=>{if(!v)throw Error('SAVED_SCOPE');};
const list=(x,max)=>Array.isArray(x)&&x.length<=max;
const validTime=x=>Number.isSafeInteger(x)&&x>=0;
const token=x=>typeof x==='string'&&x.length>0&&x.length<=2048&&!/[\x00-\x20\x7f]/.test(x);
const pick=(x,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(x,k)).map(k=>[k,x[k]]));
async function readBody(req){const len=req.headers.get('Content-Length');if(len!==null&&(!/^\d+$/.test(len)||Number(len)>MAX_BODY))throw Error();if(!req.body)throw Error();const rd=req.body.getReader(),parts=[];let n=0;try{while(true){const {done,value}=await rd.read();if(done)break;n+=value.byteLength;if(n>MAX_BODY){void rd.cancel().catch(()=>{});throw Error();}parts.push(value);}const bytes=new Uint8Array(n);let at=0;for(const part of parts){bytes.set(part,at);at+=part.byteLength;}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}finally{rd.releaseLock();}}
function valid(p){return exact(p,periodic.includes(p?.dataset)?['action','token','dataset','market','period']:['action','token','dataset','market'])&&p.action==='marketSavedV1'&&token(p.token)&&datasets.includes(p.dataset)&&['KR','US'].includes(p.market)&&(!periodic.includes(p.dataset)||[1,5,20,60].includes(p.period));}
function createSavedGateway({storage,endpoint,origin,authenticate,resolveScope,authorizeView,strategy,allowSessionReuse=false,now=Date.now}={}){
 const ep=new URL(endpoint),org=new URL(origin);if(ep.protocol!=='https:'||ep.username||ep.password||ep.search||ep.hash||ep.pathname!=='/api/market-saved-v1'||org.protocol!=='https:'||org.origin!==origin||typeof storage?.transaction!=='function'||![authenticate,resolveScope,authorizeView,now].every(f=>typeof f==='function'))throw Error('SAVED_GATEWAY_CONFIG');
 // Read-only capability even if a future reader attempts to write. Host scope,
 // authorization and strategy evidence callbacks MUST be local saved-only.
 const ro=Object.freeze({transaction:fn=>storage.transaction(tx=>fn(Object.freeze({get:k=>tx.get(k)})))});
 const sector=createSectorPreanalysis(ro,{now,loadSavedHistory:()=>{throw Error('READ_ONLY');}});
 const links=createNewsSectorLink(ro,{sectorAnalysis:sector,now});
 const discovery=createCandidateDiscovery(ro,{sectorAnalysis:sector,newsSectorLink:links,now});
 const strategies=strategy===undefined?null:createDiscoveredStrategy(ro,{discovery,now,strategyVersion:strategy.strategyVersion,loadSavedEvidence:(q,opts)=>strategy.loadSavedEvidence(q,{...opts,storage:ro}),authenticateEvidence:(p,opts)=>strategy.authenticateEvidence(p,{...opts,storage:ro})});
 if(strategy!==undefined&&![strategy.loadSavedEvidence,strategy.authenticateEvidence].every(f=>typeof f==='function'))throw Error('SAVED_GATEWAY_CONFIG');
 const headers={'Access-Control-Allow-Origin':origin,'Vary':'Origin','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','Content-Type':'application/json','X-Content-Type-Options':'nosniff'};
 const response=(status,data)=>new Response(JSON.stringify(data),{status,headers});
 const error=(status,code)=>response(status,{success:false,code});
 async function view(q,input,signal){
  switch(q.dataset){
   case 'quotes': {
    // Only public universe reasons. Never expose watch/holding memberships or request keys.
    ok(list(input?.candidates,500)&&list(input.sessions,100)&&input.candidates.every(c=>c.market===q.market&&c.source==='ROUTED_PUBLIC'&&['base','leader','issue','swing'].includes(c.reason))&&input.sessions.every(s=>s.market===q.market&&s.source==='ROUTED_PUBLIC'));
    const expected=new Map();for(const c of input.candidates){ok(typeof c.listing==='string'&&typeof c.basis==='string');const key=JSON.stringify([c.market,c.venue,c.currency,c.symbol,c.source]);const identity=JSON.stringify([c.listing,c.basis]);ok(!expected.has(key)||expected.get(key)===identity);expected.set(key,identity);}
    const rows=await readPlan({...input,foreground:true},{storage:ro,now});
    const items=rows.filter(r=>r.status!=='inactive').map(r=>{const d=r.display;const usable=d&&typeof d.provider==='string'&&!/^nh(?:$|[-_])/i.test(d.provider)&&JSON.stringify([d.listing,d.basis])===expected.get(JSON.stringify(['market','venue','currency','symbol','source'].map(k=>r.target[k])));const data=usable?pick(d,['price','observedAt','receivedAt','sessionId','lane','fresh','provider','listing','basis','previousClose','previousCloseAt','previousCloseVerified','nativeUntil']):null;if(data?.nativeUntil!==undefined){const until=Math.max(0,...input.candidates.filter(c=>['market','venue','currency','symbol','source'].every(k=>c[k]===r.target[k])).map(c=>c.expiresAt));data.nativeUntil=Math.min(data.nativeUntil,until);if(data.nativeUntil<=now())delete data.nativeUntil;}return {target:r.target,data};});
    return {items,partial:items.length===0||items.some(r=>!r.data?.fresh)};
   }
   case 'indices':case 'fxFutures':{
    ok(list(input?.targets,100)&&input.targets.every(t=>t.market===q.market&&(q.dataset==='indices'?t.kind==='index':['fx','future'].includes(t.kind))));
    const seen=new Set();const items=[];for(const t of input.targets){if(signal.aborted)return null;const id=JSON.stringify([t.kind,t.market,t.venue,t.listing,t.currency,t.session,t.basis]);ok(!seen.has(id));seen.add(id);const d=await readMacro(ro,t,{now,foreground:true,allowPriorDisplay:true});
     const target=pick(t,['kind','market','venue','listing','currency','session','basis','sessionId','previousCloseAt']);
     if(target.kind==='index'&&target.session==='regular')target.session='REGULAR';
     if(d?.historicalReference===true){target.sessionId=d.sessionId;delete target.previousCloseAt;}
     items.push({target,data:d?{...pick(d,['price','observedAt','receivedAt','storedAt','tradingDay','provider','fresh','previousClose','previousCloseAt','previousCloseVerified','historicalReference']),...(d.historicalReference===true?{displayUntil:Math.min(now()+30000,t.validUntil)}:{}),...(d.fresh===true&&d.previousCloseVerified===true?{nativeUntil:Math.min(d.observedAt+60000,t.end,t.validUntil)}:{})}:null});}return {items,partial:items.length===0||items.some(r=>!r.data?.fresh)};
   }
   case 'news': {
    ok(list(input?.targets,20)&&input.targets.every(t=>t.market===q.market||t.market==='GLOBAL'));
    const d=await readCombined(ro,input.targets,{now,foreground:true});
    const items=d.items.map(r=>({id:r.id,variants:r.variants.map(v=>pick(v,['id','source','market','kind','title','canonicalUrl','publishedAt','updatedAt','authority','filingId','receivedAt','fresh','associations']))}));
    return {sources:d.sources,items,partial:!d.sources.length||d.sources.some(s=>!s.fresh)};
   }
   case 'sectors': {
    ok(input?.market===q.market&&typeof input.expectedDay==='string'&&validTime(input.cutoff)&&input.cutoff<=now());const d=await sector.readSaved(input);if(!d||d.expectedDay!==input.expectedDay||d.cutoff!==input.cutoff)return null;
    return {...d,fresh:now()-d.checkedAt<background.sectorTheme};
   }
   case 'newsLinks':case 'candidates':case 'strategies': {
    ok(input?.sector?.market===q.market&&(!periodic.includes(q.dataset)||input.period===q.period));
    const reader=q.dataset==='newsLinks'?links:q.dataset==='candidates'?discovery:strategies;
    if(!reader)return null;const d=await reader.readSaved(input,{signal});
    if(d?.status!=='saved-reference'||d.market!==q.market||!validTime(d.expiresAt)||d.expiresAt<=now())return null;return d;
   }
   default:throw Error('SAVED_SCOPE');
  }
 }
 return async req=>{
  if(req.url!==ep.href||req.headers.get('Origin')!==origin)return error(403,'ROUTE_DENIED');
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type'}});
  if(req.method!=='POST')return error(405,'METHOD_DENIED');
  if(!/^application\/json(?:;|$)/i.test(req.headers.get('Content-Type')||''))return error(400,'JSON_REQUIRED');
  let p;try{p=await readBody(req);if(!valid(p))throw Error();}catch{return error(400,'REQUEST_INVALID');}
  if(req.signal.aborted)return error(400,'REQUEST_CANCELLED');
  let subject;try{subject=await authenticate(p.token,{signal:req.signal});if(typeof subject!=='string'||!subject||subject.length>256)throw Error();}catch{return error(401,'AUTH_REQUIRED');}
  if(req.signal.aborted)return error(400,'REQUEST_CANCELLED');
  const q=Object.freeze(pick(p,['dataset','market','period']));
  try{const scope=structuredClone(await resolveScope(subject,q,{signal:req.signal}));if(req.signal.aborted)return error(400,'REQUEST_CANCELLED');if(scope===null)return error(403,'SCOPE_DENIED');ok(exact(scope,['input','validUntil'])&&validTime(scope.validUntil));if(scope.validUntil<=now())return error(403,'SCOPE_DENIED');
   const d=await view(q,scope.input,req.signal);if(req.signal.aborted)return error(400,'REQUEST_CANCELLED');
   // Recheck *current* session/entitlement, source display rights and derived
   // dependencies in trusted host after the read; no token or scope keys returned.
   if(scope.validUntil<=now()||await authorizeView(subject,q,{input:structuredClone(scope.input),data:structuredClone(d),signal:req.signal})!==true||scope.validUntil<=now()||d?.expiresAt!==undefined&&d.expiresAt<=now())return error(403,'SCOPE_DENIED');
   if(req.signal.aborted)return error(400,'REQUEST_CANCELLED');
   if(['indices','fxFutures','quotes'].includes(q.dataset)&&d)for(const row of d.items){if(row.data?.nativeUntil!==undefined)row.data.nativeUntil=Math.min(row.data.nativeUntil,scope.validUntil);if(row.data?.displayUntil!==undefined)row.data.displayUntil=Math.min(row.data.displayUntil,scope.validUntil);}
   // Explicit host opt-in only after authorization; short, absolute lease, never
   // extended on a browser cache hit. Incomplete or unverifiable data is not leased.
   const leaseNow=now();let reuseUntil=null;
   if(allowSessionReuse===true&&['indices','fxFutures','quotes'].includes(q.dataset)&&d?.partial===false&&d.items.length&&d.items.every(r=>r.data?.fresh===true&&r.data.previousCloseVerified===true&&typeof r.data.provider==='string'&&!/^nh(?:$|[-_])/i.test(r.data.provider)&&validTime(r.data.nativeUntil)&&r.data.nativeUntil>leaseNow)){
    const until=Math.min(scope.validUntil,leaseNow+30000,...d.items.map(r=>r.data.nativeUntil));if(until>leaseNow)reuseUntil=until;
   }
   const refs=q.dataset==='indices'&&d?.items?.length&&d.items.every(r=>r.data?.historicalReference===true&&r.data.fresh===false&&r.data.displayUntil>leaseNow);
   const referenceReuseUntil=allowSessionReuse===true&&refs?Math.min(scope.validUntil,...d.items.map(r=>r.data.displayUntil)):null;
   const result={...(referenceReuseUntil===null?{}:{referenceReuseUntil}),...(reuseUntil===null?{}:{reuseUntil}),success:true,status:d===null?'not-ready':'saved-reference',canonical:false,...q,data:d};const wire=JSON.stringify(result);if(new TextEncoder().encode(wire).byteLength>MAX_REPLY)return error(503,'SAVED_RESPONSE_LIMIT');return new Response(wire,{status:200,headers});
  }catch{return error(503,'SAVED_DATA_UNAVAILABLE');}
 };
}
module.exports=Object.freeze({createSavedGateway});
