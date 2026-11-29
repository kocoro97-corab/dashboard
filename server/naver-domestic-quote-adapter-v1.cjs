'use strict';
// Existing domestic polling endpoints only. Optional trusted-host composition.
// No implied licence, no inferred venue/session/time, no account or order path.
const ROOT='https://polling.finance.naver.com/api/realtime/domestic/';
const fields=['market','venue','listing','currency','session','basis'];
const int=x=>Number.isSafeInteger(x)&&x>=0;
const key=r=>JSON.stringify(fields.map(k=>r[k]));
const same=(a,b)=>fields.every(k=>a?.[k]===b?.[k]);
const positive=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;
function number(x){if(typeof x==='number')return positive(x)?x:null;if(typeof x!=='string'||! /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(x))return null;const n=Number(x.replace(/,/g,''));return positive(n)?n:null;}
function observed(x){if(typeof x!=='string'||! /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?\+09:00$/.test(x))return null;const t=Date.parse(x);if(!int(t)||new Date(t+32400000).toISOString().slice(0,19)!==x.slice(0,19))return null;return t;}
function retryUntil(h,t){if(typeof h==='string'&&/^\d+$/.test(h.trim()))return Math.max(t+1000,Math.min(Number.MAX_SAFE_INTEGER,t+Number(h.trim())*1000));if(typeof h==='string'&&/^[A-Za-z]{3}, /.test(h)){const d=Date.parse(h);if(int(d))return Math.max(t+1000,d);}return t+300000;}
async function readJson(response,maxBytes,signal){
 const len=response.headers.get('content-length');if(len!==null&&(!/^\d+$/.test(len)||Number(len)>maxBytes))throw Error('NAVER_BODY');
 if(!response.body||typeof response.body.getReader!=='function')throw Error('NAVER_BODY');
 const reader=response.body.getReader(),chunks=[];let total=0,finished=false;
 try{while(true){if(signal?.aborted)throw Error('NAVER_CANCELLED');const {done,value}=await reader.read();if(done){finished=true;break;}total+=value.byteLength;if(total>maxBytes)throw Error('NAVER_BODY');chunks.push(Buffer.from(value));}return JSON.parse(Buffer.concat(chunks,total).toString('utf8'));}
 finally{if(!finished)try{await reader.cancel();}catch{}reader.releaseLock();}
}
function createNaverDomesticQuoteAdapter({enabled=false,contract,priority=10,mappings,authorize,attest,windowsFor,fetchImpl,now=Date.now,maxBytes=262144}={}){
 if(typeof enabled!=='boolean'||!contract||!int(contract.validUntil)||!int(priority)||!Array.isArray(mappings)||!mappings.length||mappings.length>1000||[authorize,attest,windowsFor,fetchImpl,now].some(f=>typeof f!=='function')||!int(maxBytes)||maxBytes<1024||maxBytes>1048576)throw Error('NAVER_CONFIG');
 const policy=Object.freeze({...contract}),table=new Map();let blockedUntil=0;
 for(const m of mappings){
  const equity=m?.basis==='EQUITY:raw',index=['KOSPI','KOSDAQ'].includes(m?.code)&&m?.basis===`INDEX:${m.code}`;
  if(!m||m.market!=='KR'||m.venue!=='KRX'||m.currency!=='KRW'||m.session!=='REGULAR'||typeof m.code!=='string'||!(equity&&/^\d{6}$/.test(m.code)&&['KOSPI','KOSDAQ'].includes(m.board)||index&&m.board===m.code)||m.listing!==`KR:KRX:${m.code}`||table.has(key(m)))throw Error('NAVER_MAPPING');
  table.set(key(m),Object.freeze({...Object.fromEntries(fields.map(k=>[k,m[k]])),code:m.code,board:m.board,kind:equity?'stock':'index'}));
 }
 function permitted(r){try{const t=now();return enabled&&r.operation==='publicQuote'&&table.has(key(r))&&policy.readAllowed===true&&policy.automationAllowed===true&&policy.storageAllowed===true&&int(t)&&t<policy.validUntil&&int(r.notBefore)&&int(r.maxAgeMs)&&r.maxAgeMs>0&&r.maxAgeMs<=86400000&&authorize(structuredClone(r))===true;}catch{return false;}}
 const supports=r=>permitted(r)&&now()>=blockedUntil;
 // Known legacy response identity fields are accepted only if ALL present
 // identifiers agree. Unidentified, positional and mixed rows are never used.
 function parse(r,row){
  const m=table.get(key(r));if(!m||!row||typeof row!=='object'||Array.isArray(row))return null;
  const ids=['itemCode','stockCode','symbolCode'].filter(k=>Object.hasOwn(row,k));
  if(!ids.length||ids.some(k=>row[k]!==m.code))return null;
  const board=row.stockExchangeType?.nameEng;
  if(m.kind==='stock'&&board!==m.board||m.kind==='index'&&board!==undefined&&board!==m.board)return null;
  // The polling schema does not reliably expose a session or currency.
  // Explicit conflicting fields must fail; trusted attestation must establish
  // exact KRX (not NXT/consolidated), KRW, regular session and raw basis.
  if(row.currency!==undefined&&row.currency!=='KRW'||row.session!==undefined&&row.session!=='REGULAR'||row.venue!==undefined&&row.venue!=='KRX')return null;
  const p=number(row.closePrice),at=observed(row.localTradedAt);
  if(p===null||at===null||row.closePriceRaw!==undefined&&number(row.closePriceRaw)!==p)return null;
  return {operation:r.operation,...Object.fromEntries(fields.map(k=>[k,r[k]])),code:m.code,board:m.board,price:p,observedAt:at,observationVerified:true};
 }
 function valid(r,v){try{const parsed=parse(r,v?.evidence);return Boolean(parsed&&same(r,v)&&Object.keys(v).length===Object.keys(parsed).length+1&&Object.keys(parsed).every(k=>parsed[k]===v[k])&&v.observedAt>=r.notBefore&&v.observedAt<=now()&&now()-v.observedAt<=r.maxAgeMs&&attest(structuredClone(r),structuredClone(v))===true);}catch{return false;}}
 function verify(r,v,{signal}={}){return !signal?.aborted&&permitted(r)&&valid(r,v)&&!signal?.aborted&&permitted(r)&&v.observedAt<=now()&&now()-v.observedAt<=r.maxAgeMs;}
 async function read(r,{signal}={}){
  if(!supports(r)||signal?.aborted)throw Error('NAVER_HELD');
  const m=table.get(key(r)),url=ROOT+m.kind+'/'+m.code;
  const response=await fetchImpl(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{accept:'application/json'},signal});
  if(response.status===429||response.status===503)blockedUntil=Math.max(blockedUntil,retryUntil(response.headers.get('retry-after'),now()));
  if(!response.ok||response.redirected||response.url!==url||signal?.aborted||!permitted(r)){try{await response.body?.cancel();}catch{}throw Error('NAVER_RESPONSE');}
  const body=await readJson(response,maxBytes,signal);
  if(body?.success===false||body?.error!=null||!Array.isArray(body?.datas)||body.datas.length!==1)throw Error('NAVER_SCHEMA');
  const row=body.datas[0],parsed=parse(r,row);
  if(!parsed)throw Error('NAVER_IDENTITY');
  // Evidence stays within the trusted adapter/router; the router exports
  // only canonical price and observedAt. No inferred previous close.
  const evidence=Object.fromEntries(['itemCode','stockCode','symbolCode','stockExchangeType','currency','session','venue','closePrice','closePriceRaw','localTradedAt'].filter(k=>Object.hasOwn(row,k)).map(k=>[k,row[k]]));
  const value={...parsed,evidence};if(!verify(r,value,{signal}))throw Error('NAVER_UNVERIFIED');return value;
 }
 return Object.freeze({priority,operations:Object.freeze(['publicQuote']),contract:policy,supports,windowsFor:r=>{if(!supports(r))throw Error('NAVER_HELD');return windowsFor(structuredClone(r));},read,verify});
}
module.exports=Object.freeze({createNaverDomesticQuoteAdapter});
