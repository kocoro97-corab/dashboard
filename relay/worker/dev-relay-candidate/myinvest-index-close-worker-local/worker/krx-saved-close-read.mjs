// Invoke only after the existing development session authorization. This does
// not register a route, request an upstream quote, or substitute an intraday value.
import {createD1CloseLedger,scope} from '../index-close-d1-candidate.mjs';

const aliases={
 '^KS11': ['INDEX:KOSPI','kospi_dd_trd','KRX 공식 마감'],
 '^KQ11': ['INDEX:KOSDAQ','kosdaq_dd_trd','KRX 공식 마감'],
};
const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&
  Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const blockStages=new Set(['provider-cooldown','router-deadline','local-breaker','shared-breaker','budget-unverified','budget-gate','platform-gate','ledger-gate']);
const tracePhases=new Set(['preflight','awaiting-headers','response','reading-body','validating']);
const transportStages=new Set(['signal-setup','http-5xx','deadline','cancelled','body-read','fetch-type-error','fetch-rejected','adapter-error']);
const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=10000?n:null;
async function collectionEvidence(db,ids,tradingDay,at){
 // Optional evidence behind the same owner session plus the existing KRX display grant.
 // A single bounded D1 query; no new endpoint, source call, or returned raw JSON.
 const requested=ids.map(indexId=>({
  indexId,key:'index-close-observation-v1:krx:KR:'+indexId,
  rights:scope({market:'KR',indexId,basis:aliases[indexId][0],provider:'krx',originalSource:'KRX',sourceSeriesId:aliases[indexId][1],rightsRef:'krx-approval-20261202'}),
 }));
 const rows=await db.prepare(`SELECT s.k,s.v FROM ic6_state s JOIN json_each(?) j ON s.k=json_extract(j.value,'$.key')
  JOIN ic5_rights r ON r.scope=json_extract(j.value,'$.rights')
  WHERE r.epoch=1 AND r.display=1 AND r.valid_until>? AND length(s.v)<=65536 LIMIT 2`).bind(JSON.stringify(requested),at).all();
 if(rows?.success!==true||!Array.isArray(rows.results)||rows.results.length>2)return new Map();
 return new Map(rows.results.flatMap(x=>{
  const req=requested.find(r=>r.key===x?.k);if(!req||typeof x?.v!=='string')return [];
  let items;try{items=JSON.parse(x.v);}catch{return [];}
  if(!Array.isArray(items)||items.length>64)return [];
  const matches=items.filter(r=>r?.day===tradingDay);if(matches.length!==1)return [];
  const r=matches[0], t=r.lastAdapterTrace, b=r.lastBlock;
  const attempts=count(r.attempts),transportErrors=count(r.transportErrors);
  if(attempts===null||transportErrors===null||transportErrors>attempts)return [];
  return [[req.indexId,{schemaVersion:1,tradingDay,attempts,transportErrors,
   lastTransportStage:transportStages.has(r.lastTransport?.stage)?r.lastTransport.stage:null,
   phase:tracePhases.has(t?.phase)?t.phase:null,timeout:typeof t?.timeout==='boolean'?t.timeout:null,
   httpStatus:Number.isInteger(t?.httpStatus)&&t.httpStatus>=100&&t.httpStatus<=599?t.httpStatus:null,
   lastBlock:blockStages.has(b?.stage)&&Number.isSafeInteger(b.at)&&b.at>0&&b.at<=at?{stage:b.stage,at:b.at}:null,
   stored:count(r.collectionEvidence?.stored)}]];
 }));
}
export function createKrxSavedCloseRead({db,authorizeSession,now=Date.now}={}){
 if(typeof db?.prepare!=='function'||typeof authorizeSession!=='function')
   throw TypeError('KRX_SAVED_CLOSE_CONFIG');
 return async (session,{tradingDay,indexIds}={})=>{
  const at=now();
  if(!Number.isSafeInteger(at)||!date(tradingDay)||tradingDay>new Date(at+32400000).toISOString().slice(0,10)||
    !Array.isArray(indexIds)||indexIds.length<1||indexIds.length>2||
    new Set(indexIds).size!==indexIds.length||Array.from(indexIds).some(i=>!Object.hasOwn(aliases,i)))
   return {status:'invalid',items:[]};
  const ids=indexIds.slice();
  const scope=Object.freeze({market:'KR',tradingDay,indexIds:Object.freeze(ids),purpose:'display'});
  try{
   if(await authorizeSession(session,scope,now())!==true)return {status:'denied',items:[]};
   const ledger=createD1CloseLedger(db,{now,authorize:op=>op==='read:display',attest:()=>false});
   const items=await Promise.all(ids.map(async indexId=>{
    const [basis,series,label]=aliases[indexId];
    const row=await ledger.read({market:'KR',indexId,tradingDay,session:'REGULAR_CLOSE'},{purpose:'display'});
    const r=row?.record;
    if(!r)return {indexId,status:'missing'};
    if(r.market!=='KR'||r.indexId!==indexId||r.tradingDay!==tradingDay||r.session!=='REGULAR_CLOSE'||
      r.basis!==basis||r.provider!=='krx'||r.originalSource!=='KRX'||r.unit!=='INDEX_POINTS'||
      r.sourceSeriesId!==series||!/^\d+(?:\.\d+)?$/.test(r.closeValue)||!(Number(r.closeValue)>0)||
      !Number.isFinite(Number(r.closeValue))||!Number.isSafeInteger(r.closeAt)||r.closeAt>at||
      !Number.isSafeInteger(row.revision)||row.revision<1)return {indexId,status:'invalid'};
    return {indexId,status:'stored',label,market:'KR',tradingDay,session:'REGULAR_CLOSE',
      closeAt:r.closeAt,closeValue:r.closeValue,unit:r.unit,provider:'KRX',revision:row.revision};
   }));
   let evidence;
   // The saved close remains usable if diagnostics are absent or the optional read fails.
   try{evidence=await collectionEvidence(db,ids,tradingDay,now());}catch{}
   if(await authorizeSession(session,scope,now())!==true)return {status:'denied',items:[]};
   return {status:'ok',items:items.map(item=>evidence?.has(item.indexId)?{...item,collection:evidence.get(item.indexId)}:item)};
  }catch{return {status:'unavailable',items:[]};}
 };
}
