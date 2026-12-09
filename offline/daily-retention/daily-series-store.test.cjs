'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {createDailySeriesStore}=require('./daily-series-store.cjs');
const base={market:'KR',venue:'KRX',listing:'KRX:005930',currency:'KRW',session:'REGULAR',basis:'EQUITY:raw',provider:'nh'};
const row=(day,close=50)=>({day,open:50,high:60,low:40,close,volume:123});
const [d1,d2]=['2026-12-07','2026-12-08'];
function fixture({authorize=()=>true,policy={approved:true,enforcementVerified:true,basis:'storedAt',recoverFrom:'2026-12-01',eraseApproved:true,validUntil:Date.parse('2026-12-10T09:00Z'),maxAgeMs:86400000,version:'fixture-v1'}}={}){
 const stored=new Map();let reads=0,writes=0,onWrite=()=>{};let clock=Date.parse('2026-12-08T09:00Z');
 const storage={async transaction(fn){
  const staged=new Map(), removed=new Set();
  const tx={
   getMany:ks=>{a.ok(ks.length<=32);reads++;return ks.map(k=>structuredClone(removed.has(k)?undefined:staged.get(k)??stored.get(k)));},
   put:async(k,v)=>{staged.set(k,structuredClone(v));onWrite();},
   delete:async k=>removed.add(k),
  };
  const x=await fn(tx);
  for(const k of removed)stored.delete(k);
  for(const [k,v] of staged){writes++;stored.set(k,v);}
  return x;
 }};
 const store=createDailySeriesStore(storage,{now:()=>clock,authorize,loadNhRetention:()=>policy});
 return {stored,store,advance:n=>clock+=n,setWriteHook:f=>onWrite=f,policy:v=>policy=v,counts:()=>[reads,writes]};
}
test('save only absent dates; reuse identical bytes and return ordered verified observations',async()=>{
 const f=fixture(), b=row(d1);
 a.deepEqual(await f.store.read(base,[d1,d2]),{status:'ready',rows:[]});
 a.deepEqual(await f.store.commit(base,[b]),{status:'stored',inserted:1,reused:0});
 a.deepEqual(await f.store.commit(base,[b,row(d2)]),{status:'stored',inserted:1,reused:1});
 a.deepEqual(await f.store.commit(base,[b]),{status:'reused',inserted:0,reused:1});
 a.deepEqual(await f.store.read(base,[d1,d2]),{status:'ready',rows:[b,row(d2)]});
 a.equal(f.counts()[1],2);
});
test('provider, adjustment, listing and venue never share a key',async()=>{
 const f=fixture();
 await f.store.commit(base,[row(d1)]);
 for(const variant of [{provider:'other'},{basis:'EQUITY:adjusted'},{listing:'KRX:000660'},{venue:'NXT'}]){
  const s={...base,...variant};
  a.deepEqual(await f.store.read(s,[d1]),{status:'ready',rows:[]});
  a.equal((await f.store.commit(s,[row(d1,52)])).status,'stored');
 }
 a.equal((await f.store.read(base,[d1])).rows[0].close,50);
});
test('one conflicting correction blocks the entire batch and preserves historical observations',async()=>{
 const f=fixture();
 await f.store.commit(base,[row(d1)]);
 a.deepEqual(await f.store.commit(base,[row(d1,51),row(d2)]),{status:'conflict',inserted:0,reused:0,conflicts:[d1]});
 a.deepEqual(await f.store.read(base,[d1,d2]),{status:'ready',rows:[row(d1)]});
 a.equal(f.counts()[1],1);
});
test('invalid dates, price ranges, extra fields and >32 days are rejected before storage reads',async()=>{
 const f=fixture();
 const many=Array.from({length:33},(_,i)=>new Date(Date.UTC(2026,8,i+1)).toISOString().slice(0,10));
 await a.rejects(f.store.read(base,many),/DAILY_STORE_SCOPE/);
 await a.rejects(f.store.read(base,[d2,d1]),/DAILY_STORE_SCOPE/);
 await a.rejects(f.store.read(base,[d1,d1]),/DAILY_STORE_SCOPE/);
 a.throws(()=>f.store.commit(base,[row('2026-02-30')]),/DAILY_STORE_BAR/);
 a.throws(()=>f.store.commit(base,[row(d1,900)]),/DAILY_STORE_BAR/);
 a.throws(()=>f.store.commit(base,[{...row(d1),token:'never-store'}]),/DAILY_STORE_BAR/);
 a.deepEqual(f.counts(),[0,0]);
});
test('damaged content or copied provider record yields no trusted partial result and no new writes',async()=>{
 const f=fixture();
 await f.store.commit(base,[row(d1)]);
 f.stored.values().next().value.bar.close=51;
 a.deepEqual(await f.store.read(base,[d1,d2]),{status:'corrupt'});
 a.deepEqual(await f.store.commit(base,[row(d1),row(d2)]),{status:'corrupt'});
 a.equal(f.counts()[1],1);
});
test('denied authorization never touches data; permission revoked after staging rolls back writes',async()=>{
 let allowed=false;const ops=[];
 const f=fixture({authorize:(ro,op,scope)=>{a.equal(ro.put,undefined);a.equal(scope.series.provider,'nh');ops.push(op);return allowed;}});
 a.deepEqual(await f.store.read(base,[d1]),{status:'denied'});
 a.deepEqual(await f.store.commit(base,[row(d1)]),{status:'denied'});
 a.deepEqual(f.counts(),[0,0]);
 allowed=true;f.setWriteHook(()=>allowed=false);
 a.deepEqual(await f.store.commit(base,[row(d1),row(d2)]),{status:'denied'});
 a.equal(f.stored.size,0);
 a.deepEqual(ops,['read','commit','commit','commit','commit']);
});
test('aborted transaction does not expose or partially store a result',async()=>{
 const f=fixture(), c=new AbortController();f.setWriteHook(()=>c.abort());
 a.deepEqual(await f.store.commit(base,[row(d1),row(d2)],{signal:c.signal}),{status:'aborted'});
 a.equal(f.stored.size,0);
 a.deepEqual(await f.store.read(base,[d1],{signal:c.signal}),{status:'aborted'});
});

