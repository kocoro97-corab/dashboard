'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite'),{readFileSync}=require('node:fs'),{resolve}=require('node:path');
const {createUnifiedDailyHost,dailyAffordableWindows}=require('./unified-daily-host.cjs');
const {createDailyCadenceStore}=require('./daily-cadence-store.cjs');
const {createDailySeriesStore}=require('./daily-series-store.cjs');
const root=process.env.DAILY_ROUTER_REPO||resolve(__dirname,'../..');
const shared=process.env.DAILY_SHARED_STATE||resolve(__dirname,'shared-state.mjs');
const {createProviderRouter}=require(resolve(root,'server/provider-read-router-v1.cjs'));
const {createReadPool}=require(resolve(root,'server/adaptive-read-pool-v1.cjs'));
const days=['2026-12-03','2026-12-04','2026-12-07'], at=Date.parse('2026-12-08T00:00:00Z');
const bar=(day,value=100)=>({day,open:value,high:value+3,low:value-2,close:value+1,volume:100});
const event={cron:'*/5 * * * *',scheduledTime:at};
const ETF={id:'us-sector-technology',market:'US',venue:'NYSE-ARCA',listing:'US:XLK',currency:'USD',session:'REGULAR',basis:'ETF:raw',providers:['yahoo','daum'],purposes:['sector-etf','swing']};
const STOCK={id:'kr-watch-000660',market:'KR',venue:'KRX',listing:'KR:000660',currency:'KRW',session:'REGULAR',basis:'EQUITY:raw',providers:['nh'],preferred:'nh',purposes:['watch','holding','theme','day']};
const INDEX={id:'us-index',market:'US',venue:'US-INDEX',listing:'US:SP500',currency:'USD',session:'REGULAR',basis:'INDEX:SP500',providers:['fred'],purposes:['index']};
const dims=t=>Object.fromEntries(['market','venue','listing','currency','session','basis'].map(k=>[k,t[k]]));
const ss=(t,p)=>({...dims(t),provider:p});
async function rig(t,o={}){
 let nowAt=at;
 const now=()=>nowAt,advance=ms=>{nowAt+=ms;};
 const {createSharedState}=await import(shared);
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 sql.exec(readFileSync(resolve(shared,'../shared-state.sql'),'utf8'));
 const map=new Map();
 const withExpiry={async transaction(fn){const staged=new Map(map),tx={get:k=>structuredClone(staged.get(k)),getMany:ks=>ks.map(k=>structuredClone(staged.get(k))),put:(k,v)=>staged.set(k,structuredClone(v)),delete:k=>staged.delete(k)};const v=await fn(tx);map.clear();for(const [k,row] of staged)map.set(k,row);return v;}};
 const storage=o.withExpiryPort?withExpiry:createSharedState({prepare:q=>({bind:(...a)=>({first:async()=>sql.prepare(q).get(...a)??null})})});
 const calls=[],reserves=[];
 const config={initial:1,max:1,queueMs:200,sampleSize:2,targetMs:500,maxQueue:4};
 const provider=(name)=>({priority:name==='yahoo'?0:1,operations:['publicDaily'],
  contract:{readAllowed:true,automationAllowed:true,storageAllowed:true,validUntil:at+86400000},
  supports:r=>(r.listing.startsWith('US:XLK')&&r.currency==='USD'&&r.venue===ETF.venue&&r.basis===ETF.basis)||(o.mixed===true&&r.listing===STOCK.listing&&r.currency==='KRW'&&r.venue===STOCK.venue&&r.basis===STOCK.basis),
  windowsFor:()=>[{scope:`test-${name}`,start:at-1000,end:at+86400000,limit:25,closeReserve:0,cost:1},{scope:'platform:daily-local',start:at-1000,end:at+86400000,limit:40,closeReserve:2,cost:1}],
  async read(r){calls.push([name,r.listing,r.days]);if(o.fail===name||o.failListing===r.listing)throw Error('mock outage');
   return {...r,rows:r.days.map(d=>bar(d,name==='yahoo'?100:200))};},
  verify:async()=>true});
 let blocked=false;
 const publicRouter=createProviderRouter(storage,{beforePhysical:async()=>{if(o.revokeInProviderQueue)blocked=true;return true;},providers:{yahoo:provider('yahoo'),daum:provider('daum')},
  readPool:createReadPool(storage,{providers:{yahoo:config,daum:config},now}),now,timeoutMs:2000});
 const retention={approved:true,enforcementVerified:true,basis:'storedAt',recoverFrom:'2026-12-01',eraseApproved:true,maxAgeMs:86400000,validUntil:at+86400000,version:'test-v1'};
 const store=createDailySeriesStore(storage,{authorize:()=>true,now,loadNhRetention:()=>o.noRetention?null:o.retentionOverride??retention});
 let admitted=false;
 const cadenceStore=createDailyCadenceStore(storage,{authorize:()=>true,now,verifyStored:(tx,key,proof,_,state)=>store.verifyStored(tx,key,proof,state.lastAttemptAt)});
 const make=()=>createUnifiedDailyHost({enabled:o.enabled??true,targets:o.targets??[ETF,STOCK,INDEX],store,cadenceStore,publicRouter,maxDispatches:o.maxDispatches??2,now,
  budgetForTick:({ceiling})=>o.windows??ceiling,
  authorize:(op,x,viewer)=>op==='view'?viewer==='owner':op==='collect'?!(blocked||o.revokeCollectAfterAdmission&&admitted):true,
  admitNext:b=>{reserves.push(b);admitted=true;return o.capacity!==false;},
  loadSchedule:x=>({...dims(x),verified:true,storedReadyAt:at-1000,validUntil:at+86400000,lastTriedAt:o.lastTriedAt??0,days,correction:o.correction}),
  loadGrant:async s=>({...s,evidenceRef:'fixture-retention',approved:s.provider!=='fred'&&s.provider!==o.deny&&!(o.revokeAfterAdmission&&admitted),read:true,automation:true,storage:true,validUntil:at+86400000,...(o.noRetention?{}:{retention:o.retentionOverride??retention})}),
  readNhRangeSupportsDispatchGuard:true,
  readNhRange:async (r,{dispatchGuard,signal})=>{if(o.revokeInProviderQueue)blocked=true;if(!await dispatchGuard({signal}))return {status:'held'};calls.push(['nh',r.listing,r.days]);return {status:'observation',provider:'nh',request:o.badNh?{...r,currency:'USD'}:r,value:{rows:r.days.map(d=>bar(d,300))}};}
 });
 return {host:make(),make,store,cadenceStore,storage,sql,calls,reserves,publicRouter,advance,map};
}
test('multi-target Cron collects only authorized missing ranges; consumer read is storage-only and reused',async t=>{
 const f=await rig(t);
 assert.equal((await f.host.readSaved('stranger',ETF.id)).status,'denied');
 assert.equal((await f.host.readSaved('owner',ETF.id)).status,'not-ready');
 assert.equal(f.calls.length,0);
 await f.store.commit(ss(ETF,'yahoo'),[bar(days[0]),bar(days[2])]);
 await f.store.commit(ss(STOCK,'nh'),[bar(days[0],300)]);
 const r=await f.host.tick(event);assert.equal(r.requestedWindows,2);
 assert.deepEqual(f.calls,[['nh',STOCK.listing,days.slice(1)],['yahoo',ETF.listing,[days[1]]]]);
 const a=await f.host.readSaved('owner',ETF.id);assert.equal(a.status,'stored');assert.deepEqual(a.rows.map(b=>b.day),days);
 assert.deepEqual(await f.host.readSaved('owner',ETF.id),a);
 await f.host.tick(event);assert.equal(f.calls.length,2);
});
test('source failure falls back to matching but independent provider series; no mixed values',async t=>{
 const f=await rig(t,{targets:[ETF],fail:'yahoo'});
 await f.store.commit(ss(ETF,'yahoo'),[bar(days[0],100)]);
 await f.store.commit(ss(ETF,'daum'),[bar(days[2],200)]);
 const r=await f.host.tick(event);assert.equal(r.results[0].provider,'daum');
 assert.deepEqual(f.calls,[['yahoo',ETF.listing,days.slice(1)],['daum',ETF.listing,days.slice(0,2)]]);
 const v=await f.host.readSaved('owner',ETF.id);assert.equal(v.series.provider,'daum');assert.deepEqual(v.rows.map(b=>b.open),[200,200,200]);
 assert.deepEqual((await f.store.read(ss(ETF,'yahoo'),days)).rows.map(x=>x.day),[days[0]]);
});
test('budget and rights gate stop dispatch before any provider call',async t=>{
 const f=await rig(t,{targets:[ETF],capacity:false});
 assert.equal((await f.host.tick(event)).results[0].status,'shared-budget-held');assert.equal(f.calls.length,0);
 const g=await rig(t,{targets:[INDEX]});assert.equal((await g.host.tick(event)).results[0].status,'no-authorized-provider');
 assert.equal(g.reserves.length,0);assert.equal(g.calls.length,0);
});
test('verified correction rereads only exact affected day; old bars preserved and marked review',async t=>{
 const f=await rig(t,{targets:[ETF],correction:{verified:true,provider:'yahoo',days:[days[1]]}});
 await f.store.commit(ss(ETF,'yahoo'),days.map(d=>bar(d,99)));
 const r=await f.host.tick(event);
 assert.equal(r.results[0].status,'correction-review-required');assert.equal(r.results[0].changedDays,1);
 assert.deepEqual(f.calls,[['yahoo',ETF.listing,[days[1]]]]);
 const data=await f.host.readSaved('owner',ETF.id);assert.equal(data.status,'correction-review-required');
 assert.deepEqual(data.rows.map(x=>x.open),[99,99,99]);
});
test('wrong currency NH and unapproved alternate never become stored',async t=>{
 const f=await rig(t,{targets:[STOCK],badNh:true});
 assert.equal((await f.host.tick(event)).results[0].status,'source-unavailable');
 assert.equal((await f.host.readSaved('owner',STOCK.id)).status,'not-ready');
 const g=await rig(t,{targets:[ETF],fail:'yahoo',deny:'daum'});
 assert.equal((await g.host.tick(event)).results[0].status,'source-unavailable');assert.deepEqual(g.calls.map(x=>x[0]),['yahoo']);
});
test('scheduled cadence and explicit invocation budget are preserved',async t=>{
 const f=await rig(t,{maxDispatches:1,windows:0});
 assert.equal((await f.host.tick({...event,cron:'* * * * *'})).status,'held');
 assert.equal((await f.host.tick(event)).requestedWindows,0);
 const g=await rig(t,{maxDispatches:1});
 assert.equal((await g.host.tick(event)).requestedWindows,1);
 assert.deepEqual(g.calls.map(x=>x[0]),['nh']);
 assert.equal(dailyAffordableWindows({now:at,ceiling:1,usage:{verified:true,basis:'account-headroom',validUntil:at+1,resources:[{name:'d1-rows',remaining:100,requiredRemaining:10,perJobUpper:10}]}}),1);
 assert.equal(dailyAffordableWindows({now:at,ceiling:3,usage:{verified:true,basis:'account-headroom',validUntil:at+1,resources:[{name:'d1-rows',remaining:34,requiredRemaining:10,perJobUpper:10},{name:'cpu-ms',remaining:15,requiredRemaining:10,perJobUpper:6}]}}),0);
});
test('pinned common router never falls back for a specific series and validates requested scope',async t=>{
 const f=await rig(t,{targets:[ETF],fail:'yahoo'});
 const req={...dims(ETF),operation:'publicDaily',days};
 assert.deepEqual(f.publicRouter.rankDaily(req),['yahoo','daum']);
 assert.equal((await f.publicRouter.readDailyFrom(req,'yahoo')).status,'held');
 assert.deepEqual(f.calls.map(x=>x[0]),['yahoo']);
 assert.equal((await f.publicRouter.readDailyFrom({...req,basis:'ETF:split-adjusted'},'daum')).status,'held');
 assert.deepEqual(f.calls.map(x=>x[0]),['yahoo']);
});

