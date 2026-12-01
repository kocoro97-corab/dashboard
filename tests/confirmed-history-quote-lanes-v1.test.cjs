const {test}=require('node:test'),assert=require('node:assert/strict');
const {decide}=require('../js/confirmed-history-quote-lanes-v1');
const archive=require('../js/final-public-ohlcv-record-v1');
const policy=require('../js/final-daily-revision-v2');
if(!globalThis.crypto)globalThis.crypto=require('node:crypto').webcrypto;
const now=Date.parse('2026-11-27T16:00:00Z');
async function fixture(){
 const scope={market:'US',symbol:'SPY',currency:'USD',source:'NH',quoteSource:'Yahoo'};
 const history=await archive.canonical({market:'US',instrument:'SPY',currency:'USD',source:'NH',basis:'raw',adjustmentVersion:'a1',revision:2,rows:['2026-11-24','2026-11-25'].map(day=>({day,open:100,high:105,low:98,close:103,volume:1000}))});
 const receipt={verified:true,subject:policy.scope(history),digest:history.digest,revision:2,basis:'raw',adjustmentVersion:'a1',tradingDays:history.rows.map(r=>r.day)};
 const revision={verified:true,market:'US',symbol:'SPY',source:'NH',baseDigest:history.digest,baseRevision:2,currentRevision:2,basis:'raw',adjustmentVersion:'a1'};
 const calendar={verified:true,market:'US',state:'regular',sessionId:'US-2026-11-27-core',asOf:'2026-11-27',latestCompletedDay:'2026-11-25',expectedDays:receipt.tradingDays};
 const quote={market:'US',symbol:'SPY',currency:'USD',source:'Yahoo',sessionId:calendar.sessionId,session:'regular',price:104,observedAt:now-1000,receivedAt:now-500};
 return {scope,history,receipt,revision,calendar,quote,now,providerCanRange:true};
}
test('confirmed history survives ordinary TTL expiry; fresh quote reused independently',async()=>{const f=await fixture();const r=await decide(f);assert.equal(r.history,'reuse');assert.equal(r.quote,'reuse');assert.deepEqual(r.queries,[]);});
test('expired quote only refreshes quote',async()=>{const f=await fixture();f.quote.observedAt=now-30000;const r=await decide(f);assert.equal(r.history,'reuse');assert.equal(r.quote,'refresh-quote');});
test('new completed day requests only delta; quote remains independent',async()=>{const f=await fixture();f.calendar.latestCompletedDay='2026-11-27';f.calendar.expectedDays=[...f.calendar.expectedDays,'2026-11-27'];f.revision.currentRevision=3;const r=await decide(f);assert.equal(r.history,'delta');assert.equal(r.quote,'reuse');assert.deepEqual(r.queries,[{market:'US',symbol:'SPY',start:'2026-11-27',end:'2026-11-27'}]);assert.equal(r.canonical,false);});
test('holiday or closed session defers quote but keeps verified history',async()=>{const f=await fixture();f.calendar.state='closed';const r=await decide(f);assert.equal(r.history,'reuse');assert.equal(r.quote,'defer');});
test('unverified calendar cannot suppress either lane as current',async()=>{const f=await fixture();f.calendar.verified=false;const r=await decide(f);assert.equal(r.history,'hold');assert.equal(r.quote,'hold');});
test('source revision advance with no missing days requires correction review',async()=>{const f=await fixture();f.revision.currentRevision=3;const r=await decide(f);assert.equal(r.history,'review');assert.equal(r.reason,'CORRECTION_SCOPE_UNVERIFIED');});
test('manual checks revision without downloading full history',async()=>{const f=await fixture();f.manual=true;let r=await decide(f);assert.equal(r.history,'check-revision');assert.equal(r.quote,'refresh-quote');f.revision.manualChecked=true;r=await decide(f);assert.equal(r.history,'reuse');assert.deepEqual(r.queries,[]);});
test('tampered OHLCV or wrong receipt cannot authorize reuse',async()=>{const f=await fixture();f.history={...f.history,rows:f.history.rows.map(r=>({...r,close:101}))};assert.equal((await decide(f)).history,'hold');const g=await fixture();g.receipt.digest='0'.repeat(64);assert.equal((await decide(g)).history,'hold');});
test('regressed revision and adjustment change never replace history',async()=>{const f=await fixture();f.revision.currentRevision=1;assert.equal((await decide(f)).history,'hold');f.revision.currentRevision=3;f.revision.basis='split-adjusted';assert.equal((await decide(f)).history,'review');});
test('quote wrong session, future time, wrong source or extended not eligible cannot be reused',async()=>{for(const change of [{sessionId:'old'},{receivedAt:now+1},{source:'other'},{price:0}]){const f=await fixture();Object.assign(f.quote,change);assert.equal((await decide(f)).quote,'refresh-quote');}const f=await fixture();f.calendar.state='extended';assert.equal((await decide(f)).quote,'defer');});
test('unavailable range and unknown revision do not trigger full history',async()=>{const f=await fixture();f.calendar.latestCompletedDay='2026-11-27';f.calendar.expectedDays=[...f.calendar.expectedDays,'2026-11-27'];f.providerCanRange=false;assert.equal((await decide(f)).history,'hold');f.revision.verified=false;assert.deepEqual((await decide(f)).queries,[]);});
test('Korean completed-day history and quotes are evaluated independently of US calendar',async()=>{
 const f=await fixture();f.scope={market:'KR',symbol:'005930.KS',currency:'KRW',source:'NH',quoteSource:'Yahoo'};
 f.history=await archive.canonical({...f.history,market:'KR',instrument:'005930.KS',currency:'KRW'});
 f.receipt={...f.receipt,subject:policy.scope(f.history),digest:f.history.digest};
 f.revision={...f.revision,market:'KR',symbol:'005930.KS',baseDigest:f.history.digest};
 f.calendar={...f.calendar,market:'KR',sessionId:'KR-2026-11-27-closed',state:'closed'};
 const r=await decide(f);assert.equal(r.history,'reuse');assert.equal(r.quote,'defer');
 f.calendar.market='US';assert.equal((await decide(f)).history,'hold');
});
test('asynchronous digest verification snapshots revision and calendar inputs',async()=>{
 const f=await fixture();const pending=decide(f);f.revision.currentRevision=999;f.calendar.latestCompletedDay='2026-11-27';f.calendar.expectedDays.push('2026-11-27');f.receipt.digest='0'.repeat(64);
 const r=await pending;assert.equal(r.history,'reuse');assert.deepEqual(r.queries,[]);
});
