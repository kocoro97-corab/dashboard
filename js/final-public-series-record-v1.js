/* Pure public-record codec and SHA-256 corruption check. No storage I/O. */
(function(root){
'use strict';
const policy=typeof module==='object'&&module.exports?require('./final-public-series-policy-v1.js'):root.MYInvestFinalPublicSeriesPolicyV1;
const MAX_WIRE_BYTES=64*1024;
function project(record){
 return {
  schema:1,sessionDate:record.sessionDate,status:record.status,
  identity:{market:record.identity?.market,symbol:record.identity?.symbol,
   currency:record.identity?.currency,provider:record.identity?.provider,interval:record.identity?.interval},
  dates:Array.isArray(record.dates)?record.dates.slice():null,
  closes:Array.isArray(record.closes)?record.closes.slice():null,
  sourceRevision:record.sourceRevision,analysisVersion:record.analysisVersion
 };
}
function keyFor(record){
 const {market,symbol,provider,interval}=record.identity;
 return 'public-final-series:v1:'+JSON.stringify([market,symbol,record.sessionDate,record.sourceRevision,
  record.analysisVersion,provider,interval]);
}
async function digest(text,subtle){
 const bytes=new TextEncoder().encode(text);
 if(bytes.length>MAX_WIRE_BYTES||!subtle?.digest)return null;
 const hash=await subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
async function encodeVerified({series,criteria,subtle=root.crypto?.subtle}={}){
 try{
  const result=policy.admit(series);
  if(result.status!=='eligible')return null;
  const record=project({...result,sourceRevision:criteria?.sourceRevision,analysisVersion:criteria?.analysisVersion});
  if(policy.reuse({...criteria,record,integrityVerified:true,force:false}).status!=='hit')return null;
  const body=JSON.stringify(record);
  const sha256=await digest(body,subtle);
  const wire=JSON.stringify({sha256,body});
  return sha256&&wire.length<=MAX_WIRE_BYTES?{key:keyFor(record),wire}:null;
 }catch{return null}
}
async function decodeReusable({key,wire,criteria,subtle=root.crypto?.subtle}={}){
 try{
  if(typeof wire!=='string'||wire.length>MAX_WIRE_BYTES||!criteria||criteria.force)return null;
  const {body,sha256}=JSON.parse(wire);
  if(typeof body!=='string'||!(/^[0-9a-f]{64}$/).test(sha256)||await digest(body,subtle)!==sha256)return null;
  const parsed=JSON.parse(body);
  if(parsed.schema!==1)return null;
  const record=project(parsed);
  if(body!==JSON.stringify(record)||key!==keyFor(record))return null;
  if(policy.reuse({...criteria,record,integrityVerified:true}).status!=='hit')return null;
  Object.freeze(record.identity);Object.freeze(record.dates);Object.freeze(record.closes);
  return Object.freeze(record);
 }catch{return null}
}
// Integrity detects storage corruption, not a malicious same-origin writer.
// Provider and calendar provenance still depend on their source adapters.
const api=Object.freeze({encodeVerified,decodeReusable,MAX_WIRE_BYTES});
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestFinalPublicSeriesRecordV1=api;
})(globalThis);