const many=Array.from({length:6},(_,i)=>({...ETF,id:'etf-'+i,listing:'US:XLK'+i}));
test('regression: four completed front targets cannot starve fifth; verified state persists after restart',async t=>{
 const f=await rig(t,{targets:many.slice(0,5),maxDispatches:1});
 for(const target of many.slice(0,4))await f.store.commit(ss(target,'yahoo'),days.map(d=>bar(d)));
 const first=await f.host.tick(event);assert.deepEqual(first.results.map(x=>x.status),Array(4).fill('reused'));
 assert.equal(f.calls.length,0);
 f.advance(300000);
 const r=await f.make().tick({cron:event.cron,scheduledTime:at+300000});
 assert.equal(r.results[0].targetId,'etf-4');assert.equal(r.results[0].status,'stored');
 assert.deepEqual(f.calls.map(c=>c[1]),[many[4].listing]);
 const rows=f.sql.prepare("SELECT v FROM ic6_state WHERE k LIKE 'unified-daily-cadence-v1:%'").all().map(v=>JSON.parse(v.v));
 assert.equal(rows.length,5);
 for(const row of rows.filter(x=>x.targetId!=='etf-4'))assert.equal(row.lastStoredAt,0);
 assert.ok(rows.find(x=>x.targetId==='etf-4').lastStoredAt>=at+300000);
});
test('regression: first failing target backs off and later targets each get a slot',async t=>{
 const f=await rig(t,{targets:many.slice(0,3).map(x=>({...x,providers:['yahoo']})),maxDispatches:1,failListing:many[0].listing});
 for(let k=0;k<3;k++){
  if(k)f.advance(300000);
  await f.make().tick({cron:event.cron,scheduledTime:at+k*300000});
 }
 assert.deepEqual(f.calls.map(x=>x[1]),many.slice(0,3).map(x=>x.listing));
 const v=f.sql.prepare("SELECT v FROM ic6_state WHERE k LIKE 'unified-daily-cadence-v1:%'").all().map(r=>JSON.parse(r.v));
 assert.equal(v.find(r=>r.targetId==='etf-0').lastSuccessAt,0);
 assert.equal(v.filter(r=>r.lastStoredAt>0).length,2);
});

