'use strict';
// Private, transactional storage adapter. This module never writes canonical
// daily history, accounts, or credentials. The runtime owns authorization and
// independent source/cutoff proof. No new storage binding is activated here.
const {createHash}=require('node:crypto');
const PREFIX='market-close-content-v1:';
const REF=/^[a-f0-9]{64}$/;
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
const time=x=>Number.isSafeInteger(x)&&x>0;
const date=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString().slice(0,10)===x;
const phases=['REGULAR_CLOSE','AFTER_CHECKPOINT','AFTER_CLOSE'];
const positive=x=>Number.isFinite(x)&&x>0;
const volume=x=>Number.isSafeInteger(x)&&x>=0;
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const requireThat=(v,msg)=>{if(!v)throw Error(msg);};
function stable(v){if(Array.isArray(v))return '['+v.map(stable).join(',')+']';if(v!==null&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';return JSON.stringify(v);}
function encode(v){const text=stable(v);requireThat(Buffer.byteLength(text)<=65536,'CONTENT_LIMIT');return text;}
const digest=text=>createHash('sha256').update(text).digest('hex');
function checkJob(j){requireThat(j&&['KR','US'].includes(j.market)&&date(j.day)&&phases.includes(j.phase)&&!(j.market==='US'&&j.phase==='AFTER_CHECKPOINT')&&j.key===`${j.market}:${j.day}:${j.phase}`&&time(j.target)&&j.historyLane===(j.phase==='REGULAR_CLOSE'?'regular-only':'read-only'),'JOB_INVALID');}
const jobFields=j=>({key:j.key,cutoff:j.target,historyLane:j.historyLane});
const bound=(v,j)=>v.key===j.key&&v.cutoff===j.target&&v.historyLane===j.historyLane;
function rawRecord(j,v){
 const core=j.phase==='REGULAR_CLOSE';
 requireThat(exact(v,['symbol','venue','currency','source','revision','volumeScope','volumeBasis','volume',...(core?['open','high','low','close']:['price'])]),'RAW_FIELDS');
 const venues=j.market==='KR'?['KRX','NXT','CONSOLIDATED']:['US_VENUE','CONSOLIDATED'];
 requireThat(token(v.symbol)&&token(v.source)&&token(v.revision)&&venues.includes(v.venue)&&v.currency===(j.market==='KR'?'KRW':'USD')&&v.volumeScope===(v.venue==='CONSOLIDATED'?'consolidated':'venue')&&v.volumeBasis===(core?'regular':'after-session-cumulative')&&volume(v.volume),'RAW_IDENTITY');
 if(core)requireThat([v.open,v.high,v.low,v.close].every(positive)&&v.high>=Math.max(v.open,v.close,v.low)&&v.low<=Math.min(v.open,v.close),'RAW_OHLC');
 else requireThat(positive(v.price),'RAW_PRICE');
}
const rowKey=v=>`${v.symbol}|${v.venue}`;
function rawValid(j,v){
 requireThat(exact(v,['kind','key','cutoff','historyLane','universeVersion','rows'])&&v.kind==='raw'&&bound(v,j)&&token(v.universeVersion)&&Array.isArray(v.rows)&&v.rows.length>0&&v.rows.length<=500,'RAW_INVALID');
 const seen=new Set();for(const r of v.rows){rawRecord(j,r);const k=rowKey(r);requireThat(!seen.has(k),'RAW_DUPLICATE');seen.add(k);}return seen;
}
function analysisValid(j,v,raw,rawRef,baseline){
 requireThat(exact(v,['kind','key','cutoff','historyLane','rawRef','regularRawRef','methodVersion','rows'])&&v.kind==='analysis'&&bound(v,j)&&v.rawRef===rawRef&&v.regularRawRef===(baseline?.ref??null)&&token(v.methodVersion)&&Array.isArray(v.rows)&&v.rows.length>0&&v.rows.length<=raw.rows.length,'ANALYSIS_INVALID');
 const keys=new Map(raw.rows.map(r=>[rowKey(r),r])),seen=new Set(),prior=new Map((baseline?.raw.rows??[]).map(r=>[rowKey(r),r]));
 for(const r of v.rows){requireThat(exact(r,['symbol','venue','returnPct'])&&keys.has(rowKey(r))&&!seen.has(rowKey(r))&&Number.isFinite(r.returnPct)&&r.returnPct>=-100,'ANALYSIS_ROW');
  if(baseline){const old=prior.get(rowKey(r)),current=keys.get(rowKey(r));requireThat(old&&old.source===current.source&&old.currency===current.currency,'ANALYSIS_BASELINE');const expected=(current.price/old.close-1)*100;requireThat(Number.isFinite(expected)&&Math.abs(r.returnPct-expected)<=1e-8,'ANALYSIS_RETURN');}
  seen.add(rowKey(r));}
}
function repository(storage){
 requireThat(storage&&typeof storage.transaction==='function','TRANSACTION_REQUIRED');
 async function load(tx,ref){requireThat(typeof ref==='string'&&REF.test(ref),'REF_INVALID');const text=await tx.get(PREFIX+ref);requireThat(typeof text==='string'&&Buffer.byteLength(text)<=65536&&digest(text)===ref,'CONTENT_MISSING_OR_DAMAGED');return JSON.parse(text);}
 async function put(tx,v){const text=encode(v),ref=digest(text),k=PREFIX+ref,old=await tx.get(k);requireThat(old===undefined||old===text,'IMMUTABLE_CONFLICT');if(old===undefined)await tx.put(k,text);return ref;}
 async function published(tx,j){const entry=await tx.get('market-close-v1:'+j.key);if(entry?.status!=='complete')return null;requireThat(entry.target===j.target&&entry.phase===j.phase&&entry.artifact?.cutoff===j.target&&entry.artifact.historyLane===j.historyLane,'POINTER_INVALID');return entry.artifact.ref;}
 async function regular(tx,j){
  if(j.phase==='REGULAR_CLOSE')return null;
  const key=`${j.market}:${j.day}:REGULAR_CLOSE`,entry=await tx.get('market-close-v1:'+key);
  requireThat(entry?.status==='complete'&&entry.target<j.target,'REGULAR_NOT_PUBLISHED');
  const rj={market:j.market,day:j.day,phase:'REGULAR_CLOSE',key,target:entry.target,historyLane:'regular-only'};
  const bundle=await readBundle(tx,rj,await published(tx,rj),null);
  return {ref:bundle.manifest.rawRef,raw:bundle.raw};
 }
 async function readBundle(tx,j,ref,baseline){
  const m=await load(tx,ref);requireThat(exact(m,['kind','key','cutoff','historyLane','rawRef','analysisRef'])&&m.kind==='manifest'&&bound(m,j),'MANIFEST_INVALID');
  const raw=await load(tx,m.rawRef);rawValid(j,raw);
  if(baseline)requireThat(raw.universeVersion===baseline.raw.universeVersion,'UNIVERSE_CHANGED');
  const analysis=await load(tx,m.analysisRef);analysisValid(j,analysis,raw,m.rawRef,baseline);
  return {manifest:m,raw,analysis};
 }
 return Object.freeze({
  // Call only after trusted collection and calculation. Staging is not publication.
  stage:async(j,input)=>{checkJob(j);j=structuredClone(j);input=structuredClone(input);requireThat(exact(input,['universeVersion','rows','methodVersion','analysisRows']),'INPUT_INVALID');return storage.transaction(async tx=>{
   const baseline=await regular(tx,j),raw={kind:'raw',...jobFields(j),universeVersion:input.universeVersion,rows:input.rows};rawValid(j,raw);
   if(baseline)requireThat(raw.universeVersion===baseline.raw.universeVersion,'UNIVERSE_CHANGED');
   const rawRef=await put(tx,raw),analysis={kind:'analysis',...jobFields(j),rawRef,regularRawRef:baseline?.ref??null,methodVersion:input.methodVersion,rows:input.analysisRows};analysisValid(j,analysis,raw,rawRef,baseline);
   const analysisRef=await put(tx,analysis),ref=await put(tx,{kind:'manifest',...jobFields(j),rawRef,analysisRef});return {...jobFields(j),ref};
  });},
  // Independent source verifier is mandatory; digest verification alone is not source proof.
  verify:async(j,artifact,authenticate)=>{try{checkJob(j);j=structuredClone(j);artifact=structuredClone(artifact);if(typeof authenticate!=='function'||!artifact||!bound(artifact,j))return false;const bundle=await storage.transaction(async tx=>readBundle(tx,j,artifact.ref,await regular(tx,j)));return await authenticate(j,bundle)===true;}catch{return false;}},
  // Recheck only the authenticated publication pointer, without reloading immutable content.
  readPublishedRef:async j=>{checkJob(j);j=structuredClone(j);return storage.transaction(tx=>published(tx,j));},
  // Server-owned job descriptor only. Staged but uncommitted objects are invisible.
  readPublished:async j=>{checkJob(j);j=structuredClone(j);return storage.transaction(async tx=>{const ref=await published(tx,j);if(ref===null)return null;return {...await readBundle(tx,j,ref,await regular(tx,j)),ref,canonical:false};});}
 });
}
module.exports=Object.freeze({repository});