test('unverified NH retention holds before reads and does not block another provider',async()=>{
 const f=fixture({policy:null});
 a.equal((await f.store.commit(base,[row(d1)])).status,'retention-unverified');
 a.deepEqual(f.counts(),[0,0]);
 a.equal((await f.store.commit({...base,provider:'another'},[row(d1)])).status,'stored');
});

test('shorter verified window holds old data without exposing, extending or deleting it',async()=>{
 const f=fixture();
 a.equal((await f.store.commit(base,[row(d1)])).status,'stored');
 const before=JSON.stringify([...f.stored]);
 f.advance(60);
 f.policy({approved:true,enforcementVerified:true,basis:'storedAt',recoverFrom:'2026-12-01',eraseApproved:true,validUntil:Date.parse('2026-12-10T09:00Z'),maxAgeMs:60,version:'fixture-v2'});
 a.deepEqual(await f.store.read(base,[d1]),{status:'retention-expired'});
 a.deepEqual(await f.store.commit(base,[row(d1),row(d2)]),{status:'retention-expired'});
 a.equal(JSON.stringify([...f.stored]),before);
});

test('physical payload deletion preserves an exact marker and wider policy cannot silently acquire it again',async()=>{
 const f=fixture();
 a.equal((await f.store.commit(base,[row(d1)])).status,'stored');
 const policy=(maxAgeMs,version,recoverFrom='2026-12-01')=>({approved:true,enforcementVerified:true,eraseApproved:true,basis:'storedAt',recoverFrom,validUntil:Date.parse('2026-12-10T09:00Z'),maxAgeMs,version});
 f.advance(60);f.policy(policy(60,'narrow'));
 a.deepEqual(await f.store.expire(base,[d1]),{status:'expired',removed:1});
 a.equal([...f.stored.keys()].some(k=>k.startsWith('unified-daily-series-v1:')),false);
 a.doesNotMatch(JSON.stringify([...f.stored.values()]),/005930|open|volume|2026-12-07/);
 f.policy(policy(100000,'wider'));
 a.deepEqual(await f.store.read(base,[d1,d2]),{status:'ready',rows:[],excludedDays:[d1],expiredDays:[d1]});
 a.equal((await f.store.commit(base,[row(d1)])).status,'retention-excluded');
 a.equal((await f.store.commit(base,[row(d2)])).status,'stored');
});
test('policy extension cannot extend an existing stored row original hard limit',async()=>{
 const f=fixture({policy:{approved:true,enforcementVerified:true,eraseApproved:true,basis:'storedAt',recoverFrom:'2026-12-01',validUntil:Date.parse('2026-12-10T09:00Z'),maxAgeMs:100,version:'v1'}});
 f.advance(1);a.equal((await f.store.commit(base,[row(d1)])).status,'stored');
 f.policy({approved:true,enforcementVerified:true,eraseApproved:true,basis:'storedAt',recoverFrom:'2026-12-01',validUntil:Date.parse('2026-12-10T09:00Z'),maxAgeMs:10000,version:'v2'});
 f.advance(100);a.equal((await f.store.read(base,[d1])).status,'retention-expired');
});

test('missing recovery policy suppresses absent NH days before writing',async()=>{
 const f=fixture({policy:{approved:true,enforcementVerified:true,basis:'storedAt',validUntil:Date.parse('2026-12-10T09:00Z'),maxAgeMs:100,version:'v1'}});
 a.deepEqual(await f.store.read(base,[d1]),{status:'ready',rows:[],excludedDays:[d1]});
 a.equal((await f.store.commit(base,[row(d1)])).status,'retention-excluded');
 a.equal(f.counts()[1],0);
});
test('permission revoked while staging expiry rolls back both deletion and marker',async()=>{
 let permitted=true;
 const f=fixture({authorize:()=>permitted,policy:{approved:true,enforcementVerified:true,eraseApproved:true,basis:'storedAt',recoverFrom:'2026-12-01',validUntil:Date.parse('2026-12-10T09:00Z'),maxAgeMs:100,version:'v1'}});
 a.equal((await f.store.commit(base,[row(d1)])).status,'stored');
 const before=JSON.stringify([...f.stored]);
 f.advance(100);f.setWriteHook(()=>{permitted=false;});
 a.equal((await f.store.expire(base,[d1])).status,'denied');
 a.equal(JSON.stringify([...f.stored]),before);
});

test('32 days of NH payload and tombstones use capped reads in one transaction',async()=>{
 const f=fixture(), days=Array.from({length:32},(_,i)=>new Date(Date.UTC(2026,11,i+1)).toISOString().slice(0,10));
 const r=await f.store.commit(base,days.map(x=>row(x)),{withReceipt:true});
 a.equal(r.status,'stored');a.equal(r.inserted,32);a.equal(r.receipt.seals.length,32);
 const rd=await f.store.read(base,days);a.equal(rd.status,'ready');a.equal(rd.rows.length,32);
 const attested=await f.store.verifyStored({getMany:keys=>{a.ok(keys.length<=32);return keys.map(k=>f.stored.get(k));}},null,r.receipt,r.receipt.storedAt);
 a.equal(attested.storedAt,r.receipt.storedAt);
});