test('unknown NH retention blocks its physical call; permitted existing routes still collect',async t=>{
 const f=await rig(t,{noRetention:true});
 const r=await f.host.tick(event);
 assert.equal(r.results.find(x=>x.targetId===STOCK.id).status,'no-authorized-provider');
 assert.deepEqual(f.calls.map(x=>x[0]),['yahoo']);
});
test(' revocation while budget admission settles blocks provider dispatch',async t=>{
 const f=await rig(t,{targets:[STOCK],revokeAfterAdmission:true});
 const r=await f.host.tick(event);
 assert.equal(r.results[0].status,'authorization-held');
 assert.equal(f.reserves.length,1);assert.equal(f.calls.length,0);
});

test('whole collect permission withdrawn inside admission stops even an eligible NH provider',async t=>{
 const f=await rig(t,{targets:[STOCK],revokeCollectAfterAdmission:true});
 const r=await f.host.tick(event);
 assert.equal(r.results[0].status,'authorization-held');
 assert.equal(f.reserves.length,1);assert.equal(f.calls.length,0);
});
test('whole collect permission withdrawn at physical queue stops the public provider call',async t=>{
 const f=await rig(t,{targets:[ETF],revokeInProviderQueue:true});
 const r=await f.host.tick(event);
 assert.equal(r.results[0].status,'authorization-held');
 assert.equal(f.calls.length,0);
});
test('missing middle day reopens completed cadence at expiry and repairs only that day',async t=>{
 const f=await rig(t,{targets:[STOCK],maxDispatches:1});
 assert.equal((await f.host.tick(event)).results[0].status,'stored');
 const row=f.sql.prepare("SELECT k FROM ic6_state WHERE k LIKE 'unified-daily-series-v1:%' AND json_extract(v,'$.bar.day')=?").get(days[1]);
 assert.ok(row);f.sql.prepare('DELETE FROM ic6_state WHERE k=?').run(row.k);
 f.advance(300000);
 const early=await f.make().tick({...event,scheduledTime:at+300000});
 assert.equal(early.requestedWindows,0);assert.equal(f.calls.length,1);
 f.advance(1500000);
 const repaired=await f.make().tick({...event,scheduledTime:at+1800000});
 assert.equal(repaired.results[0].status,'stored');
 assert.deepEqual(f.calls.map(c=>c[2]),[days,[days[1]]]);
 assert.deepEqual((await f.host.readSaved('owner',STOCK.id)).rows.map(row=>row.day),days);
 f.advance(1800000);
 const intact=await f.make().tick({...event,scheduledTime:at+3600000});
 assert.equal(intact.results[0].status,'reused');assert.equal(f.calls.length,2);
});

