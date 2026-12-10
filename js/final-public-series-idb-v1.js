/* Local public cache; independent source provenance is required for final reads. */
(function(root){
'use strict';
const codec=typeof module==='object'&&module.exports?require('./final-public-series-record-v1.js'):root.MYInvestFinalPublicSeriesRecordV1;
const analysis=typeof module==='object'&&module.exports?require('./final-public-analysis-record-v1.js'):root.MYInvestFinalPublicAnalysisRecordV1;
const preview=typeof module==='object'&&module.exports?require('./sector-public-preview-v1.js'):root.MYInvestSectorPublicPreviewV1;
const ohlcv=typeof module==='object'&&module.exports?require('./final-public-ohlcv-record-v1.js'):root.MYInvestFinalPublicOhlcvRecordV1;
const DB='myinvest-v2-public-final-series-v1',STORE='verified-daily-close';
const MAX_TECHNICAL_ENTRIES=64; // Separate bounded ordinary cache; never evict confirmed history.
const MAX_ENTRIES=128,MAX_WRITES_PER_MINUTE=64,WAIT_MS=1500,META=':write-budget';
const OPEN=()=>new Promise(resolve=>{
 let req,finished=false;
 const done=out=>{if(finished){out?.close();return}finished=true;clearTimeout(timer);resolve(out)};
 const timer=setTimeout(()=>done(null),WAIT_MS);
 try{
  req=root.indexedDB?.open(DB,1);
  if(!req){done(null);return}
  req.onblocked=req.onerror=()=>done(null);
  req.onupgradeneeded=()=>{
   // Only this versioned, isolated database and its one store.
   if(finished){req.transaction.abort();return}
   const store=req.result.createObjectStore(STORE,{keyPath:'key'});
   store.createIndex('ordinal','ordinal',{unique:true});
  };
  req.onsuccess=()=>{
   const db=req.result;
   db.onversionchange=()=>db.close();done(db);
  };
 }catch{done(null)}
});
async function transact(mode,operation,fallback){
 const db=await OPEN();
 if(!db)return fallback;
 return new Promise(resolve=>{
  let done=false,tx,out=fallback,quota=false;
  const settle=value=>{if(done)return;done=true;clearTimeout(timer);db.close();resolve(value)};
  const timer=setTimeout(()=>{try{tx?.abort()}catch{}settle(fallback)},WAIT_MS);
  try{
   tx=db.transaction(STORE,mode);
   tx.oncomplete=()=>settle(out);
   tx.onerror=e=>{if(e.target?.error?.name==='QuotaExceededError')quota=true};
   tx.onabort=()=>settle((quota||tx.error?.name==='QuotaExceededError')&&mode==='readwrite'?
    {status:'quota'}:fallback);
   operation(tx.objectStore(STORE),v=>{out=v},e=>{
    if(e?.name==='QuotaExceededError')quota=true;
    tx.abort();
   });
  }catch{try{tx?.abort()}catch{}settle(fallback)}
 });
}
function criterionKey(c){
 const {market,symbol,latestSession,sourceRevision,analysisVersion}=c||{};
 if(!['KR','US'].includes(market)||latestSession?.market!==market||latestSession.verified!==true||latestSession.kind==='closed'||
    ![symbol,latestSession.date,sourceRevision,analysisVersion].every(v=>typeof v==='string'&&v.length>0&&v.length<=96))return null;
 return 'public-final-series:v1:'+JSON.stringify([market,symbol,latestSession.date,sourceRevision,analysisVersion,'yahoo-chart','1d']);
}
async function getWire(key){
 if(!key)return null;
 return transact('readonly',(s,set)=>{
  const req=s.get(key);req.onsuccess=()=>set(req.result?.wire??null);
 },null);
}
async function read(criteria){
 if(criteria?.force)return {status:'miss'};
 const key=criterionKey(criteria),raw=await getWire(key);
 const record=raw?await codec.decodeReusable({wire:raw,key,criteria}):null;
 return record?{status:'hit',record}:{status:'miss'};
}
async function remember(series,criteria){
 const encoded=await codec.encodeVerified({series,criteria});
 if(!encoded||criterionKey(criteria)!==encoded.key)return {status:'ineligible'};
 return put(encoded);
}
async function readAnalysis(criteria){
 if(criteria?.force||criteria?.trigger==='manual')return {status:'miss'};
 const wire=await getWire(analysis?.keyFor(criteria));
 const record=wire?await analysis.decode(wire,criteria):null;
 return record?{status:'hit',record}:{status:'miss'};
}
async function rememberAnalysis(value,criteria){
 const encoded=await analysis?.encode(value,criteria);
 return encoded?put(encoded):{status:'ineligible'};
}
async function readStockTechnical(symbol,provider,now=Date.now()){
 const codec=root.MYInvestPublicDailyTechnicalRecordV1,key=codec?.route(symbol,provider);
 const wire=await getWire(key),decoded=wire&&await codec.decode(wire,symbol,provider,now);
 return decoded&&wire===await getWire(key)?decoded:null;
}
const ordinaryWrites=new Map();
function reportOrdinary(kind,pending){
 return pending.then(result=>{
  const status=result?.status;
  if(['quota','capacity-limit','unavailable'].includes(status)){
   ordinaryWrites.delete(kind);ordinaryWrites.set(kind,status);
  }else if(status==='stored')ordinaryWrites.delete(kind);
  return result;
 });
}
function ordinaryWriteStat(){return {latestOrdinaryIssue:[...ordinaryWrites.values()].at(-1)??null,
 blockedOrdinaryKinds:ordinaryWrites.size};}
// Select only expired ordinary records. Keep deletion and insertion in one transaction.
function technicalReclaim(count,expired,capacity){
 if(!Number.isSafeInteger(count)||count<0||!Number.isSafeInteger(capacity)||capacity<1)return null;
 const needed=Math.max(0,count-capacity+1);
 if(!needed)return [];
 if(expired.length<needed)return null;
 return [...expired].sort((a,b)=>a.receivedAt-b.receivedAt).slice(0,needed).map(x=>x.key);
}
function sameTechnicalRecord(a,b){
 return ['key','wire','startedAt','receivedAt','observedAt'].every(k=>a[k]===b[k]);
}
async function rememberStockTechnical(stock,current=()=>true){
 const codec=root.MYInvestPublicDailyTechnicalRecordV1,record=await codec?.encode(stock);
 if(!record||!current())return {status:'ineligible'};
 const attempt=conflict=>transact('readwrite',(store,set,abort)=>{
  const q=store.get(record.key);
  q.onsuccess=()=>{
   if(!current())return;
   const old=q.result;
   if(conflict){
    if(!old||!sameTechnicalRecord(old,conflict)){set({status:'repair-raced'});return}
   }else if(old&&(old.startedAt>=record.startedAt||old.observedAt>record.observedAt||
      old.receivedAt>record.receivedAt)){set({status:'older-input',inspect:old});return}
   const save=()=>{if(!current())return;try{store.put(record);set({status:'stored'})}catch(e){abort(e)}};
   if(old){save();return}
   const range=root.IDBKeyRange?.bound(codec.FAMILY,codec.FAMILY+'\uffff');
   if(!range)return;
   const cursor=store.openCursor(range);let count=0;const expired=[];
   cursor.onsuccess=()=>{
    if(!current())return;
    const row=cursor.result;
    if(row){count++;const next=row.value;
     if(Number.isSafeInteger(next.receivedAt)&&record.receivedAt-next.receivedAt>=codec.RETENTION){
      const witnessed=codec.reclaimStamp(next);
      if(witnessed!==null&&record.receivedAt-witnessed>=codec.RETENTION)
       expired.push({key:row.primaryKey,receivedAt:witnessed});
     }
     row.continue();return}
    const reclaim=technicalReclaim(count,expired,MAX_TECHNICAL_ENTRIES);
    if(reclaim===null){set({status:'capacity-limit'});return}
    if(!current())return;
    try{for(const key of reclaim)store.delete(key);store.put(record);set({status:'stored'})}catch(e){abort(e)}
   };
  };
 },{status:'unavailable'});
 let out=await attempt(null);
 if(out.inspect){
  const intact=await codec.repairIntegrity(out.inspect);
  const upgrade=intact===true&&current()&&await codec.canUpgradeMethod?.(out.inspect,record,stock.symbol,stock.provider);
  // Hash outside the transaction, then reuse the existing full-record CAS.
  out=(intact===false||upgrade===true)&&current()?await attempt(out.inspect):{status:current()?'older-input':'cancelled'};
 }
 return reportOrdinary('technical',Promise.resolve(out));
}
async function readPreview(criteria,{now=Date.now(),closedDisplay=false}={}){
 if(criteria?.force)return null;
 const wire=await getWire(preview?.key(criteria));
 return wire?await preview.decode(wire,criteria,now,{closedDisplay}):null;
}
async function rememberPreview(value,criteria){
 const encoded=await preview?.encode(value,criteria);
 if(!encoded)return {status:'ineligible'};
 // Only 16 stable slots, no ordinal, separate from the bounded confirmed
 // history/analysis retention. At most 8 KiB each; replace only newer values.
 return reportOrdinary('screen',transact('readwrite',(s,set,abort)=>{
  const req=s.get(encoded.key);
  req.onsuccess=()=>{
   if(req.result?.received>=encoded.received){set({status:'unchanged'});return}
   try{s.put({key:encoded.key,wire:encoded.wire,received:encoded.received});set({status:'stored'})}catch(e){abort(e)}
  };
 },{status:'unavailable'}));
}
async function readGeneralSector(criteria,{now=Date.now()}={}){
 const wire=await getWire(preview?.generalKey(criteria));
 return wire?preview.decodeGeneral(wire,criteria,now):null;
}
const recoveryKey=key=>key?key+':partial-inputs':null;
async function readSectorRecovery(criteria,{now=Date.now()}={}){
 const wire=await getWire(recoveryKey(preview?.generalKey(criteria)));
 return wire?preview.decodeGeneral(wire,criteria,now):null;
}
function rememberGeneralSector(data,criteria){return rememberOrdinaryCohort(data,criteria,false)}
function rememberSectorRecovery(data,criteria){
 // Recovery is raw public input only: no saved pairs or evidence binding slot.
 return rememberOrdinaryCohort({...data,pairs:[]},criteria,true);
}
async function rememberOrdinaryCohort(data,criteria,recovery){
 const encoded=await preview?.encodeGeneral(data,criteria);if(!encoded)return {status:'ineligible'};
 if(recovery)encoded.key=recoveryKey(encoded.key);
 // Four fixed complete and four fixed recovery slots. An invalid wire must not let its
 // unverifiable outer watermark block recovery, but an intact older or
 // newer wire remains governed by the normal monotonic write checks.
 const next={key:encoded.key,wire:encoded.wire,received:encoded.received,receipts:encoded.receipts};
 const attempt=conflict=>transact('readwrite',(s,set,abort)=>{
  const r=s.get(encoded.key);
  r.onsuccess=()=>{
   const prior=r.result,old=prior?.receipts;
   if(conflict){
    // Compare-and-swap after hashing outside IDB's active transaction.
    if(!prior||prior.wire!==conflict.wire){set({status:'repair-raced'});return}
   }else{
    const reason=prior?.received>=encoded.received?'unchanged':
      old&&Object.entries(encoded.receipts).some(([symbol,at])=>Object.hasOwn(old,symbol)&&old[symbol]>at)?'older-input':null;
    if(reason){set({status:reason,inspect:true,wire:prior.wire});return}
   }
   try{s.put(next);set({status:'stored'})}catch(e){abort(e)}
  };
 },{status:'unavailable'});
 let out=await attempt(null);
 if(out.inspect){
  const intact=out.wire===encoded.wire?true:await preview.verifiedGeneralForRepair(out.wire,criteria);
  out=intact===false?await attempt(out):{status:out.status};
 }
 return reportOrdinary(recovery?'recovery':'cohort',Promise.resolve(out));
}
async function readKrDay(group,session,{now=Date.now()}={}){
 const wire=await getWire(preview?.krDayKey(group));
 return wire?preview.decodeKrDay(wire,group,session,now):null;
}
async function rememberKrDay(data,group){
 const encoded=await preview?.encodeKrDay(data,group);if(!encoded)return {status:'ineligible'};
 // Stable unindexed slots, separate from immutable final data and its write budget.
 return reportOrdinary('kr-day',transact('readwrite',(s,set,abort)=>{
  const r=s.get(encoded.key);
  r.onsuccess=()=>{
   const old=r.result;
   if(old&&(old.startedAt>=encoded.startedAt||old.received>encoded.received)){set({status:'older-input'});return}
   try{s.put(encoded);set({status:'stored'})}catch(e){abort(e)}
  };
 },{status:'unavailable'}));
}
const evidenceSlot=c=>preview?.key(c)?.replace('sector-preview:v1:','sector-evidence:v1:');
async function readSectorEvidence(c,{now=Date.now()}={}){
 const key=evidenceSlot(c);if(!key)return null;
 const set=await transact('readonly',(s,done)=>{
  const a=s.get(key),b=s.get(preview.generalKey(c));
  b.onsuccess=()=>done({evidence:a.result,ordinary:b.result?.wire});
 },null);
 if(!set?.evidence?.wire||!set.ordinary)return null;
 const record=await preview.decodeEvidence(set.evidence.wire);
 const general=await preview.decodeGeneral(set.ordinary,c,now);
 if(!record||!preview.evidenceFresh(record.value,now)||!general||record.value.market!==c.market||record.value.group!==c.group||
    record.value.period!==c.period||await preview.evidenceBinding(general.series)!==record.binding)return null;
 const current=await transact('readonly',(s,done)=>{
  const a=s.get(key),b=s.get(preview.generalKey(c));
  b.onsuccess=()=>done(a.result?.wire===set.evidence.wire&&b.result?.wire===set.ordinary);
 },false);
 return current?record.value:null;
}
async function rememberSectorEvidence(c,value,inputs,startedAt){
 const key=evidenceSlot(c),generalKey=preview?.generalKey(c);
 if(!key||!generalKey||!Number.isSafeInteger(startedAt))return {status:'ineligible'};
 const binding=await preview.evidenceBinding(inputs),ordinary=await getWire(generalKey);
 const decoded=ordinary?await preview.decodeGeneral(ordinary,c,Date.now()):null;
 if(!decoded||!binding||await preview.evidenceBinding(decoded.series)!==binding)return {status:'ineligible'};
 const wire=await preview.encodeEvidence(value,binding);if(!wire)return {status:'ineligible'};
 return reportOrdinary('evidence',transact('readwrite',(s,set,abort)=>{
  const a=s.get(key),b=s.get(generalKey);
  b.onsuccess=()=>{
   const old=a.result;
   if(b.result?.wire!==ordinary||old?.startedAt>startedAt||
      (old?.blockedAt>=startedAt&&(!old.binding||old.binding===binding||value.analysisAt<=old.blockedAt))){set({status:'conflict'});return}
   try{s.put({key,wire,binding,startedAt,inputs:Object.keys(value.inputVersions)});set({status:'stored'})}catch(e){abort(e)}
  };
 },{status:'unavailable'}));
}
async function invalidateSectorEvidence({market,group,period,symbol}={}){
 const keys=(group?[group]:['industry','theme']).flatMap(g=>(period?[period]:['1d','5d','20d','60d'])
  .map(p=>evidenceSlot({market,group:g,period:p})).filter(Boolean));
 if(!keys.length)return;
 // Capture when the input changed, rather than when queued IndexedDB work
 // happens to run. Only a newer fully verified analysis can repopulate.
 const blockedAt=Date.now();
 return transact('readwrite',(s,set,abort)=>{
  for(const key of keys){
   const get=s.get(key);
   get.onsuccess=()=>{
    const old=get.result;
    // A known disjoint dependency set is untouched. Legacy records and
    // empty slots are conservative to guard overlapping in-flight writers.
    if(symbol&&Array.isArray(old?.inputs)&&!old.inputs.includes(symbol))return;
    if(old?.startedAt>blockedAt||old?.blockedAt>blockedAt)return;
    try{s.put({key,wire:null,binding:old?.binding??null,blockedAt,startedAt:old?.startedAt??0})}
    catch(e){abort(e)}
   };
  }
 },null);
}
async function readOhlcv(subject,receipt,{force=false,priorOnly=false}={}){
 if(force)return {status:'miss'};
 const key=ohlcv?.keyFor(subject),proof=ohlcv?.safeReceipt(receipt);
 if(!key||!proof)return {status:'miss'};
 const wire=await getWire(key);
 return wire?ohlcv.choose(await ohlcv.decodeEnvelope(wire,key),proof,{priorOnly})||{status:'miss'}:{status:'miss'};
}
const canonicalKey=key=>typeof key==='string'&&key.startsWith('public-final-ohlcv:v1:');
async function withBudgetRetry(commit,{retryOnBudget=false,signal}={}){
 if(signal?.aborted)return {status:'cancelled'};
 const first=await commit(signal);
 if(!retryOnBudget||first.status!=='write-limit')return first;
 const continued=await new Promise(resolve=>{
  let timer;
  const finish=value=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);resolve(value)};
  const abort=()=>finish(false);
  if(signal?.aborted){resolve(false);return}
  signal?.addEventListener('abort',abort,{once:true});
  timer=setTimeout(()=>finish(true),Math.max(1,Math.min(60000,first.retryAfterMs??60000)));
 });
 // Revalidate the original receipt and CAS against fresh stored state. Only
 // one retry; quota and capacity errors are never retried or evict history.
 return continued&&!signal?.aborted?commit(signal):{status:'cancelled'};
}
async function rememberOhlcv(record,receipt,options){
 if(!ohlcv)return {status:'ineligible'};
 const proof=ohlcv.safeReceipt(receipt),data=await ohlcv.canonical(record);
 if(!data||!proof)return {status:'ineligible'};
 return reportArchive(await withBudgetRetry(signal=>advanceOhlcv(ohlcv.keyFor(data),old=>data,proof,signal),options));
}
async function rememberOhlcvDelta(subject,delta,receipt,options){
 const key=ohlcv?.keyFor(subject),proof=ohlcv?.safeReceipt(receipt);
 if(!key||!proof||!Array.isArray(delta?.rows)||delta.rows.length>400)return {status:'ineligible'};
 // Primitive-only snapshot of caller input before asynchronous reads.
 const capture={baseRevision:delta.baseRevision,baseDigest:delta.baseDigest,
  rows:delta.rows.map(r=>r&&({day:r.day,open:r.open,high:r.high,low:r.low,close:r.close,volume:r.volume}))};
 return reportArchive(await withBudgetRetry(signal=>advanceOhlcv(key,old=>ohlcv.applyDelta(old,capture,proof),proof,signal),options));
}
async function advanceOhlcv(key,assemble,receipt,signal){
 // Hash outside the transaction, then compare the exact previously read
 // record inside it. A newer cross-tab commit cannot be overwritten.
 const oldWire=await getWire(key);
 const previous=oldWire?await ohlcv.decodeEnvelope(oldWire,key):null;
 if(oldWire&&!previous)return {status:'preserve',reason:'CACHE_CORRUPT'};
 const source=assemble(previous);
 if(!source)return {status:'preserve',reason:'DELTA_BASE_OR_SCOPE_MISMATCH'};
 const next=await ohlcv.prepareWrite(source,receipt,previous);
 if(next.status!=='advance')return next;
 if(next.encoded.key!==key)return {status:'preserve',reason:'IDENTITY_CHANGED'};
 if(signal?.aborted)return {status:'cancelled'};
 const result=await put(next.encoded,{CAS:true,expected:oldWire});
 return result.status==='stored'?{...result,decision:next.decision}:result;
}
async function put(encoded,{CAS=false,expected=null}={}){
 return transact('readwrite',(s,set,abort)=>{
  const get=s.get(encoded.key);
  get.onsuccess=()=>{
   const old=get.result;
   if(old?.wire===encoded.wire){set({status:'unchanged'});return}
   if(CAS?(old?.wire??null)!==expected:Boolean(old)){set({status:'conflict'});return}
   const req=s.get(META);
   req.onsuccess=()=>{
    const now=Date.now(),state=req.result;
    const writes=state?.writes||[];
    if(!Array.isArray(writes)||writes.length>MAX_WRITES_PER_MINUTE||writes.some(t=>!Number.isSafeInteger(t)||t>now)||
       !Number.isSafeInteger(state?state.sequence:0)||state?.sequence>=Number.MAX_SAFE_INTEGER){
     set({status:'unavailable'});return;
    }
    const recent=writes.filter(t=>t>now-60000);
    if(recent.length>=MAX_WRITES_PER_MINUTE){set({status:'write-limit',retryAfterMs:Math.max(1,Math.min(...recent)+60000-now)});return}
    const sequence=(state?.sequence??0)+1;
    const insert=()=>{
     try{
      s.put({key:META,sequence,writes:[...recent,now]});
      if(old)s.put({key:encoded.key,wire:encoded.wire,ordinal:old.ordinal});
      else s.add({key:encoded.key,wire:encoded.wire,ordinal:sequence});
      set({status:'stored'});
     }catch(e){abort(e)}
    };
    if(old){insert();return}
    const order=s.index('ordinal'),count=order.count();
    count.onsuccess=()=>{
     if(count.result<MAX_ENTRIES){insert();return}
     const earliest=order.openCursor();
     earliest.onsuccess=()=>{
      const cursor=earliest.result;
      if(count.result!==MAX_ENTRIES){set({status:'unavailable'});return}
      if(!cursor){set({status:'capacity-limit'});return}
      if(canonicalKey(cursor.primaryKey)){cursor.continue();return}
      cursor.delete();insert();
     };
    };
   };
  };
 },{status:'unavailable'});
}
let lastArchiveStatus=null;
function reportArchive(result){
 if(['stored','capacity-limit','quota','write-limit','unavailable','conflict','cancelled'].includes(result?.status))
  lastArchiveStatus=result.status;
 return result;
}
async function storageStatus(){
 const unknown={state:'unavailable',verified:null,shortTerm:null,technical:null,technicalCapacity:MAX_TECHNICAL_ENTRIES,latestWrite:lastArchiveStatus,...ordinaryWriteStat()};
 if(!root.IDBKeyRange)return unknown;
 return transact('readonly',(store,set)=>{
  const prefixes=['public-final-ohlcv:v1:','sector-general:v1:','sector-kr-day:v1:','sector-preview:v1:','sector-evidence:v1:','public-stock-technical:v1:'];
  const counts=[];
  prefixes.forEach((prefix,i)=>{
   const q=store.count(root.IDBKeyRange.bound(prefix,prefix+'\uffff'));
   q.onsuccess=()=>{counts[i]=q.result;
    if(counts.filter(Number.isSafeInteger).length===prefixes.length)set({state:'readable',verified:counts[0],
      shortTerm:counts.slice(1).reduce((a,b)=>a+b,0),technical:counts[5],technicalCapacity:MAX_TECHNICAL_ENTRIES,latestWrite:lastArchiveStatus,...ordinaryWriteStat()});
   };
  });
 },unknown);
}
// Approved owner extension (2026-12-10): one confirmed regular-close reference per
// fixed public index. Public provider values only; never a live quote or account data.
const INDEX_CLOSE=/^\^[A-Z0-9]{2,8}$/,indexCloseKey=symbol=>'index-close:v1:'+symbol;
const dayOK=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s);
function indexCloseRecord(r){
 if(!r||!INDEX_CLOSE.test(r.symbol)||!['KR','US'].includes(r.market)||!dayOK(r.tradingDay)||!['N','Y'].includes(r.source)||
    !Number.isFinite(r.price)||r.price<=0||(r.prev!==null&&!(Number.isFinite(r.prev)&&r.prev>0))||
    ![r.observedAt,r.receivedAt,r.storedAt].every(t=>Number.isSafeInteger(t)&&t>0)||r.observedAt>r.receivedAt||r.receivedAt>r.storedAt)return null;
 return {key:indexCloseKey(r.symbol),kind:'index-close-v1',symbol:r.symbol,market:r.market,tradingDay:r.tradingDay,price:r.price,
  prev:r.prev,observedAt:r.observedAt,receivedAt:r.receivedAt,storedAt:r.storedAt,source:r.source};
}
async function readIndexCloses(symbols){
 const list=[...new Set(symbols)].filter(s=>INDEX_CLOSE.test(s)).slice(0,24);
 if(!list.length)return {};
 return transact('readonly',(store,set)=>{
  const out={};let left=list.length;
  for(const symbol of list){const q=store.get(indexCloseKey(symbol));q.onsuccess=()=>{const r=indexCloseRecord(q.result);if(r&&r.symbol===symbol)out[symbol]=r;if(--left===0)set(out)}}
 },{});
}
async function rememberIndexClose(input){
 const record=indexCloseRecord(input);if(!record)return {status:'ineligible'};
 return reportOrdinary('index-close',transact('readwrite',(store,set,abort)=>{
  const q=store.get(record.key);
  q.onsuccess=()=>{
   const old=indexCloseRecord(q.result);
   // Monotonic by provider observation; a same-day correction replaces the value.
   if(old&&(old.observedAt>record.observedAt||old.observedAt===record.observedAt&&old.price===record.price&&old.prev===record.prev)){set({status:'unchanged'});return}
   try{store.put(record);set({status:'stored'})}catch(e){abort(e)}
  };
 },{status:'unavailable'}));
}
const api=Object.freeze({read,remember,readIndexCloses,rememberIndexClose,readAnalysis,rememberAnalysis,readPreview,rememberPreview,readSectorEvidence,rememberSectorEvidence,invalidateSectorEvidence,readStockTechnical,rememberStockTechnical,readOhlcv,rememberOhlcv,rememberOhlcvDelta,readGeneralSector,rememberGeneralSector,readSectorRecovery,rememberSectorRecovery,readKrDay,rememberKrDay,storageStatus,MAX_ENTRIES,MAX_WRITES_PER_MINUTE,MAX_TECHNICAL_ENTRIES});
if(typeof module==='object'&&module.exports)module.exports=Object.freeze({...api,technicalReclaim,sameTechnicalRecord});
else root.MYInvestFinalPublicSeriesIdbV1=api;
})(globalThis);
