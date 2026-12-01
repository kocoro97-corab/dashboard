'use strict';
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {completeEpisodes,createCoachBridge}=require('../server/personal-coach/coach-bridge.cjs');
const {createTradeLedger}=require('../server/personal-coach/trade-ledger.cjs');
const {openPrivateMarketStore}=require('../server/private-market-sqlite-v1.cjs');
const {create:sessionCreate}=require('../js/invest-coach-session-v1.js');
const T=Date.parse('2026-11-29T13:00:00Z'),start=T-86400000,end=T-1000;
const b={id:'b',listingId:'KR:KRX:123456',currency:'KRW',side:'BUY',at:start+100,sequence:0,quantity:3,grossMinor:'300',feeMinor:'1',taxMinor:'0'};
const s={...b,id:'s',side:'SELL',at:start+200,quantity:1,grossMinor:'120'};
const s2={...s,id:'s2',at:start+300,quantity:2,grossMinor:'250',taxMinor:'1'};
const hist=(fills=[b,s,s2])=>({status:'available',start,end,openingFlat:true,fills});
const windowOf=fills=>({start,end,proofRef:'synthetic-only',openingFlat:true,fills});
async function fixture(t,fills=[b,s,s2],opening=null,useCache=false){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'coach5-')),storage=openPrivateMarketStore(dir);t.after(async()=>{await storage.close();fs.rmSync(dir,{recursive:true,force:true});});const f={owner:'synthetic-owner',account:'synthetic-account',allowed:true,attested:true,clock:T,edits:()=>{}};
 f.opening=opening;
 const ledger=createTradeLedger({storage,authorize:async()=>f.allowed,authorizeAnalysis:async()=>f.allowed,attestWindow:async()=>true,now:()=>f.clock});await ledger.ingest(f.owner,f.account,{...windowOf(fills),openingFlat:opening===null});
 const cache=require('../server/personal-coach/incremental-fifo-cache.cjs').createIncrementalFifoCache({storage,authorize:async()=>f.allowed}); f.cacheStats=[];
 const publish=createCoachBridge({ledger,fifoCache:useCache?async(...args)=>{const result=await cache(...args);f.cacheStats.push([result.computed,result.reused]);return result;}:undefined,attestAdvice:async()=>f.adviceAttested!==false,readOpening:async()=>f.opening,attestOpening:async()=>f.openingAttested!==false,authenticate:async()=>f.owner,resolveAccount:async()=>f.account,authorize:async()=>f.allowed,now:()=>f.clock,attest:async()=>f.attested,readFacts:async(o,ac,x)=>{const facts={revision:x.revision,source:'synthetic',asOf:x.asOf,expiresAt:x.asOf+20000,metadata:x.episodes.map(e=>({id:e.id,decision:{style:'swing',regime:'risk-on',industry:'synthetic',theme:'synthetic',availableAt:e.openAt-1,ref:'synthetic-proof'}})),holdingCoverage:{complete:true,asOf:T},holdings:[]};await f.edits(facts,x);return facts;}});return {f,ledger,publish};}
