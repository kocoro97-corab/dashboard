/* Canonical finalized public OHLCV plus bounded two-revision envelope. */
(function(root){
'use strict';
const policy=typeof module==='object'&&module.exports?require('./final-daily-revision-v2.js'):root.MYInvestFinalDailyRevisionV2;
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:^=-]{1,128}$/.test(x);
const hash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const safeRev=x=>Number.isSafeInteger(x)&&x>=0;
const MAX=64*1024,MAX_ARCHIVE=512*1024,SEGMENT_ROWS=400,MAX_HISTORY=policy.MAX_HISTORY_ROWS;
const bytes=body=>new TextEncoder().encode(body).length;
const allowed=x=>['KR','US'].includes(x?.market)&&x.currency===(x.market==='KR'?'KRW':'USD')&&
 token(x.instrument)&&token(x.source);
function keyFor(x){
 return allowed(x)?'public-final-ohlcv:v1:'+policy.scope(x):null;
}
async function sha256(body){
 const raw=new TextEncoder().encode(body);
 if(raw.length>MAX_ARCHIVE||!root.crypto?.subtle)return null;
 const result=await root.crypto.subtle.digest('SHA-256',raw);
 return Array.from(new Uint8Array(result),v=>v.toString(16).padStart(2,'0')).join('');
}
function payload(raw){
 const rows=raw?.rows;
 if(!keyFor(raw)||!safeRev(raw.revision)||!token(raw.adjustmentVersion)||
    !['raw','split-adjusted','total-return-adjusted'].includes(raw.basis)||
    !Array.isArray(rows)||!rows.length||rows.length>MAX_HISTORY)return null;
 return {market:raw.market,instrument:raw.instrument,currency:raw.currency,source:raw.source,
  basis:raw.basis,adjustmentVersion:raw.adjustmentVersion,
  rows:rows.map(bar)};
}
function bar(r){
 if(!r||typeof r.day!=='string'||r.day.length!==10||
    !['open','high','low','close','volume'].every(field=>typeof r[field]==='number'&&Number.isFinite(r[field])))return null;
 return {day:r.day,open:r.open,high:r.high,low:r.low,close:r.close,volume:r.volume};
}
function freeze(record){
 for(const row of record.rows)Object.freeze(row);
 Object.freeze(record.rows);return Object.freeze(record);
}
async function canonical(raw){
 try{
  const data=payload(raw),revision=raw?.revision;
  if(!data)return null;
  const digest=await sha256(JSON.stringify(data));if(!digest)return null;
  const result={...data,revision,digest};
  // Check typed normalized state, not a fabricated source proof. Authority
  // is checked separately on writes/reads using the caller's trusted receipt.
  if(!policy.valid(result))return null;
  return freeze(result);
 }catch{return null}
}
function compact(record){
 return record&&{...record,rows:record.rows.map(r=>[r.day,r.open,r.high,r.low,r.close,r.volume])};
}
function expand(record){
 if(!record)return null;
 if(!Array.isArray(record.rows)||record.rows.length>MAX_HISTORY||
    !record.rows.every(r=>Array.isArray(r)&&r.length===6))return null;
 return {...record,rows:record.rows.map(([day,open,high,low,close,volume])=>({day,open,high,low,close,volume}))};
}
// Calendar-year partitions are integrity checked individually in a single
// atomic IndexedDB envelope. The full-record digest is still independently
// matched on every canonical read/write; checksums alone are not authority.
async function partition(record){
 if(!record)return null;
 const {rows,...header}=compact(record),years=new Map();
 for(const row of rows){
  const year=row[0].slice(0,4);
  if(!years.has(year))years.set(year,[]);
  years.get(year).push(row);
 }
 const segments=[];
 for(const [year,rows] of years){
  const checksum=await sha256(JSON.stringify([year,rows]));
  if(rows.length>SEGMENT_ROWS||!checksum)throw Error('PARTITION_LIMIT');
  segments.push({year,rows,checksum});
 }
 return {...header,segments};
}
async function stitch(record){
 if(!record||!Array.isArray(record.segments)||!record.segments.length||record.segments.length>MAX_HISTORY)return null;
 const {segments,...header}=record,rows=[];
 let previous='';
 for(const s of segments){
  if(!s||!/^\d{4}$/.test(s.year)||s.year<=previous||!Array.isArray(s.rows)||
     !s.rows.length||s.rows.length>SEGMENT_ROWS||rows.length+s.rows.length>MAX_HISTORY||
     !s.rows.every(r=>Array.isArray(r)&&r.length===6&&typeof r[0]==='string'&&r[0].startsWith(s.year+'-'))||
     !hash(s.checksum)||await sha256(JSON.stringify([s.year,s.rows]))!==s.checksum)return null;
  previous=s.year;rows.push(...s.rows);
 }
 return {...header,rows};
}
async function encodeEnvelope(current,previous=null){
 try{
  const p=previous?await canonical(previous):null,c=await canonical(current);
  if(!c||previous&&!p||c.digest!==current.digest||
   p&&(p.digest!==previous.digest||keyFor(p)!==keyFor(c)||p.revision>=c.revision))return null;
  const segmented=c.rows.length>SEGMENT_ROWS||(p?.rows.length??0)>SEGMENT_ROWS;
  const body=JSON.stringify(segmented?
   {schema:2,current:await partition(c),previous:await partition(p)}:
   {schema:1,current:compact(c),previous:compact(p)}),checksum=await sha256(body);
  const wire=JSON.stringify({body,checksum});
  return checksum&&bytes(wire)<=(segmented?MAX_ARCHIVE:MAX)?{key:keyFor(c),wire}:null;
 }catch{return null}
}
async function decodeEnvelope(wire,key){
 try{
  if(typeof wire!=='string'||bytes(wire)>MAX_ARCHIVE)return null;
  const {body,checksum}=JSON.parse(wire);
  if(typeof body!=='string'||!hash(checksum)||await sha256(body)!==checksum)return null;
  const raw=JSON.parse(body);
  if(![1,2].includes(raw.schema)||raw.schema===1&&bytes(wire)>MAX)return null;
  const current=expand(raw.schema===2?await stitch(raw.current):raw.current);
  const previous=expand(raw.schema===2?await stitch(raw.previous):raw.previous);
  if(!current||keyFor(current)!==key||raw.previous&&!previous)return null;
  const encoded=await encodeEnvelope(current,previous);
  if(encoded?.wire!==wire)return null;
  return Object.freeze({current:freeze(current),previous:previous?freeze(previous):null});
 }catch{return null}
}
function safeReceipt(r){
 if(r?.verified!==true||typeof r.subject!=='string'||!hash(r.digest)||!safeRev(r.revision)||
  !token(r.adjustmentVersion)||!Array.isArray(r.tradingDays)||r.tradingDays.length<1||r.tradingDays.length>MAX_HISTORY)
  return null;
 return {verified:true,subject:r.subject,digest:r.digest,revision:r.revision,basis:r.basis,
  adjustmentVersion:r.adjustmentVersion,tradingDays:Array.from(r.tradingDays),
  correctionConfirmed:r.correctionConfirmed===true,adjustmentConfirmed:r.adjustmentConfirmed===true,
  fullBasisRebuild:r.fullBasisRebuild===true};
}
function binding(current,r){
 return current&&r&&policy.evaluate(current,current,r).status==='unchanged';
}
async function prepareWrite(raw,receipt,oldEnvelope=null){
 const proof=safeReceipt(receipt),data=await canonical(raw);
 if(!data||!proof)return {status:'preserve',reason:'UNVERIFIED_BINDING'};
 const previous=oldEnvelope?.current||null;
 const decision=policy.evaluate(previous,data,proof);
 if(!decision.commit)return decision;
 const encoded=await encodeEnvelope(data,previous);
 return encoded?{status:'advance',encoded,decision}: {status:'preserve',reason:'ENVELOPE_LIMIT'};
}
function choose(envelope,receipt,{priorOnly=false}={}){
 const proof=safeReceipt(receipt);
 const record=priorOnly?envelope?.previous:envelope?.current;
 if(!binding(record,proof))return null;
 return {status:priorOnly?'prior-only':'hit',record};
}
function applyDelta(old,delta,proof){
 const receipt=safeReceipt(proof),previous=old?.current;
 if(!previous||!receipt||!safeRev(delta?.baseRevision)||delta.baseRevision!==previous.revision||
    delta.baseDigest!==previous.digest||receipt.revision<=previous.revision||
    receipt.subject!==policy.scope(previous)||receipt.basis!==previous.basis||
    receipt.adjustmentVersion!==previous.adjustmentVersion||!Array.isArray(delta.rows)||
    delta.rows.length>400)return null;
 const rows=new Map(previous.rows.map(row=>[row.day,row])),seen=new Set();
 for(const input of delta.rows){
  const row=bar(input);
  if(!row||seen.has(row.day))return null;
  seen.add(row.day);rows.set(row.day,row);
 }
 return {market:previous.market,instrument:previous.instrument,currency:previous.currency,source:previous.source,
  basis:previous.basis,adjustmentVersion:previous.adjustmentVersion,revision:receipt.revision,
  rows:[...rows.values()].sort((a,b)=>a.day.localeCompare(b.day))};
}
const api=Object.freeze({keyFor,canonical,decodeEnvelope,prepareWrite,choose,applyDelta,safeReceipt,MAX,MAX_ARCHIVE,MAX_HISTORY});
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestFinalPublicOhlcvRecordV1=api;
})(globalThis);
