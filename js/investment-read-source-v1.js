(function(root){
'use strict';
// Opt-in host adapter. No automatic requests, token storage, or production URL.
// Host supplies the verified authenticated request function and current session marker.
const P=typeof module==='object'&&module.exports?require('./strategy-performance-v1.js'):root.StrategyPerformanceV1;
const C=typeof module==='object'&&module.exports?require('./invest-coach-session-v1.js'):root.MYInvestCoachSessionV1;
function create({currentSession,request,now=Date.now,timeoutMs=16000}={}){
 if(![currentSession,request,now].every(f=>typeof f==='function')||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000)throw Error('INVESTMENT_SOURCE_CONFIG');
 const sources={strategyPerformanceV1:P.createSessionSource({currentSession,now}),personalCoachV1:C.create({currentSession,now})};
 const jobs=new Map();let generation=0,scope=null;
 function clear(){generation++;for(const j of jobs.values())j.controller.abort();jobs.clear();for(const s of Object.values(sources))s.clear();scope=null;}
 function sync(){let next;try{next=currentSession();}catch{next=null;}if(typeof next!=='string'||!next||next.length>256)next=null;if(next!==scope){clear();scope=next;}return next;}
 function refresh(action,{force=false}={}){
  const s=sources[action];if(!Object.hasOwn(sources,action)||!sync())return Promise.resolve(false);
  const prior=jobs.get(action);if(prior)return prior.promise;
  if(!force&&s.getSnapshot())return Promise.resolve(true);
  const epoch=generation,owner=scope,controller=new AbortController();let timer;
  const current=()=>generation===epoch&&sync()===owner&&!controller.signal.aborted;
  const job={controller,promise:null};
  // begin() can synchronously notify subscribers who revoke the session.
  const ticket=s.begin();if(ticket==null||!current())return Promise.resolve(false);
  const timeout=new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve(null);},timeoutMs);});
  const call=Promise.resolve().then(()=>current()?request(action,{signal:controller.signal}):null);
  job.promise=Promise.race([call,timeout]).then(value=>{
   if(!current())return false;
   if(value?.success!==true||value.data?.status!=='ready'){s.clear();return false;}
   const accepted=s.accept(ticket,value.data);
   // accept() synchronously notifies subscribers, including logout handlers.
   return accepted&&current()&&s.getSnapshot()!==null;
  }).catch(()=>{if(current())s.clear();return false;}).finally(()=>{clearTimeout(timer);if(jobs.get(action)===job)jobs.delete(action);});
  jobs.set(action,job);return job.promise;
 }
 function view(action){const s=sources[action];return Object.freeze({getSnapshot(){return sync()?s.getSnapshot():null;},subscribe:s.subscribe,clear});}
 return Object.freeze({refresh,clear,performance:view('strategyPerformanceV1'),coach:view('personalCoachV1')});
}
const api=Object.freeze({create});if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestReadSourceV1=api;
})(typeof globalThis==='object'?globalThis:this);
