import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,cpSync,appendFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {composeNativeMarketDevEntry} from '../relay/worker/market-native-dev-entry.mjs';

const handoff=process.env.KRX_REVIEW_HANDOFF;
const root=new URL('../relay/worker/build-market-native-dev-entry.py',import.meta.url);
const staged=(t)=>{
 const d=mkdtempSync(join(tmpdir(),'myinvest-native-stage-'));t.after(()=>rmSync(d,{recursive:true,force:true}));
 const stage=join(d,'entry');execFileSync('python3',[root.pathname,handoff,stage]);return stage;
};
test('pinned native Worker remains the default for legacy /api, scheduler, and original GATE', {skip:!handoff}, async t=>{
 const stage=staged(t);
 const k=await import(pathToFileURL(join(stage,'krx-approved/myinvest-index-close-worker-local/worker/krx-pilot-entry-candidate.mjs')));
 const m=await import(pathToFileURL(join(stage,'market-native-dev.mjs')));
 assert.equal(m.RelayGate,k.RelayGate);
 assert.deepEqual(await m.default.scheduled({},{}),await k.default.scheduled({},{}));
 assert.equal(composeNativeMarketDevEntry(k.default),k.default);
 assert.deepEqual(await m.default.scheduled({},{}),{status:'disabled'});
 const req=()=>new Request('https://myinvest-v2-dev-relay.kocoro97.workers.dev/api');
 const a=await m.default.fetch(req(),{}),b=await k.default.fetch(req(),{});
 assert.equal(a.status,b.status);assert.equal(await a.text(),await b.text());
});
test('existing saved GET is rejected by saved handler and flags do not bypass native KRX priority',{skip:!handoff},async t=>{
 const stage=staged(t);
 const m=await import(pathToFileURL(join(stage,'market-native-dev.mjs')));
 const env={MYINVEST_ENABLED:'true',MYINVEST_GAS_URL:'https://script.google.com/macros/s/FIXTURE/exec',
  MYINVEST_PUBLIC_HOST:'myinvest-v2-dev-relay.kocoro97.workers.dev',
  MYINVEST_EXPECTED_METADATA:JSON.stringify({freshTestEnvironment:true,testEnvironment:'nh-staging',gatewayVersion:2,storeEngine:'account-store-v2',
   scriptHash:'a'.repeat(64),sheetHash:'b'.repeat(64),sourceDigest:'c'.repeat(64)}),
  MYINVEST_PUBLIC_MARKET:'true',MYINVEST_ACCOUNT_READS:'false',MYINVEST_EXTERNAL_STORE:'false',MYINVEST_SAVED_INDEX_READ:'true',
  GATE:{},MARKET_D1:{prepare(){assert.fail('no D1 read permitted');}}};
 const req=new Request('https://myinvest-v2-dev-relay.kocoro97.workers.dev/api/market-saved-v1',{
  headers:{Origin:'https://kocoro97-corab.github.io'}});
 const res=await m.default.fetch(req,env);assert.equal(res.status,405);
 assert.equal((await res.json()).code,'RELAY_METHOD_DENIED');
 const ports={loadExistingAccountUsage(){assert.fail('closed KRX must block ordinary');},
  selectExistingApprovedInput(){assert.fail('no catalog');},openExistingWriterPorts(){assert.fail('no Writer');}};
 const tick={cron:'*/5 * * * *',scheduledTime:Date.now()};
 const opted={...env,MYINVEST_MARKET_CRON_MODE:'bounded-existing-dev',MYINVEST_SAVED_INDEX_WRITE:'true'};
 assert.deepEqual(await m.default.scheduled(tick,opted),{
  close:{status:'disabled'},ordinary:{status:'held',reason:'ORDINARY_HOST_NOT_LINKED'}});
 assert.deepEqual(await m.default.scheduled(tick,{...opted,MYINVEST_SAVED_INDEX_WRITE:'false'}),{status:'disabled'});
 assert.deepEqual(await m.default.scheduled({...tick,cron:'* * * * *'},opted),{status:'disabled'});
 const composed=m.withExistingDevelopmentPorts(ports);
 assert.deepEqual(await composed.scheduled({},env),{status:'disabled'});
 const result=await composed.scheduled({cron:'*/5 * * * *',scheduledTime:Date.now()},
  {...env,MYINVEST_MARKET_CRON_MODE:'bounded-existing-dev',MYINVEST_SAVED_INDEX_WRITE:'true'});
 assert.deepEqual(result,{close:{status:'disabled'},ordinary:{status:'held',reason:'CLOSE_PRIORITY'}});
});
test('staging rejects any modified KRX module', {skip:!handoff},t=>{
 const d=mkdtempSync(join(tmpdir(),'myinvest-native-tamper-'));t.after(()=>rmSync(d,{recursive:true,force:true}));
 cpSync(handoff,join(d,'handoff'),{recursive:true});
 appendFileSync(join(d,'handoff/candidate-modules/active-worker-1fd5de3a.mjs'),'\n// tampered');
 assert.throws(()=>execFileSync('python3',[root.pathname,join(d,'handoff'),join(d,'stage')],{stdio:'pipe'}),
  e=>e.status===1&&e.stderr.toString().includes('KRX_MODULE_HASH_MISMATCH'));
});

