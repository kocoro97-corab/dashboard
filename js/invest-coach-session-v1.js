(function(root){
'use strict';
// Optional host bridge, memory only. Host verifies server session and does not
// expose session credentials. Enabling this factory does not connect a source.
const fields=(x,keys)=>{
 if(!x||typeof x!=='object')throw Error('COACH_SESSION_FIELD');
 const out={};for(const k of keys.split(' ')){const v=x[k];
  if(v!=null&&typeof v!=='string'&&typeof v!=='number'&&typeof v!=='boolean')throw Error('COACH_SESSION_FIELD');
  if(v!==undefined)out[k]=v;
 }return out;
};
const rows=(x,limit,f)=>{if(!Array.isArray(x)||x.length>limit)throw Error('COACH_SESSION_ROWS');return x.map(f);};
function project(value){
 const r=value.report;
 return {...fields(value,'schemaVersion status source asOf expiresAt'),report:{
  ...fields(r,'allocationBasis'),
  periods:rows(r.periods,25,p=>({...fields(p,'kind label from to'),stats:rows(p.stats,50000,s=>fields(s,'dimension key currency n wins winRate weightedReturn payoff netMinor'))})),
  habits:rows(r.habits,50,h=>fields(h,'id label observed eligible unknown interpretation')),
  holdings:rows(r.holdings,100,h=>({...fields(h,'listingId label currency weight industry industryWeight theme historyN historyReturn'),
   conditions:rows(h.conditions,20,c=>fields(c,'label text')),evidence:rows(h.evidence,20,e=>fields(e,'kind asOf ref'))})),
  comparisons:rows(r.comparisons,2,c=>fields(c,'label currency actualN modelN matchedN actualMean modelMean delta reason')),
  fillSummary:rows(r.fillSummary??[],2,x=>fields(x,'currency sellFills wins losses flat netMinor matchedCostMinor')),
  plans:rows(r.plans??[],100,x=>fields(x,'listingId currency scope horizon strategy marketRegime action entryLowMinor entryHighMinor stopMinor targetMinor condition invalidation reason observedAt validUntil preferenceMatch historyN historyReturn reviewPriority quantity plannedCostMinor modeledLossMinor')),
  warnings:rows(r.warnings,80,w=>{if(typeof w!=='string')throw Error('COACH_SESSION_FIELD');return w;})
 }};
}
function create({currentSession,now=Date.now}={}){
 if(typeof currentSession!=='function'||typeof now!=='function')throw Error('COACH_SESSION_CONFIG');
 let owner=null,ticket=null,saved=null,clock=0;
 const listeners=new Set();
 const broadcast=()=>{for(const f of [...listeners])if(listeners.has(f))try{f()}catch{}};
 function clear(){const used=saved!==null;owner=ticket=saved=null;if(used)broadcast();}
 function begin(){
  clear();
  try{owner=currentSession()}catch{return null}
  if(typeof owner!=='string'||!owner||owner.length>256){owner=null;return null}
  ticket=Object.freeze({});return ticket;
 }
 function time(){
  const t=now();if(!Number.isSafeInteger(t)||t<clock)throw Error('COACH_SESSION_CLOCK');
  clock=t;return t;
 }
 function accept(id,value){
  if(!id||!ticket||id!==ticket)return false;
  try{
   if(!owner||currentSession()!==owner){clear();return false;}
   const t=time();
   if(value?.schemaVersion!==1||value.status!=='ready'||!['actual','synthetic'].includes(value.source)||
      !Number.isSafeInteger(value.asOf)||value.asOf>t||!Number.isSafeInteger(value.expiresAt)||
      value.expiresAt<=t||value.expiresAt>t+30000||!value.report){clear();return false;}
   saved=project(value);ticket=null;broadcast();return true;
  }catch{clear();return false}
 }
 function getSnapshot(){
  if(!owner)return null;
  try{if(currentSession()!==owner||saved&&saved.expiresAt<=time()){clear();return null;}return saved?structuredClone(saved):null;}
  catch{clear();return null;}
 }
 function subscribe(fn){if(typeof fn!=='function')throw Error('COACH_SESSION_LISTENER');listeners.add(fn);return ()=>listeners.delete(fn);}
 return Object.freeze({begin,accept,getSnapshot,subscribe,clear});
}
const api=Object.freeze({create});
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestCoachSessionV1=api;
})(typeof globalThis==='object'?globalThis:this);