test('two partial sells become one fully closed position; buy fee not double counted',()=>{const r=completeEpisodes(hist());a.equal(r.episodes.length,1);a.deepEqual(r.episodes[0].indices,[0,1]);a.equal(r.episodes[0].costMinor,301);a.equal(r.episodes[0].feesMinor,3);a.equal(r.episodes[0].netMinor,66);});
test('partial realization of open position cannot silently disappear',()=>a.throws(()=>completeEpisodes(hist([b,s])),/OPEN_PARTIAL/));
test('unknown opening not supported by report bridge',()=>a.throws(()=>completeEpisodes({...hist(),openingFlat:false}),/HISTORY_UNSUPPORTED/));
test('ledger to publisher to memory-only UI session uses exact amount and no private rows',async t=>{const {publish}=await fixture(t);const r=await publish('synthetic-session');a.equal(r.status,'ready');a.equal(r.source,'synthetic');const row=r.report.periods[0].stats.find(x=>x.dimension==='all');a.equal(row.n,1);a.equal(row.netMinor,66);a.equal(row.weightedReturn,66/301);const v=sessionCreate({currentSession:()=> 'generation-a',now:()=>T});a.equal(v.accept(v.begin(),r),true);a.equal(v.getSnapshot().report.periods[0].stats[0].netMinor,66);a.doesNotMatch(JSON.stringify(v.getSnapshot()),/synthetic-account|synthetic-owner|fillIds|tradeRevision|grossMinor/);});
test('metadata manifest missing or duplicate rejected',async t=>{const {f,publish}=await fixture(t);f.edits=x=>x.metadata=[];a.equal((await publish('s')).status,'unavailable');});
test('revision mismatch rejected',async t=>{const {f,publish}=await fixture(t);f.edits=x=>x.revision='stale';a.equal((await publish('s')).status,'unavailable');});
test('independent host attestation required',async t=>{const {f,publish}=await fixture(t);f.attested=false;a.equal((await publish('s')).status,'unavailable');});
test('account switches during facts read rejected',async t=>{const {f,publish}=await fixture(t);f.edits=()=>f.account='other-account';a.equal((await publish('s')).status,'unavailable');});
test('permission revoked while reading facts rejected',async t=>{const {f,publish}=await fixture(t);f.edits=()=>f.allowed=false;a.equal((await publish('s')).status,'unavailable');});
test('expiry during host attestation path rejected',async t=>{const {f,publish}=await fixture(t);f.edits=x=>f.clock=x.expiresAt;a.equal((await publish('s')).status,'unavailable');});
test('conflicting ledger revision during facts read rejected',async t=>{const {f,ledger,publish}=await fixture(t);f.edits=async()=>{await ledger.ingest(f.owner,f.account,windowOf([{...b,feeMinor:'2'},s,s2]));};a.equal((await publish('s')).status,'unavailable');});
test('unmatched holding quantities withheld, never infer complete denominator',async t=>{const {f,publish}=await fixture(t,[b]);f.edits=x=>x.holdings=[{listingId:b.listingId,currency:'KRW',quantity:2,label:'synthetic',valueMinor:1000,quoteAt:T}];const r=await publish('s');a.equal(r.status,'ready');a.deepEqual(r.report.holdings,[]);});
test('verified open position matches holding quantities',async t=>{const {f,publish}=await fixture(t,[b]);f.edits=x=>x.holdings=[{listingId:b.listingId,currency:'KRW',quantity:3,label:'synthetic',valueMinor:1000,quoteAt:T}];const r=await publish('s');a.equal(r.status,'ready');a.equal(r.report.holdings.length,1);});
test('anonymous requests never resolve an account or read the ledger',async()=>{let reads=0;const pub=createCoachBridge({ledger:{readForAnalysis:async()=>{reads++;throw Error('unexpected');}},authenticate:async()=>null,resolveAccount:async()=>{reads++;throw Error('unexpected');},authorize:async()=>true,readFacts:async()=>{reads++;},attest:async()=>true,now:()=>T});a.equal((await pub('s')).status,'unavailable');a.equal(reads,0);});
const {snapshot}=require('../js/page-invest-coach-v1.js');
const plan={listingId:'KR:KRX:654321',currency:'KRW',scope:'new',horizon:'SWING',strategy:'PULLBACK',marketRegime:'RISK_ON',action:'entry-review',observedAt:T-100,validUntil:T+10000,entryLowMinor:'90',entryHighMinor:'100',stopMinor:'80',targetMinor:'130',condition:'synthetic entry',invalidation:'synthetic stop',reason:'synthetic evidence',risk:{listingId:'KR:KRX:654321',currency:'KRW',observedAt:T-100,validUntil:T+10000,entryHighMinor:'100',stopMinor:'80',entryCostPerShareMinor:'1',exitCostPerShareMinor:'1',adverseExitSlippageMinor:'1',cashMinor:'10000',lossBudgetMinor:'230',listingHeadroomMinor:'9000',sectorHeadroomMinor:'9000',policyId:'test'}};
test('V6 partial sale visible separately while incomplete episode analytics withheld',async t=>{const {publish}=await fixture(t,[b,s]);const r=await publish('s');a.equal(r.status,'ready');a.deepEqual(r.report.periods,[]);a.deepEqual(r.report.habits,[]);a.deepEqual(r.report.comparisons,[]);a.equal(r.report.fillSummary[0].netMinor,19);a.equal(r.report.fillSummary[0].sellFills,1);});
const opening={asOf:start,proofRef:'opening-proof',lots:[{lotId:'lot1',listingId:b.listingId,currency:'KRW',quantity:3,costMinor:'301',acquiredAt:start-100}]};
test('V6 verified opening lot supports actual FIFO partial sale',async t=>{const {publish}=await fixture(t,[s],opening);const r=await publish('s');a.equal(r.status,'ready');a.equal(r.report.fillSummary[0].netMinor,19);a.deepEqual(r.report.periods,[]);});
test('V6 unverified opening fails closed',async t=>{const {publish,f}=await fixture(t,[s],opening);f.openingAttested=false;a.equal((await publish('s')).status,'unavailable');});
test('V6 opening changed during fact read invalidates result',async t=>{const {publish,f}=await fixture(t,[s],opening);f.edits=()=>f.opening={...opening,proofRef:'changed'};a.equal((await publish('s')).status,'unavailable');});
test('V6 plans with verified risk and declared preference reach memory session and page',async t=>{const {publish,f}=await fixture(t);f.edits=x=>{x.plans=[plan];x.preferences=[{horizon:'SWING',strategy:'PULLBACK'}]};const r=await publish('s');a.equal(r.status,'ready');a.equal(r.expiresAt,T+10000);const p=r.report.plans[0];a.equal(p.quantity,10);a.equal(p.modeledLossMinor,230);a.equal(p.preferenceMatch,true);a.equal(p.historyN,null);const v=sessionCreate({currentSession:()=> 'generation-a',now:()=>T});a.equal(v.accept(v.begin(),r),true);const snap=v.getSnapshot();a.equal(snapshot(snap,T).phase,'ready');a.equal(snapshot(snap,T).report.plans[0].quantity,10);a.doesNotMatch(JSON.stringify(snap),/synthetic-account|synthetic-owner|lossBudgetMinor|cashMinor|proofRef/);a.equal(snapshot(snap,T+10000).phase,'stale');});
test('V6 no risk data means no quantity',async t=>{const {publish,f}=await fixture(t);f.edits=x=>x.plans=[{...plan,risk:null}];const r=await publish('s');a.equal(r.status,'ready');a.equal(r.report.plans[0].quantity,null);});
test('V6 mismatched risk price and future plan rejected',async t=>{const {publish,f}=await fixture(t);f.edits=x=>x.plans=[{...plan,risk:{...plan.risk,entryHighMinor:'101'}}];a.equal((await publish('s')).status,'unavailable');f.edits=x=>x.plans=[{...plan,observedAt:T+1}];a.equal((await publish('s')).status,'unavailable');});
test('V6 current holding cannot be misclassified as new',async t=>{const {publish,f}=await fixture(t,[b]);f.edits=x=>x.plans=[{...plan,listingId:b.listingId,risk:null}];a.equal((await publish('s')).status,'unavailable');});
test('V6 verified holding response separated from new candidates',async t=>{const {publish,f}=await fixture(t,[b]);f.edits=x=>{x.holdings=[{listingId:b.listingId,currency:'KRW',quantity:3,label:'synthetic',valueMinor:1000,quoteAt:T}];x.plans=[plan,{...plan,listingId:b.listingId,scope:'holding',action:'hold-review',risk:null}]};const r=await publish('s');a.equal(r.status,'ready');a.deepEqual(r.report.plans.map(x=>x.scope),['new','holding']);a.equal(r.report.plans[1].quantity,null);});
test('V6 unauthorized after facts cannot publish new fields',async t=>{const {publish,f}=await fixture(t);f.edits=x=>{x.plans=[plan];f.allowed=false};a.equal((await publish('s')).status,'unavailable');});
test('V6 independently attested personal history used only for matching style and regime',async t=>{const {publish,f}=await fixture(t);f.edits=x=>{x.plans=[plan,{...plan,strategy:'BREAKOUT',risk:null}];x.personalEvidence={labels:[0,1].map(i=>({index:i,strategy:'PULLBACK',horizon:'SWING',marketRegime:'RISK_ON',sessionId:'session'+i,classificationAt:start,entryAt:start+100})),policy:{policyId:'test',minClosedFills:2,minSessions:2},observedAt:T,validUntil:T+9000,proofRef:'synthetic-only'}};const r=await publish('s');a.equal(r.status,'ready');a.equal(r.report.plans[0].historyN,2);a.equal(r.report.plans[0].historyReturn,.2192);a.equal(r.report.plans[1].historyN,null);a.equal(r.expiresAt,T+9000);});
test('V6 advice requires dedicated evidence attestation',async t=>{const {publish,f}=await fixture(t);f.edits=x=>x.plans=[plan];f.adviceAttested=false;a.equal((await publish('s')).status,'unavailable');});
test('independent V6: insufficient inventory preserves realized report but does not assert any new plan',async t=>{
 const {f,publish}=await fixture(t);f.edits=x=>{x.holdingCoverage.complete=false;x.plans=[plan];};
 const r=await publish('s');a.equal(r.status,'ready');a.equal(r.report.fillSummary[0].netMinor,66);a.deepEqual(r.report.plans,[]);a.match(r.report.warnings.join(' '),/보유현황/);
});
test('independent V6: old inventory does not establish that a listing is available for new investment',async t=>{
 const {f,publish}=await fixture(t);f.edits=x=>{x.holdingCoverage.asOf=T-1800000;x.plans=[plan];};
 const r=await publish('s');a.equal(r.status,'ready');a.deepEqual(r.report.plans,[]);
});
test('independent V6: plan publication expires at inventory evidence boundary',async t=>{
 const {f,publish}=await fixture(t);f.edits=x=>{x.holdingCoverage.asOf=T-1799990;x.plans=[plan];};
 const r=await publish('s');a.equal(r.status,'ready');a.equal(r.report.plans.length,1);a.equal(r.expiresAt,T+10);
});
test('independent V6: alternative funded entries do not reuse shared cash or risk for additive sizes',async t=>{
 const {f,publish}=await fixture(t);const id='KR:KRX:987654';
 f.edits=x=>{x.plans=[plan,{...plan,listingId:id,risk:{...plan.risk,listingId:id}}];};
 const r=await publish('s');a.equal(r.status,'ready');a.equal(r.report.plans.length,2);
 for(const p of r.report.plans)a.deepEqual([p.quantity,p.plannedCostMinor,p.modeledLossMinor],[null,null,null]);
 a.match(r.report.warnings.join(' '),/배분/);
});
test('independent V6: one candidate and independently unrecognized preference preserve the exact budget ceiling',async t=>{
 const {f,publish}=await fixture(t);f.edits=x=>{x.plans=[plan];x.preferences=[{horizon:'DAY',strategy:'PULLBACK'}];};
 const r=await publish('s'),p=r.report.plans[0];a.equal(p.preferenceMatch,false);a.deepEqual([p.quantity,p.plannedCostMinor,p.modeledLossMinor],[10,1010,230]);
});
test('independent V6: historical personalization arriving after the publication cutoff is not included',async t=>{
 const {f,publish}=await fixture(t);
 f.edits=(x)=>{f.clock=T+1;x.plans=[plan];x.personalEvidence={labels:[0,1].map(i=>({index:i,strategy:'PULLBACK',horizon:'SWING',marketRegime:'RISK_ON',sessionId:'session'+i,classificationAt:start,entryAt:start+100})),policy:{policyId:'test',minClosedFills:2,minSessions:2},observedAt:T+1,validUntil:T+9000,proofRef:'synthetic-only'};};
 const r=await publish('s');a.equal(r.status,'ready');a.equal(r.report.plans[0].historyN,null);a.equal(r.report.plans[0].historyReturn,null);
});
test('independent V6: attested opening inventory, partial sale and remaining cover enter the correct display cohort',async t=>{
 const open={asOf:start,proofRef:'independent-opening',lots:[{lotId:'opening-independent',listingId:b.listingId,currency:'KRW',quantity:10,costMinor:'10000',acquiredAt:start-100}]};
 const {f,publish}=await fixture(t,[{...s,quantity:4,grossMinor:'4800',feeMinor:'40'}],open);
 f.edits=x=>{x.holdings=[{listingId:b.listingId,currency:'KRW',quantity:6,label:'synthetic',valueMinor:6000,quoteAt:T}];};
 const r=await publish('s');a.equal(r.status,'ready');a.deepEqual(r.report.fillSummary,[{currency:'KRW',sellFills:1,wins:1,losses:0,flat:0,netMinor:760,matchedCostMinor:4000}]);
 a.equal(r.report.holdings.length,1);a.deepEqual(r.report.periods,[]);a.deepEqual(r.report.habits,[]);a.deepEqual(r.report.comparisons,[]);
});
test('independent V6: qualified listing and quote currency must agree before displaying prices',async t=>{
 const {f,publish}=await fixture(t);f.edits=x=>{x.plans=[{...plan,currency:'USD',risk:null}];};
 a.equal((await publish('s')).status,'unavailable');
});
test('independent V6: unknown sizing is not a zero or a suggested order',async t=>{
 const {f,publish}=await fixture(t);f.edits=x=>{x.plans=[{...plan,risk:{...plan.risk,cashMinor:null}}];};
 const r=await publish('s'),p=r.report.plans[0];a.deepEqual([p.quantity,p.plannedCostMinor,p.modeledLossMinor],[null,null,null]);
 f.edits=x=>{x.plans=[{...plan,risk:{...plan.risk,cashMinor:'0'}}];};
 const c=(await publish('s')).report.plans[0];a.deepEqual([c.quantity,c.plannedCostMinor,c.modeledLossMinor],[0,0,0]);
});
test('op04 attested shared budget reaches browser with two distinct funded candidates',async t=>{
 const {f,publish}=await fixture(t);let snapshotProof;
 const id='KR:KRX:654322';
 f.edits=(x,ctx)=>{x.plans=[{...plan,risk:null},{...plan,listingId:id,risk:null}];x.sharedRisk={revision:ctx.revision,policyId:'test',proofRef:'private-budget-proof',observedAt:T,validUntil:T+10000,currencies:[{currency:'KRW',cashMinor:'1515',lossBudgetMinor:'345'}],listings:x.plans.map(p=>({listingId:p.listingId,currency:p.currency,sector:'S',headroomMinor:'1010'})),sectors:[{currency:'KRW',sector:'S',headroomMinor:'1515'}],candidates:x.plans.map(p=>({listingId:p.listingId,currency:p.currency,scope:p.scope,horizon:p.horizon,strategy:p.strategy,entryCostPerShareMinor:'1',exitCostPerShareMinor:'1',adverseExitSlippageMinor:'1'}))};};
 const r=await publish('s');a.equal(r.status,'ready');a.equal(r.report.allocationBasis,'shared-conditional');a.deepEqual(r.report.plans.map(p=>p.quantity),[10,5]);
 const v=sessionCreate({currentSession:()=> 'generation-a',now:()=>T});a.equal(v.accept(v.begin(),r),true);const snap=v.getSnapshot();a.deepEqual(snapshot(snap,T).report.plans.map(p=>p.quantity),[10,5]);a.doesNotMatch(JSON.stringify(snap),/private-budget-proof|cashMinor|lossBudgetMinor|headroomMinor/);
 // No valid shared marker: existing multi-candidate suppression stays in effect.
 delete snap.report.allocationBasis;a.deepEqual(snapshot(snap,T).report.plans.map(p=>p.quantity),[null,null]);
});
test('op04 missing shared revision invalidates all candidate sizes including legacy single plan',async t=>{
 const {f,publish}=await fixture(t);f.edits=x=>{x.plans=[plan];x.sharedRisk={revision:'wrong'};};const r=await publish('s');a.equal(r.status,'ready');a.equal(r.report.plans[0].quantity,null);a.equal(r.report.allocationBasis,undefined);
});

test('OP05 bridge reuses durable FIFO while fresh facts and attestation still run',async t=>{const {publish,f}=await fixture(t,[b,s,s2],null,true);let facts=0;f.edits=()=>facts++;const r=await publish('s');const r2=await publish('s');a.equal(r.status,'ready');a.deepEqual(r2,r);a.deepEqual(f.cacheStats,[[1,0],[0,1]]);a.equal(facts,2);f.attested=false;a.equal((await publish('s')).status,'unavailable');});
