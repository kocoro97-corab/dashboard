/* Public display-only summaries. A hash detects corruption, not source authenticity. */
(function(root){
'use strict';
const freshness=typeof module==='object'&&module.exports?require('./data-freshness-policy-v1.js'):root.MYInvestDataFreshnessPolicyV1;
const MAX_BYTES=8192,CLOSED_DISPLAY_TTL=4*86400000, windows=['1d','5d','20d','60d'];
const num=t=>Number.isSafeInteger(t)&&t>0&&t<8640000000000000;
const cat=period=>period==='1d'?'industryDay':'swing'+parseInt(period,10);
function key(c){
 return c&&['KR','US'].includes(c.market)&&['industry','theme'].includes(c.group)&&windows.includes(c.period)?
  'sector-preview:v1:'+JSON.stringify([c.market,c.group,c.period]):null;
}
function normalize(data,c){
 if(!key(c)||data?.market!==c.market||data?.group!==c.group||data?.period!==c.period||data.kind!=='prior-public-only'||
    !num(data.received)||!num(data.observed)||data.observed>data.received||
    !Array.isArray(data.rows)||data.rows.length<1||data.rows.length>16)return null;
 const names=new Set(),rows=[];
 for(const r of data.rows){
  if(!r||typeof r.name!=='string'||r.name.length<1||r.name.length>80||/[\x00-\x1f]/.test(r.name)||
     names.has(r.name)||!Number.isFinite(r.change)||!Number.isFinite(r.relative))return null;
  names.add(r.name);rows.push({name:r.name,change:r.change,relative:r.relative});
 }
 return {kind:'prior-public-only',market:c.market,group:c.group,period:c.period,
  received:data.received,observed:data.observed,rows,
  ...(c.market==='US'&&/^\d{4}-\d\d-\d\d$/.test(data.observation?.day)&&['13:00','16:00'].includes(data.observation?.clock)?
   {observation:{day:data.observation.day,clock:data.observation.clock}}:{})};
}
async function digest(body){
 const bytes=new TextEncoder().encode(body);
 if(bytes.length>MAX_BYTES||!root.crypto?.subtle)return null;
 const sum=await root.crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(sum),b=>b.toString(16).padStart(2,'0')).join('');
}
async function encode(value,c){
 try{
  const normalized=normalize(value,c);if(!normalized)return null;
  const body=JSON.stringify(normalized),hash=await digest(body),wire=JSON.stringify({body,hash});
  if(!hash||new TextEncoder().encode(wire).length>MAX_BYTES)return null;
  return {key:key(c),wire,received:normalized.received};
 }catch{return null}
}
async function decode(wire,c,now,{closedDisplay=false}={}){
 try{
  if(!key(c)||c.force||!num(now)||typeof wire!=='string'||wire.length>MAX_BYTES)return null;
  const {body,hash}=JSON.parse(wire);
  if(typeof body!=='string'||typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash)||await digest(body)!==hash)return null;
  const data=normalize(JSON.parse(body),c);
  if(!data||JSON.stringify(data)!==body||data.received>now||now-data.received>=(closedDisplay?CLOSED_DISPLAY_TTL:freshness.TTL_MS[cat(c.period)]))return null;
  return Object.freeze({...data,rows:Object.freeze(data.rows.map(r=>Object.freeze(r)))});
 }catch{return null}
}
/* Approved ordinary data only; never accepted as final OHLCV or correction evidence. */
const GENERAL_MAX=512*1024,GENERAL_ROWS=64,GENERAL_KEEP=30*60*1000;
const FORMULA='sector-relative-close-v2';
const sym=x=>typeof x==='string'&&/^(?:\^[A-Z0-9]{1,15}|[A-Z0-9][A-Z0-9.=^-]{0,31})$/.test(x);
function generalKey(c){
 return c&&['KR','US'].includes(c.market)&&['industry','theme'].includes(c.group)?
  'sector-general:v1:'+JSON.stringify([c.market,c.group]):null;
}
function seriesShape(row,at,market){
 const x=row?.series,n=x?.times?.length;
 const day=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&
  new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
 if(!sym(x?.symbol)||!num(row.readAt)||row.readAt>at||!n||n<2||n>400||
    !Array.isArray(x.times)||!Array.isArray(x.bars)||!Array.isArray(x.volume)||
    x.bars.length!==n||x.volume.length!==n||
    Array.from(x.times).some((t,i)=>!Number.isSafeInteger(t)||t<=0||t*1000>row.readAt+300000||(i>0&&t<=x.times[i-1]))||
    Array.from(x.bars).some(v=>!Number.isFinite(v)||v<=0)||
    Array.from(x.volume).some(v=>v!=null&&(!Number.isFinite(v)||v<0))||
    x.last!==x.times[n-1]*1000||x.currency!==(market==='KR'?'KRW':'USD')||
    !/^[A-Z0-9]{1,20}$/i.test(x.exchange||'')||
    !['ETF','EQUITY','INDEX','MUTUALFUND'].includes(x.instrumentType))return null;
 const quote=x.currentObservedAt!==null&&num(x.currentObservedAt)&&x.currentObservedAt<=row.readAt+300000&&
  Number.isFinite(x.currentPrice)&&x.currentPrice>0;
 const ready=x.sessionProof?.status==='ready',dates=ready?x.sessionDates:null;
 const allowedZone=market==='KR'?'Asia/Seoul':'America/New_York';
 if(ready&&(!Array.isArray(dates)||dates.length!==n||Array.from(dates).some((d,i)=>!day(d)||i>0&&d<=dates[i-1])||
  x.sessionProof.zone!==allowedZone||!Number.isSafeInteger(x.sessionProof.excludedOpenBars)||x.sessionProof.excludedOpenBars<0))return null;
 return {readAt:row.readAt,series:{symbol:x.symbol,bars:[...x.bars],times:[...x.times],
  volume:[...x.volume].map(v=>v??null),last:x.last,currency:x.currency,exchange:x.exchange,instrumentType:x.instrumentType,
  basisObservation:['raw','split-adjusted','total-return-adjusted'].includes(x.basisObservation)?x.basisObservation:'unspecified',
  currentPrice:quote?x.currentPrice:null,currentObservedAt:quote?x.currentObservedAt:null,sessionDates:ready?[...dates]:null,
  sessionProof:ready?{status:'ready',zone:allowedZone,closedDates:[...dates],excludedOpenBars:x.sessionProof.excludedOpenBars}:
   {status:'unavailable',reason:'원천 거래일 확인 불가'}}};
}
function pairShape(pair,series,benchmark){
 if(pair?.symbol!==series.symbol||pair.reference!==benchmark.symbol||!Array.isArray(pair.windows)||pair.windows.length!==4)return null;
 const windows=[];
 for(let i=0;i<4;i++){
  const n=parseInt(['1d','5d','20d','60d'][i],10),v=pair.windows[i];
  if(v===null){windows.push(null);continue}
  const slot=series.times.indexOf(benchmark.times.at(-1)),vVolume=slot<0?null:series.volume[slot];
  if(!v||!Number.isFinite(v.change)||!Number.isFinite(v.relative)||v.asof!==benchmark.last||
     !Number.isFinite(v.close)||v.close<=0||n>=benchmark.bars.length||
     (v.volume!=null&&(!Number.isFinite(v.volume)||v.volume<0))||
     (slot>=0&&(v.close!==series.bars[slot]||(v.volume??null)!==vVolume)))return null;
  windows.push({change:v.change,relative:v.relative,asof:v.asof,close:v.close,volume:v.volume??null});
 }
 return {symbol:pair.symbol,reference:pair.reference,windows};
}
function generalShape(data,c){
 if(!generalKey(c)||data?.market!==c.market||data?.group!==c.group||data.kind!=='ordinary-app-validated'||
    data.formula!==FORMULA||!num(data.at)||typeof data.session!=='string'||!/^[\w:-]{1,100}$/.test(data.session)||
    !Array.isArray(data.series)||data.series.length<2||data.series.length>GENERAL_ROWS||
    !Array.isArray(data.pairs)||data.pairs.length>GENERAL_ROWS)return null;
 const rows=[],index=new Map();
 for(const x of data.series){
  const row=seriesShape(x,data.at,c.market);
  if(!row||index.has(row.series.symbol))return null;
  rows.push(row);index.set(row.series.symbol,row.series);
 }
 const pairs=[],seen=new Set();
 for(const p of data.pairs){
  const s=index.get(p?.symbol),b=index.get(p?.reference);
  if(!s||!b||s===b||seen.has(p.symbol)||p.reference!==(c.market==='US'?'SPY':'^KS11'))return null;
  const pair=pairShape(p,s,b);if(!pair)return null;
  seen.add(pair.symbol);pairs.push(pair);
 }
 return {kind:data.kind,market:c.market,group:c.group,formula:FORMULA,at:data.at,session:data.session,series:rows,pairs};
}
async function generalHash(body){
 const buf=new TextEncoder().encode(body);
 if(buf.length>GENERAL_MAX||!root.crypto?.subtle)return null;
 const sum=await root.crypto.subtle.digest('SHA-256',buf);
 return Array.from(new Uint8Array(sum),b=>b.toString(16).padStart(2,'0')).join('');
}
async function encodeGeneral(value,c){
 try{
  const data=generalShape(value,c);if(!data)return null;
  const body=JSON.stringify(data),hash=await generalHash(body),wire=JSON.stringify({body,hash});
  return hash&&new TextEncoder().encode(wire).length<=GENERAL_MAX?
   {key:generalKey(c),wire,received:data.at,receipts:Object.fromEntries(data.series.map(x=>[x.series.symbol,x.readAt]))}:null;
 }catch{return null}
}
// Selected periods share the same four fixed ordinary cohort slots. Each
// consumer still reads the actual IDB wire; identical completed bytes only
// share checksum/shape work. A changed wire or caller clock is never hidden.
const GENERAL_MEMO_SLOTS=2;
const generalMemo=new Map();
let validatedRows=new WeakSet(),bindingWork=new WeakMap(),memoEpoch=0;
let counts={validationRuns:0,memoHits:0,bindingRuns:0,bindingHits:0};
function freezeGeneral(data){
 for(const {series} of data.series){
  for(const v of [series.bars,series.times,series.volume,series.sessionDates,series.sessionProof.closedDates])
   if(Array.isArray(v))Object.freeze(v);
  Object.freeze(series.sessionProof);Object.freeze(series);
 }
 for(const row of data.series)Object.freeze(row);
 for(const pair of data.pairs){for(const cell of pair.windows)if(cell)Object.freeze(cell);Object.freeze(pair.windows);Object.freeze(pair)}
 Object.freeze(data.series);Object.freeze(data.pairs);return Object.freeze(data);
}
async function validateGeneral(wire,scope){
 try{
  counts.validationRuns++;
  const {body,hash}=JSON.parse(wire);
  if(typeof body!=='string'||typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash)||await generalHash(body)!==hash)return null;
  const data=generalShape(JSON.parse(body),scope);
  if(!data||JSON.stringify(data)!==body)return null;
  return freezeGeneral(data);
 }catch{return null}
}
async function decodeGeneral(wire,c,now){
 const slot=generalKey(c);
 if(!slot||!num(now)||typeof wire!=='string'||wire.length>GENERAL_MAX)return null;
 const epoch=memoEpoch;
 let entry=generalMemo.get(slot);
 if(entry?.wire===wire){
  counts.memoHits++;generalMemo.delete(slot);generalMemo.set(slot,entry);
 }else{
  const scope={market:c.market,group:c.group};
  entry={wire,pending:validateGeneral(wire,scope)};
  generalMemo.delete(slot);generalMemo.set(slot,entry);
  while(generalMemo.size>GENERAL_MEMO_SLOTS)generalMemo.delete(generalMemo.keys().next().value);
 }
 const data=await entry.pending;
 if(epoch!==memoEpoch)return null;
 if(!data){
  if(generalMemo.get(slot)===entry)generalMemo.delete(slot);return null;
 }
 if(now<data.at||now-data.at>=GENERAL_KEEP)return null;
 validatedRows.add(data.series);
 return data;
}
// Conflict repair checks wire integrity independent of expiry. Do not
// return the decoded data, count a hit, or make it eligible as evidence.
async function verifiedGeneralForRepair(wire,c){
 if(!generalKey(c)||!root.crypto?.subtle)return null;
 if(typeof wire!=='string'||wire.length>GENERAL_MAX)return false;
 let packed;
 try{packed=JSON.parse(wire)}catch{return false}
 if(typeof packed?.body!=='string'||typeof packed.hash!=='string'||!/^[a-f0-9]{64}$/.test(packed.hash))return false;
 // A hashing failure is inconclusive, never permission to overwrite.
 try{
  const digest=await generalHash(packed.body);
  return digest===null?null:digest===packed.hash;
 }catch{return null}
}
function clearGeneralMemo(){
 memoEpoch++;generalMemo.clear();validatedRows=new WeakSet();bindingWork=new WeakMap();
 counts={validationRuns:0,memoHits:0,bindingRuns:0,bindingHits:0};
}
/* Two small display-only Naver cohorts. The provider does not prove an
   observation timestamp for the rankings or a finalized exchange session. */
