'use strict';
// Bounded, read-only verification of the user's confirmed official URL subscription.
// Cursors and rows live only during this request; this is not a publishing job.
const {createHash}=require('node:crypto');
const {subscription}=require('./bls-google-subscription-core.cjs');
const {SOURCE}=require('../js/economic-bls-parser.js');
const PIN='353c601205b5aa1ab2c0405f8a7c988edcf8dbd40b25cad5ff11d976333b9a0d';
const fail=code=>Object.assign(Error(code),{code});
const hash=value=>createHash('sha256').update(value).digest('hex');
function approved(calendarIds){
 return Array.isArray(calendarIds)&&calendarIds.length===1&&typeof calendarIds[0]==='string'&&hash(calendarIds[0])===PIN;
}
async function evidence({google,accessToken,calendarIds,now=()=>Date.now()}){
 if(!approved(calendarIds))throw fail('CALENDAR_ACCESS_DENIED');
 let state={revision:0,entries:{},syncToken:null,lastSuccessfulReadAt:null,lastChangedAt:null};
 const store={read:async()=>structuredClone(state),compareAndSwap:async(revision,next)=>{
  if(state.revision!==revision)return false;state=structuredClone(next);return true;
 }};
 const options={google,store,now,binding:{calendarId:calendarIds[0],sourceUrl:SOURCE,confirmedUrl:SOURCE,method:'google-url-subscription'}};
 // Each fresh reader makes one bounded pass. A second immediate pass explicitly
 // verifies the server-held cursor, without exporting or permanently saving it.
 const first=await subscription(options).sync(accessToken);
 if(first.status!=='ready')throw fail('BLS_GOOGLE_EVIDENCE_FAILED');
 const initialCount=Object.values(state.entries).filter(row=>!row.cancelled).length;
 if(!initialCount)throw fail('BLS_GOOGLE_EVIDENCE_EMPTY');
 const second=await subscription(options).sync(accessToken);
 if(second.status!=='ready')throw fail('BLS_GOOGLE_EVIDENCE_FAILED');
 const events=Object.entries(state.entries).filter(([,row])=>!row.cancelled).map(([uidSha256,row])=>{
  const {uid, ...event}=row.event;
  return {uidSha256,event,providerUpdatedAt:row.updated};
 });
 return {success:true,mode:'BLS_SUBSCRIPTION_READ_ONLY_EVIDENCE',sourceUrl:SOURCE,
  bindingEvidence:'USER_CONFIRMED_OFFICIAL_URL_SUBSCRIPTION',readAt:state.lastSuccessfulReadAt,
  upstreamRefreshedAt:null,reliability:'GOOGLE_SUBSCRIPTION_DELAY_UNVERIFIED',
  fullReadCount:initialCount,incrementalReadVerified:!second.tokenReset,
  cursorReset:second.tokenReset,incrementalChanges:second.changes.length,events,
  persistentEventWrites:0,googleWrites:0,automaticPublicationEnabled:false};
}
module.exports={evidence,approved};
