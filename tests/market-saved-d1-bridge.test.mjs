import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createHandler} from '../relay/worker/market-saved-review-worker.mjs';
import host from '../relay/worker/market-saved-d1-bridge.cjs';
const {ROUTE,ORIGIN,createMarketSavedD1Bridge}=host;
const hash=s=>createHash('sha256').update(s).digest('hex');
const authToken='a'.repeat(64), now=Date.now(), tick=()=>now;
const listing=({market='KR',kind='index',venue='KRX',listing='KRX:KOSPI',currency='KRW',basis='INDEX:price'}={})=>({
 market,kind,venue,listing,currency,basis,session:'regular',sessionId:'fixture',verified:true,start:now-10000,end:now+120000,validUntil:now+100000,scheduleObservedAt:now-11000,previousCloseAt:now-20000});
const fx=listing({market:'US',kind:'fx',venue:'FX',listing:'USDJPY',currency:'JPY',basis:'FX:spot:USD:JPY'});
const us=listing({market:'US',venue:'NYSE',listing:'SP500',currency:'USD'});
const kr=listing();
const row=t=>({...t,provider:'source-fixture',price:123,previousClose:120,previousCloseVerified:true,observedAt:now-1000,receivedAt:now-900});
const grant=t=>({listing:t.listing,market:t.market,provider:'source-fixture',validUntil:now+17000,rightsRef:'fixture',displayAllowed:true});
const req=(dataset='indices',market='KR',headers={},token=authToken)=>new Request(ROUTE,{method:'POST',headers:{Origin:ORIGIN,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.5',...headers},body:JSON.stringify({action:'marketSavedV1',dataset,market,token})});
function rig(t,{session=n=>n<3,corrupt=false,granted=true,saved}={}){
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec('CREATE TABLE public_market_index_observations_v1(snapshot_key TEXT PRIMARY KEY,payload TEXT,sha256 TEXT)');
 const key='routed-macro-v1:'+hash(JSON.stringify(['kind','market','venue','listing','currency','session','basis'].map(k=>t[k])));
 const raw=JSON.stringify(saved??row(t));
 sqlite.prepare('INSERT INTO public_market_index_observations_v1 VALUES(?,?,?)').run(key,raw,corrupt?'0'.repeat(64):hash(raw));
 const queries=[],sessionReads=[],leases=new Set(),expected={freshTestEnvironment:true,testEnvironment:'nh-staging',scriptHash:'a'.repeat(64),sheetHash:'b'.repeat(64),sourceDigest:'c'.repeat(64),gatewayVersion:2,storeEngine:'account-store-v2'};
 const db={prepare(sql){assert.match(sql,/^SELECT /);return {bind(k){return {async first(){queries.push(k);return sqlite.prepare(sql.replace('?1','?')).get(k)??null}}}}}};
 const env={MYINVEST_ENABLED:'true',MYINVEST_GAS_URL:'https://script.google.com/macros/s/SYNTHETIC_ISOLATED/exec',MYINVEST_PUBLIC_HOST:new URL(ROUTE).hostname,MYINVEST_EXPECTED_METADATA:JSON.stringify(expected),MYINVEST_PUBLIC_MARKET:'true',MYINVEST_ACCOUNT_READS:'false',MYINVEST_EXTERNAL_STORE:'false',MYINVEST_SAVED_INDEX_READ:'true',MARKET_D1:db,MYINVEST_SAVED_INDEX_SCOPE:JSON.stringify({targets:[t],validUntil:now+100000,displayGrants:granted?[grant(t)]:[]}),GATE:{idFromName:n=>n,get:()=>({async fetch(url,init){const {lease}=JSON.parse(init.body);if(url.endsWith('/acquire')){leases.add('only');return Response.json({lease:'only'})}leases.delete(lease);return Response.json({});}})}};
 const handler=createHandler({gatewayFactory:()=>({verify:async()=>({...expected,success:true}),post:async p=>{sessionReads.push(p.action);return {success:session(sessionReads.length),mustChangePassword:false}}})});
 return {env,queries,sessionReads,leases,handler};
}
test('existing Worker entry uses the D1 table and registered rights for both KR and US indices',async()=>{
 for(const target of [kr,us]){
  const f=rig(target);const res=await f.handler(req('indices',target.market),f.env);assert.equal(res.status,200);
  const view=await res.json();assert.equal(view.status,'saved-reference');assert.equal(view.data.items[0].data.price,123);assert.ok(view.reuseUntil<=now+17000);
  assert.equal(f.queries.length,1);assert.deepEqual(f.sessionReads,['sessionInfo','sessionInfo']);assert.equal(f.leases.size,0);
 }
});
test('default-off, absent rights, invalid session and revocation cannot disclose saved data',async()=>{
 for(const [cfg,opts,status,reads] of [[{MYINVEST_SAVED_INDEX_READ:'false'},{},404,0],[{},{granted:false},403,0],[{},{session:()=>false},401,0],[{},{session:n=>n===1},403,1],[{},{corrupt:true},503,1]]){
  const f=rig(kr,opts);const res=await f.handler(req(),{...f.env,...cfg});assert.equal(res.status,status);assert.equal(f.queries.length,reads);assert.equal(f.leases.size,0);
 }
});
test('an approved macro reader can reuse the same gateway; missing reader fails closed',async()=>{
 const f=rig(kr);const make=(readApprovedMacro)=>createMarketSavedD1Bridge({env:f.env,now:tick,authenticate:async()=> 'fixture',resolveScope:async()=>({input:{targets:[fx]},validUntil:now+18000}),authorizeRecord:async()=>true,authorizeView:async()=>true,readApprovedMacro});
 assert.equal((await make()(req('fxFutures','US'))).status,403);
 const payload=JSON.stringify(row(fx));let count=0;
 const res=await make(async(db,k)=>{assert.equal(db,f.env.MARKET_D1);assert.match(k,/^routed-macro-v1:/);count++;return {payload,sha256:hash(payload)}})(req('fxFutures','US'));
 assert.equal((await res.json()).data.items[0].target.basis,'FX:spot:USD:JPY');assert.equal(count,1);assert.equal(f.queries.length,0);
});
test('previous verified session reads the same collector key and returns display-only data',async()=>{
 const p={verified:true,sessionId:'prior-session',tradingDay:'2026-12-07',start:now-180000,end:now-120000};
 const current={...kr,sessionId:'next-session',tradingDay:'2026-12-08',start:now+60000,priorSession:p};
 const saved={...row({...kr,sessionId:p.sessionId}),tradingDay:p.tradingDay,observedAt:p.end-100,receivedAt:p.end+500,storedAt:p.end+1000};
 for(const [target,record,accepted] of [[current,saved,true],[current,{...saved,tradingDay:'2026-12-06'},false],[current,{...saved,currency:'USD'},false],[{...current,priorSession:{...p,verified:false}},saved,false]]){
  const f=rig(target,{saved:record});
  const res=await f.handler(req(),f.env),b=await res.json();
  assert.equal(f.queries.length,1);
  const d=b.data?.items[0]?.data;
  if(!accepted){assert.equal(d??null,null);continue;}
  assert.equal(b.data.items[0].target.session,'REGULAR');
  assert.equal(b.data.items[0].target.sessionId,p.sessionId);
  assert.equal(d.historicalReference,true);assert.equal(d.fresh,false);
  assert.equal(d.tradingDay,p.tradingDay);assert.equal(d.observedAt,saved.observedAt);assert.equal(d.receivedAt,saved.receivedAt);
  assert.equal(d.storedAt,saved.storedAt);assert.equal(d.nativeUntil,undefined);assert.equal(d.previousClose,undefined);
  assert.ok(b.referenceReuseUntil<=now+17000);assert.equal(b.reuseUntil,undefined);
 }
});

test('same-session saved index remains eligible after a cold restore of the Worker adapter',async()=>{
 const before={sessionId:'previous-fixture',tradingDay:'2026-12-07',start:now-288000000,end:now-246000000};
 const day={sessionId:'current-fixture',tradingDay:'2026-12-08',start:now-10000,end:now+120000};
 const target={...kr,windowSchedule:{verified:true,version:'fixture-1',observedAt:now-11000,validUntil:now+100000,windows:[before,day]}};
 const saved={...row({...kr,...day}),previousCloseAt:before.end};
 const f=rig(target,{saved});
 for(let pass=0;pass<2;pass++){
  const handler=createHandler({fetcher:async()=>{assert.fail('unexpected network provider read')},
   gatewayFactory:()=>({verify:async()=>true,post:async p=>{
    assert.equal(p.action,'sessionInfo');f.sessionReads.push(p.action);return {success:true,mustChangePassword:false};
   }})});
  const res=await handler(req(),f.env);assert.equal(res.status,200);
  const view=await res.json(),item=view.data.items[0];
  assert.equal(item.target.previousCloseAt,before.end);
  assert.equal(item.data.fresh,true);assert.equal(item.data.previousCloseVerified,true);
  assert.ok(item.data.nativeUntil>now&&view.reuseUntil>now);
 }
 assert.equal(f.queries.length,2);assert.equal(f.sessionReads.length,4);assert.equal(f.leases.size,0);
 const bad=rig(target,{saved:{...saved,previousCloseAt:before.end-1000}});
 const view=await (await bad.handler(req(),bad.env)).json();
 assert.equal(view.data.items[0].data.nativeUntil,undefined);
 assert.equal(view.reuseUntil,undefined);
});
test('writer and reader use the exact approved key; REGULAR projection never aliases an alternate key',async()=>{
 const {snapshotKey}=await import('../server/routed-macro-collection-v1.cjs').then(m=>m.default);
 const exact=[
  'routed-macro-v1:e461e4f526f5c1c3e1830217b3038a62ca71e3a373e78b85e01e78d1e2eda04e',
  'routed-macro-v1:c1daf75eb1935046aa1e5c560815d01995eb23e1a1244fdbc4779e8e33565f4c'];
 for(const [i,name] of ['KOSPI','KOSDAQ'].entries()){
  const lower={...kr,listing:'KRX:'+name};
  assert.equal(snapshotKey(lower),exact[i]);
  for(const target of [lower,{...lower,session:'REGULAR'}]){
   const f=rig(target);
   const res=await f.handler(req(),f.env);
   assert.equal(res.status,200);
   const view=await res.json();
   assert.equal(view.data.items[0].target.session,'REGULAR');
   assert.equal(view.data.items[0].data.price,123);
   assert.deepEqual(f.queries,[snapshotKey(target)]);
  }
  assert.notEqual(snapshotKey({...lower,session:'REGULAR'}),exact[i]);
 }
 const wrong=rig(kr,{saved:row({...kr,session:'REGULAR'})});
 const result=await wrong.handler(req(),wrong.env);
 assert.equal(result.status,503);
 assert.deepEqual(wrong.queries,[exact[0]]);
});
