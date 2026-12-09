'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createIndexOrdinaryPlan}=require('../relay/worker/market-index-ordinary-plan.cjs');
const at=Date.parse('2026-12-09T10:00:00+09:00');
const target={kind:'index',market:'KR',listing:'KRX:KOSPI',venue:'KRX',currency:'KRW',basis:'INDEX:price',session:'regular',
 sessionId:'fixture',tradingDay:'2026-12-09',verified:true,start:at-60000,end:at+60000,scheduleObservedAt:at-60001,validUntil:at+60000};
const selectApprovedInput=async()=>({market:'KR',group:'index',targets:[target],authorized:true,operating:true,needsUpdate:true,reconcileOnly:true});
test('rejects a different DB capability, disabled mode and unverified or expired account usage',async()=>{
 const db={prepare:()=>assert.fail('unbudgeted')};
 const opts={now:()=>at,selectApprovedInput,makePorts:()=>assert.fail('unbudgeted')};
 assert.deepEqual(await createIndexOrdinaryPlan(opts)({now:at,db}),[]);
 const [lane]=await createIndexOrdinaryPlan({...opts,mode:'bounded-existing-dev'})({now:at,db});
 assert.equal((await lane.run({db:{...db},usageBasis:'account-headroom',usage:{},validUntil:at+500})).status,'held');
 assert.equal((await lane.run({db,usage:{},usageBasis:'estimated',validUntil:at+500})).status,'held');
 assert.equal((await lane.run({db,usage:{},usageBasis:'account-headroom',validUntil:at})).status,'held');
});
test('reconcile uses the scheduler capability and explicit receipt, not provider calls or auth success inference',async()=>{
 let writes=0,loads=0,receipt;
 const db={prepare(sql){return{bind(){return {first:async()=>null,run:async()=>{assert.match(sql,/^INSERT/);writes++;return {success:true,meta:{changes:1}}}};}};}};
 const plan=createIndexOrdinaryPlan({mode:'bounded-existing-dev',now:()=>at,selectApprovedInput,
  makePorts:async({db:metered})=>{
   assert.equal(metered,db);
   return {runId:'cron-fixture',authorize:async identity=>({identity,storageAllowed:true,displayAllowed:true,validUntil:at+1000}),
    reserveExistingWrite:async()=>true,readCommitted:async()=>{loads++;return {...target,price:123,provider:'fixture',observedAt:at-1000,receivedAt:at-999,storedAt:at-998};},
    collectOnce:()=>assert.fail('re-fetch'),recordReceipt:async r=>{receipt=r;return true;}};
  }});
 const [lane]=await plan({now:at,db});
 const result=await lane.run({db,usage:{},usageBasis:'account-headroom',validUntil:at+500,signal:new AbortController().signal});
 assert.equal(result.status,'saved');assert.equal(result.receiptRecorded,true);
 assert.equal(receipt.physicalProviderCalls,0);assert.equal(receipt.items[0].confirmedWrites,1);
 assert.equal(receipt.authenticatedReadback,'NOT_RUN');assert.equal(loads,1);assert.equal(writes,1);
});

test('ordinary dispatch holds if account budget expires while admission is awaited',async()=>{
 let clock=at,recorded,checked=0,providerCalls=0;
 const c=new AbortController(),db={prepare:()=>assert.fail('not eligible for writing')};
 const plan=createIndexOrdinaryPlan({mode:'bounded-existing-dev',now:()=>clock,
  selectApprovedInput:async()=>({...await selectApprovedInput(),reconcileOnly:false}),
  makePorts:async({signal})=>{
   assert.equal(signal,c.signal);
   return {runId:'cron-budget-expiry',authorize:()=>assert.fail('no publication'),reserveExistingWrite:()=>assert.fail('no write'),
    readCommitted:()=>assert.fail('no commit'),recordReceipt:async r=>{recorded=r;return true;},
    verifyExistingProviderAuthority:()=>assert.fail("expired before rights check"),
    admitExistingProviderRequest:async(_scope,ctx)=>{assert.equal(ctx.signal,signal);checked++;clock+=500;return true;},
    collectOnce:async(input,{beforePhysical,signal:parent})=>{
     assert.equal(parent,signal);
     if(await beforePhysical('fixture',[{...input.targets[0],operation:'publicQuote'}],{signal:parent}))providerCalls++;
     return {collection:{results:[{kind:'index',listing:target.listing,status:'held'}]},providerMeterVerified:true,physicalProviderCalls:providerCalls};
    }};
  }});
 const [lane]=await plan({now:at,db});await lane.run({db,usage:{},usageBasis:'account-headroom',validUntil:at+500,signal:c.signal});
 assert.equal(checked,1);assert.equal(providerCalls,0);assert.equal(recorded.physicalProviderCalls,0);
});

