'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {createPerformancePublisher,auditExecutionEvidence}=require('../server/strategy-review/performance-publisher.cjs');
const {seal,evaluate}=require('../server/strategy-review/strategy-review.cjs');
const {sealIntraday,evaluateIntraday}=require('../server/strategy-review/intraday-review.cjs');
const {sealCohort,contextDigest}=require('../server/strategy-review/cohort-review.cjs');
const P=require('../js/strategy-performance-v1.js');
const from=Date.parse('2026-01-05T00:00:00Z'),to=Date.parse('2026-01-10T00:00:00Z'),asOf=Date.parse('2026-01-15T00:00:00Z');
function item(i,{intraday=false,unfilled=false,pending=false}={}){
 const at=from+i*86400000,context={regime:'risk-on',role:'leader',industry:'tech',theme:'chips',refId:'ctx',availableAt:at-1};
 const plan={id:'id'+i,listingId:'KR:KRX:'+String(i+1).padStart(6,'0'),market:'KR',currency:'KRW',mode:intraday?'intraday':'swing',intent:'candidate',strategyVersion:'v1',recordedAt:at,evidenceCutoff:at-1,evidenceRefs:[{id:'ctx',sha256:contextDigest(context),availableAt:at-1}],horizon:1,stop:90,target:110,buyCostBps:10,sellCostBps:20};
 const openAt=at+(intraday?60000:86400000),closeAt=openAt+(intraday?60000:23400000),day=new Date(openAt).toISOString().slice(0,10),session={day,market:'KR',openAt,closeAt};
 const common={listingId:plan.listingId,currency:'KRW',open:unfilled?110:100,high:unfilled?112:105,low:95,close:104,availableAt:closeAt,final:true};
 let snapshot,result,proof;
 if(intraday){snapshot=sealIntraday({...plan,intervalMinutes:1,trigger:{kind:'immediate',level:null,minVolume:0,minTurnover:0},quantity:1,maxParticipationBps:1000,buySlippageBps:10,sellSlippageBps:20,entryDeadline:closeAt});proof={session,bars:pending?[]:[{...common,openAt,closeAt,volume:1000,turnover:null}],asOf,calendarVerified:true,priceBasisVerified:true,analysisAllowed:true};result=evaluateIntraday(snapshot,proof);}
 else{snapshot=seal(plan);proof={sessions:[session],bars:pending?[]:[{...common,day}],asOf,calendarVerified:true,priceBasisVerified:true};result=evaluate(snapshot,proof);}
 return {snapshot,context,result,proof};
}
function fixture(items=[item(0),item(1)],policy={}){
 const manifest=sealCohort({studyId:'s1',policyVersion:'p1',from,to,minClosed:2,minDays:2,minSymbols:2,stressBps:10,entries:items.map(({snapshot,context})=>({snapshot,context})),...policy});
 return {manifest,results:items.map(x=>x.result),proofs:Object.fromEntries(items.map(x=>[x.result.id,x.proof])),validUntil:asOf+60000};
}
function host(bundle,over={}){return createPerformancePublisher({authenticate:async s=>s==='test-session'?'fixture-owner':null,resolveStudy:async owner=>{a.equal(owner,'fixture-owner');return bundle;},authorizeView:async()=>true,attestManifest:async()=>true,attestResult:async()=>true,now:()=>asOf,...over});}
const run=(bundle,over)=>host(bundle,over)('test-session');
const unavailable=async(b,o)=>a.deepEqual(await run(b,o),{schemaVersion:1,status:'unavailable'});
test('actual V4 swing results -> Coro UI: consistent net, dates, minimal fields and no capital claim',async()=>{const b=fixture(),r=await run(b);a.equal(r.status,'ready');a.equal(r.source,'backtest');a.equal(r.records.length,2);a.equal(r.records[0].netReturn,b.results[0].netReturn);a.equal(r.records[0].exitAt,new Date(b.proofs.id0.bars[0].availableAt).toISOString());a.equal(r.records[0].capitalBasisVerified,false);a.equal(r.records[0].capitalReturn,null);a.equal(r.expiresAt,new Date(asOf+30000).toISOString());a.ok(!JSON.stringify(r).includes('fixture-owner'));a.ok(!JSON.stringify(r).includes('evidenceRefs'));const x=P.summarize(r.records,{},r.reviewPolicy);a.equal(x.assessment,'descriptive-only');a.equal(x.avgNetReturn,b.results[0].netReturn);a.equal(x.realizedMaxDrawdown,null);a.equal(x.byTheme[0].avgNetReturn,x.avgNetReturn);a.equal(x.byRole[0].key,'leader');});
test('intraday same bar is a modeled outcome, no second slippage debit',async()=>{const b=fixture([item(0,{intraday:true}),item(1,{intraday:true})]);const r=await run(b);a.equal(r.status,'ready');a.equal(r.records[0].style,'day');a.equal(r.records[0].netReturn,b.results[0].netReturn);a.equal(r.records[0].exitAt,new Date(b.results[0].exitKnownAt).toISOString());a.equal(r.reviewPolicy.model,'simulated-ohlcv');});
test('incomplete or pending evaluation fails closed',async()=>{const b=fixture();b.results.pop();await unavailable(b);await unavailable(fixture([item(0),item(1,{pending:true})]));});
test('unfilled opportunity retained and no artificial zero return',async()=>{const b=fixture([item(0),item(1,{unfilled:true})],{minClosed:1,minDays:1,minSymbols:1});const r=await run(b);a.equal(r.status,'ready');const x=P.summarize(r.records,{},r.reviewPolicy);a.equal(x.total,2);a.equal(x.closed,1);a.equal(x.avgNetReturn,b.results[0].netReturn);a.equal(r.records[1].netReturn,null);});
test('tampered result, manifest, time proof and duplicate result denied',async()=>{for(const mutate of [b=>b.results[0].netReturn+=.01,b=>b.manifest.digest='0'.repeat(64),b=>b.proofs.id0.bars[0].availableAt=asOf+1,b=>b.results[1]=b.results[0]]){const b=fixture();mutate(b);await unavailable(b);}});
test('authorization and current source rights fail closed',async()=>{for(const o of [{authenticate:async()=>null},{authorizeView:async()=>false},{attestManifest:async()=>false},{attestResult:async()=>false}])await unavailable(fixture(),o);});
test('recheck session switch and permissions after asynchronous read',async()=>{let reads=0;await unavailable(fixture(),{authenticate:async()=>++reads===1?'fixture-owner':'other-owner'});let calls=0;await unavailable(fixture(),{authorizeView:async()=>++calls===1});});
test('expired scope and expired computation lease are denied',async()=>{const b=fixture();b.validUntil=asOf;await unavailable(b);let calls=0;await unavailable(fixture(),{now:()=>asOf+(calls++?30000:0)});});
test('UI subset refuses inadequate sample after date filtering',async()=>{const r=await run(fixture());const x=P.summarize(r.records,{from:'2026-01-06'},r.reviewPolicy);a.equal(x.closed,1);a.equal(x.avgNetReturn,null);a.equal(x.winRate,null);a.equal(x.assessment,'insufficient-or-incomparable');});
test('incomparable styles never pooled; separate groups remain descriptive',async()=>{const b=fixture([item(0),item(1,{intraday:true})],{minClosed:1,minDays:1,minSymbols:1});const r=await run(b);a.equal(r.status,'ready');const x=P.summarize(r.records,{},r.reviewPolicy);a.equal(x.avgNetReturn,null);a.ok(x.byStyle.every(g=>Number.isFinite(g.avgNetReturn)));});
test('execution oracle kept separate; simulations not certified as verified fills',()=>{const r=auditExecutionEvidence({});a.equal(r.status,'rejected');a.equal(r.simulationCertified,false);a.equal(r.liveTradeAuthorized,false);});
test('session source rejects late results, expiry and cross-session data; copy immutable',async()=>{let t=asOf,session='a';const source=P.createSessionSource({currentSession:()=>session,now:()=>t});const r=await run(fixture());const ticket=source.begin();a.equal(source.accept(ticket,r),true);r.records[0].symbol='MUTATED';a.notEqual(source.getSnapshot().records[0].symbol,'MUTATED');session='b';a.equal(source.getSnapshot(),null);a.equal(source.accept(ticket,r),false);const ticket2=source.begin();a.equal(source.accept(ticket2,r),true);t=asOf+30000;a.equal(source.getSnapshot(),null);a.equal(source.accept(ticket2,r),false);});
test('SQLite registered strategy and stored evaluation -> authorized report after reopen',async t=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const {openPrivateMarketStore}=require('../server/private-market-sqlite-v1.cjs');
 const {createReviewStore}=require('../server/strategy-review/review-store.cjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'strategy-v5-'));let storage=openPrivateMarketStore(dir),clock=from,allow=true;
 t.after(async()=>{await storage.close();fs.rmSync(dir,{recursive:true,force:true});});
 const inputs=[item(0),item(1)],proofs=Object.fromEntries(inputs.map(x=>[x.result.id,{...x.proof,proofVersion:'synthetic-proof'}]));
 const store=()=>createReviewStore({storage,authorize:async owner=>owner==='fixture-owner'&&allow,verifyEvidence:async()=>true,readSaved:async(owner,s)=>proofs[s.signal.id],now:()=>clock});
 const entries=[];for(const x of inputs){const {recordedAt,...plan}=x.snapshot.signal;clock=recordedAt;entries.push({snapshot:await store().register('fixture-owner',plan),context:x.context});}
 clock=asOf;for(const e of entries)await store().evaluateSaved('fixture-owner',e.snapshot.signal.id);
 await storage.close();storage=openPrivateMarketStore(dir);
 const manifest=sealCohort({studyId:'sqlite',policyVersion:'p1',from,to,minClosed:2,minDays:2,minSymbols:2,stressBps:10,entries});
 const publish=host(null,{resolveStudy:async owner=>({manifest,proofs,validUntil:asOf+60000,results:await Promise.all(entries.map(async e=>(await store().history(owner,e.snapshot.signal.id,1)).items[0].result))}),attestResult:async(owner,s,r)=>allow&&(await store().history(owner,s.signal.id,1)).items[0].result.netReturn===r.netReturn});
 const r=await publish('test-session');a.equal(r.status,'ready');a.equal(P.summarize(r.records,{},r.reviewPolicy).closed,2);allow=false;a.deepEqual(await publish('test-session'),{schemaVersion:1,status:'unavailable'});
});

