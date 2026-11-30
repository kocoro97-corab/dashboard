'use strict';
// Node-only baseline validation stays outside the Worker dependency graph.
const {createHash}=require('node:crypto');
const {SOURCE,classify}=require('../js/economic-bls-parser.js');
const fail=code=>Object.assign(Error(code),{code});
const hash=value=>createHash('sha256').update(value).digest('hex');
const clone=value=>structuredClone(value);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const safeText=s=>typeof s==='string'&&s.length>0&&s.length<=512&&!/[\r\n\x00]/.test(s);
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
module.exports={...require('./bls-google-subscription-core.cjs'),seed};
