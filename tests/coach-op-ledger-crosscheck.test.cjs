'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {createTradeLedger}=require('../server/personal-coach/trade-ledger.cjs');
const {collectTradeWindow}=require('../server/personal-coach/read-only-collector.cjs');
const {syncTradeHistory}=require('../server/personal-coach/incremental-trades.cjs');
const {createIncrementalFifoCache}=require('../server/personal-coach/incremental-fifo-cache.cjs');
const {evaluateFifo}=require('../server/personal-coach/fifo-performance.cjs');
const yes=async()=>true,now=()=>1000,owner='synth-owner',account='synth-account',start=100;
const f=(id,at,side='BUY',listingId='KR:KRX:A')=>({id,at,side,listingId,currency:'KRW',sequence:0,quantity:1,grossMinor:'100',feeMinor:'0',taxMinor:'0'});
const w=(end,proofRef,fills=[])=>({start,end,proofRef,openingFlat:true,fills});
function fixture(){
 const rows=new Map();let tail=Promise.resolve();
 const storage={transaction(fn){
  const task=tail.then(async()=>{
   const candidates=new Map(rows);
   const result=await fn({get:async k=>structuredClone(candidates.get(k)),put:async(k,v)=>candidates.set(k,structuredClone(v))});
   rows.clear();for(const [k,v] of candidates)rows.set(k,v);
   return result;
  });
  tail=task.catch(()=>{});return task;
 }};
 const make=()=>createTradeLedger({storage,authorize:yes,attestWindow:yes,attestCorrection:yes,authorizeAnalysis:yes,now});
 return {rows,storage,make};
}
test('restart, exact duplicate window and renewed proof never block unchanged canonical fills',async()=>{
 const fx=fixture(),l=fx.make(),original=w(200,'proof-a',[f('a',110),f('b',150,'SELL')]);
 a.equal((await l.ingest(owner,account,original)).status,'stored');
 const first=await l.checkpoint(owner,account),r=fx.make();
 const duplicate={...original,proofRef:'proof-b',fills:original.fills.slice().reverse()};
 a.deepEqual(await r.ingest(owner,account,duplicate),{status:'reused',added:0});
 a.deepEqual(await r.checkpoint(owner,account),first);
 a.deepEqual((await r.readForAnalysis(owner,account)).fills,original.fills);
});
test('a stale racing incremental append cannot wrongly block the fresh ledger',async()=>{
 const fx=fixture(),l=fx.make();
 const outer=await syncTradeHistory({ledger:l,owner,account,initialStart:start,end:220,windowMs:120,reviewWindows:0,authorize:yes,attestPages:async()=> 'proof-b',proveOpening:yes,now,readPage:async()=>{
  a.equal((await l.ingest(owner,account,w(200,'proof-a',[f('a',110)]))).status,'stored');
  return {snapshot:'snap',total:1,next:null,fills:[f('a',110)]};
 }});
 a.equal(outer.status,'unavailable');a.equal(outer.reason,'superseded');
 a.equal((await l.checkpoint(owner,account)).status,'available');
 const next=await syncTradeHistory({ledger:fx.make(),owner,account,initialStart:start,end:220,windowMs:120,reviewWindows:0,authorize:yes,attestPages:async()=> 'proof-c',proveOpening:async()=>false,now,readPage:async req=>{
  a.deepEqual([req.start,req.end],[200,220]);return {snapshot:'snap',total:0,next:null,fills:[]};
 }});
 a.equal(next.status,'ready');a.equal((await l.readForAnalysis(owner,account)).end,220);
});
test('collector refuses illegal date values before any page request',async()=>{
 const fx=fixture(),l=fx.make();let reads=0;
 const res=await collectTradeWindow({ledger:l,owner,account,start:10,end:8640000000000001,openingFlat:true,now:()=>8640000000000001,authorize:yes,attestPages:async()=> 'proof',readPage:async()=>{reads++;return {snapshot:'snap',total:0,next:null,fills:[]}}});
 a.deepEqual(res,{status:'unavailable',reason:'CONFIG'});a.equal(reads,0);
});
test('invalid continuation coverage never appends; stable full synthetic pages do',async()=>{
 const fx=fixture(),l=fx.make();
 async function collect(next){
  return collectTradeWindow({ledger:l,owner,account,start,end:200,openingFlat:true,authorize:yes,now,attestPages:async()=> 'proof',readPage:async r=>r.cursor===null?{snapshot:'one',total:2,next:'continue',fills:[f('a',110)]}:next});
 }
 for(const [page,reason] of [[{snapshot:'two',total:2,next:null,fills:[f('b',121)]},'SNAPSHOT_CHANGED'],[{snapshot:'one',total:2,next:null,fills:[]},'COUNT_MISMATCH'],[{snapshot:'one',total:2,next:null,fills:[f('a',110)]},'FILL_SCOPE']]){
  a.deepEqual(await collect(page),{status:'unavailable',reason});
  a.equal((await l.checkpoint(owner,account)).status,'empty');
 }
 a.equal((await collect({snapshot:'one',total:2,next:null,fills:[f('b',121,'SELL')]})).status,'stored');
});
test('attested removal prunes only dead derived listing after restart; unchanged listing still reuses',async()=>{
 const {make,storage,rows}=fixture(),l=make(),fills=[f('b',110,'BUY','KR:KRX:B'),f('c',115),f('d',122,'SELL')],base=w(200,'old-proof',fills);
 await l.ingest(owner,account,base);const before=await l.readForAnalysis(owner,account);
 const run=()=>createIncrementalFifoCache({storage,authorize:yes})(owner,account,before);
 a.equal((await run()).computed,2);a.equal((await run()).reused,2);
 const revised=make(),cp=await revised.checkpoint(owner,account),removed={...base,proofRef:'new-proof',fills:fills.slice(1)};
 a.equal((await revised.refresh(owner,account,removed,cp.windows[0].digest)).status,'corrected');
 const after=await revised.readForAnalysis(owner,account);
 const out=await createIncrementalFifoCache({storage,authorize:yes})(owner,account,after);
 a.equal(out.reused,1);a.equal(out.computed,0);a.deepEqual(out.analysis,evaluateFifo(after));
 const keys=[...rows.keys()];
 const derived=rows.get(keys.find(k=>k.startsWith('personal-coach:derived:')));
 a.deepEqual(derived.entries.map(x=>x[0]),['KR:KRX:A']);
 a.equal(keys.filter(k=>k.includes(':audit:')).length,1);
 a.equal(keys.filter(k=>k.includes(':fill:')).length,3,'keep historical fill tombstone');
});
test('FIFO cache rechecks access after storage lookup before returning analysis or fallback',async()=>{
 let allowed=true;
 const storage={transaction:fn=>fn({get:async()=>{allowed=false},put:async()=>a.fail('revoked projection must not write')})};
 const evalCache=createIncrementalFifoCache({storage,authorize:async()=>allowed});
 const result=await evalCache(owner,account,{status:'available',start,end:200,openingFlat:true,fills:[{...f('x',120),feeMinor:null}]});
 a.deepEqual(result,{analysis:{status:'unavailable',reason:'CACHE_DENIED'},computed:0,reused:0});
});
test('a true conflicting fill remains fail-closed despite a renewed proof',async()=>{
 const {make}=fixture(),l=make();
 a.equal((await l.ingest(owner,account,w(200,'old-proof',[f('x',110)]))).status,'stored');
 a.deepEqual(await l.ingest(owner,account,w(200,'new-proof',[{...f('x',110),grossMinor:'101'}])),{status:'conflict',reason:'WINDOW_CHANGED'});
 a.equal((await l.readForAnalysis(owner,account)).reason,'CONFLICT');
});
