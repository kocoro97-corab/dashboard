'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {tick,snapshotKey}=require('../server/routed-macro-collection-v1.cjs');
const {createIndexD1Project}=require('../relay/worker/market-index-d1-project.cjs');
const {handoffIndexSnapshot}=require('../server/market-index-snapshot-handoff-v1.cjs');
const {createMarketSavedD1Bridge,ROUTE,ORIGIN}=require('../relay/worker/market-saved-d1-bridge.cjs');
const at=Date.parse('2026-12-09T10:00:00+09:00'), grant={storageAllowed:true,displayAllowed:true,validUntil:at+10000};
function setup(t){
 let n=at,reads=0,writes=0,calls=0;
 const m=new Map(),db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 db.exec('CREATE TABLE public_market_index_observations_v1(snapshot_key TEXT PRIMARY KEY,payload TEXT,sha256 TEXT)');
 const select=db.prepare('SELECT payload, sha256 FROM public_market_index_observations_v1 WHERE snapshot_key=?1');
 const upsert=db.prepare('INSERT OR REPLACE INTO public_market_index_observations_v1 VALUES (?1,?2,?3)');
 const put=(k,r)=>{writes++;upsert.run({1:k,2:r.payload,3:r.sha256});};
 const storage={transaction:fn=>fn({get:k=>m.get(k),put:(k,v)=>m.set(k,v)})};
 const project={transaction:async fn=>{db.exec('BEGIN IMMEDIATE');try{const res=await fn({get:k=>select.get({1:k}),put});db.exec('COMMIT');return res;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const target={kind:'index',market:'KR',listing:'KRX:KOSPI',venue:'KRX',currency:'KRW',basis:'INDEX:price',session:'regular',
  sessionId:'fixture-day',verified:true,tradingDay:'2026-12-09',start:at-60000,end:at+10000000,validUntil:at+10000000,scheduleObservedAt:at-65000};
 const now=()=>n,key=snapshotKey(target), run=opts=>handoffIndexSnapshot(target,{storage,project,now,authorize:async scope=>({...grant,identity:scope,validUntil:n+10000}),...opts});
 const collect=()=>tick({market:'KR',group:'index',targets:[target]},{storage,now,router:{readMany:async rs=>{calls+=rs.length;return rs.map(request=>({request,status:'observation',provider:'fixture',value:{price:123,observedAt:n-5}}));}}});
 const reader=createMarketSavedD1Bridge({env:{MYINVEST_SAVED_INDEX_READ:'true',MARKET_D1:{prepare(sql){
  assert.match(sql,/^SELECT /);return{bind:k=>({first:()=>{reads++;return select.get({1:k});}})};}}},now,
  authenticate:async()=> 'owner',resolveScope:async()=>({input:{targets:[target]},validUntil:n+20000}),authorizeView:async()=>true,authorizeRecord:async()=>true});
 const req=()=>new Request(ROUTE,{method:'POST',headers:{Origin:ORIGIN,'Content-Type':'application/json'},body:JSON.stringify({market:'KR',dataset:'indices',action:'marketSavedV1',token:'a'.repeat(64)})});
 const adapter=({loseResponse=false,...options}={})=>createIndexD1Project({now,db:{prepare(sql){return {bind(...args){
 const params=Object.fromEntries(args.map((x,i)=>[i+1,x]));
 return {first:async()=>db.prepare(sql).get(params)??null,
 run:async()=>{const r=db.prepare(sql).run(params);writes+=r.changes;if(loseResponse)throw Error('SIMULATED_LOST_RESPONSE');return {success:true,meta:r};}};
 }};}},authorizeCommit:async()=>true,consumeWriteBudget:async()=>true,...options});
 return {target,key,collect,run,reader,req,put,m,adapter,advance:ms=>{n+=ms;},usage:()=>({reads,calls,writes})};
}
test('one existing collector receipt reaches exact D1 shape and authenticated gateway without a second provider call',async t=>{
 const f=setup(t);assert.equal((await f.collect()).results[0].status,'published');
 const staged=await f.run();assert.equal(staged.status,'published');assert.equal(staged.key,f.key);
 const out=await (await f.reader(f.req())).json();assert.equal(out.data.items[0].data.price,123);
 assert.equal(out.data.items[0].data.storedAt,at);assert.equal((await f.run()).status,'unchanged');
 assert.deepEqual(f.usage(),{reads:1,calls:1,writes:1});
});
test('missing commit, expired or revoked rights and cancellation never publish',async t=>{
 const f=setup(t);assert.equal((await f.run()).status,'source-not-verified');await f.collect();
 assert.equal((await f.run({authorize:async()=>({...grant,storageAllowed:false})})).status,'rights-hold');
 let checks=0;
 assert.equal((await f.run({authorize:async scope=>++checks===1?{...grant,identity:scope}:null})).status,'rights-hold');
 const c=new AbortController();c.abort();assert.equal((await f.run({signal:c.signal})).status,'cancelled');
 assert.equal(f.usage().writes,0);
});
test('bad existing hash, older observations and unversioned corrections never overwrite',async t=>{
 const f=setup(t);await f.collect();const committed=f.m.get(f.key);
 f.put(f.key,{payload:'{}',sha256:'invalid'});assert.equal((await f.run()).status,'integrity-hold');
 const put=(r)=>{const payload=JSON.stringify(r);f.put(f.key,{payload,sha256:createHash('sha256').update(payload).digest('hex')});};
 put({...committed,observedAt:at});assert.equal((await f.run()).status,'older-observation');
 put({...committed,price:1});assert.equal((await f.run()).status,'revision-hold');
 assert.equal(f.usage().writes,3);
});

test('D1-shaped port inserts once and reads back the same committed observation',async t=>{
 const f=setup(t);await f.collect();let admitted=0;
 const adapter=()=>f.adapter({consumeWriteBudget:async()=>{admitted++;return true;}});
 assert.equal((await f.run({project:adapter()})).status,'published');
 assert.equal((await (await f.reader(f.req())).json()).data.items[0].data.price,123);
 assert.equal((await f.run({project:adapter()})).status,'unchanged');
 assert.equal(admitted,1);assert.deepEqual(f.usage(),{reads:1,calls:1,writes:1});
});
test('budget refusal or permission withdrawn before commit does not write',async t=>{
 const f=setup(t);await f.collect();let auth=0;
 assert.equal((await f.run({project:f.adapter({consumeWriteBudget:async()=>false})})).status,'write-hold');
 assert.equal((await f.run({project:f.adapter({authorizeCommit:async()=>++auth===1})})).status,'write-hold');
 assert.equal(f.usage().writes,0);
});
test('an insert race returns conflict and does not overwrite the concurrent row',async t=>{
 const f=setup(t);await f.collect();let concurrent;
 const r=await f.run({project:f.adapter({consumeWriteBudget:async()=>{
  concurrent=await f.run({project:f.adapter()});return true;
 }})});
 assert.equal(concurrent.status,'published');assert.equal(r.status,'stored-readback');assert.equal(r.confirmedWrites,0);assert.equal(f.usage().writes,1);
});
test('compare-and-swap update does not replace a concurrent newer observation',async t=>{
 const f=setup(t);await f.collect();await f.run({project:f.adapter()});
 f.advance(1800000);await f.collect();let race;
 const r=await f.run({project:f.adapter({consumeWriteBudget:async()=>{
  f.advance(1800000);await f.collect();race=await f.run({project:f.adapter()});return true;
 }})});
 assert.equal(race.status,'published');assert.equal(r.status,'write-conflict');assert.equal(f.usage().writes,2);
});

test('future calendar and wrong full writer identity fail before the projection write',async t=>{
 const f=setup(t);await f.collect();
 f.target.scheduleObservedAt=at+1;
 let checked=0;
 assert.equal((await f.run({authorize:async()=>{checked++;}})).status,'scope-hold');assert.equal(checked,0);
 f.target.scheduleObservedAt=at-1;
 for(const [key,value] of [['kind','future'],['venue','OTHER'],['currency','USD'],['sessionId','other'],['listing','KRX:OTHER'],['purpose','other']]){
  const r=await f.run({authorize:async scope=>({...grant,identity:{...scope,[key]:value}})});
  assert.equal(r.status,'rights-hold',key);
 }
 assert.equal(f.usage().writes,0);
});

test('storage-only repair reuses approved committed value, no provider call, and reports confirmed read and write separately',async t=>{
 const {createIndexProjection}=require('../server/market-index-projection-run-v1.cjs');
 const f=setup(t),sourceResult=await f.collect(),input={group:'index',market:'KR',targets:[f.target]};
 const authorize=async scope=>({...grant,identity:scope});
 let allow=false;
 const projections=createIndexProjection({storage:{transaction:fn=>fn({get:k=>f.m.get(k)})},now:()=>at,authorize,
  createProject:()=>f.adapter({consumeWriteBudget:async()=>allow})});
 let receipt=await projections.afterCollection(input,{runId:'fixture-1',sourceResult});
 assert.equal(receipt.items[0].storeState,'write-hold');assert.equal(receipt.authenticatedReadback,'NOT_RUN');
 assert.equal(receipt.physicalProviderCalls,null);assert.equal(f.usage().calls,1);
 allow=true;receipt=await projections.reconcile(input,{runId:'fixture-2'});
 assert.equal(receipt.physicalProviderCalls,0);assert.equal(receipt.items[0].confirmedWrites,1);
 assert.equal(receipt.items[0].writeAttempts,1);assert.equal(receipt.items[0].storeState,'published');
 assert.equal(f.usage().calls,1);
 assert.equal((await (await f.reader(f.req())).json()).data.items[0].data.price,123);
 assert.equal((await projections.reconcile(input,{runId:'fixture-3'})).items[0].confirmedWrites,0);
 assert.equal(f.usage().writes,1);
 await assert.rejects(projections.afterCollection(input,{runId:'wrong',sourceResult:{results:[{listing:'wrong',kind:'index',status:'published'}]}}),/RECEIPT/);
});

test('development projection is disabled by default and enforces the exact identity at the D1 commit boundary',()=>{
 const {createDevIndexProjection}=require('../relay/worker/market-index-dev-projection.cjs');
 assert.equal(createDevIndexProjection({env:{}}),null);
 assert.throws(()=>createDevIndexProjection({env:{MYINVEST_SAVED_INDEX_WRITE:'true'}}),/INDEX_DEV_HOST/);
});

test('schedule expiry while reserving write budget prevents final D1 write even if authority remains valid',async t=>{
 const f=setup(t);await f.collect();f.target.validUntil=at+50;
 const r=await f.run({project:f.adapter({consumeWriteBudget:async()=>{f.advance(50);return true;}})});
 assert.equal(r.status,'write-hold');assert.equal(f.usage().writes,0);
});
test('lost write reply is verified once from D1 and never claimed as acknowledged write or retried',async t=>{
 const f=setup(t);await f.collect();
 const r=await f.run({project:f.adapter({loseResponse:true})});
 assert.equal(r.status,'stored-readback');assert.equal(r.readback,'MATCHED');
 assert.equal(r.confirmedWrites,null);assert.equal(r.writeAttempts,1);assert.equal(f.usage().writes,1);assert.equal(f.usage().calls,1);
 assert.equal((await (await f.reader(f.req())).json()).data.items[0].data.price,123);
});
test('same digest but changed prior payload cannot win the conditional UPDATE',async t=>{
 const f=setup(t);await f.collect();const first=await f.run({project:f.adapter()});
 f.advance(1800000);await f.collect();
 const r=await f.run({project:f.adapter({consumeWriteBudget:async()=>{
  f.put(f.key,{payload:'{}',sha256:first.sha256});return true;
 }})});
 assert.equal(r.status,'write-conflict');assert.equal(r.readback,'NOT_MATCHED');
});
