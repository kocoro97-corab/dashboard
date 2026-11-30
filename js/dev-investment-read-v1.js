(function(root){
'use strict';
// Development-only binding. The existing verified appVersion response is the
// capability source. The caller must not invoke configure from user input.
const PRIMARY='https://myinvest-v2-dev-relay.kocoro97.workers.dev/api';
const bindings=new WeakMap();
const pages=Object.freeze({coach:'personalCoachV1',performance:'strategyPerformanceV1'});
const hex=(value,n)=>typeof value==='string'&&value.length===n&&/^[a-f0-9]+$/.test(value);
function configure(root,metadata,{getToken,getAdmin,getPasswordChange,sessionRemaining}={}){
 bindings.get(root)?.dispose();
 const c=root.MYINVEST_TRANSPORT_CONFIG;
 if(!c)return null;
 c.investmentReads=false;delete c.investmentReadRevision;
 const eligible=c.mode==='relay'&&c.devSession===true&&c.persistentRelay===true&&c.endpoint===PRIMARY&&root.MYINVEST_PERSISTENT_RELAY?.profile==='isolated'&&root.MYINVEST_PERSISTENT_RELAY?.endpoint===PRIMARY;
 if(!eligible||metadata?.success!==true||metadata.relayProfile!=='persistent'||metadata.freshTestEnvironment!==true||metadata.testEnvironment!=='nh-staging'||metadata.gatewayVersion!==2||metadata.storeEngine!=='account-store-v2'||metadata.developmentAccountReads!==true||metadata.developmentInvestmentReads!==true||metadata.developmentInvestmentReadAuthority!=='owner-account-generation-expiry-v1'||!hex(metadata.developmentInvestmentReadRevision,32)||!['scriptHash','sheetHash','sourceDigest'].every(k=>hex(metadata[k],64))||!Array.isArray(metadata.investmentReadFeatures)||!Object.values(pages).every(k=>metadata.investmentReadFeatures.includes(k))||![getToken,getAdmin,getPasswordChange,sessionRemaining].every(f=>typeof f==='function')||typeof root.MYInvestReadSourceV1?.create!=='function'||typeof root.DashboardTransport?.post!=='function')return null;
 const revision=metadata.developmentInvestmentReadRevision;
 c.investmentReads=true;c.investmentReadRevision=revision;
 let disposed=false;
 const active=()=>{try{const token=getToken();return !disposed&&root.MYINVEST_TRANSPORT_CONFIG===c&&c.mode==='relay'&&c.endpoint===PRIMARY&&c.investmentReads===true&&c.investmentReadRevision===revision&&c.connectionPending!==true&&c.accountReads===true&&getAdmin()===true&&getPasswordChange()===false&&sessionRemaining()>0&&typeof token==='string'&&/^[a-fA-F0-9]{64}$/.test(token)?token:null;}catch{return null}};
 const source=root.MYInvestReadSourceV1.create({currentSession:()=>{const token=active();return token?revision+':'+token:null},request:async(action,{signal})=>{
  const token=active();if(!token||root.document?.hidden===true)return null;
  const response=await root.DashboardTransport.post({action,token},{signal});
  if(!response.ok||signal.aborted||active()!==token)return null;
  const value=await response.json();return !signal.aborted&&active()===token?value:null;
 }});
 function refresh(page,force=false){if(!Object.hasOwn(pages,page)||!active()||root.document?.hidden===true)return Promise.resolve(false);return source.refresh(pages[page],{force});}
 function dispose(){if(disposed)return;disposed=true;source.clear();if(bindings.get(root)===binding){bindings.delete(root);if(c.investmentReadRevision===revision){c.investmentReads=false;delete c.investmentReadRevision;}}}
 const binding=Object.freeze({coach:source.coach,performance:source.performance,refresh,clear:source.clear,dispose});bindings.set(root,binding);return binding;
}
const api=Object.freeze({configure});if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestDevInvestmentReadV1=api;
})(globalThis);
