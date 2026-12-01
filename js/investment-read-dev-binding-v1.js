(function(root){
'use strict';
// Registry adapter for a separately verified development transport. Merely
// building or loading this script creates no credentials, endpoint or request.
const S=typeof module==='object'&&module.exports?require('./investment-read-source-v1.js'):root.MYInvestReadSourceV1;
function create({currentSession,request,now,timeoutMs}={}){
 const source=S.create({currentSession,request,now,timeoutMs});
 const actions=Object.freeze({performance:'strategyPerformanceV1',coach:'personalCoachV1'});
 return Object.freeze({performance:source.performance,coach:source.coach,clear:source.clear,
  refresh(page,force=false){
   if(!Object.hasOwn(actions,page))return Promise.resolve(false);
   return source.refresh(actions[page],{force:force===true});
  }
 });
}
const api=Object.freeze({create});
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestReadDevBindingV1=api;
})(typeof globalThis==='object'?globalThis:this);
