'use strict';
// Private host composition only. No HTTP routes, credentials, order calls or new store.
const {createHash}=require('node:crypto');
const {createTradeLedger}=require('./trade-ledger.cjs');
const {syncTradeHistory}=require('./incremental-trades.cjs');
const {createIncrementalFifoCache}=require('./incremental-fifo-cache.cjs');
const {createCoachBridge}=require('./coach-bridge.cjs');
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const unavailable=reason=>({schemaVersion:1,status:'unavailable',reason});
const valid=s=>s&&['owner','account','generation'].every(k=>typeof s[k]==='string'&&s[k].length>0&&s[k].length<=128)&&/^[A-Za-z0-9._:-]+$/.test(s.account);
const same=(a,b)=>valid(b)&&['owner','account','generation'].every(k=>a[k]===b[k]);

// Host resolves accounts and policy; neither comes from a browser request body.
// Reuse an already-approved storage.transaction implementation. The service never
// creates a DB/table, opens a network connection, or registers scheduled work.
function createAccountTradeService({storage,resolveScope,authorize,loadPolicy,provider,facts,now=Date.now}={}){
 const required=[resolveScope,authorize,loadPolicy,now,provider?.verifyContract,provider?.readPage,provider?.attestPages,provider?.attestWindow,provider?.proveOpening,facts?.readFacts,facts?.attest];
 if(typeof storage?.transaction!=='function'||required.some(f=>typeof f!=='function'))throw Error('TRADE_SERVICE_CONFIG');
 const active=new Set(),historySnapshots=new Map();
 const invalidate=session=>{const entry=historySnapshots.get(session);if(entry)clearTimeout(entry.timer);return historySnapshots.delete(session);};
 async function context(session,signal){
  const scope=structuredClone(await resolveScope(session));
  if(!valid(scope))return null;
  const current=async()=>!signal?.aborted&&same(scope,await resolveScope(session))&&!signal?.aborted;
  const allowed=async op=>await current()&&await authorize(scope,op,session)===true&&await current();
  if(!await allowed('TRADE_HISTORY_READ'))return null;
  const o=scope.owner,a=scope.account;
  const scoped=async(owner,account,op)=>owner===o&&account===a&&await allowed(op);
  const ledger=createTradeLedger({storage,now,
   authorize:async(owner,account,op)=>await scoped(owner,account,'TRADE_HISTORY_READ')&&(op!=='ingest'||await scoped(owner,account,'TRADE_HISTORY_STORE')),
   authorizeAnalysis:(owner,account)=>scoped(owner,account,'COACH_ANALYSIS_READ'),
   attestWindow:async(owner,account,window)=>await current()&&await provider.attestWindow(scope,window)===true&&await current(),
   attestCorrection:async(owner,account,change)=>typeof provider.attestCorrection==='function'&&await allowed('TRADE_HISTORY_CORRECT')&&await provider.attestCorrection(scope,change)===true&&await allowed('TRADE_HISTORY_CORRECT')
  });
  return {scope,current,allowed,scoped,ledger};
 }
 async function sync(session,{signal}={}){
  let lock;
  try{
   if(signal?.aborted)return unavailable('CANCELLED');
   const c=await context(session,signal);if(!c)return unavailable('DENIED');
   const {scope,current,allowed,scoped,ledger}=c;
   lock=hash([scope.owner,scope.account]);
   if(active.has(lock)){lock=null;return {schemaVersion:1,status:'busy'};}
   active.add(lock);
   if(!await allowed('TRADE_HISTORY_STORE'))return unavailable('DENIED');
   // Contract verification is host-owned and must establish the actual NH read
   // path, supported event scope, pagination, identities and permitted retention.
   if(await provider.verifyContract(scope)!==true||!await current())return unavailable('PROVIDER_CONTRACT_UNVERIFIED');
   const policy=await loadPolicy(scope);
   if(!policy||!await current())return unavailable('POLICY_UNAVAILABLE');
   const result=await syncTradeHistory({ledger,owner:scope.owner,account:scope.account,
    initialStart:policy.initialStart,end:policy.end,windowMs:policy.windowMs,
    reviewWindows:policy.reviewWindows,maxWindows:policy.maxWindows,signal,now,
    authorize:async(owner,account,op)=>await scoped(owner,account,op)&&await allowed('TRADE_HISTORY_STORE'),
    readPage:async(request,options)=>{
     if(signal?.aborted||!await allowed('TRADE_HISTORY_READ'))throw Error('DENIED');
     const page=await provider.readPage(scope,request,options);
     if(signal?.aborted||!await current())throw Error('DENIED');return page;
    },
    attestPages:async(owner,account,proof)=>await current()?provider.attestPages(scope,proof):null,
    proveOpening:async(owner,account,start)=>await current()?provider.proveOpening(scope,start):null
   });
   if(!await current()||signal?.aborted)return unavailable('SCOPE_CHANGED');
   // No raw fills, identifiers, proofs or vendor responses leave this method.
   const reasons=new Set(['CONFIG','DENIED','CONFLICT','SCOPE_CHANGED','OPENING_UNKNOWN','SYNC_FAILED','READ_FAILED','PAGE_INVALID','SNAPSHOT_CHANGED','FILL_INVALID','FILL_SCOPE','COUNT_MISMATCH','COVERAGE_UNVERIFIED','CURSOR_LOOP','PAGE_LIMIT','REFRESH_UNAVAILABLE','blocked','superseded','gap','unavailable','CORRECTION_UNVERIFIED']);
   return {schemaVersion:1,status:result.status,reason:result.reason===null?null:reasons.has(result.reason)?result.reason:'SYNC_UNAVAILABLE',changedWindows:result.changes.length,reads:result.reads,dirtyFrom:result.dirtyFrom};
  }catch{return unavailable('SERVICE_UNAVAILABLE');}
  finally{if(lock)active.delete(lock);}
 }
 async function report(session){
  try{
   const c=await context(session);if(!c||!await c.allowed('COACH_ANALYSIS_READ'))return unavailable('DENIED');
   const {scope,current,allowed,scoped,ledger}=c;
   const fifoCache=createIncrementalFifoCache({storage,authorize:(o,a)=>scoped(o,a,'COACH_ANALYSIS_READ')});
   const publish=createCoachBridge({ledger,fifoCache,now,
    authenticate:async()=>await current()?scope.owner:null,
    resolveAccount:async()=>await current()?scope.account:null,
    authorize:async()=>await allowed('TRADE_HISTORY_READ')&&await allowed('COACH_ANALYSIS_READ'),
    readFacts:(o,a,input)=>facts.readFacts(scope,input),
    attest:(o,normalized)=>facts.attest(scope,normalized),
    readOpening:typeof facts.readOpening==='function'?(o,a,input)=>facts.readOpening(scope,input):undefined,
    attestOpening:typeof facts.attestOpening==='function'?(o,a,opening,range)=>facts.attestOpening(scope,opening,range):undefined,
    attestAdvice:typeof facts.attestAdvice==='function'?(o,a,input)=>facts.attestAdvice(scope,input):undefined
   });
   const result=await publish(session);
   return await allowed('TRADE_HISTORY_READ')&&await allowed('COACH_ANALYSIS_READ')?result:unavailable('DENIED');
  }catch{return unavailable('SERVICE_UNAVAILABLE');}
 }
 async function history(session,{offset=0,pageSize=25,revision,filters={}}={}){
  try{
   if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>100||offset>0&&!/^[a-f0-9]{64}$/.test(revision||''))return unavailable('PAGE_INVALID');
   if(!filters||typeof filters!=='object'||Array.isArray(filters)||Object.keys(filters).some(k=>!['from','to','side','market','listingId'].includes(k)))return unavailable('FILTER_INVALID');
   const f={from:filters.from??0,to:filters.to??8640000000000000,side:filters.side??'ANY',market:filters.market??'ANY',listingId:filters.listingId??''};
   if(!Number.isSafeInteger(f.from)||!Number.isSafeInteger(f.to)||f.from<0||f.to>8640000000000000||f.from>=f.to||!['ANY','BUY','SELL'].includes(f.side)||!['ANY','KR','US'].includes(f.market)||typeof f.listingId!=='string'||f.listingId.length>128||f.listingId&&!/^[A-Za-z0-9._:-]+$/.test(f.listingId))return unavailable('FILTER_INVALID');
   const c=await context(session);if(!c||!await c.allowed('COACH_ANALYSIS_READ')){invalidate(session);return unavailable('DENIED');}
   const checkpoint=await c.ledger.checkpoint(c.scope.owner,c.scope.account),metadataPin=hash(checkpoint),at=now();
   if(checkpoint.status!=='available'){invalidate(session);return unavailable('NO_HISTORY');}
   for(const [s,entry] of historySnapshots)if(entry.expiresAt<=at)invalidate(s);
   let snapshot=historySnapshots.get(session);
   if(!snapshot||!same(c.scope,snapshot.scope)||snapshot.metadataPin!==metadataPin){
    invalidate(session);const value=await c.ledger.readForAnalysis(c.scope.owner,c.scope.account);
    if(value.status!=='available'||hash(await c.ledger.checkpoint(c.scope.owner,c.scope.account))!==metadataPin||!await c.allowed('TRADE_HISTORY_READ')||!await c.allowed('COACH_ANALYSIS_READ'))return unavailable('REVISION_CHANGED');
    if(value.fills.length>100000)return unavailable('SNAPSHOT_LIMIT');
    snapshot={scope:c.scope,metadataPin,value,revision:hash(value),asOf:at,expiresAt:at+30000};
    if(historySnapshots.size>=8)invalidate(historySnapshots.keys().next().value);historySnapshots.set(session,snapshot);
    snapshot.timer=setTimeout(()=>{if(historySnapshots.get(session)===snapshot)invalidate(session);},30000);snapshot.timer.unref?.();
   }
   const value={fills:snapshot.value.fills.filter(row=>row.at>=f.from&&row.at<f.to&&(f.side==='ANY'||row.side===f.side)&&(f.market==='ANY'||row.listingId.startsWith(f.market+':'))&&(!f.listingId||row.listingId===f.listingId))};
   const pin=hash([snapshot.revision,f]);
   if(revision!==undefined&&pin!==revision)return unavailable('REVISION_CHANGED');
   if(offset>value.fills.length)return unavailable('PAGE_INVALID');
   const rows=value.fills.slice(offset,offset+pageSize).map(f=>({...f,priceMinor:null}));
   if(!await c.allowed('COACH_ANALYSIS_READ')||!await c.allowed('TRADE_HISTORY_READ')){invalidate(session);return unavailable('DENIED');}
   // Authorization and page construction can overlap a correction or explicit
   // invalidation. Recheck only checkpoint metadata, not the full fills.
   if(hash(await c.ledger.checkpoint(c.scope.owner,c.scope.account))!==snapshot.metadataPin){
    if(historySnapshots.get(session)===snapshot)invalidate(session);
    return unavailable('REVISION_CHANGED');
   }
   if(historySnapshots.get(session)!==snapshot)return unavailable('REVISION_CHANGED');
   if(now()>=snapshot.expiresAt){invalidate(session);return unavailable('SNAPSHOT_EXPIRED');}
   return {schemaVersion:1,status:'ready',revision:pin,asOf:snapshot.asOf,expiresAt:snapshot.expiresAt,total:value.fills.length,rows,nextOffset:offset+rows.length<value.fills.length?offset+rows.length:null};
  }catch{invalidate(session);return unavailable('SERVICE_UNAVAILABLE');}
 }
 return Object.freeze({sync,report,history,invalidate});
}
module.exports=Object.freeze({createAccountTradeService});
