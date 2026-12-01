/* Exact-scope, public-only final analysis. No auth, network or storage. */
(function(root){
'use strict';
const MAX=64*1024;
const periods=[1,5,20,60];
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:^=-]{1,96}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const ms=t=>Number.isSafeInteger(t)&&t>0;
const date=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&
 new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const positive=x=>Number.isFinite(x)&&x>0;
function accepts(c){
 return c?.verified===true&&['KR','US'].includes(c.market)&&['industry','theme'].includes(c.group)&&
  date(c.day)&&sha(c.manifestDigest)&&token(c.analysisVersion)&&ms(c.closedAt)&&
  c.market===c.sessionMarket&&c.day===c.sessionDay&&Array.isArray(c.expected)&&c.expected.length===4&&
  Array.from(c.expected).every(ids=>Array.isArray(ids)&&ids.length>0&&ids.length<=64&&
   Array.from(ids).every(token)&&new Set(ids).size===ids.length);
}
function keyFor(c){
 return accepts(c)?'public-final-analysis:v1:'+JSON.stringify([c.market,c.group,c.day,c.manifestDigest,c.analysisVersion]):null;
}
function project(value,c){
 if(!accepts(c)||value?.status!=='ready'||value.market!==c.market||value.group!==c.group||
    value.day!==c.day||value.manifestDigest!==c.manifestDigest||value.analysisVersion!==c.analysisVersion||
    !ms(value.producedAt)||value.producedAt<c.closedAt||!Array.isArray(value.windows)||value.windows.length!==4)return null;
 const windows=[];
 for(let i=0;i<4;i++){
  const w=value.windows[i],rows=w?.rows;
  if(w?.period!==periods[i]||!Array.isArray(rows)||rows.length<1||rows.length>64||w.expectedCount!==rows.length||rows.length!==c.expected[i].length)return null;
  const ids=new Set(),clean=[];
  for(const r of rows){
   if(!r||!token(r.id)||!c.expected[i].includes(r.id)||ids.has(r.id)||!Number.isFinite(r.change)||!Number.isFinite(r.relative)||
      !Number.isSafeInteger(r.observedCount)||r.observedCount<1||!date(r.asOf)||r.asOf!==c.day)return null;
   ids.add(r.id);clean.push({id:r.id,change:r.change,relative:r.relative,observedCount:r.observedCount,asOf:r.asOf});
  }
  windows.push({period:w.period,expectedCount:rows.length,rows:clean});
 }
 if(!Array.isArray(value.features)||value.features.length>100)return null;
 const featureIds=new Set(),features=[];
 for(const f of value.features){
  if(!f||!token(f.id)||featureIds.has(f.id)||!sha(f.inputDigest)||!positive(f.lastClose)||
     !(f.lastVolume===null||Number.isSafeInteger(f.lastVolume)&&f.lastVolume>=0))return null;
  featureIds.add(f.id);features.push({id:f.id,inputDigest:f.inputDigest,lastClose:f.lastClose,lastVolume:f.lastVolume});
 }
 return {status:'ready',market:c.market,group:c.group,day:c.day,manifestDigest:c.manifestDigest,
  analysisVersion:c.analysisVersion,producedAt:value.producedAt,windows,features};
}
async function hash(body){
 const bytes=new TextEncoder().encode(body);
 if(bytes.length>MAX||!root.crypto?.subtle)return null;
 const result=await root.crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(result),b=>b.toString(16).padStart(2,'0')).join('');
}
async function encode(value,c){
 try{
  const record=project(value,c);if(!record)return null;
  const body=JSON.stringify(record),digest=await hash(body);
  const wire=JSON.stringify({body,digest});return digest&&new TextEncoder().encode(wire).length<=MAX?{key:keyFor(c),wire}:null;
 }catch{return null}
}
async function decode(wire,c){
 try{
  if(!accepts(c)||c.force||c.trigger==='manual'||typeof wire!=='string'||new TextEncoder().encode(wire).length>MAX)return null;
  const {body,digest}=JSON.parse(wire);
  if(typeof body!=='string'||!sha(digest)||await hash(body)!==digest)return null;
  const record=project(JSON.parse(body),c);
  if(!record||JSON.stringify(record)!==body)return null;
  function freeze(value){if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value)}return value}
  return freeze(record);
 }catch{return null}
}
const api=Object.freeze({encode,decode,keyFor});
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestFinalPublicAnalysisRecordV1=api;
})(globalThis);
