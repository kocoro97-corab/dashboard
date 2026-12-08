'use strict';
// Read-only binding for the existing authenticated marketSavedV1 gateway.
// The operator supplies verified catalog/rights callbacks, never browser keys.
const {createHash}=require('node:crypto');
const {createSavedGateway}=require('../../server/market-saved-gateway-v1.cjs');
const {snapshotKey:macroSnapshotKey}=require('../../server/routed-macro-collection-v1.cjs');
const ROUTE='https://myinvest-v2-dev-relay.kocoro97.workers.dev/api/market-saved-v1';
const ORIGIN='https://kocoro97-corab.github.io';
const SELECT='SELECT payload, sha256 FROM public_market_index_observations_v1 WHERE snapshot_key = ?1 LIMIT 1';
const MACRO=['kind','market','venue','listing','currency','session','basis'];
const QUOTE=['market','venue','currency','symbol','source'];
const key=(prefix,fields,x)=>prefix+':'+createHash('sha256').update(JSON.stringify(fields.map(k=>x[k]))).digest('hex');
const hash=v=>createHash('sha256').update(v).digest('hex');
const limit=12;
const family=(q,x)=>q.dataset==='indices'&&x.kind==='index'||q.dataset==='fxFutures'&&['fx','future'].includes(x.kind);
const validReply=row=>row&&typeof row.payload==='string'&&new TextEncoder().encode(row.payload).length<=4096&&typeof row.sha256==='string'&&hash(row.payload)===row.sha256;
function createMarketSavedD1Bridge({env,authenticate,resolveScope,authorizeView,authorizeRecord,
                                     readApprovedMacro,readApprovedQuote,now=Date.now}={}){
 if(env?.MYINVEST_SAVED_INDEX_READ!=='true'||typeof env?.MARKET_D1?.prepare!=='function')return null;
 if(![authenticate,resolveScope,authorizeView,authorizeRecord,now].every(x=>typeof x==='function')||
    [readApprovedMacro,readApprovedQuote].some(x=>x!==undefined&&typeof x!=='function'))throw Error('SAVED_D1_HOST');
 return request=>{
  const keys=new Map();let calls=0,verifiedToken=null;
  const storage=Object.freeze({transaction:fn=>fn(Object.freeze({async get(k){
   const target=keys.get(k);if(!target||request.signal.aborted||++calls>limit)throw Error('SAVED_D1_BOUND');
   const {read,fields,identity,subject,q}=target;
   const row=await read(k);if(row===null||row===undefined)return undefined;
   if(request.signal.aborted||!validReply(row))throw Error('SAVED_D1_INTEGRITY');
   const data=JSON.parse(row.payload);
   if(!data||!fields.every(f=>data[f]===identity[f]))throw Error('SAVED_D1_IDENTITY');
   return await authorizeRecord(subject,q,structuredClone(data),{signal:request.signal})===true&&!request.signal.aborted?data:undefined;
  }}))});
  const handler=createSavedGateway({storage,endpoint:ROUTE,origin:ORIGIN,now,allowSessionReuse:true,
   async authenticate(token,o){if(!/^[a-fA-F0-9]{64}$/.test(token))return null;
    const principal=await authenticate(token,o);if(typeof principal==='string'&&principal.length&&principal.length<=256)verifiedToken=token;return principal;},
   async resolveScope(subject,q,opts){
    if(!['indices','fxFutures','quotes'].includes(q.dataset)||q.dataset==='fxFutures'&&!readApprovedMacro||q.dataset==='quotes'&&!readApprovedQuote)return null;
    const scope=await resolveScope(subject,q,opts);
    if(!scope||request.signal.aborted||!Number.isSafeInteger(scope.validUntil)||scope.validUntil<=now())return null;
    const quotes=q.dataset==='quotes',rows=quotes?scope.input?.candidates:scope.input?.targets;
    if(!Array.isArray(rows)||rows.length>limit)return null;
    for(const r of rows){
     if(r?.market!==q.market||(!quotes&&!family(q,r))||quotes&&r.source!=='ROUTED_PUBLIC')return null;
     const fields=quotes?QUOTE:MACRO;
     if(fields.some(f=>typeof r[f]!=='string'||!r[f]))return null;
     const id=quotes?key('priority-quote-v1',fields,r):macroSnapshotKey(r);
     const read=quotes?(id)=>readApprovedQuote(env.MARKET_D1,id):q.dataset==='fxFutures'?
        (id)=>readApprovedMacro(env.MARKET_D1,id):
        (id)=>env.MARKET_D1.prepare(SELECT).bind(id).first();
     keys.set(id,{read,fields,identity:Object.fromEntries(fields.map(f=>[f,r[f]])),subject,q});
    }
    return scope;
   },
   async authorizeView(subject,q,context){
    if(verifiedToken===null||request.signal.aborted||await authenticate(verifiedToken,{signal:request.signal})!==subject||request.signal.aborted)return false;
    return authorizeView(subject,q,context);
   }});
  return handler(request);
 };
}
module.exports=Object.freeze({createMarketSavedD1Bridge,ROUTE,ORIGIN});
