'use strict';
// Wiring for an already authorized PRIVATE Node host. This module opens no DB,
// creates no server, and never starts a collector or modifies an existing relay.
const {createInvestmentReadHost}=require('./investment-read-http-v1.cjs');
const PATH='/api/investment-read-v1';
function prepareInvestmentReadRegistration({enabled=false,endpoint,origin,authority,coachRefresh,performance,coachGapMs,now,authTransport='body'}={}){
 if(enabled===false)return null;
 if(enabled!==true||typeof authority?.resolveSession!=='function'||typeof authority?.authorize!=='function'||
    typeof coachRefresh?.tick!=='function'||typeof coachRefresh?.read!=='function'||!Number.isSafeInteger(coachGapMs)||
    coachGapMs<60000||coachGapMs>86400000)throw Error('INVESTMENT_READ_REGISTRATION_CONFIG');
 const handle=createInvestmentReadHost({endpoint,origin,resolveSession:authority.resolveSession.bind(authority),
  authorize:authority.authorize.bind(authority),performance,coachRefresh,now,authTransport,allowSynthetic:false});
 return Object.freeze({
  route:Object.freeze({path:PATH,methods:Object.freeze(['OPTIONS','POST']),handle}),
  // Inject into the single existing createCollectionHost call. It alone owns
  // cadence and start/stop; route.handle receives the read method only.
  personalCoach:Object.freeze({gapMs:coachGapMs,tick:args=>coachRefresh.tick(args)})
 });
}
module.exports=Object.freeze({prepareInvestmentReadRegistration});
