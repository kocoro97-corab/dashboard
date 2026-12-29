/* Bounded local cache of ordinary Yahoo observations, never canonical final data. */
(function(root){
'use strict';
const local=typeof module==='object'&&module.exports,
 policy=local?require('./data-freshness-policy-v1.js'):root.MYInvestDataFreshnessPolicyV1;
const FAMILY='public-stock-technical:v1:',MAX_WIRE=65536,RETENTION=86400000;
const symbolOK=(symbol,provider)=>typeof symbol==='string'&&typeof provider==='string'&&
 (/^[0-9][0-9A-Z]{5}$/.test(symbol)?provider===symbol+'.KS'||provider===symbol+'.KQ':
 /^[A-Z][A-Z0-9.=-]{0,14}$/.test(symbol)&&provider===symbol);
const route=(symbol,provider)=>symbolOK(symbol,provider)?FAMILY+provider:null;
const market=symbol=>/^[0-9][0-9A-Z]{5}$/.test(symbol)?'KR':'US';
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const at=x=>Number.isSafeInteger(x)&&x>0&&x<8640000000000000;
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&
 Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const numbers=['last','change','ma5','ma20','ma60','rsi','high20','low20','volumeRatio'];
const wording=new Set(['추세 판단 대기','상승 추세 관찰','하락 추세 관찰','혼조 · 방향 확인 필요']);
const version=()=>root.MYInvestPublicTechnicalIndicatorsV1?.VERSION??(local?require('./public-technical-indicators-v1.js').VERSION:null);
function ready(a,now,allowPriorMethod=false){
 if(!at(now)||!route(a?.symbol,a?.provider)||a.currency!==(market(a.symbol)==='KR'?'KRW':'USD')||
   !/^[A-Z0-9]{1,20}$/.test(a.exchange)||!['raw','split-adjusted','total-return-adjusted','unspecified'].includes(a.basis)||
   !at(a.startedAt)||!at(a.receivedAt)||a.receivedAt<a.startedAt||a.receivedAt>now||
   !Array.isArray(a.bars)||a.bars.length<21||a.bars.length>370||a.observedAt!==a.bars.at(-1)?.t||
   !version()||typeof a.analysisVersion!=='string'||!/^[A-Za-z0-9._:-]{1,96}$/.test(a.analysisVersion)||
   !allowPriorMethod&&a.analysisVersion!==version())return null;
 if(market(a.symbol)==='KR'&&!(a.provider.endsWith('.KQ')?/^(KOE|KOSDAQ)$/:/^(KSC|KOSPI|KRX|SEOUL)$/).test(a.exchange))return null;
 let prior=0;const bars=[];
 for(const b of a.bars){
  if(!at(b?.t)||b.t<=prior||b.t>a.receivedAt+300000||![b.o,b.h,b.l,b.c].every(v=>finite(v)&&v>0)||
   b.h<Math.max(b.o,b.c,b.l)||b.l>Math.min(b.o,b.c,b.h)||(b.v!=null&&(!finite(b.v)||b.v<0)))return null;
  prior=b.t;bars.push({t:b.t,o:b.o,h:b.h,l:b.l,c:b.c,v:b.v??null});
 }
 const p=a.sessionProof;
 let sessionProof={status:'unavailable'};
 if(p?.status==='ready'){
  if(p.zone!==(market(a.symbol)==='KR'?'Asia/Seoul':'America/New_York')||
   ![p.dates,p.closedDates,p.openDates].every(x=>Array.isArray(x)&&x.every(date))||p.dates.length!==bars.length||
   p.dates.some((d,i)=>i&&d<=p.dates[i-1])||p.closedDates.length+p.openDates.length!==p.dates.length||
   [...p.closedDates,...p.openDates].some((d,i)=>d!==p.dates[i]))return null;
  sessionProof={status:'ready',dates:[...p.dates],closedDates:[...p.closedDates],openDates:[...p.openDates],zone:p.zone};
 }else if(p?.status!=='unavailable')return null;
 const m=a.metrics;if(!m||numbers.some(k=>m[k]!==null&&!finite(m[k]))||m.last!==bars.at(-1).c||!wording.has(m.trend))return null;
 const metrics={...Object.fromEntries(numbers.map(k=>[k,m[k]])),trend:m.trend};
 const scope=policy?.observationScope(market(a.symbol),a.receivedAt);if(!scope)return null;
 return {symbol:a.symbol,provider:a.provider,currency:a.currency,exchange:a.exchange,basis:a.basis,
  analysisVersion:a.analysisVersion,scope,legacyCompatible:a.legacyCompatible===true,observedAt:a.observedAt,receivedAt:a.receivedAt,startedAt:a.startedAt,bars,sessionProof,metrics};
}
async function sha(text){
 if(!root.crypto?.subtle)return null;
 const bytes=await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 return [...new Uint8Array(bytes)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
const inputs=r=>JSON.stringify([r.symbol,r.provider,r.currency,r.exchange,r.basis,r.scope,r.sessionProof,r.bars]);
// Normalized analysis input only; a local content hash is not a final revision.
async function contentHash(value){
 if(!route(value?.symbol,value?.provider)||!Array.isArray(value?.bars)||!value.bars.length||value.bars.length>370)return null;
 try{return await sha(JSON.stringify([value.symbol,value.provider,value.currency,value.exchange,value.basis,
  value.bars.map(b=>[b.t,b.o,b.h,b.l,b.c,b.v??null])]));}catch{return null;}
}
async function encode(a,now=Date.now()){
 try{
  const record=ready(a,now);if(!record)return null;
  const inputVersion=await sha(inputs(record));if(!inputVersion)return null;
  const body=JSON.stringify({...record,inputVersion}),checksum=await sha(body);
  if(!checksum)return null;
  const wire=JSON.stringify({body,checksum});
  return wire.length<=MAX_WIRE?{key:route(a.symbol,a.provider),wire,receivedAt:a.receivedAt,startedAt:a.startedAt,observedAt:a.observedAt}:null;
 }catch{return null}
}
async function decode(wire,symbol,provider,now=Date.now()){
 try{
  if(typeof wire!=='string'||wire.length>MAX_WIRE)return null;
  const {body,checksum}=JSON.parse(wire);
  if(typeof body!=='string'||typeof checksum!=='string'||await sha(body)!==checksum)return null;
  const stored=JSON.parse(body),data=ready(stored,now,true);
  if(!data||data.symbol!==symbol||data.provider!==provider||now-data.receivedAt>=RETENTION||await sha(inputs(data))!==stored.inputVersion)return null;
  for(const bar of data.bars)Object.freeze(bar);Object.freeze(data.bars);
  for(const key of ['dates','closedDates','openDates'])if(data.sessionProof[key])Object.freeze(data.sessionProof[key]);
  Object.freeze(data.sessionProof);Object.freeze(data.metrics);
  const ttl=policy.TTL_MS.strategyAnalysis;
  // 마감 뒤 받은 확정 봉은 다음 장이 열릴 때까지 그대로 쓴다.
  const rawFresh=now-data.receivedAt<ttl&&data.scope===policy.observationScope(market(symbol),now)||now<policy.settledUntil(data);
  const currentMethod=data.analysisVersion===version();
  return {sourceRevision:stored.inputVersion,sourceContentHash:await contentHash(data),rawFresh,currentMethod,fresh:rawFresh&&currentMethod,
   data:Object.freeze({...data,source:'Yahoo Finance ('+provider+')'})};
 }catch{return null}
}
// Check integrity only, independent of TTL and current calculation version.
// An unavailable digest is not evidence of corruption.
async function repairIntegrity(record){
 if(!root.crypto?.subtle)return null;
 try{
  if(typeof record?.wire!=='string'||record.wire.length>MAX_WIRE)return false;
  const {body,checksum}=JSON.parse(record.wire);
  if(typeof body!=='string'||typeof checksum!=='string')return false;
  const digest=await sha(body);if(!digest)return null;
  if(digest!==checksum)return false;
  const data=JSON.parse(body);
  return data!==null&&typeof data==='object'&&record.key===route(data.symbol,data.provider)&&
   ['startedAt','receivedAt','observedAt'].every(k=>record[k]===data[k]);
 }catch(e){return e instanceof SyntaxError?false:null}
}
// A corrupt outer retention stamp must not mark a still-current wire
// as expired. This is a read-only check inside IDB's atomic reclaim path.
function reclaimStamp(record){
 if(typeof record?.wire!=='string'||record.wire.length>MAX_WIRE)return null;
 try{
  const {body,checksum}=JSON.parse(record.wire);
  if(typeof body!=='string'||typeof checksum!=='string'||!/^[0-9a-f]{64}$/.test(checksum))return null;
  const data=JSON.parse(body);
  if(!at(data?.receivedAt)||record.key!==route(data.symbol,data.provider)||
     !['startedAt','receivedAt','observedAt'].every(k=>data[k]===record[k]))return null;
  return data.receivedAt;
 }catch{return null}
}
// Recalculation of a fresh, identical receipt may update only an older known
// calculation version. Never renew observation/receipt stamps or downgrade
// an entry written by a newer tab. Caller must CAS the complete old record.
async function canUpgradeMethod(previous,next,symbol,provider,now=Date.now()){
 try{
  const key=route(symbol,provider);
  if(!key||previous?.key!==key||next?.key!==key||
   !['startedAt','receivedAt','observedAt'].every(k=>previous[k]===next[k])||
   reclaimStamp(previous)===null||reclaimStamp(next)===null)return false;
  const before=await decode(previous.wire,symbol,provider,now);
  const after=await decode(next.wire,symbol,provider,now);
  if(!before?.rawFresh||before.currentMethod!==false||!after?.fresh||
   before.sourceRevision!==after.sourceRevision||
   before.data.legacyCompatible!==after.data.legacyCompatible)return false;
  const ordinal=v=>{
   const m=/^daily-technical-v(0|[1-9]\d{0,8})$/.exec(v);
   return m?Number(m[1]):null;
  };
  const from=ordinal(before.data.analysisVersion),to=ordinal(after.data.analysisVersion);
  return from!==null&&to!==null&&from<to;
 }catch{return false}
}
const api=Object.freeze({FAMILY,route,contentHash,encode,decode,MAX_WIRE,RETENTION,repairIntegrity,reclaimStamp,canUpgradeMethod});
if(local)module.exports=api;else root.MYInvestPublicDailyTechnicalRecordV1=api;
})(globalThis);