test('publisher binds exact records and policy; same cohort and cutoff can have a different result revision',async()=>{
 const b=fixture(),first=await run(b),again=await run(b);
 a.match(first.resultRevision,/^[a-f0-9]{64}$/);a.equal(again.resultRevision,first.resultRevision);
 const expected=require('node:crypto').createHash('sha256').update(JSON.stringify({reviewPolicy:first.reviewPolicy,records:first.records})).digest('hex');
 a.equal(first.resultRevision,expected);
 b.proofs.id0.bars[0].close=103;
 b.results[0]=evaluate(b.manifest.payload.entries[0].snapshot,b.proofs.id0);
 const changed=await run(b);
 a.equal(changed.status,'ready');a.equal(changed.asOf,first.asOf);
 a.equal(changed.reviewPolicy.manifestDigest,first.reviewPolicy.manifestDigest);a.notEqual(changed.resultRevision,first.resultRevision);
});
test('subscribers see withdrawal, current-session acceptance and expiry without canceling pending tickets',async()=>{
 let t=asOf,session='a';const source=P.createSessionSource({currentSession:()=>session,now:()=>t});
 const notifications=[],unsubscribe=source.subscribe(()=>notifications.push(source.getSnapshot()?.resultRevision??null));
 const r=await run(fixture()),first=source.begin();
 a.equal(source.getSnapshot(),null);a.equal(source.accept(first,r),true);
 const next=source.begin();a.deepEqual(notifications,[r.resultRevision,null]);
 a.equal(source.getSnapshot(),null);a.equal(source.accept(next,r),true);
 session='b';a.equal(source.getSnapshot(),null);a.deepEqual(notifications,[r.resultRevision,null,r.resultRevision,null]);
 const ticket=source.begin();a.equal(source.accept(ticket,{...r,resultRevision:undefined}),false);
 unsubscribe();a.equal(source.accept(source.begin(),r),true);a.equal(notifications.length,4);
 t=asOf+30000;a.equal(source.getSnapshot(),null);
});
test('tagged input without review policy cannot fall through public aggregate function',async()=>{
 const r=await run(fixture());const x=P.summarize(r.records,{});
 a.equal(x.assessment,'insufficient-or-incomparable');a.equal(x.avgNetReturn,null);a.equal(x.winRate,null);
});

