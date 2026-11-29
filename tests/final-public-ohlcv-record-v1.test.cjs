'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const codec=require('../js/final-public-ohlcv-record-v1.js');
const revision=require('../js/final-daily-revision-v2.js');
const deps=require('../js/public-analysis-dependency-v1.js');
const base={market:'US',instrument:'XNAS:FIXTURE',currency:'USD',source:'fixture-signed-source',
 basis:'raw',adjustmentVersion:'a1',revision:1};
const bar=(date,close,volume=50)=>({day:'2026-11-'+date,open:close,high:close+1,low:close-1,close,volume});
const c=(rows,n=1,other={})=>codec.canonical({...base,...other,rows,revision:n});
const proof=(data,more={})=>({verified:true,subject:revision.scope(data),digest:data.digest,
 revision:data.revision,basis:data.basis,adjustmentVersion:data.adjustmentVersion,tradingDays:data.rows.map(r=>r.day),...more});
const open=async init=>codec.decodeEnvelope(init.encoded.wire,init.encoded.key);
test('verified row and canonical hash bind to exact scope, revision and calendar with no private fields',async()=>{
 const data=await c([{...bar(23,100),holdings:'PRIVATE_FIXTURE'},{...bar(25,200),auth:'PRIVATE_FIXTURE'}]);
 assert.ok(Object.isFrozen(data.rows[0]));assert.equal(data.rows[1].auth,undefined);
 const accepted=await codec.prepareWrite(data,proof(data));
 assert.equal(accepted.status,'advance');assert.ok(!accepted.encoded.wire.includes('PRIVATE_FIXTURE'));
 const envelope=await open(accepted);
 assert.equal(codec.choose(envelope,proof(data)).status,'hit');
 assert.equal(codec.choose(envelope,{...proof(data),verified:false}),null);
 assert.equal(codec.choose(envelope,{...proof(data),tradingDays:['2026-11-23','2026-11-24']}),null);
 assert.equal(await codec.decodeEnvelope(accepted.encoded.wire.replace('100','111'),accepted.encoded.key),null);
});
test('delta append and exact closure gap reuse old rows; wrong base and unverified corrections keep prior',async()=>{
 const old=await c([bar(23,100),bar(25,200)]), envelope=await open(await codec.prepareWrite(old,proof(old)));
 const rows=[bar(24,150),bar(27,300)], full=await c([old.rows[0],rows[0],old.rows[1],rows[1]],2);
 const raw=codec.applyDelta(envelope,{baseRevision:1,baseDigest:old.digest,rows},proof(full));
 const admitted=await codec.prepareWrite(raw,proof(full),envelope);
 assert.deepEqual(admitted.decision.changes.map(change=>change.kind),['fill','append']);
 const two=await open(admitted);
 assert.equal(codec.choose(two,proof(old)),null);
 assert.equal(codec.choose(two,proof(old),{priorOnly:true}).record.rows[1].close,200);
 assert.equal(codec.choose(two,proof(full)).record.digest,full.digest);
 assert.equal(codec.applyDelta(two,{baseRevision:1,baseDigest:old.digest,rows},proof(full)),null);
 const wrong=await c([bar(23,50),bar(24,60),bar(25,200),bar(27,300),bar(30,400)],3);
 assert.equal((await codec.prepareWrite(wrong,proof(wrong),two)).reason,'CORRECTION_UNCONFIRMED');
 assert.equal((await codec.prepareWrite(old,proof(old),two)).reason,'SOURCE_REVISION_REGRESSION');
});
test('volume-only correction projects only to consuming windows, adjustment change needs full confirmed rebasing',async()=>{
 const one=await c([bar(23,100),bar(25,200)]), prev=await open(await codec.prepareWrite(one,proof(one)));
 const two=await c([bar(23,100,900),bar(25,200)],2);
 assert.equal((await codec.prepareWrite(two,proof(two),prev)).reason,'CORRECTION_UNCONFIRMED');
 const out=await codec.prepareWrite(two,proof(two,{correctionConfirmed:true}),prev);
 const affected=deps.projectDailyChanges({market:'US',kind:'series',scope:'f',id:'XNAS:FIXTURE',revisionDecision:out.decision,
  windows:[{period:5,precise:true,dates:['2026-11-23'],fields:['close']},{period:60,precise:true,dates:['2026-11-23'],fields:['volume']}]});
 assert.deepEqual(affected.map(r=>r.period),[60]);
 const three=await c([bar(23,50),bar(25,100)],3,{basis:'split-adjusted',adjustmentVersion:'split-2'});
 const receipt=proof(three,{correctionConfirmed:true,adjustmentConfirmed:true,fullBasisRebuild:true});
 const stable=await open(out);
 assert.equal(codec.applyDelta(stable,{baseRevision:2,baseDigest:two.digest,rows:three.rows},receipt),null);
 assert.equal((await codec.prepareWrite(three,{...receipt,fullBasisRebuild:false},stable)).reason,'BASIS_CHANGE_UNCONFIRMED');
 assert.equal((await codec.prepareWrite(three,receipt,stable)).decision.status,'rebase');
});
test('compact envelope handles two revisions of 400 periods with ordinary numeric precision',async()=>{
 const rows=Array.from({length:400},(_,i)=>({day:new Date(Date.UTC(2024,0,1+i)).toISOString().slice(0,10),
  open:129.2712,high:131.7624,low:127.2343,close:129.9674,volume:365847283+i}));
 const one=await c(rows), prev=await open(await codec.prepareWrite(one,proof(one)));
 const two=await c(rows.map((row,i)=>i===100?{...row,volume:11}:row),2);
 const admitted=await codec.prepareWrite(two,proof(two,{correctionConfirmed:true}),prev);
 assert.equal(admitted.status,'advance');assert.ok(Buffer.byteLength(admitted.encoded.wire)<=codec.MAX);
 assert.equal((await open(admitted)).previous.rows.length,400);
});
test('401st confirmed bar crosses atomic calendar partitions with previous revision intact',async()=>{
 const rows=Array.from({length:401},(_,i)=>({...bar(23,100+i),
  day:new Date(Date.UTC(2024,0,1+i)).toISOString().slice(0,10)}));
 const first=await c(rows.slice(0,400)), legacy=await codec.prepareWrite(first,proof(first));
 assert.equal(JSON.parse(JSON.parse(legacy.encoded.wire).body).schema,1);
 const before=await open(legacy),second=await c(rows,2);
 const delta=codec.applyDelta(before,{baseRevision:1,baseDigest:first.digest,rows:rows.slice(-1)},proof(second));
 const migrated=await codec.prepareWrite(delta,proof(second),before);
 assert.equal(migrated.status,'advance');
 const wire=JSON.parse(migrated.encoded.wire), body=JSON.parse(wire.body);
 assert.equal(body.schema,2);
 assert.deepEqual(body.current.segments.map(s=>[s.year,s.rows.length]),[['2024',366],['2025',35]]);
 const envelope=await open(migrated);
 assert.equal(codec.choose(envelope,proof(second)).record.rows.length,401);
 assert.equal(codec.choose(envelope,proof(first),{priorOnly:true}).record.rows.length,400);
 // Even a recomputed envelope digest cannot make a corrupted segment valid.
 body.current.segments[1].rows[0][4]+=0.5;
 wire.body=JSON.stringify(body);
 wire.checksum=require('node:crypto').createHash('sha256').update(wire.body).digest('hex');
 assert.equal(await codec.decodeEnvelope(JSON.stringify(wire),migrated.encoded.key),null);
 const dropped=await c(rows.slice(1),3);
 assert.equal((await codec.prepareWrite(dropped,proof(dropped),envelope)).reason,'COVERAGE_REGRESSION');
});
test('1,600 retained closes and the previous revision are restored at the hard boundary',async()=>{
 const rows=Array.from({length:1601},(_,i)=>({...bar(23,1234.7654321,12000000+i),
  day:new Date(Date.UTC(2020,0,1+i)).toISOString().slice(0,10)}));
 const previous=await c(rows.slice(0,1599)),last=await c(rows.slice(0,1600),2);
 const seed=await open(await codec.prepareWrite(previous,proof(previous)));
 const chosen=await codec.prepareWrite(last,proof(last),seed);
 assert.ok(Buffer.byteLength(chosen.encoded.wire)<=codec.MAX_ARCHIVE);
 const history=await open(chosen);
 assert.equal(codec.choose(history,proof(last)).record.rows.length,1600);
 assert.equal(codec.choose(history,proof(previous),{priorOnly:true}).record.rows.length,1599);
 assert.equal(await c(rows,3),null);
 assert.ok((await codec.prepareWrite({...last,rows,revision:3},proof(last),history)).commit!==true);
 assert.equal(codec.choose(history,proof(last)).record.digest,last.digest);
});
