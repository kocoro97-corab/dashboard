'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const p=require('../js/final-daily-revision-v2.js');
const bar=(i,close,volume=70)=>({day:'2026-11-'+i,open:close,low:close,high:close,close,volume});
const prior={market:'US',instrument:'XNAS:TEST',currency:'USD',source:'test-adapter',
 basis:'raw',adjustmentVersion:'a1',digest:'d'.repeat(64),revision:1,
 quoteObservedAt:999,rows:[bar(12,100),bar(13,200)]};
const next=(rows,extra={})=>({...prior,quoteObservedAt:55,revision:2,digest:'e'.repeat(64),rows,...extra});
const receipt=(data,extra={})=>({verified:true,subject:p.scope(data),digest:data.digest,
 revision:data.revision,basis:data.basis,adjustmentVersion:data.adjustmentVersion,
 tradingDays:data.rows.map(r=>r.day),...extra});
test('regression fixture: a new day cannot allow unproven older closing prices to replace verified data',()=>{
 const n=next([bar(12,50),bar(13,60),bar(16,300)]);
 const decision=p.evaluate(prior,n,receipt(n));
 assert.equal(decision.status,'preserve');assert.equal(decision.reason,'CORRECTION_UNCONFIRMED');
 assert.deepEqual(prior.rows.map(r=>r.close),[100,200]);
 assert.deepEqual(decision.changes.map(c=>c.kind),['correct','correct','append']);
});
test('verified ordinary append or gap fill are not blocked by old current quote time',()=>{
 const n=next([...prior.rows,bar(16,300)]);
 assert.equal(p.evaluate(prior,n,receipt(n)).status,'extend');
 const old={...prior,rows:[prior.rows[0],bar(16,300)]};
 const filled=p.evaluate(old,n,receipt(n));
 assert.equal(filled.changes[0].kind,'fill');
});
test('volume-only corrections, confirmed no-op, and monotonic source versions',()=>{
 const n=next([bar(12,100,0),prior.rows[1]]);
 assert.equal(p.evaluate(prior,n,receipt(n)).reason,'CORRECTION_UNCONFIRMED');
 const ok=p.evaluate(prior,n,receipt(n,{correctionConfirmed:true}));
 assert.deepEqual(ok.changes,[{day:'2026-11-12',kind:'correct',fields:['volume']}]);
 assert.equal(p.evaluate(prior,prior,receipt(prior)).status,'unchanged');
 const renewed=next(prior.rows,{digest:prior.digest});
 assert.deepEqual(p.evaluate(prior,renewed,receipt(renewed)),{status:'metadata-only',changes:[],commit:true,basisChanged:false});
 const colliding={...n,revision:1};
 assert.equal(p.evaluate(prior,colliding,receipt(colliding,{correctionConfirmed:true})).reason,'REVISION_COLLISION');
 assert.equal(p.evaluate(n,prior,receipt(prior)).reason,'SOURCE_REVISION_REGRESSION');
});
test('split/dividend adjustment requires a confirmed complete basis rebuild',()=>{
 const n=next([bar(12,50),bar(13,100),bar(16,300)],
   {basis:'split-adjusted',adjustmentVersion:'split-v2'});
 const proof={correctionConfirmed:true,adjustmentConfirmed:true};
 assert.equal(p.evaluate(prior,n,receipt(n,proof)).reason,'BASIS_CHANGE_UNCONFIRMED');
 assert.equal(p.evaluate(prior,n,receipt(n,{...proof,fullBasisRebuild:true})).status,'rebase');
});
test('bad digest, self-declared revision without trusted binding, missing closes and calendar mismatch fail closed',()=>{
 const n=next([prior.rows[1],bar(16,300)]);
 assert.equal(p.evaluate(prior,n).reason,'UNVERIFIED_BINDING');
 assert.equal(p.evaluate(prior,n,receipt(n,{digest:prior.digest})).reason,'UNVERIFIED_BINDING');
 assert.equal(p.evaluate(prior,n,receipt(n,{tradingDays:['2026-11-12','2026-11-16']})).reason,'UNVERIFIED_BINDING');
 assert.equal(p.evaluate(prior,n,receipt(n)).reason,'COVERAGE_REGRESSION');
});