test('expired saved rows or revoked rights are not classified as missing dates to reacquire',async t=>{
 for(const mode of ['retention','right']){
  const o={targets:[STOCK],maxDispatches:1},f=await rig(t,o);
  assert.equal((await f.host.tick(event)).results[0].status,'stored');
  f.advance(1800000);
  if(mode==='retention')o.retentionOverride={approved:true,enforcementVerified:true,basis:'storedAt',recoverFrom:'2026-12-01',eraseApproved:true,maxAgeMs:600000,validUntil:at+86400000,version:'test-v2'};
  else o.deny='nh';
  const r=await f.make().tick({...event,scheduledTime:at+1800000});
  assert.equal(r.results[0].status,mode==='retention'?'stored-unverified':'no-authorized-provider');
  assert.equal(f.calls.length,1);
  const read=await f.host.readSaved('owner',STOCK.id);
  assert.equal(Object.hasOwn(read,'rows'),false);
 }
});

test('only ordinary missing days are acquired after intentional payload deletion',async t=>{
 const o={targets:[STOCK],maxDispatches:1,withExpiryPort:true},f=await rig(t,o);
 assert.equal((await f.host.tick(event)).results[0].status,'stored');
 f.advance(1800000);
 o.retentionOverride={approved:true,enforcementVerified:true,eraseApproved:true,basis:'storedAt',recoverFrom:'2026-12-01',validUntil:at+86400000,maxAgeMs:1800000,version:'test-v2'};
 assert.deepEqual(await f.store.expire(ss(STOCK,'nh'),[days[1]]),{status:'expired',removed:1});
 for(const [k,v] of f.map)if(v?.bar?.day===days[2])f.map.delete(k); // ordinary accidental loss, distinct from expiry
 assert.equal([...f.map.values()].some(v=>v?.bar?.day===days[1]),false);
 o.retentionOverride={...o.retentionOverride,maxAgeMs:86400000,version:'test-v3'};
 const r=await f.make().tick({...event,scheduledTime:at+1800000});
 assert.equal(r.results[0].status,'partial-stored');
 assert.deepEqual(f.calls.map(x=>x[2]),[days,[days[2]]]);
 const read=await f.host.readSaved('owner',STOCK.id);
 assert.deepEqual(read.excludedDays,[days[1]]);assert.deepEqual(read.missing,[]);
});

