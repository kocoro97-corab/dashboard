'use strict';
// Synthetic NH adapter + real existing private SQLite store. No live API calls.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createHash}=require('node:crypto');
const {createAccountTradeService}=require('../server/personal-coach/account-trade-service.cjs');
const {openPrivateMarketStore}=require('../server/private-market-sqlite-v1.cjs');
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const T=Date.parse('2026-12-10T00:00:00Z'),start=T-10000;
const buy={id:'synthetic-buy',listingId:'KR:KRX:123456',currency:'KRW',side:'BUY',at:start+100,sequence:0,quantity:2,grossMinor:'200',feeMinor:'2',taxMinor:'0'};
const sell={...buy,id:'synthetic-sell',side:'SELL',at:start+3100,grossMinor:'260',taxMinor:'1'};
function fixture(t){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'trade-service-'));let store=openPrivateMarketStore(directory);
 const state={scope:{owner:'synthetic-owner',account:'synthetic-account-a',generation:'g1'},denied:new Set(),contract:true,correction:true,opening:true,end:T-1000,rows:[buy,sell],reads:[],proofs:new Map(),hook:null,factsHook:null,editFacts:null,clock:T+1000,fillReads:0};
 const storage={transaction:fn=>store.transaction(tx=>fn({...tx,get:async k=>{if(k.includes(':fill:'))state.fillReads++;return tx.get(k);}}))};
 const provider={verifyContract:async()=>state.contract,
  readPage:async(scope,request)=>{
   state.reads.push({account:scope.account,start:request.start});if(state.hook)await state.hook();
   const fills=(state.accountRows?.[scope.account]??(scope.account==='synthetic-account-a'?state.rows:[])).filter(f=>f.at>=request.start&&f.at<request.end);
   return {snapshot:'synthetic-snapshot',total:fills.length,fills,next:null};
  },
  attestPages:async(scope,proof)=>{const ref=sha(proof);state.proofs.set(ref,sha({start:proof.start,end:proof.end,openingFlat:proof.openingFlat,fills:proof.fills}));return ref;},
  attestWindow:async(scope,w)=>state.proofs.get(w.proofRef)===sha({start:w.start,end:w.end,openingFlat:w.openingFlat,fills:w.fills}),
  attestCorrection:async()=>{if(state.correctionHook)await state.correctionHook();return state.correction;},proveOpening:async()=>state.opening};
 const service=createAccountTradeService({storage,provider,now:()=>state.clock,
  resolveScope:async session=>session==='synthetic-session'?state.scope:null,
  authorize:async(scope,op)=>{if(state.authHook)await state.authHook(op);return !state.denied.has(op);},
  loadPolicy:async()=>({initialStart:start,end:state.end,windowMs:3000,reviewWindows:2,maxWindows:10}),
  facts:{readFacts:async(scope,input)=>{
   if(state.factsHook)await state.factsHook();
   const value={revision:input.revision,source:'synthetic',asOf:input.asOf,expiresAt:input.asOf+20000,metadata:input.episodes.map(e=>({id:e.id,decision:{style:'swing',regime:'risk-on',industry:'synthetic',theme:'synthetic',availableAt:e.openAt-1,ref:'synthetic-proof'}})),holdingCoverage:{complete:true,asOf:T+1000},holdings:[]};
   if(state.editFacts)state.editFacts(value);return value;
  },attest:async()=>true,attestAdvice:async()=>true}
 });
 t.after(async()=>{await store.close();fs.rmSync(directory,{recursive:true,force:true});});
 return {state,service,reopen:async()=>{await store.close();store=openPrivateMarketStore(directory);},count:async()=>storage.transaction(async tx=>{
  const key='personal-coach:v1:'+sha([state.scope.owner,state.scope.account]);return (await tx.get(key))?.windows.length??0;
 })};
}
test('initial paged collection persists through close/reopen and reaches V6 FIFO report',async t=>{
 const {service,reopen,count}=fixture(t),r=await service.sync('synthetic-session');
 assert.equal(r.status,'ready');assert.equal(r.changedWindows,3);assert.equal(await count(),3);
 await reopen();const report=await service.report('synthetic-session');
 assert.equal(report.status,'ready');assert.equal(report.report.fillSummary[0].netMinor,55);
 assert.doesNotMatch(JSON.stringify(report),/synthetic-account|synthetic-owner|synthetic-buy|proofRef|grossMinor/);
});
test('repeat sync rechecks only recent correction windows and reuses unchanged facts',async t=>{
 const {service,state}=fixture(t);await service.sync('synthetic-session');state.reads=[];
 const r=await service.sync('synthetic-session');assert.equal(r.changedWindows,0);
 assert.deepEqual(state.reads.map(x=>x.start),[start+3000,start+6000]);
});
test('new window appends without re-reading the initial history',async t=>{
 const {service,state,count}=fixture(t);await service.sync('synthetic-session');state.reads=[];state.end=T;
 const r=await service.sync('synthetic-session');assert.equal(r.status,'ready');assert.equal(r.changedWindows,1);assert.equal(await count(),4);
 assert.deepEqual(state.reads.map(x=>x.start),[start+3000,start+6000,start+9000]);
});
test('independently attested correction updates FIFO report; no full history reload',async t=>{
 const {service,state}=fixture(t);await service.sync('synthetic-session');state.rows=[buy,{...sell,grossMinor:'280'}];
 const r=await service.sync('synthetic-session');assert.equal(r.changedWindows,1);assert.equal(r.dirtyFrom,start+3000);
 assert.equal((await service.report('synthetic-session')).report.fillSummary[0].netMinor,75);
});
test('correction privilege is separate from collection/storage permission',async t=>{
 const {service,state}=fixture(t);await service.sync('synthetic-session');state.denied.add('TRADE_HISTORY_CORRECT');state.rows=[buy,{...sell,grossMinor:'280'}];
 assert.equal((await service.sync('synthetic-session')).status,'unavailable');assert.equal((await service.report('synthetic-session')).status,'unavailable');
});
test('account is host-resolved; caller scope cannot redirect collection or read another account',async t=>{
 const {service,state}=fixture(t);await service.sync('synthetic-session',{account:'attacker',owner:'attacker'});
 assert.ok(state.reads.every(x=>x.account==='synthetic-account-a'));state.scope={...state.scope,account:'synthetic-account-b',generation:'g2'};
 assert.equal((await service.report('synthetic-session')).status,'unavailable');
 assert.equal((await service.sync('synthetic-session')).status,'ready');
 assert.equal((await service.report('synthetic-session')).report.fillSummary.length,0);
});
test('unverified provider contract prevents any page request or ledger write',async t=>{
 const {service,state,count}=fixture(t);state.contract=false;
 assert.equal((await service.sync('synthetic-session')).reason,'PROVIDER_CONTRACT_UNVERIFIED');assert.equal(state.reads.length,0);assert.equal(await count(),0);
});
test('history read, storage and coach analysis permissions are independent',async t=>{
 const {service,state,count}=fixture(t);state.denied.add('TRADE_HISTORY_STORE');assert.equal((await service.sync('synthetic-session')).reason,'DENIED');assert.equal(await count(),0);
 state.denied.clear();await service.sync('synthetic-session');state.denied.add('COACH_ANALYSIS_READ');assert.equal((await service.report('synthetic-session')).reason,'DENIED');
 state.denied.clear();state.denied.add('TRADE_HISTORY_READ');assert.equal((await service.sync('synthetic-session')).reason,'DENIED');
});
test('account generation changes during provider read prevent ingest',async t=>{
 const {service,state,count}=fixture(t);state.hook=()=>{state.scope={...state.scope,generation:'g2'};};
 assert.equal((await service.sync('synthetic-session')).status,'unavailable');assert.equal(await count(),0);
});
test('cancellation during provider read prevents ingest',async t=>{
 const {service,state,count}=fixture(t),ctrl=new AbortController();state.hook=()=>ctrl.abort();
 assert.equal((await service.sync('synthetic-session',{signal:ctrl.signal})).status,'unavailable');assert.equal(await count(),0);
});
test('revocation during facts read prevents publishing a stale authorized report',async t=>{
 const {service,state}=fixture(t);await service.sync('synthetic-session');state.factsHook=()=>state.denied.add('COACH_ANALYSIS_READ');
 assert.equal((await service.report('synthetic-session')).status,'unavailable');
});
test('concurrent sync shares per-account busy guard; it cannot duplicate work',async t=>{
 const {service,state}=fixture(t);let resume,entered;const waiting=new Promise(r=>entered=r);
 state.hook=async()=>{entered();await new Promise(r=>resume=r);state.hook=null;};
 const first=service.sync('synthetic-session');await waiting;assert.equal((await service.sync('synthetic-session')).status,'busy');resume();
 assert.equal((await first).status,'ready');assert.equal(state.reads.length,3);
});
test('missing opening coverage and unauthenticated sessions fail closed',async t=>{
 const {service,state,count}=fixture(t);state.opening=null;
 assert.equal((await service.sync('synthetic-session')).reason,'OPENING_UNKNOWN');assert.equal(await count(),0);
 assert.equal((await service.sync('unknown-session')).reason,'DENIED');
});
test('existing holding strategy is linked to proven remaining fills without order sizing',async t=>{
 const {service,state}=fixture(t);state.rows=[buy,{...sell,quantity:1,grossMinor:'130'}];
 state.editFacts=f=>{
  f.holdings=[{listingId:buy.listingId,currency:'KRW',quantity:1,label:'synthetic',valueMinor:100,quoteAt:T+1000}];
  f.plans=[{listingId:buy.listingId,currency:'KRW',scope:'holding',horizon:'SWING',strategy:'PULLBACK',marketRegime:'RISK_ON',action:'hold-review',observedAt:T,validUntil:T+10000,entryLowMinor:'100',entryHighMinor:'101',stopMinor:'80',targetMinor:'130',condition:'synthetic condition',invalidation:'synthetic invalidation',reason:'synthetic evidence',risk:null}];
 };
 await service.sync('synthetic-session');const r=await service.report('synthetic-session');
 assert.equal(r.status,'ready');assert.equal(r.report.holdings.length,1);assert.equal(r.report.plans[0].action,'hold-review');assert.equal(r.report.plans[0].quantity,null);
});
test('provider exception messages never leak through the service boundary',async t=>{
 const {service,state,count}=fixture(t);state.hook=()=>{throw Error('synthetic-secret-do-not-expose');};
 const r=await service.sync('synthetic-session');assert.equal(r.status,'unavailable');assert.doesNotMatch(JSON.stringify(r),/synthetic-secret/);assert.equal(await count(),0);
});
test('revoking correction permission during attestation prevents replacement',async t=>{
 const {service,state}=fixture(t);await service.sync('synthetic-session');state.rows=[buy,{...sell,grossMinor:'280'}];
 state.correctionHook=()=>state.denied.add('TRADE_HISTORY_CORRECT');
 assert.equal((await service.sync('synthetic-session')).status,'unavailable');assert.equal((await service.report('synthetic-session')).status,'unavailable');
});
test('authenticated history is paginated and exposes only normalized current fills',async t=>{
 const {service}=fixture(t);await service.sync('synthetic-session');const first=await service.history('synthetic-session',{pageSize:1});
 assert.equal(first.status,'ready');assert.equal(first.nextOffset,1);assert.equal(first.rows[0].priceMinor,null);
 const second=await service.history('synthetic-session',{offset:1,pageSize:1,revision:first.revision});
 assert.equal(second.rows[0].side,'SELL');assert.equal(second.nextOffset,null);assert.doesNotMatch(JSON.stringify(second),/synthetic-owner|synthetic-account|proofRef/);
});
test('history revision pins prevent mixing pre-correction and corrected pages',async t=>{
 const {service,state}=fixture(t);await service.sync('synthetic-session');const first=await service.history('synthetic-session',{pageSize:1});
 state.rows=[buy,{...sell,grossMinor:'280'}];await service.sync('synthetic-session');
 assert.equal((await service.history('synthetic-session',{offset:1,revision:first.revision})).reason,'REVISION_CHANGED');
});
test('history rejects invalid pages, other accounts and revoked access',async t=>{
 const {service,state}=fixture(t);await service.sync('synthetic-session');
 for(const args of [{offset:1},{offset:-1},{pageSize:101}])assert.equal((await service.history('synthetic-session',args)).reason,'PAGE_INVALID');
 assert.equal((await service.history('bad-session')).reason,'DENIED');
 state.scope={...state.scope,account:'synthetic-account-b',generation:'g2'};assert.equal((await service.history('synthetic-session')).reason,'NO_HISTORY');
 state.denied.add('COACH_ANALYSIS_READ');assert.equal((await service.history('synthetic-session')).reason,'DENIED');
});
test('pages and filter changes reuse the verified snapshot; only checkpoint metadata is read',async t=>{
 const {service,state}=fixture(t);await service.sync('synthetic-session');state.fillReads=0;
 const first=await service.history('synthetic-session',{pageSize:1});assert.equal(state.fillReads,2);
 await service.history('synthetic-session',{offset:1,pageSize:1,revision:first.revision});assert.equal(state.fillReads,2);
 const sellOnly=await service.history('synthetic-session',{filters:{side:'SELL',market:'KR',from:start+3000,to:T,listingId:buy.listingId}});assert.equal(sellOnly.total,1);assert.equal(sellOnly.rows[0].side,'SELL');assert.equal(state.fillReads,2);
 assert.equal((await service.history('synthetic-session',{offset:1,revision:first.revision,filters:{side:'SELL'}})).reason,'REVISION_CHANGED');
});
test('expired or explicitly invalidated history snapshots are revalidated from existing storage',async t=>{
 const {service,state}=fixture(t);await service.sync('synthetic-session');state.fillReads=0;await service.history('synthetic-session');assert.equal(state.fillReads,2);
 state.clock+=30001;await service.history('synthetic-session');assert.equal(state.fillReads,4);service.invalidate('synthetic-session');await service.history('synthetic-session');assert.equal(state.fillReads,6);
});
test('invalid filters fail before any full ledger read',async t=>{
 const {service,state}=fixture(t);await service.sync('synthetic-session');state.fillReads=0;
 for(const filters of [{side:'ORDER'},{market:'EU'},{from:10,to:1},{owner:'other'},{listingId:'<img>'}])assert.equal((await service.history('synthetic-session',{filters})).reason,'FILTER_INVALID');assert.equal(state.fillReads,0);
});
test('account FIFO, currency and costs remain separate even with identical fill ids',async t=>{
 const {service,state}=fixture(t);await service.sync('synthetic-session');const kr=await service.report('synthetic-session');
 state.scope={...state.scope,account:'synthetic-account-b',generation:'g2'};state.accountRows={'synthetic-account-b':[{...buy,listingId:'US:XNAS:MOCK',currency:'USD'},{...sell,listingId:'US:XNAS:MOCK',currency:'USD',grossMinor:'560'}]};
 await service.sync('synthetic-session');const us=await service.report('synthetic-session');assert.equal(kr.report.fillSummary[0].currency,'KRW');assert.equal(us.report.fillSummary[0].currency,'USD');assert.equal(kr.report.fillSummary[0].netMinor,55);assert.equal(us.report.fillSummary[0].netMinor,355);
 const history=await service.history('synthetic-session',{filters:{market:'KR'}});assert.equal(history.total,0);
});
test('another account cannot inherit a proven flat opening or known costs',async t=>{
 const {service,state}=fixture(t);await service.sync('synthetic-session');assert.equal((await service.report('synthetic-session')).status,'ready');
 state.scope={...state.scope,account:'synthetic-account-b',generation:'g2'};state.opening=false;state.accountRows={'synthetic-account-b':[{...buy,feeMinor:null},{...sell,feeMinor:null}]};
 await service.sync('synthetic-session');assert.equal((await service.report('synthetic-session')).status,'unavailable');
});

