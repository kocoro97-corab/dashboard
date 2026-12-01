'use strict';
// Existing Yahoo chart read path, opt-in only. No implied data licence, no
// inferred exchange, no finality promotion, no account APIs, no retry or redirect.
const PREFIX='https://query1.finance.yahoo.com/v8/finance/chart/';
const fields=['market','venue','listing','currency','session','basis'];
const token=s=>typeof s==='string'&&/^[A-Za-z0-9._:-]{1,96}$/.test(s);
const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const time=n=>Number.isSafeInteger(n)&&n>=0;
const day=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const key=r=>JSON.stringify(fields.map(k=>r[k]));
const same=(a,b)=>fields.every(k=>a?.[k]===b?.[k]);
function retryUntil(header,at){
 if(typeof header==='string'&&/^\d+$/.test(header.trim())){
  const delta=Number(header.trim())*1000;return Math.max(at+1000,Math.min(Number.MAX_SAFE_INTEGER,at+delta));
 }
 if(typeof header==='string'&&/^[A-Za-z]{3}, /.test(header)){const d=Date.parse(header);if(time(d))return Math.max(at+1000,d);}
 return at+300000;
}
async function boundedJson(response,maxBytes,signal){
 const length=response.headers.get('content-length');
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>maxBytes))throw Error('YAHOO_BODY');
 if(!response.body||typeof response.body.getReader!=='function')throw Error('YAHOO_BODY');
 const reader=response.body.getReader(),chunks=[];let count=0,finished=false;
 try{while(true){if(signal?.aborted)throw Error('YAHOO_CANCELLED');const {done,value}=await reader.read();if(done){finished=true;break;}count+=value.byteLength;if(count>maxBytes)throw Error('YAHOO_BODY');chunks.push(Buffer.from(value));}
  return JSON.parse(Buffer.concat(chunks,count).toString('utf8'));
 }finally{if(!finished)try{await reader.cancel();}catch{}reader.releaseLock();}
}
function createYahooQuoteAdapter({enabled=false,contract,priority=10,mappings,authorize,attest,windowsFor,fetchImpl,dailySchedule,attestDaily,previousCloseFor,attestPreviousClose,now=Date.now,maxBytes=262144}={}){
 if(typeof enabled!=='boolean'||!contract||!time(contract.validUntil)||!time(priority)||!Array.isArray(mappings)||!mappings.length||mappings.length>1000||typeof authorize!=='function'||typeof attest!=='function'||typeof windowsFor!=='function'||typeof fetchImpl!=='function'||typeof now!=='function'||!Number.isSafeInteger(maxBytes)||maxBytes<1024||maxBytes>1048576)throw Error('YAHOO_CONFIG');
 if((dailySchedule!==undefined||attestDaily!==undefined)&&(typeof dailySchedule!=='function'||typeof attestDaily!=='function')||(previousCloseFor!==undefined||attestPreviousClose!==undefined)&&(typeof previousCloseFor!=='function'||typeof attestPreviousClose!=='function'))throw Error('YAHOO_CONFIG');
 const dailyEnabled=typeof dailySchedule==='function';
 const policy=Object.freeze({...contract}),table=new Map();let blockedUntil=0;
 for(const m of mappings){
  if(!m||!fields.every(k=>token(m[k]))||!['KR','US'].includes(m.market)||m.session!=='REGULAR'||m.currency!==(m.market==='KR'?'KRW':'USD')||!(m.basis==='EQUITY:raw'||/^INDEX:[A-Za-z0-9._-]+$/.test(m.basis))||typeof m.symbol!=='string'||! /^[A-Z0-9^][A-Z0-9.^-]{0,31}$/.test(m.symbol)||!token(m.exchangeName)||m.instrumentType!==(m.basis==='EQUITY:raw'?'EQUITY':'INDEX')||table.has(key(m)))throw Error('YAHOO_MAPPING');
  table.set(key(m),Object.freeze(Object.fromEntries([...fields,'symbol','exchangeName','instrumentType'].map(k=>[k,m[k]]))));
 }
 // Calendar evidence is supplied by the trusted host. Exact regular-session
 // opening timestamps are required for every requested completed trading day.
 function schedule(r){
  if(!dailyEnabled||!Array.isArray(r.days)||!r.days.length||r.days.length>1600||r.days.some((d,i)=>!day(d)||i&&d<=r.days[i-1]))return null;
  try{const ss=structuredClone(dailySchedule(structuredClone(r))),at=now();if(!Array.isArray(ss)||ss.length!==r.days.length||ss.some((s,i)=>s?.day!==r.days[i]||!time(s.start)||!time(s.end)||s.start%1000!==0||s.end%1000!==0||s.start>=s.end||s.end>at||s.end-s.start>86400000||new Date(s.start).toISOString().slice(0,10)!==s.day||i&&s.start<=ss[i-1].end)||ss.at(-1).end-ss[0].start>3000*86400000)return null;return ss;}catch{return null;}
 }
 function permitted(r){try{return enabled&&table.has(key(r))&&policy.readAllowed===true&&policy.automationAllowed===true&&policy.storageAllowed===true&&time(now())&&now()<policy.validUntil&&authorize(structuredClone(r))===true&&(r.operation==='publicQuote'&&time(r.notBefore)&&time(r.maxAgeMs)&&r.maxAgeMs>0||r.operation==='publicDaily'&&schedule(r)!==null);}catch{return false;}}
 const supports=r=>permitted(r)&&now()>=blockedUntil;
 function proof(r,v){try{return attest(structuredClone(r),structuredClone(v))===true;}catch{return false;}}
 // Only a host-owned, independently authenticated, currently valid completed
 // close from the SAME provider, listing, session and price basis can enrich a
 // quote. A missing comparison is not a quote failure. No extra HTTP call.
 function comparison(r){
  if(typeof previousCloseFor!=='function'||!time(r.previousCloseAt)||r.previousCloseAt===0||r.previousCloseAt>=r.notBefore)return null;
  try{const c=structuredClone(previousCloseFor(structuredClone(r)));if(!same(r,c)||c.source!=='Yahoo'||c.final!==true||c.verified!==true||!day(c.day)||c.closeAt!==r.previousCloseAt||new Date(c.closeAt).toISOString().slice(0,10)!==c.day||!positive(c.close)||!token(c.revision)||!time(c.validUntil)||now()>=c.validUntil||attestPreviousClose(structuredClone(r),structuredClone(c))!==true)return null;return {previousClose:c.close,previousCloseAt:c.closeAt,previousCloseVerified:true,previousCloseRevision:c.revision};}catch{return null;}
 }
 function identity(r,v){const m=table.get(key(r));return m&&same(r,v)&&v.operation===r.operation&&v.symbol===m.symbol&&v.exchangeName===m.exchangeName&&v.instrumentType===m.instrumentType;}
 function quoteValid(r,v){return identity(r,v)&&v.observationVerified===true&&positive(v.price)&&time(v.observedAt)&&time(r.notBefore)&&time(r.maxAgeMs)&&r.maxAgeMs>0&&v.observedAt>=r.notBefore&&v.observedAt<=now()&&now()-v.observedAt<=r.maxAgeMs;}
 function dailyValid(r,v,ss){return identity(r,v)&&ss&&v.observationVerified===true&&v.final===undefined&&Array.isArray(v.rows)&&v.rows.length===ss.length&&v.rows.every((b,i)=>b?.day===ss[i].day&&b.barAt===ss[i].start&&b.closeAt===ss[i].end&&[b.open,b.high,b.low,b.close].every(positive)&&b.high>=Math.max(b.open,b.close,b.low)&&b.low<=Math.min(b.open,b.close)&&time(b.volume));}
 function dailyProof(r,v){try{return attestDaily(structuredClone(r),structuredClone(v))===true;}catch{return false;}}
 async function read(r,{signal}={}){
  if(!supports(r)||signal?.aborted)throw Error('YAHOO_HELD');
  const m=table.get(key(r)),ss=r.operation==='publicDaily'?schedule(r):null;
  if(r.operation==='publicDaily'&&!ss)throw Error('YAHOO_HELD');
  const url=PREFIX+encodeURIComponent(m.symbol)+(ss?'?interval=1d&period1='+ss[0].start/1000+'&period2='+ss.at(-1).end/1000+'&includePrePost=false':'?interval=1d&range=1d');
  const response=await fetchImpl(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{accept:'application/json'},signal});
  if(response.status===429||response.status===503){blockedUntil=Math.max(blockedUntil,retryUntil(response.headers.get('retry-after'),now()));}
  if(!response.ok||response.redirected||response.url!==url||signal?.aborted||!permitted(r)){try{await response.body?.cancel();}catch{}throw Error('YAHOO_RESPONSE');}
  const raw=await boundedJson(response,maxBytes,signal),chart=raw?.chart;
  if(chart?.error!=null||!Array.isArray(chart?.result)||chart.result.length!==1)throw Error('YAHOO_SCHEMA');
  const result=chart.result[0],meta=result?.meta;
  if(meta?.symbol!==m.symbol||meta.exchangeName!==m.exchangeName||meta.currency!==m.currency||meta.instrumentType!==m.instrumentType)throw Error('YAHOO_IDENTITY');
  const base={operation:r.operation,...Object.fromEntries(fields.map(k=>[k,r[k]])),symbol:m.symbol,exchangeName:m.exchangeName,instrumentType:m.instrumentType,observationVerified:true};
  if(ss){
   const ts=result.timestamp,q=result.indicators?.quote;
   if(!Array.isArray(ts)||ts.length!==ss.length||!Array.isArray(q)||q.length!==1||!['open','high','low','close','volume'].every(k=>Array.isArray(q[0]?.[k])&&q[0][k].length===ss.length))throw Error('YAHOO_DAILY_SCHEMA');
   const rows=ss.map((s,i)=>({day:s.day,barAt:ts[i]*1000,closeAt:s.end,...Object.fromEntries(['open','high','low','close','volume'].map(k=>[k,q[0][k][i]]))}));
   const v={...base,rows};
   // Chart OHLC may have adjustment/volume semantics different from the
   // requested basis. Host proof is mandatory; never promote finality here.
   if(ts.some(t=>!time(t)||!time(t*1000))||signal?.aborted||!permitted(r)||!dailyValid(r,v,schedule(r))||!dailyProof(r,v)||signal?.aborted||!permitted(r)||!dailyValid(r,v,schedule(r)))throw Error('YAHOO_DAILY_UNVERIFIED');return v;
  }
  if(!time(meta.regularMarketTime)||!time(meta.regularMarketTime*1000)||!positive(meta.regularMarketPrice))throw Error('YAHOO_IDENTITY');
  const v={...base,price:meta.regularMarketPrice,observedAt:meta.regularMarketTime*1000};
  if(signal?.aborted||!permitted(r)||!quoteValid(r,v)||!proof(r,v))throw Error('YAHOO_UNVERIFIED');
  const c=comparison(r);if(signal?.aborted||!permitted(r))throw Error('YAHOO_UNVERIFIED');return c?{...v,...c}:v;
 }
 function verify(r,v,{signal}={}){
  if(signal?.aborted||!permitted(r)||!v)return false;
  if(r.operation==='publicDaily')return Boolean(dailyValid(r,v,schedule(r))&&dailyProof(r,v)&&!signal?.aborted&&permitted(r)&&dailyValid(r,v,schedule(r)));
  const {previousClose,previousCloseAt,previousCloseVerified,previousCloseRevision,...base}=v;
  if(!quoteValid(r,base)||!proof(r,base))return false;
  const hasComparison=[previousClose,previousCloseAt,previousCloseVerified,previousCloseRevision].some(x=>x!==undefined);
  if(hasComparison){const c=comparison(r);if(!c||!Object.keys(c).every(k=>c[k]===v[k]))return false;}
  return !signal?.aborted&&permitted(r)&&quoteValid(r,base);
 }

 return Object.freeze({priority,operations:Object.freeze(dailyEnabled?['publicQuote','publicDaily']:['publicQuote']),contract:policy,supports,windowsFor:r=>{if(!supports(r))throw Error('YAHOO_HELD');return windowsFor(structuredClone(r));},read,verify});
}
module.exports=Object.freeze({createYahooQuoteAdapter});