test('investment read host -> actual cohort publisher -> browser session source',async()=>{
 const {createInvestmentReadHost}=require('../server/investment-read-http-v1.cjs');
 const {create}=require('../js/investment-read-source-v1.js');
 const endpoint='https://fixture.invalid/api/investment-read-v1',origin='https://ui.invalid';
 const bundle=fixture();let marker='a',allowed=true,coachReads=0;
 const h=createInvestmentReadHost({endpoint,origin,now:()=>asOf,resolveSession:async token=>token==='test-session'?{owner:'fixture-owner',account:'fixture-account',generation:marker,expiresAt:asOf+123}:null,authorize:async()=>allowed,performance:{authenticate:async s=>s==='test-session'?'fixture-owner':null,resolveStudy:async()=>bundle,authorizeView:async()=>allowed,attestManifest:async()=>true,attestResult:async()=>true},coachRefresh:{read:async()=>{coachReads++;return {schemaVersion:1,status:'unavailable'};}}});
 const src=create({currentSession:()=>marker,now:()=>asOf,request:async action=>(await h(new Request(endpoint,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({action,token:'test-session'})}))).json()});
 a.equal(await src.refresh('strategyPerformanceV1'),true);const r=src.performance.getSnapshot();a.equal(r.source,'backtest');a.equal(r.expiresAt,new Date(asOf+123).toISOString());a.equal(r.records.length,2);a.equal(P.summarize(r.records,{},r.reviewPolicy).closed,2);a.equal(coachReads,0);
 a.equal(await src.refresh('personalCoachV1'),false);a.equal(coachReads,1);allowed=false;a.equal(await src.refresh('strategyPerformanceV1',{force:true}),false);a.equal(src.performance.getSnapshot(),null);
});
