'use strict';
// Private server module: no OAuth creation, no writes to Google, no scheduler.
// Binding must be confirmed in Google Calendar settings as the exact official
// URL subscription. A calendar title, event title, or caller-provided ID is not proof.
const {createHash}=require('node:crypto');
const {SOURCE,classify,parse}=require('../js/economic-bls-parser.js');
const fail=code=>Object.assign(Error(code),{code});
const hash=value=>createHash('sha256').update(value).digest('hex');
const clone=value=>structuredClone(value);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const safeCursor=s=>typeof s==='string'&&s.length>0&&s.length<=8192&&!/[\r\n\x00]/.test(s);
const safeText=s=>typeof s==='string'&&s.length>0&&s.length<=512&&!/[\r\n\x00]/.test(s);
function normalized(row,at){
 if(!safeText(row.id)||!safeText(row.iCalUID)||row.iCalUID.length>180||!safeText(row.summary))throw fail('BLS_GOOGLE_EVENT_INVALID');
 if(!classify(row.summary))return null;
 if(row.recurrence||row.recurringEventId)throw fail('BLS_GOOGLE_RECURRENCE_UNSUPPORTED');
 const value=row.start?.dateTime;
 if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(value)||!Number.isFinite(Date.parse(value)))throw fail('BLS_GOOGLE_TIME_UNVERIFIED');
 const date=value.slice(0,10),time=value.slice(11,19).split(':').map(Number);
 if(new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date||time[0]>23||time[1]>59||time[2]>59)throw fail('BLS_GOOGLE_TIME_UNVERIFIED');
 const utc=new Date(value).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
 const text=['BEGIN:VCALENDAR','BEGIN:VEVENT','UID:'+row.iCalUID,'DTSTART:'+utc,'SUMMARY:'+row.summary,'END:VEVENT','END:VCALENDAR'].join('\n');
 const event=parse(text,{retrievedAt:at}).events[0];
 if(!event)throw fail('BLS_GOOGLE_EVENT_INVALID');
 return event;
}
function seed(snapshot){
 const {validate}=require('../scripts/validate-calendar-snapshots.cjs');validate(snapshot,Date.parse(snapshot?.retrievedAt));
 if(snapshot?.schemaVersion!==1||snapshot.source!=='BLS'||snapshot.sourceUrl!==SOURCE||!Array.isArray(snapshot.events))throw fail('BLS_BASELINE_INVALID');
 const entries={};
 for(const event of snapshot.events){
  if(!safeText(event.uid)||event.publisher!=='BLS'||event.sourceUrl!==SOURCE||event.verified!==true||!classify(event.sourceTitle))throw fail('BLS_BASELINE_INVALID');
  const key=hash(event.uid);
  if(entries[key]&&!same(entries[key].event,event))throw fail('BLS_DUPLICATE_CONFLICT');
  entries[key]={event:clone(event),providerIds:[],updated:null,cancelled:false};
 }
 return {revision:0,entries,syncToken:null,lastSuccessfulReadAt:null,lastChangedAt:null,baselineRetrievedAt:snapshot.retrievedAt,status:'unconnected',reliability:'GOOGLE_SUBSCRIPTION_NOT_VERIFIED'};
}
function reconcile(prior,items,{full,at,bindingHash,syncToken}){
 const state=clone(prior),changes=[],seen=new Set();
 const byId=new Map();
 for(const [key,item] of Object.entries(state.entries))for(const id of item.providerIds)byId.set(id,key);
 // Reject conflicting duplicate rows; never pick one based on iteration order.
 const unique=new Map();
 for(const row of items){
  if(!safeText(row?.id))throw fail('BLS_GOOGLE_EVENT_INVALID');
  const old=unique.get(row.id);
  if(old&&!same(old,row))throw fail('BLS_DUPLICATE_CONFLICT');
  unique.set(row.id,row);
 }
 for(const row of unique.values()){
  const known=byId.get(row.id),key=safeText(row.iCalUID)?hash(row.iCalUID):known;
  if(known&&key!==known)throw fail('BLS_GOOGLE_IDENTITY_CHANGED');
  if(row.status==='cancelled'){
   if(!key)continue; // Google can return an unrelated minimal tombstone.
   const old=state.entries[key];if(!old)continue;
   if(!old.cancelled){old.cancelled=true;changes.push({operation:'cancel',key});}
   seen.add(key);continue;
  }
  if(row.status!=='confirmed')throw fail('BLS_GOOGLE_STATUS_UNVERIFIED');
  const event=normalized(row,at);if(!event){if(state.entries[key])throw fail('BLS_GOOGLE_CLASSIFICATION_CHANGED');continue;}
  const old=state.entries[key];
  if(!Number.isFinite(Date.parse(row.updated||'')))throw fail('BLS_GOOGLE_VERSION_INVALID');
  if(old?.updated&&Date.parse(row.updated)<Date.parse(old.updated))throw fail('BLS_GOOGLE_OLDER_VERSION');
  const ids=[...new Set([...(old?.providerIds||[]),row.id])].sort();
  // Source/observedAt are kept on unchanged events; read time is separate metadata.
  const content=e=>{const {observedAt,...rest}=e;return rest};
  const changed=!old||old.cancelled||!same(content(old.event),content(event));
  if(seen.has(key)&&changed)throw fail('BLS_DUPLICATE_CONFLICT');
  if(old&&changed&&old.updated===row.updated)throw fail('BLS_DUPLICATE_CONFLICT');
  const next={event:changed?event:old.event,providerIds:ids,updated:row.updated,cancelled:false};
  if(!same(old,next))state.entries[key]=next;
  if(changed)changes.push({operation:old?'update':'insert',key});
  seen.add(key);
 }
 // Missing from a full response is not sufficient proof of upstream cancellation.
 const missingKeys=full?Object.entries(state.entries).filter(([key,e])=>!e.cancelled&&!seen.has(key)).map(([key])=>key):(prior.missingKeys||[]).filter(key=>!seen.has(key));
 const missing=missingKeys.length;
 if(Object.keys(state.entries).length>2400)throw fail('BLS_GOOGLE_LIMIT');
 state.bindingHash=bindingHash;state.syncToken=syncToken;
 state.lastSuccessfulReadAt=at;state.lastAttemptAt=at;
 state.lastChangedAt=changes.length?at:prior.lastChangedAt;
 state.status=missing?'reconciliation_required':'ready';
 state.missingUnconfirmed=missing;state.missingKeys=missingKeys;
 state.upstreamRefreshedAt=null;
 state.reliability='GOOGLE_SUBSCRIPTION_DELAY_UNVERIFIED';
 state.revision=prior.revision+1;
 return {state,changes};
}
function subscription({binding,google,store,now=()=>Date.now(),minimumIntervalMs=300000}){
 if(binding?.sourceUrl!==SOURCE||binding.confirmedUrl!==SOURCE||binding.method!=='google-url-subscription'||!safeText(binding.calendarId))throw fail('BLS_SUBSCRIPTION_BINDING_UNVERIFIED');
 if(typeof google?.subscriptionPage!=='function'||typeof store?.read!=='function'||typeof store?.compareAndSwap!=='function'||!Number.isFinite(minimumIntervalMs)||minimumIntervalMs<300000)throw fail('BLS_SUBSCRIPTION_CONFIG_INVALID');
 const bindingHash=hash(binding.calendarId+'|'+SOURCE);let inFlight=null,flightToken=null,lastAttempt=-Infinity;
 async function work(accessToken){
  const at=new Date(now()).toISOString(),prior=await store.read();
  if(!prior||!Number.isInteger(prior.revision)||!prior.entries)throw fail('BLS_BASELINE_REQUIRED');
  if(prior.bindingHash&&prior.bindingHash!==bindingHash)throw fail('BLS_SUBSCRIPTION_BINDING_CHANGED');
  let token=prior.syncToken||null,full=!token,reset=false,items=[],pageToken=null;
  try{
   for(let page=0,seenTokens=new Set();;page++){
    let response;
    try{response=await google.subscriptionPage(accessToken,{calendarId:binding.calendarId,syncToken:token,pageToken});}
    catch(error){
     if(error?.code==='GOOGLE_HTTP_410'&&token&&!reset){token=null;full=true;reset=true;items=[];pageToken=null;page=-1;seenTokens.clear();continue;}
     throw error;
    }
    if(!Array.isArray(response.items)||items.length+response.items.length>2400)throw fail('BLS_GOOGLE_LIMIT');
    items.push(...response.items);
    if(response.nextPageToken){
     if(!safeCursor(response.nextPageToken)||seenTokens.has(response.nextPageToken)||page>=3)throw fail('GOOGLE_PAGINATION_INCOMPLETE');
     seenTokens.add(response.nextPageToken);pageToken=response.nextPageToken;continue;
    }
    if(!safeCursor(response.nextSyncToken))throw fail('GOOGLE_PAGINATION_INCOMPLETE');
    const result=reconcile(prior,items,{full,at,bindingHash,syncToken:response.nextSyncToken});
    if(!await store.compareAndSwap(prior.revision,result.state,result.changes))throw fail('BLS_SUBSCRIPTION_CONCURRENT_CHANGE');
    return {status:result.state.status,changes:result.changes,readAt:at,upstreamRefreshedAt:null,reliability:result.state.reliability,tokenReset:reset};
   }
  }catch(error){
   // Only reliability metadata changes on failure. No provider text/token in output.
   if(error?.code!=='BLS_SUBSCRIPTION_CONCURRENT_CHANGE'){
    const failed={...clone(prior),revision:prior.revision+1,status:'failed',lastAttemptAt:at,reliability:'COLLECTION_FAILED_PRIOR_PRESERVED'};
    if(!await store.compareAndSwap(prior.revision,failed,[]))return {status:'failed',code:'BLS_SUBSCRIPTION_CONCURRENT_CHANGE'};
   }
   return {status:'failed',code:error?.code==='BLS_SUBSCRIPTION_CONCURRENT_CHANGE'?'BLS_SUBSCRIPTION_CONCURRENT_CHANGE':'BLS_GOOGLE_SYNC_FAILED',previousPreserved:error?.code!=='BLS_SUBSCRIPTION_CONCURRENT_CHANGE',readAt:prior.lastSuccessfulReadAt||null,attemptedAt:at};
  }
 }
 return Object.freeze({sync(accessToken){
  if(typeof accessToken!=='string'||!accessToken)return Promise.reject(fail('AUTH_REQUIRED'));
  if(inFlight)return accessToken===flightToken?inFlight:Promise.reject(fail('BLS_SUBSCRIPTION_SESSION_CHANGED'));
  if(now()-lastAttempt<minimumIntervalMs)return Promise.resolve({status:'throttled'});
  lastAttempt=now();flightToken=accessToken;inFlight=work(accessToken).finally(()=>{inFlight=null;flightToken=null});return inFlight;
 }});
}
function statusView(state,now=Date.now()){
 const readAt=state.lastSuccessfulReadAt||null,stale=!Number.isFinite(Date.parse(readAt))||now-Date.parse(readAt)>48*3600000;
 return {status:state.status,lastSuccessfulReadAt:readAt,lastChangedAt:state.lastChangedAt||null,lastAttemptAt:state.lastAttemptAt||null,baselineRetrievedAt:state.baselineRetrievedAt||null,upstreamRefreshedAt:null,stale,reliability:state.reliability,missingUnconfirmed:state.missingUnconfirmed||0};
}
module.exports={subscription,seed,reconcile,statusView};