test('pinned default entry authenticates through the saved route before exact-key SELECT',{skip:!handoff},async t=>{
 const stage=staged(t);
 const {createHash}=await import('node:crypto');
 const {DatabaseSync}=await import('node:sqlite');
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const now=Date.now(),target={market:'KR',kind:'index',venue:'KRX',listing:'KRX:KOSPI',currency:'KRW',basis:'INDEX:price',
  session:'regular',sessionId:'fixture',verified:true,start:now-20000,end:now+120000,scheduleObservedAt:now-20000,validUntil:now+90000};
 const sha=s=>createHash('sha256').update(s).digest('hex');
 const key='routed-macro-v1:'+sha(JSON.stringify(['kind','market','venue','listing','currency','session','basis'].map(k=>target[k])));
 const payload=JSON.stringify({...target,provider:'source-fixture',price:123,observedAt:now-1000,receivedAt:now-900});
 db.exec('CREATE TABLE public_market_index_observations_v1(snapshot_key TEXT PRIMARY KEY,payload TEXT,sha256 TEXT)');
 db.prepare('INSERT INTO public_market_index_observations_v1 VALUES(?,?,?)').run(key,payload,sha(payload));
 const expected={freshTestEnvironment:true,testEnvironment:'nh-staging',gatewayVersion:2,storeEngine:'account-store-v2',
  scriptHash:'a'.repeat(64),sheetHash:'b'.repeat(64),sourceDigest:'c'.repeat(64)},gas='https://script.google.com/macros/s/FIXTURE/exec';
 const calls=[];let verified=false;
 const actualFetch=globalThis.fetch;
 globalThis.fetch=async (url,opts)=>{
  assert.equal(url,gas);
  const {action}=JSON.parse(opts.body);calls.push(action);
  if(action==='appVersion')return Response.json({success:true,...expected});
  assert.equal(action,'sessionInfo');verified=true;
  return Response.json({success:true,mustChangePassword:false});
 };
 t.after(()=>{globalThis.fetch=actualFetch;});
 const {default:entry}=await import(pathToFileURL(join(stage,'market-native-dev.mjs')));
 const env={MYINVEST_ENABLED:'true',MYINVEST_GAS_URL:gas,MYINVEST_PUBLIC_HOST:'myinvest-v2-dev-relay.kocoro97.workers.dev',
  MYINVEST_EXPECTED_METADATA:JSON.stringify(expected),MYINVEST_PUBLIC_MARKET:'true',MYINVEST_ACCOUNT_READS:'false',
  MYINVEST_EXTERNAL_STORE:'false',MYINVEST_SAVED_INDEX_READ:'true',
  MYINVEST_SAVED_INDEX_SCOPE:JSON.stringify({targets:[target],validUntil:target.validUntil,displayGrants:[{
   market:'KR',listing:target.listing,provider:'source-fixture',displayAllowed:true,rightsRef:'fixture',validUntil:target.validUntil}]}),
  GATE:{idFromName:n=>n,get:()=>({fetch:async url=>Response.json(url.endsWith('/acquire')?{lease:'fixture'}:{})})},
  MARKET_D1:{prepare(stmt){assert.ok(verified);assert.match(stmt,/^SELECT /);return {bind(k){assert.equal(k,key);return {
   first:async()=>db.prepare(stmt.replace('?1','?')).get(k)}}};}}};
 const req=new Request('https://myinvest-v2-dev-relay.kocoro97.workers.dev/api/market-saved-v1',{
  method:'POST',headers:{Origin:'https://kocoro97-corab.github.io','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.5'},
  body:JSON.stringify({action:'marketSavedV1',dataset:'indices',market:'KR',token:'a'.repeat(64)})});
 const res=await entry.fetch(req,env);assert.equal(res.status,200);const json=await res.json();
 assert.equal(json.status,'saved-reference');assert.equal(json.data.items[0].data.price,123);
 assert.deepEqual(calls,['appVersion','sessionInfo','sessionInfo']);
});

test('staged additions need no Node imports or CommonJS and preserve canonical read bundle bytes',{skip:!handoff},t=>{
 const stage=staged(t);
 const read=path=>readFileSync(join(stage,path),'utf8');
 const canonicalHash='07e91145a9160f93848c626ed6b086c04a3e9487f3df057e78201ff22b149bb4';
 const readBridge=read('relay/worker/market-saved-d1-bridge.staged.mjs');
 assert.match(readBridge,/^const Buffer=Object\.freeze/);
 assert.equal(createHash('sha256').update(readBridge.slice(readBridge.indexOf('\n')+1)).digest('hex'),canonicalHash);
 for(const name of ['market-native-dev.mjs','relay/worker/market-native-dev-entry.mjs','relay/worker/market-saved-review-worker.mjs',
  'relay/worker/market-index-ordinary-plan.staged.mjs','relay/worker/market-saved-d1-bridge.staged.mjs','offline/market-runtime-link/index-cron-host.mjs']){
  assert.equal(read(name).match(/(?:from\s+|import\s*)['"](?:node:|[^'"]*\.cjs['"])|\brequire\s*\(/)?.[0],undefined,name);
 }
 assert.match(read('krx-approved/active-worker-1fd5de3a.mjs'),/from "node:crypto"/);
});