test('actual router dispatch denies revoked grant or expired market schedule after admission; authorized case sends once',async()=>{
 const {createProviderRouter}=require('../server/provider-read-router-v1.cjs');
 const {createReadPool}=require('../server/adaptive-read-pool-v1.cjs');
 for(const which of ['revoked','schedule','cancelled','verified']){
  let clock=at, calls=0, rights=0;
  const ctrl=new AbortController(),db={prepare:()=>assert.fail('no confirmed source storage')};
  const plan=createIndexOrdinaryPlan({mode:'bounded-existing-dev',now:()=>clock,
   selectApprovedInput:async()=>({...await selectApprovedInput(),reconcileOnly:false}),
   makePorts:async()=>({
    runId:'fixture-'+which,authorize:()=>assert.fail('no confirmed source'),reserveExistingWrite:()=>assert.fail('no writes'),
    readCommitted:()=>assert.fail('no projection'),recordReceipt:async()=>true,
    admitExistingProviderRequest:async(_,{signal})=>{
     assert.equal(signal.aborted,false);
     if(which==='schedule')clock=target.end;
     if(which==='cancelled')ctrl.abort();
     return true;
    },
    verifyExistingProviderAuthority:async scope=>{
     rights++;
     assert.equal(scope.provider,'fixture');
     assert.equal(scope.target.venue,target.venue);
     return which!=='revoked';
    },
    collectOnce:async({targets},{signal,beforePhysical})=>{
     const kv=new Map();
     const storage={transaction:fn=>fn({get:async k=>kv.get(k),put:async(k,v)=>kv.set(k,v)})};
     const readPool=createReadPool(storage,{providers:{fixture:{initial:1,max:1,queueMs:200,sampleSize:2,targetMs:500,maxQueue:4}},now:()=>clock});
     const router=createProviderRouter(storage,{
      now:()=>clock,beforePhysical,readPool,
      providers:{fixture:{priority:1,operations:['publicQuote'],supports:()=>true,verify:()=>true,
       windowsFor:()=>[{scope:'fixture',start:at-60000,end:at+120000,limit:10,closeReserve:1,cost:1}],
       contract:{readAllowed:true,automationAllowed:true,storageAllowed:true,validUntil:at+120000},
       read:async()=>{calls++;throw Error('fixture: no observation');}}}
     });
     await router.read({...targets[0],operation:'publicQuote',maxAgeMs:5000},{signal});
     return {collection:{results:[{kind:'index',listing:target.listing,status:'held'}]},providerMeterVerified:true,physicalProviderCalls:calls};
    }
   })});
  const [lane]=await plan({now:at,db});
  await lane.run({db,usage:{},usageBasis:'account-headroom',validUntil:at+120000,signal:ctrl.signal});
  assert.equal(calls,which==='verified'?1:0,which);
  assert.equal(rights,['revoked','verified'].includes(which)?1:0,which);
 }
});

test('unsupported NH spot composite is skipped before admission; existing alternative still enters',async()=>{
 for(const [listing,nhAllowed] of [['KRX:KOSPI',false],['KRX:KOSDAQ',false],['KRX:OTHER',true]]){
  const stock={...target,listing},admitted=[],authorized=[];
  const db={prepare:()=>assert.fail('no storage')};
  const plan=createIndexOrdinaryPlan({mode:'bounded-existing-dev',now:()=>at,
   selectApprovedInput:async()=>({...await selectApprovedInput(),targets:[stock],reconcileOnly:false}),
   makePorts:async()=>({runId:'fixture-scope',authorize:()=>false,reserveExistingWrite:()=>false,readCommitted:()=>null,recordReceipt:()=>true,
    admitExistingProviderRequest:({provider})=>{admitted.push(provider);return true},
    verifyExistingProviderAuthority:({provider})=>{authorized.push(provider);return true},
    collectOnce:async(_,{signal,beforePhysical})=>{
     const q={...stock,operation:'publicQuote'};
     assert.equal(await beforePhysical('nh',[q],{signal}),nhAllowed);
     assert.equal(await beforePhysical('existing-approved',[q],{signal}),true);
     return {collection:{results:[{kind:'index',listing,status:'held'}]},physicalProviderCalls:0,providerMeterVerified:true};
    }
   })
  });
  const [lane]=await plan({now:at,db});await lane.run({db,usage:{},usageBasis:'account-headroom',validUntil:at+500,signal:new AbortController().signal});
  assert.deepEqual(admitted,nhAllowed?['nh','existing-approved']:['existing-approved']);
  assert.deepEqual(authorized,admitted);
 }
});
