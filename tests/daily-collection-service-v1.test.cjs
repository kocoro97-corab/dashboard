'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {mkdtempSync,rmSync}=require('node:fs'),{tmpdir}=require('node:os'),{join}=require('node:path');
const {openPrivateMarketStore}=require('../server/private-market-sqlite-v1.cjs');
const {createDailyCollectionService}=require('../server/daily-retention/daily-collection-service-v1.cjs');
const {createCollectionHost}=require('../server/market-collection-host-v1.cjs');
const at=Date.parse('2026-12-08T00:00:00Z'), day='2026-12-07';
const target={id:'public-test-etf',market:'US',venue:'TEST',listing:'US:TEST',currency:'USD',session:'REGULAR',basis:'ETF:raw',providers:['yahoo'],purposes:['swing']};
const yes=async()=>true;
function rig(t){
 const path=mkdtempSync(join(tmpdir(),'daily-service-')),storage=openPrivateMarketStore(path);
 t.after(async()=>{await storage.close();rmSync(path,{recursive:true,force:true});});
 let reads=0;
 const router={restoreEvaluation:yes,refreshEvaluation:yes,rankDaily:()=>['yahoo'],
  async readDailyFrom(request,p,{dispatchGuard,signal}){
   if(!await dispatchGuard({signal}))return {status:'held'};
   reads++;return {status:'observation',provider:p,request,value:{rows:[{day,open:10,high:12,low:9,close:11,volume:100}]}};
  }};
 const daily={enabled:true,targets:[target],authorizeSeries:yes,authorizeCadence:yes,
  authorize:async(op,_,viewer)=>op==='view'?viewer==='owner':true,
  budgetForTick:()=>1,admitNext:yes,loadSchedule:async x=>({...x,verified:true,validUntil:at+1000000,storedReadyAt:at,days:[day]}),
  loadGrant:async x=>({...x,approved:true,automation:true,read:true,storage:true,evidenceRef:'test-evidence',validUntil:at+1000000})};
 const event={cron:'*/5 * * * *',scheduledTime:at}, limits=Object.fromEntries(['closeKR','closeUS','quoteKR','quoteUS','evaluation','resources','dailyRetention'].map(k=>[k,1000]));
 const hostOptions={allowStart:true,now:()=>at,limits,router,monitor:{refresh:async()=>[true]},runtime:{pipeline:()=>({}),quoteTick:()=>({})},
  loadQuoteInput:async()=>null,loadCloseInput:async()=>null,verifyQuote:yes,windowFor:()=>({start:at,end:at+86400000,limitMs:10000,closeReserveMs:2000})};
 return {storage,daily,router,event,hostOptions,reads:()=>reads};
}
test('no configuration leaves scheduled lane absent; explicit activation needs evidence ports',async t=>{
 const f=rig(t);
 assert.equal(createCollectionHost(f.storage,f.hostOptions).view().lanes.dailyRetention,undefined);
 assert.throws(()=>createCollectionHost(f.storage,{...f.hostOptions,dailyCollection:f.daily}),/HOST_DAILY_CONFIG/);
 assert.equal((await createDailyCollectionService(null).tick(f.event)).status,'disabled');
});
test('missing actual schedule event does not synthesize Cron or touch source',async t=>{
 const f=rig(t), host=createCollectionHost(f.storage,{...f.hostOptions,dailyCollection:{...f.daily,loadScheduledEvent:async()=>null}});
 await host.runOnce();assert.equal(host.view().lanes.dailyRetention.last.status,'failed');assert.equal(f.reads(),0);
});
test('existing collection entry writes through private transactional store then authenticated saved read reuses same source',async t=>{
 const f=rig(t),host=createCollectionHost(f.storage,{...f.hostOptions,dailyCollection:{...f.daily,loadScheduledEvent:async()=>f.event}});
 const service=createDailyCollectionService(f.storage,{...f.daily,publicRouter:f.router,now:()=>at});
 assert.equal((await service.readSaved('owner',target.id)).status,'not-ready');
 await host.runOnce();
 assert.equal(host.view().lanes.dailyRetention.last.status,'complete');assert.equal(f.reads(),1);
 assert.equal((await service.readSaved('other',target.id)).status,'denied');
 const saved=await service.readSaved('owner',target.id);
 assert.equal(saved.status,'stored');assert.equal(saved.rows[0].close,11);assert.equal(f.reads(),1);
 assert.equal(service.expire,undefined);
});
