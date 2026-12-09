'use strict';
// Unwired development candidate. No SQL runs without trusted host injection.
const {createHash}=require('node:crypto');
const {snapshotKey}=require('../../server/routed-macro-collection-v1.cjs');
const keyPattern=/^routed-macro-v1:[a-f0-9]{64}$/;
const select='SELECT payload, sha256 FROM public_market_index_observations_v1 WHERE snapshot_key=?1 LIMIT 1';
const insert='INSERT INTO public_market_index_observations_v1 (snapshot_key,payload,sha256) VALUES (?1,?2,?3) ON CONFLICT(snapshot_key) DO NOTHING';
const update='UPDATE public_market_index_observations_v1 SET payload=?2, sha256=?3 WHERE snapshot_key=?1 AND sha256=?4';
const digest=value=>createHash('sha256').update(value).digest('hex');
function createIndexD1Project({db,consumeWriteBudget,authorizeCommit,signal}={}){
 if(typeof db?.prepare!=='function'||typeof consumeWriteBudget!=='function'||typeof authorizeCommit!=='function')
  throw Error('INDEX_D1_PORT_UNAVAILABLE');
 let used=false;
 return Object.freeze({async transaction(fn){
  if(used||signal?.aborted)throw Error('INDEX_D1_SCOPE');
  used=true;let before,key,staged,closed=false;
  const ops=Object.freeze({
   async get(k){
    if(closed||key!==undefined||signal?.aborted||!keyPattern.test(k))throw Error('INDEX_D1_SCOPE');
    key=k;before=await db.prepare(select).bind(k).first();return before;
   },
   put(k,row){
    if(closed||staged||!key||k!==key||before===undefined||typeof row?.payload!=='string'||
       new TextEncoder().encode(row.payload).length>4096||row.sha256!==digest(row.payload))throw Error('INDEX_D1_ENVELOPE');
    const parsed=JSON.parse(row.payload);
    if(parsed.kind!=='index'||parsed.verified!==true||snapshotKey(parsed)!==key)throw Error('INDEX_D1_IDENTITY');
    staged={row:{payload:row.payload,sha256:row.sha256},scope:Object.freeze({key,kind:parsed.kind,market:parsed.market,venue:parsed.venue,currency:parsed.currency,
     listing:parsed.listing,basis:parsed.basis,session:parsed.session,sessionId:parsed.sessionId,provider:parsed.provider,tradingDay:parsed.tradingDay,purpose:'public-index-saved-reference'})};
   }
  });
  let result;try{result=await fn(ops);}finally{closed=true;}
  if(!staged){if(result?.status==='published')throw Error('INDEX_D1_NO_WRITE');return result;}
  if(result?.status!=='published'||result.key!==key||result.sha256!==staged.row.sha256)throw Error('INDEX_D1_RESULT');
  const {payload,sha256}=staged.row;
  const allowed=async()=>!signal?.aborted&&await authorizeCommit(staged.scope,{signal})===true&&!signal?.aborted;
  if(!await allowed()||await consumeWriteBudget(staged.scope,{signal})!==true||!await allowed())
   return {status:signal?.aborted?'cancelled':'write-hold'};
  let r;try{
   r=before===null?await db.prepare(insert).bind(key,payload,sha256).run()
    :await db.prepare(update).bind(key,payload,sha256,before.sha256).run();
  }catch{return {status:'write-unverified',writeAttempts:1,confirmedWrites:null};}
  if(r?.success!==true||!Number.isInteger(r.meta?.changes))return {status:'write-unverified',writeAttempts:1,confirmedWrites:null};
  return r.meta.changes===1?{...result,writeAttempts:1,confirmedWrites:1}:{status:'write-conflict',writeAttempts:1,confirmedWrites:0};
 }});
}
module.exports=Object.freeze({createIndexD1Project});