test('correction during cached page authorization cannot publish the superseded revision',async t=>{
 const {service,state}=fixture(t);await service.sync('synthetic-session');
 const first=await service.history('synthetic-session',{pageSize:1});assert.equal(first.status,'ready');
 let calls=0;state.authHook=async op=>{
  if(op==='COACH_ANALYSIS_READ'&&++calls===2){
   state.authHook=null;state.rows=[buy,{...sell,grossMinor:'280'}];
   assert.equal((await service.sync('synthetic-session')).status,'ready');
  }
 };
 const second=await service.history('synthetic-session',{offset:1,pageSize:1,revision:first.revision});
 assert.equal(second.reason,'REVISION_CHANGED');assert.equal(second.rows,undefined);
 const refreshed=await service.history('synthetic-session');assert.equal(refreshed.status,'ready');assert.equal(refreshed.rows[1].grossMinor,'280');
});
test('explicit invalidation during cached page authorization prevents late publication',async t=>{
 const {service,state}=fixture(t);await service.sync('synthetic-session');
 const first=await service.history('synthetic-session',{pageSize:1});
 let calls=0;state.authHook=async op=>{
  if(op==='COACH_ANALYSIS_READ'&&++calls===2){state.authHook=null;service.invalidate('synthetic-session');}
 };
 const second=await service.history('synthetic-session',{offset:1,pageSize:1,revision:first.revision});
 assert.equal(second.reason,'REVISION_CHANGED');assert.equal(second.rows,undefined);
 assert.equal((await service.history('synthetic-session')).status,'ready');
});
