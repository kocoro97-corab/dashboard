import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createHandler,RelayGate} from '../relay/worker/private-original-deployed-snapshot/worker.mjs';
const host='myinvest-private.synthetic.workers.dev',owner='fixture-owner',inspector='fixture-inspector';
const expected={freshTestEnvironment:true,testEnvironment:'nh-staging',gatewayVersion:2,storeEngine:'account-store-v2',scriptHash:'1'.repeat(64),sheetHash:'2'.repeat(64),sourceDigest:'3'.repeat(64)};
function fixture(archiveFailure=null,inspectorEnv=inspector){
 const rows=new Map(),sessions=new Map(),calls=[];let serial=0,reads=0,forbidden=false,revoked=false,reset=false,broken=false;
 const storage={get:async key=>structuredClone(rows.get(key)),put:async(key,v)=>rows.set(key,structuredClone(v)),transaction:async fn=>fn(storage)};
 const actor=new RelayGate({storage}),gate={fetch:async(url,opts)=>{
  if(broken&&url.endsWith('/owner-bind'))return new Response(null,{status:503});
  return actor.fetch(new Request(url,opts));
 }};
 const env={MYINVEST_ENABLED:'true',MYINVEST_GAS_URL:'https://script.google.com/macros/s/SYNTHETIC_ISOLATED/exec',MYINVEST_PUBLIC_HOST:host,MYINVEST_EXPECTED_METADATA:JSON.stringify(expected),MYINVEST_PUBLIC_MARKET:'false',MYINVEST_ACCOUNT_READS:'false',MYINVEST_EXTERNAL_STORE:'false',MYINVEST_PRIVATE_BRIEFINGS:'true',MYINVEST_PRIVATE_BRIEFING_PROVIDER:'dedicated-drive',MYINVEST_NEWS_AUTHORITY:'gas-login-owner-v1',MYINVEST_NEWS_OWNER_USER:owner,...(inspectorEnv===null?{}:{MYINVEST_NEWS_INSPECTOR_USER:inspectorEnv}),MYINVEST_NEWS_DEPLOYMENT_MARKER:'7'.repeat(32),MYINVEST_NEWS_READER_EMAIL:'fixture-reader@synthetic-project.iam.gserviceaccount.com',MYINVEST_NEWS_READER_PEM:'-----BEGIN PRIVATE KEY-----\nYWJj\n-----END PRIVATE KEY-----',MYINVEST_NEWS_FOLDER_ID:'fixturePrivateFolder0000001',GATE:{idFromName:()=>1,get:()=>gate}};
 const gateway={verify:async()=>({...expected,success:true,features:['changePassword']}),post:async body=>{
  calls.push(body.action);
  if(body.action==='login'){
   if(body.pass!=='SYNTHETIC_PASSWORD')return {success:false,code:'AUTH_REQUIRED'};
   const token=String(++serial).padStart(64,'a');sessions.set(token,body.user);
   return {success:true,token,isAdmin:!['member',inspector].includes(body.user),mustChangePassword:false};
  }
  if(body.action==='logout'){sessions.delete(body.token);return {success:true}}
  if(body.action==='sessionInfo')return {success:sessions.has(body.token)&&!revoked,isAdmin:!['member',inspector].includes(sessions.get(body.token)),mustChangePassword:reset,...(forbidden?{canReadPrivateBriefing:false}:{})};
  throw Error('UNEXPECTED_GAS_CALL');
 }};
 const handler=createHandler({gatewayFactory:()=>gateway,privateArchiveFactory:()=>async()=>{reads++;if(archiveFailure)return archiveFailure;return {success:true,private:true,cacheable:false,report:{content:'SYNTHETIC_VERBATIM_ORIGINAL'}}}});
 const request=(body,token)=>new Request('https://'+host+'/api',{method:'POST',headers:{Origin:'https://kocoro97-corab.github.io','X-MyInvest-Dev-Client':'dashboard-v2-dev','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
 return {rows,sessions,calls,actor,env,get reads(){return reads},set forbidden(v){forbidden=v},set revoked(v){revoked=v},set reset(v){reset=v},set broken(v){broken=v},async send(body,token){return handler(request(body,token),env)},async login(user=owner){return (await (await handler(request({action:'login',user,pass:'SYNTHETIC_PASSWORD'}),env)).json()).token}};
}

const read=async(f,token)=>(await f.send({action:'privateMorningBriefing',mode:'latest'},token)).json();
test('configured non-admin inspector reads verbatim originals; owner rule unchanged',async()=>{
 const f=fixture();const owner=await f.login();assert.equal((await read(f,owner)).success,true);
 const t=await f.login(inspector);const r=await read(f,t);assert.equal(r.success,true);assert.equal(r.report.content,'SYNTHETIC_VERBATIM_ORIGINAL');
 assert.ok(f.rows.get('private-news-inspector-bindings-v1'));
 const ownerSet=f.rows.get('private-news-owner-bindings-v1');assert.equal(Object.keys(ownerSet).length,1,'inspector never enters owner set');
});
test('other members, unset or invalid inspector config stay forbidden',async()=>{
 let f=fixture();const m=await f.login('member');assert.equal((await read(f,m)).code,'PRIVATE_BRIEFING_FORBIDDEN');
 f=fixture(null,null);let t=await f.login(inspector);assert.equal((await read(f,t)).code,'PRIVATE_BRIEFING_FORBIDDEN');
 f=fixture(null,'');t=await f.login(inspector);assert.equal((await read(f,t)).code,'PRIVATE_BRIEFING_FORBIDDEN');
 f=fixture(null,owner);const r=await f.send({action:'login',user:inspector,pass:'SYNTHETIC_PASSWORD'});assert.notEqual(r.status,200);
});
test('inspector loses access on logout, revocation, password reset or explicit deny',async()=>{
 let f=fixture();let t=await f.login(inspector);await f.send({action:'logout'},t);assert.equal((await read(f,t)).code,'PRIVATE_BRIEFING_FORBIDDEN');
 for(const k of ['revoked','reset','forbidden']){f=fixture();t=await f.login(inspector);f[k]=true;assert.equal((await read(f,t)).code,'PRIVATE_BRIEFING_FORBIDDEN',k)}
 f=fixture();t=await f.login(inspector);f.broken=false;assert.equal((await read(f,'b'.repeat(64))).success,false);
});
test('inspector bind failure logs the session out',async()=>{
 const f=fixture();const real=f.env.GATE.get().fetch;f.env.GATE={idFromName:()=>1,get:()=>({fetch:async(u,o)=>u.endsWith('/inspector-bind')?new Response(null,{status:503}):real(u,o)})};
 const r=await f.send({action:'login',user:inspector,pass:'SYNTHETIC_PASSWORD'});assert.notEqual(r.status,200);assert.ok(f.calls.includes('logout'));
});
