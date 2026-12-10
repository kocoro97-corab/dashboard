import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sqlite from '../server/private-market-sqlite-v1.cjs';
import {createSectorMarketMoversHost} from '../server/sector-market-movers-host-v1.mjs';
import {createMoversRetentionStore} from '../server/sector-market-movers-retention-store-v1.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
const t0=Date.parse('2026-12-10T07:00:00Z');
const request={market:'KR',source:'NH',session:'regular',final:true,tradingDay:'2026-12-10'};
const key=JSON.stringify(['sector-movers-v1','owner-A','KR','NH','2026-12-10','regular']);
const committedKey='sector-movers-close-v1:'+sha(key);
const markerKey='sector-movers-expiry-v1:'+sha(key);
const allowed=()=>true;
function setup(testContext){
 const folder=mkdtempSync(join(tmpdir(),'movers-retention-'));
 let sqliteDb=sqlite.openPrivateMarketStore(folder);
 testContext.after(async()=>{await sqliteDb.close();rmSync(folder,{recursive:true,force:true})});
 let at=t0+100,eraseApproved=false,retainUntil=t0+10000,allowedWrites=true,beforeAuthorize;
 const input={...request,kind:'replace',revision:'r1', finalReceipt:'existing-validated-receipt',
  observedAt:t0,receivedAt:t0+1,validUntil:t0+5000,coverage:{kind:'ranked-prefix',venues:['KOSPI']},
  rows:[{symbol:'005930',venue:'KOSPI',currency:'KRW',observedAt:t0,price:100,change:3,volume:8,turnover:900}]};
 const options={now:()=>at,authorize:({op})=>{
  beforeAuthorize?.(op,at);
  return {approved:op!=='write'||allowedWrites,enforcementVerified:true,eraseApproved,
   retainUntil,validUntil:t0+90000,version:'policy-v1'};
 }};
 let reads=0;
 const ports={now:()=>at,clock:()=>({state:'closed',latestCompletedDay:request.tradingDay}),
  authority:()=>({binding:'owner-A',generation:'g1',read:true,display:true,readSaved:true,saveFinal:true,
   retainUntil,displayUntil:t0+90000}),
  resolveInstrument:x=>({...x,verified:true,currency:'KRW',name:'Fixture',type:'stock'}),
  readBatch:async()=>{reads++;return input},verifyFinal:(x,b)=>b.finalReceipt===input.finalReceipt,sha256:async s=>sha(s)};
 return {book:()=>createMoversRetentionStore(sqliteDb,options),
  host:()=>createSectorMarketMoversHost({...ports,store:createMoversRetentionStore(sqliteDb,options)}),
  db:()=>sqliteDb,input,setNow:x=>{at=x},erase:()=>{eraseApproved=true},changeWindow:x=>{retainUntil=x},
  revokeWrite:()=>{allowedWrites=false},hook:fn=>{beforeAuthorize=fn},reads:()=>reads,
  restart:async()=>{await sqliteDb.close();sqliteDb=sqlite.openPrivateMarketStore(folder)}};
}
async function save(t){
 const host=t.host();
 assert.equal((await host.refresh(request)).status,'accepted');
 assert.equal((await host.saveFinal(request)).status,'stored');
}
test('real SQLite: intentional delete and minimal marker survive reopening; both refresh modes and direct write are blocked',async ctx=>{
 const t=setup(ctx);await save(t);
 const stored=await t.db().transaction(tx=>tx.get(committedKey));
 t.setNow(t0+11000);assert.equal((await t.book().expireFinal(key)).status,'denied');
 assert.ok(await t.db().transaction(tx=>tx.get(committedKey)));
 t.erase();assert.equal((await t.book().expireFinal(key)).status,'retention-expired');
 await t.restart();
 const [payload,marker]=await t.db().transaction(async tx=>[await tx.get(committedKey),await tx.get(markerKey)]);
 assert.equal(payload,undefined);assert.deepEqual(Object.keys(marker).sort(),['expiredAt','policyVersion','schemaVersion','seal']);
 // Policy renewal does not turn deleted content into an ordinary cache miss.
 t.changeWindow(t0+60000);
 const next=t.host();
 for(const full of [false,true])assert.equal((await next.refresh(request,{full})).status,'retention-expired');
 assert.equal((await t.book().commitFinal(stored,{authorize:allowed})).status,'retention-expired');
 assert.equal(t.reads(),1);
});
test('real SQLite: genuine miss, not-yet-due, idempotent write, and display expiry are distinct',async ctx=>{
 const t=setup(ctx);
 assert.equal((await t.book().readFinalState(key,{authorize:allowed})).status,'missing');
 await save(t);
 const saved=await t.db().transaction(tx=>tx.get(committedKey));
 assert.equal((await t.book().commitFinal(saved,{authorize:allowed})).status,'reused');
 t.erase();assert.equal((await t.book().expireFinal(key)).status,'not-expired');
 assert.equal((await t.host().refresh(request)).status,'restored');
 t.setNow(t0+6000);
 assert.equal((await t.host().restoreFinal(request)).status,'expired');
 assert.equal(t.reads(),1);
});
test('real SQLite: revoked erase before COMMIT rolls back deletion and tombstone together',async ctx=>{
 const t=setup(ctx);await save(t);t.setNow(t0+11000);t.erase();
 let n=0;t.hook(op=>{if(op==='expire'&&++n===3)throw Error('authorization revoked')});
 assert.equal((await t.book().expireFinal(key)).status,'unavailable');
 assert.ok(await t.db().transaction(tx=>tx.get(committedKey)));
 assert.equal(await t.db().transaction(tx=>tx.get(markerKey)),undefined);
});
test('real SQLite: corrupt marker and denied write fail closed',async ctx=>{
 const t=setup(ctx);const host=t.host();assert.equal((await host.refresh(request)).status,'accepted');
 t.revokeWrite();assert.equal((await host.saveFinal(request)).status,'unconfirmed');
 assert.equal(await t.db().transaction(tx=>tx.get(committedKey)),undefined);
 await t.db().transaction(tx=>tx.put(markerKey,{expiredAt:t0,seal:'wrong'}));
 assert.equal((await t.host().refresh(request)).status,'integrity-failed');
 assert.equal(t.reads(),1);
});
