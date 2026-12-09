import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {composeExistingIndexCron} from './index-cron-host.mjs';
import {FREE_DAILY_LIMITS} from '../market-cron-review/cf-free-usage-snapshot.mjs';

const minute=60000,start=Date.parse('2026-12-08T00:00:00Z'),at0=start+5*minute;
function setup(t,{headroom=true,closeBusy=false}={}){
 let at=at0;
 const events=[],receipts=[],sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 sql.exec(readFileSync(new URL('../market-cron-review/shared-state.sql',import.meta.url),'utf8'));
 sql.exec('CREATE TABLE public_market_index_observations_v1(snapshot_key TEXT PRIMARY KEY,payload TEXT,sha256 TEXT)');
 const raw={prepare:stmt=>({bind:(...args)=>({
  first:async()=>sql.prepare(stmt.replaceAll(/\?\d+/g,'?')).get(...args)??null,
  run:async()=>{const v=sql.prepare(stmt.replaceAll(/\?\d+/g,'?')).run(...args);return {success:true,meta:{changes:v.changes,rows_read:0,rows_written:v.changes}}}
 })})};
 const close={status:'finished',markets:[{status:closeBusy?'deferred-capacity':'idle'}],queryBudget:{used:10,admitted:0,blocked:0}};
 const original={fetch(){throw Error('no network');},async scheduled(){assert.equal(this,original);events.push('krx');return close;}};
 const target={kind:'index',market:'KR',listing:'KRX:KOSPI',venue:'KRX',currency:'KRW',basis:'INDEX:price',session:'regular',
  sessionId:'fixture',tradingDay:'2026-12-08',verified:true,start:at-minute,end:at+minute,scheduleObservedAt:at-minute-1,validUntil:at+minute};
 const value={...target,price:2700,provider:'fixture',observedAt:at-3000,receivedAt:at-2000,storedAt:at-1000};
 const env={MARKET_D1:raw,MYINVEST_MARKET_CRON_MODE:'bounded-existing-dev',MYINVEST_SAVED_INDEX_WRITE:'true'};
 const cfg={enabled:true,now:()=>at,
  async loadExistingAccountUsage(){events.push('headroom');return headroom?{sample:{plan:'workers-free',scope:'account',evidence:'complete-or-bounded-upper-tally',
   periodStart:start,through:at,measuredAt:at,metrics:Object.keys(FREE_DAILY_LIMITS).map(name=>({name,used:3,concurrentUpper:3}))},
   policy:Object.fromEntries(Object.keys(FREE_DAILY_LIMITS).map(name=>[name,{requiredRemaining:10,perJobUpper:10}]))}:null;},
  async selectExistingApprovedInput(){events.push('approved-plan');return {market:'KR',group:'index',targets:[target],authorized:true,operating:true,needsUpdate:true,reconcileOnly:true};},
  async openExistingWriterPorts({db,usage}){assert.notEqual(db,raw);assert.equal(usage.approved,true);events.push('metered-writer');
   return {runId:'offline-runtime-link',authorize:async identity=>({identity,storageAllowed:true,displayAllowed:true,validUntil:target.validUntil}),
    reserveExistingWrite:async()=>{at+=1000;events.push('write-reserved');return true;},
    readCommitted:async()=>value,recordReceipt:async r=>{receipts.push(r);return true;},
    collectOnce:()=>assert.fail('reconciliation cannot call providers')};}
 };
 return {original,close,env,cfg,events,receipts,sql,event:{cron:'*/5 * * * *',scheduledTime:at0}};
}

test('default returns exact worker; existing disabled Writer configuration does not open runtime ports',async t=>{
 const f=setup(t);assert.equal(composeExistingIndexCron(f.original),f.original);
 const linked=composeExistingIndexCron(f.original,f.cfg);
 assert.equal(linked.fetch,f.original.fetch);
 assert.equal(await linked.scheduled(f.event,{...f.env,MYINVEST_SAVED_INDEX_WRITE:'false'}),f.close);
 assert.deepEqual(f.events,['krx']);
});
test('KRX priority and missing account headroom prevent catalog, provider, and Writer access',async t=>{
 for(const opts of [{closeBusy:true},{headroom:false}]){
  const f=setup(t,opts);const result=await composeExistingIndexCron(f.original,f.cfg).scheduled(f.event,f.env);
  assert.equal(result.ordinary.reason,opts.closeBusy?'CLOSE_PRIORITY':'UNVERIFIED_USAGE_SCOPE');
  assert.deepEqual(f.events,opts.closeBusy?['krx']:['krx','headroom']);
 }
});
test('existing approved reconciliation reaches the actual metered conditional Writer and cadence receipt',async t=>{
 const f=setup(t);const result=await composeExistingIndexCron(f.original,f.cfg).scheduled(f.event,f.env);
 assert.deepEqual(f.events,['krx','headroom','approved-plan','metered-writer','write-reserved']);
 assert.equal(result.ordinary.status,'saved');assert.equal(result.ordinary.collectedAt,null);
 assert.equal(result.ordinary.evidencePersisted,true);assert.equal(f.receipts[0].physicalProviderCalls,0);
 const row=f.sql.prepare('SELECT sha256 FROM public_market_index_observations_v1').get();
 assert.equal(row.sha256,result.ordinary.revision);
});
