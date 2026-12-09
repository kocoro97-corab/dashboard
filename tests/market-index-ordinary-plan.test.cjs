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
 assert.equal(result.status,'partial');assert.equal(result.receiptRecorded,true);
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
