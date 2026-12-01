'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {run}=require('../server/nh-history-workflow-v1.cjs');
const archive=require('../js/final-public-ohlcv-record-v1');
const policy=require('../js/final-daily-revision-v2');
if(!globalThis.crypto)globalThis.crypto=require('node:crypto').webcrypto;
const now=Date.parse('2026-11-27T22:00:00Z');
const days=['2026-11-24','2026-11-25','2026-11-27'];
async function fixture(kr=false){
 const market=kr?'KR':'US',symbol=kr?'005930.KS':'SPY',currency=kr?'KRW':'USD';
 const history=await archive.canonical({market,instrument:symbol,currency,source:'NH',basis:'raw',adjustmentVersion:'a1',revision:2,rows:days.slice(0,2).map(day=>({day,open:100,high:105,low:98,close:103,volume:1000}))});
 const receipt={verified:true,subject:policy.scope(history),digest:history.digest,revision:2,basis:'raw',adjustmentVersion:'a1',tradingDays:history.rows.map(r=>r.day)};
 const revision={verified:true,market,symbol,source:'NH',baseDigest:history.digest,baseRevision:2,currentRevision:3,basis:'raw',adjustmentVersion:'a1'};
 const calendar={verified:true,market,state:'closed',sessionId:'test-core',asOf:days[2],latestCompletedDay:days[2],expectedDays:[...days]};
 const contract={profile:kr?'NH-KRX-CORE':'NH-US-CORE',verifiedEndInclusive:true,regularSessionVerified:true,volumeUnitVerified:true,newestFirstVerified:true,maxavgVerified:true,maxCount:10};
 const binding={market,symbol,code:kr?'005930':symbol,currency,kind:'equity',identityVerified:true,usListingVerified:true,marketClass:'1'};
 return {scope:{market,symbol,currency,source:'NH',quoteSource:'Yahoo'},history,receipt,revision,calendar,contract,binding,now,providerCanRange:true,requestGeneration:'g1'};
}
function response(path,p){const kr=path.startsWith('/krstock'),d=p.edate??p.end_dt;return {http:200,body:{rsp_cd:'00000',Output_0:kr?{iem_cd:p.iem_cd}:[{iem_cd:p.iem_cd}],Output_1:kr?[{bsop_date:d,stck_oprc:100,stck_hgpr:105,stck_lwpr:98,stck_prpr:103,vol:1000}]:[{trade_date:d,open_prc:100,high:105,low:98,close_prc:103,movolume:1000}]}};}
const options={isCurrent:g=>g==='g1',read:async(...a)=>response(...a)};
test('verified history and a new completed day invoke only exact NH delta; no write or canonical promotion',async()=>{
 const f=await fixture(),before=structuredClone(f),req=[];
 const r=await run(f,{...options,read:async(p,q)=>{req.push([p,q.end_dt,q.count]);return response(p,q);}});
 assert.equal(r.history,'observation-only');assert.equal(r.calls,1);assert.equal(r.quote,'defer');assert.deepEqual(r.rows.map(x=>x.day),[days[2]]);assert.equal(r.canonical,false);assert.deepEqual(req,[['/gbstock/quote/v1/period','20261127','0001']]);assert.deepEqual(f,before);assert.ok(Object.isFrozen(r.rows[0]));
});
test('unchanged history requires no historical calls even when quote refresh is needed',async()=>{
 const f=await fixture();f.calendar.latestCompletedDay=days[1];f.calendar.expectedDays=days.slice(0,2);f.calendar.state='regular';f.revision.currentRevision=2;
 const r=await run(f,{...options,read:()=>{assert.fail('unexpected I/O');}});assert.equal(r.history,'reuse');assert.equal(r.quote,'refresh-quote');assert.equal(r.calls,0);
});
test('manual revision check or unverified source, receipt, contract, calendar and identity block I/O',async()=>{
 for(const change of [f=>{f.manual=true;},f=>{f.scope.source='Yahoo';},f=>{f.receipt.digest='0'.repeat(64);},f=>{f.contract.maxCount=0;},f=>{f.calendar.verified=false;},f=>{f.binding.code='WRONG';},f=>{f.revision.currentRevision=1;},f=>{f.revision.basis='split-adjusted';}]){
  const f=await fixture();change(f);const r=await run(f,{...options,read:()=>assert.fail('unexpected I/O')});assert.equal(r.calls,0);assert.equal(r.rows.length,0);assert.notEqual(r.history,'observation-only');
 }
});
test('failed provider read never calls fallback or leaks error or partially publishes',async()=>{const r=await run(await fixture(),{...options,read:async()=>{throw Error('SYNTHETIC_SECRET');}});assert.equal(r.calls,1);assert.equal(r.history,'hold');assert.equal(r.rows.length,0);assert.ok(!JSON.stringify(r).includes('SYNTHETIC_SECRET'));});
test('generation and cancellation guard before any transport and after a delayed response',async()=>{
 let active=true;const f=await fixture();let r=await run(f,{...options,isCurrent:()=>false});assert.equal(r.calls,0);assert.equal(r.history,'cancelled');
 r=await run(f,{isCurrent:()=>active,read:async(p,q)=>{active=false;return response(p,q);}});assert.equal(r.calls,1);assert.equal(r.history,'cancelled');assert.equal(r.rows.length,0);
 const c=new AbortController();r=await run(f,{...options,signal:c.signal,read:async(p,q)=>{c.abort();return response(p,q);}});assert.equal(r.history,'cancelled');assert.equal(r.rows.length,0);
});
test('request evidence snapshotted across asynchronous verification; caller mutation cannot change request window',async()=>{
 const f=await fixture();const p=run(f,options);f.calendar.expectedDays.push('2026-11-28');f.binding.code='WRONG';f.revision.currentRevision=0;const r=await p;assert.equal(r.history,'observation-only');assert.deepEqual(r.rows.map(x=>x.day),[days[2]]);
});
test('KR builds calendar from explicit schedule; supplied calendar cannot bypass schedule check',async()=>{
 const f=await fixture(true);f.now=Date.parse('2026-11-27T07:00:00Z');f.requiredFrom=days[0];
 const r0=await run(f,options);assert.equal(r0.calls,0);assert.equal(r0.history,'hold');
 f.krSchedule={verified:true,market:'KR',venue:'KRX',zone:'Asia/Seoul',version:'test',observedAt:f.now-1000,validUntil:f.now+1000,from:days[0],through:days[2],days:['2026-11-24','2026-11-25','2026-11-26','2026-11-27'].map(day=>day==='2026-11-26'?{day,status:'closed'}:{day,status:'regular',openMinute:540,closeMinute:930})};
 const seen=[];const r=await run(f,{...options,read:async(p,q)=>{seen.push([p,q.edate,q.array_cnt]);return response(p,q);}});assert.equal(r.history,'observation-only');assert.deepEqual(seen,[['/krstock/quote/v1/period','20261127','0001']]);assert.equal(r.quote,'defer');
});
test('generation authority required; no read when authority is absent or throws',async()=>{
 const f=await fixture();for(const opts of [{read:options.read},{...options,isCurrent:()=>{throw Error('fail');}}]){const r=await run(f,opts);assert.equal(r.history,'cancelled');assert.equal(r.calls,0);}
});
test('deadline returns hold even when injected transport ignores cancellation',async()=>{
 const f=await fixture();let receivedSignal;const r=await run(f,{...options,timeoutMs:10,read:async(p,q,s)=>{receivedSignal=s;return new Promise(()=>{});}});
 assert.equal(r.reason,'READ_DEADLINE_EXCEEDED');assert.equal(r.history,'hold');assert.equal(r.calls,1);assert.equal(r.rows.length,0);assert.equal(receivedSignal.aborted,true);
});
test('observation is bound to the verified base and generation; cancelled response is not displayable',async()=>{
 const f=await fixture(),r=await run(f,options);assert.deepEqual(r.subject,{market:'US',symbol:'SPY',currency:'USD',source:'NH',baseDigest:f.history.digest,baseRevision:2,generation:'g1'});assert.ok(Object.isFrozen(r.subject));
 let active=true;const cancelled=await run(f,{isCurrent:()=>active,read:async(p,q)=>{active=false;return response(p,q);}});assert.equal(cancelled.subject,null);assert.equal(cancelled.quote,'hold');
});
test('later chunk failure withholds earlier successful rows, without automatic fallback',async()=>{
 const f=await fixture();f.calendar.expectedDays=['2026-11-23',...days];let n=0;
 const r=await run(f,{...options,read:async(p,q)=>{if(++n===2)throw Error('failed');return response(p,q);}});
 assert.equal(r.history,'hold');assert.equal(r.calls,2);assert.equal(r.rows.length,0);
});