test('expired content cannot be recreated by public fallback after NH rights revoke',async t=>{
 const mixed={...STOCK,providers:['nh','yahoo']};
 const opts={targets:[mixed],maxDispatches:1,withExpiryPort:true,mixed:true},f=await rig(t,opts);
 assert.equal((await f.store.commit(ss(mixed,'nh'),[bar(days[1])])).status,'stored');
 f.advance(300000);
 opts.retentionOverride={approved:true,enforcementVerified:true,basis:'storedAt',recoverFrom:'2026-12-01',eraseApproved:true,maxAgeMs:300000,validUntil:at+86400000,version:'test-v2'};
 assert.deepEqual(await f.store.expire(ss(mixed,'nh'),[days[1]]),{status:'expired',removed:1});
 opts.deny='nh';
 const r=await f.make().tick({...event,scheduledTime:at+300000});
 assert.equal(r.results[0].status,'retention-unverified');
 assert.deepEqual(f.calls,[]);
});

test('existing shared-state has no erase port and keeps disabled host from touching providers',async t=>{
 const f=await rig(t,{targets:[STOCK],enabled:false});
 assert.equal((await f.store.commit(ss(STOCK,'nh'),[bar(days[1])])).status,'stored');
 f.advance(300000);
 const before=f.sql.prepare('SELECT k,v FROM ic6_state ORDER BY k').all();
 assert.deepEqual(await f.store.expire(ss(STOCK,'nh'),[days[1]]),{status:'expiry-port-unavailable'});
 assert.deepEqual(f.sql.prepare('SELECT k,v FROM ic6_state ORDER BY k').all(),before);
 assert.deepEqual(await f.host.tick({...event,scheduledTime:at+300000}),{status:'disabled',results:[]});
 assert.deepEqual(f.calls,[]);assert.deepEqual(f.reserves,[]);
});

test('real local shared-state CAS handles 32 NH payloads and 32 markers without a 64-key lookup',async t=>{
 const f=await rig(t,{targets:[STOCK],enabled:false,retentionOverride:{approved:true,enforcementVerified:true,basis:'storedAt',recoverFrom:'2026-11-01',maxAgeMs:86400000,validUntil:at+86400000,version:'test-32-v1'}});
 const days32=Array.from({length:32},(_,i)=>new Date(Date.UTC(2026,10,i+1)).toISOString().slice(0,10));
 const series=ss(STOCK,'nh'),data=days32.map(d=>bar(d));
 const first=await f.store.commit(series,data,{withReceipt:true});
 assert.equal(first.status,'stored');assert.equal(first.inserted,32);
 const verified=await f.storage.transaction(tx=>f.store.verifyStored(tx,null,first.receipt,at));
 assert.equal(verified.storedAt,at);
 assert.deepEqual(await f.store.read(series,days32),{status:'ready',rows:data});
 assert.deepEqual(f.calls,[]);
});