const KR_DAY_LIMIT=256*1024;
const krDayKey=group=>['industry','theme'].includes(group)?'sector-kr-day:v1:'+group:null;
const label=value=>typeof value==='string'&&value.trim().length>0&&value.length<=100&&!/[\x00-\x1f]/.test(value);
const rate=value=>Number.isFinite(value)&&Math.abs(value)<=10000;
const optional=(value,validate)=>value==null?null:validate(value)?value:NaN;
const count=value=>Number.isSafeInteger(value)&&value>=0;
const amount=value=>Number.isFinite(value)&&value>=0;
function krDayShape(value,group){
 if(!krDayKey(group)||value?.kind!=='naver-ordinary-day-v1'||value.group!==group||
    !/^KR:\d{4}-\d\d-\d\d:[0-4]$/.test(value.session)||!num(value.startedAt)||
    !num(value.received)||value.received<value.startedAt||
    !Array.isArray(value.rows)||!value.rows.length||value.rows.length>(group==='industry'?100:6))return null;
 const ids=new Set(), rows=[];
 for(const x of value.rows){
  if(!x||!/^\d{1,6}$/.test(String(x.no))||ids.has(String(x.no))||!label(x.name))return null;
  ids.add(String(x.no));
  const base={no:String(x.no),name:x.name,rate:optional(x.rate,rate)};
  if(Number.isNaN(base.rate))return null;
  if(group==='industry'){
   const {count:n,up,down,breadth}=x;
   if([n,up,down].some(v=>v!=null&&!count(v))||
      (breadth!=null&&(!count(n)||n<1||!count(up)||!count(down)||up+down>n||breadth!==up/n*100))||
      ![up,down,breadth].every(v=>(v==null)===(breadth==null)))return null;
   rows.push({...base,count:n??null,up:up??null,down:down??null,breadth:breadth??null});continue;
  }
  if(!rate(x.rate)||x.rate<=0||!Number.isInteger(x.sc)||x.sc<0||x.sc>100||!amount(x.val)||
     !Array.isArray(x.rows)||!x.rows.length||x.rows.length>100)return null;
  const members=[],codes=new Set();
  for(const r of x.rows){
   if(!r||typeof r.code!=='string'||!/^[0-9][0-9A-Z]{5}$/.test(r.code)||codes.has(r.code)||!label(r.name)||!rate(r.rate))return null;
   codes.add(r.code);
   const val=optional(r.val,amount);
   if(Number.isNaN(val))return null;
   // Market-level receipt time does not authenticate individual current quotes.
   members.push({code:r.code,name:r.name,rate:r.rate,val});
  }
  if(x.val!==members.reduce((sum,row)=>sum+(row.val??0),0))return null;
  rows.push({...base,sc:x.sc,val:x.val,rows:members});
 }
 return {kind:value.kind,group,session:value.session,startedAt:value.startedAt,received:value.received,rows};
}
async function encodeKrDay(value,group){
 try{
  const normalized=krDayShape(value,group);if(!normalized)return null;
  const body=JSON.stringify(normalized),hash=await generalHash(body),wire=JSON.stringify({body,hash});
  return hash&&new TextEncoder().encode(wire).length<=KR_DAY_LIMIT?
   {key:krDayKey(group),wire,received:normalized.received,startedAt:normalized.startedAt}:null;
 }catch{return null}
}
function krDayFresh(record,session,now=Date.now()){
 return !!(record&&record.session===session&&num(now)&&now>=record.received&&
  now-record.startedAt<(freshness?.TTL_MS?.industryDay??0));
}
async function decodeKrDay(wire,group,session,now){
 try{
  if(!krDayKey(group)||typeof wire!=='string'||wire.length>KR_DAY_LIMIT)return null;
  const {body,hash}=JSON.parse(wire);
  if(typeof body!=='string'||typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash)||await generalHash(body)!==hash)return null;
  const data=krDayShape(JSON.parse(body),group);
  if(!krDayFresh(data,session,now)||JSON.stringify(data)!==body)return null;
  for(const row of data.rows){if(row.rows){row.rows.forEach(Object.freeze);Object.freeze(row.rows)}Object.freeze(row)}
  return Object.freeze({...data,rows:Object.freeze(data.rows)});
 }catch{return null}
}
// Exact semantic chart input binding, not a provider receipt. Include the
// original per-symbol read clock, exclude quotes and transient UI state.
async function calculateEvidenceBinding(list){
 if(!Array.isArray(list)||list.length<2||list.length>GENERAL_ROWS)return null;
 try{
  const unique=new Set(),rows=list.slice().sort((a,b)=>a.series.symbol.localeCompare(b.series.symbol)).map(({series:x,readAt})=>{
   if(!sym(x.symbol)||unique.has(x.symbol)||!num(readAt)||!Array.isArray(x.times)||!Array.isArray(x.bars))throw Error('BINDING');
   unique.add(x.symbol);
   return [x.symbol,readAt,x.currency,x.exchange,x.instrumentType,x.basisObservation||'unspecified',
    x.times,x.bars,x.volume?.map(v=>v??null),x.sessionProof?.status==='ready'?x.sessionDates:null];
  });
  return generalHash(JSON.stringify(rows));
 }catch{return null}
}
async function evidenceBinding(list){
 if(!validatedRows.has(list)){counts.bindingRuns++;return calculateEvidenceBinding(list)}
 const current=bindingWork.get(list);
 if(current){counts.bindingHits++;return current}
 counts.bindingRuns++;
 const entries=bindingWork,epoch=memoEpoch;
 const pending=calculateEvidenceBinding(list).then(out=>{if(!out&&entries.get(list)===pending)entries.delete(list);return epoch===memoEpoch?out:null});
 entries.set(list,pending);return pending;
}
function evidenceShape(v){
 if(v?.status!=='ready'||!key(v)||v.formula!==FORMULA||!num(v.observedAt)||!num(v.inputsReceivedAt)||
   !num(v.analysisAt)||v.benchmark!==(v.market==='US'?'SPY':'^KS11')||
   typeof v.session!=='string'||!/^[\w:-]{1,100}$/.test(v.session)||
   !v.inputVersions||typeof v.inputVersions!=='object'||Array.isArray(v.inputVersions)||
   !Array.isArray(v.rows)||!v.rows.length||v.rows.length>32)return null;
 const versions=Object.entries(v.inputVersions);
 if(versions.length<2||versions.length>GENERAL_ROWS||versions.some(([id,n])=>!sym(id)||!Number.isSafeInteger(n)||n<0))return null;
 const rows=[];
 for(const r of v.rows){
  if(!label(r?.name)||!Number.isFinite(r.change)||!Number.isFinite(r.relative)||
    !Array.isArray(r.members)||!r.members.length||r.members.length>128||!r.members.every(sym))return null;
  rows.push({name:r.name,change:r.change,relative:r.relative,members:[...r.members]});
 }
 return {status:'ready',market:v.market,group:v.group,period:v.period,formula:FORMULA,observedAt:v.observedAt,
  inputsReceivedAt:v.inputsReceivedAt,analysisAt:v.analysisAt,session:v.session,benchmark:v.benchmark,
  inputVersions:Object.fromEntries(versions),rows};
}
async function encodeEvidence(value,binding){
 try{
  if(typeof binding!=='string'||!/^[0-9a-f]{64}$/.test(binding))return null;
  const safe=evidenceShape(value);if(!safe)return null;
  const body=JSON.stringify({value:safe,binding}),hash=await digest(body),wire=JSON.stringify({body,hash});
  return hash&&new TextEncoder().encode(wire).length<=MAX_BYTES?wire:null;
 }catch{return null}
}
async function decodeEvidence(wire){
 try{
  if(typeof wire!=='string'||wire.length>MAX_BYTES)return null;
  const p=JSON.parse(wire);if(typeof p.body!=='string'||typeof p.hash!=='string'||await digest(p.body)!==p.hash)return null;
  const x=JSON.parse(p.body),value=evidenceShape(x.value);
  return typeof x.binding==='string'&&/^[0-9a-f]{64}$/.test(x.binding)&&value&&JSON.stringify({value,binding:x.binding})===p.body?
   {value,binding:x.binding}:null;
 }catch{return null}
}
function evidenceFresh(value,now){
 return !!(value&&num(now)&&now>=value.analysisAt&&now>=value.inputsReceivedAt&&
  now-value.analysisAt<freshness.TTL_MS[cat(value.period)]&&now-value.inputsReceivedAt<freshness.TTL_MS.sectorHistory&&
  value.session===freshness.observationScope(value.market,now));
}
const api=Object.freeze({key,encode,decode,MAX_BYTES,CLOSED_DISPLAY_TTL,generalKey,encodeGeneral,decodeGeneral,verifiedGeneralForRepair,FORMULA,krDayKey,encodeKrDay,decodeKrDay,krDayFresh,evidenceBinding,encodeEvidence,decodeEvidence,evidenceFresh,clearGeneralMemo,generalMemoCounts:()=>Object.freeze({...counts,size:generalMemo.size})});
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestSectorPublicPreviewV1=api;
})(globalThis);
