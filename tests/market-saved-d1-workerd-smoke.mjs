import {createHandler} from './worker.mjs';
import {sha256} from './saved-d1-sha256.mjs';
const route='https://myinvest-v2-dev-relay.kocoro97.workers.dev/api/market-saved-v1';
const origin='https://kocoro97-corab.github.io';
export default {async fetch(){
 const n=Date.now(),exp=n+60000;
 const t={market:'KR',kind:'index',venue:'KRX',listing:'KRX:KOSPI',currency:'KRW',basis:'INDEX:price',session:'regular',sessionId:'fixture',verified:true,start:n-10000,end:exp,validUntil:exp,scheduleObservedAt:n-11000,previousCloseAt:n-20000};
 const payload=JSON.stringify({...t,provider:'fixture',price:123,previousClose:120,previousCloseVerified:true,observedAt:n-1000,receivedAt:n-900});
 const expected='routed-macro-v1:'+sha256(JSON.stringify(['kind','market','venue','listing','currency','session','basis'].map(k=>t[k])));
 const token='a'.repeat(64);let reads=0,auth=0,leases=0;
 const head={freshTestEnvironment:true,testEnvironment:'nh-staging',scriptHash:token,sheetHash:'b'.repeat(64),sourceDigest:'c'.repeat(64),gatewayVersion:2,storeEngine:'account-store-v2'};
 const env={MYINVEST_ENABLED:'true',MYINVEST_GAS_URL:'https://script.google.com/macros/s/COMPAT_FIXTURE/exec',MYINVEST_PUBLIC_HOST:new URL(route).hostname,MYINVEST_EXPECTED_METADATA:JSON.stringify(head),MYINVEST_PUBLIC_MARKET:'true',MYINVEST_SAVED_INDEX_READ:'true',MYINVEST_ACCOUNT_READS:'false',MYINVEST_EXTERNAL_STORE:'false',
  MYINVEST_SAVED_INDEX_SCOPE:JSON.stringify({targets:[t],validUntil:exp,displayGrants:[{provider:'fixture',listing:t.listing,market:t.market,rightsRef:'fixture',validUntil:exp,displayAllowed:true}]}),
  MARKET_D1:{prepare(sql){if(!sql.startsWith('SELECT '))throw Error('WRITE');return {bind(k){if(k!==expected)throw Error('KEY');return {async first(){reads++;return {payload,sha256:sha256(payload)};}}}}}},
  GATE:{idFromName:v=>v,get:()=>({async fetch(url){if(url.endsWith('/acquire')){leases++;return Response.json({lease:'x'})}leases--;return Response.json({});}})}
 };
 const f=createHandler({gatewayFactory:()=>({verify:async()=>head,post:async b=>{if(b.action!=='sessionInfo'||b.token!==token)throw Error('AUTH');auth++;return {success:true,mustChangePassword:false}}})});
 const result=await f(new Request(route,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.2'},body:JSON.stringify({action:'marketSavedV1',market:'KR',dataset:'indices',token})}),env);
 const body=await result.json();
 const ok=result.status===200&&body?.data?.items?.[0]?.data?.price===123&&reads===1&&auth===2&&leases===0;
 return Response.json({ok,status:result.status,code:body.code,reads,authenticationChecks:auth,leases,scope:'SYNTHETIC_NO_EGRESS'},{status:ok?200:500});
}};
