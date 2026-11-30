'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {createCoachRefresh}=require('../server/personal-coach/refresh-runtime.cjs');
const {createCoachBridge}=require('../server/personal-coach/coach-bridge.cjs');
const scope={owner:'test-owner',account:'test-account',generation:'g1'};
const history={status:'available',start:1,end:80,openingFlat:true,fills:[]};
const validSnapshot={status:'ready',expiresAt:200,report:{marker:'fixture'}};
const gate=()=>{let release;const wait=new Promise(r=>{release=r;});return {wait,release};};
const fixture=(over={})=>createCoachRefresh({
 ledger:{readForAnalysis:async()=>history}, now:()=>100,
 loadWork:async()=>({session:'session-A',scope,requiredEnd:80,syncDue:true}),
 resolveScope:async()=>scope, authorize:async()=>true,
 sync:async()=>({status:'ready'}),publish:async()=>validSnapshot,...over
});
test('manual invalidation during load must not start a superseded collection or publication',async()=>{
 const hold=gate(),entered=gate();let sync=0,publish=0;
 const r=fixture({loadWork:async()=>{entered.release();await hold.wait;return {session:'session-A',scope,requiredEnd:80,syncDue:true};},sync:async()=>{sync++;return {status:'ready'};},publish:async()=>{publish++;return validSnapshot;}});
 const p=r.tick();await entered.wait;r.invalidate();hold.release();
 a.equal((await p).status,'unavailable');a.deepEqual([sync,publish],[0,0]);
});
test('re-login using a different session cannot read the old session report even with the same scope',async()=>{
 const r=fixture();a.equal((await r.tick()).status,'ready');
 a.equal((await r.read('session-A')).status,'ready');a.equal((await r.read('session-B')).status,'unavailable');
});
test('bridge enforces pinned owner/account before any private ledger read',async()=>{
 let reads=0;
 const b=createCoachBridge({ledger:{readForAnalysis:async()=>{reads++;return history;}},now:()=>100,authenticate:async()=> 'other',resolveAccount:async()=> 'a',authorize:async()=>true,readFacts:async()=>null,attest:async()=>true});
 a.equal((await b('session-A',{scope,revision:'not-used',isCurrent:async()=>true})).status,'unavailable');a.equal(reads,0);
});
test('invalidation signals ongoing sync, does not start a second operation while it settles',async()=>{
 const running=gate(),done=gate();let signal;
 const r=fixture({sync:async args=>{signal=args.signal;running.release();await done.wait;return {status:'ready'};}});
 const p=r.tick();await running.wait;r.invalidate();
 try {a.equal((await r.tick()).status,'busy');a.equal(signal?.aborted,true);}finally{done.release();}
 a.equal((await p).status,'unavailable');
});
test('publisher receives exact scope/revision and cooperative authorization guard',async()=>{
 const running=gate(),done=gate();let pin;
 const r=fixture({publish:async(s,p)=>{a.equal(s,'session-A');pin=p;running.release();await done.wait;return validSnapshot;}});
 const tick=r.tick();await running.wait;
 try {a.deepEqual(pin?.scope,scope);a.match(pin?.revision,/^[a-f0-9]{64}$/);a.equal(await pin?.isCurrent(),true);r.invalidate();a.equal(await pin?.isCurrent(),false);}finally{done.release();}
 a.equal((await tick).status,'unavailable');
});
test('authorized bound bridge and refresh compose, changed original invalidates the previous report',async()=>{
 let canonical=history, due=false, providerReads=0, factsReads=0;
 const ledger={readForAnalysis:async()=>canonical},now=()=>100;
 const pub=createCoachBridge({
  ledger,now,authenticate:async s=>s==='session-A'?scope.owner:null,resolveAccount:async()=>scope.account,authorize:async()=>true,
  readFacts:async(_o,_a,{revision,asOf})=>{factsReads++;return {revision,source:'synthetic',asOf,expiresAt:200,metadata:[],holdingCoverage:{complete:true,asOf},holdings:[]};},attest:async()=>true,
 });
 const r=fixture({ledger,loadWork:async()=>({session:'session-A',scope,requiredEnd:80,syncDue:due}),sync:async()=>{providerReads++;return {status:'ready'};},publish:pub});
 a.equal((await r.tick()).status,'ready');a.equal((await r.read('session-A')).report.fillSummary.length,0);a.equal(factsReads,1);
 a.equal((await r.tick()).status,'ready');a.equal(providerReads,0);a.equal(factsReads,2);
 canonical={...history,end:81};
 a.equal((await r.read('session-A')).status,'unavailable');
 due=true;a.equal((await r.tick()).status,'ready');a.equal(providerReads,1);
});
test('unexpected ledger revision inside the pinned bridge fails before derived data or facts are read',async()=>{
 let derived=0,facts=0;
 const b=createCoachBridge({ledger:{readForAnalysis:async()=>history},now:()=>100,authenticate:async()=>scope.owner,resolveAccount:async()=>scope.account,authorize:async()=>true,fifoCache:async()=>{derived++;},readFacts:async()=>{facts++;},attest:async()=>true});
 a.equal((await b('session-A',{scope,revision:'changed',isCurrent:async()=>true})).status,'unavailable');a.deepEqual([derived,facts],[0,0]);
});

test('read-only HTTP and browser -> saved coach refresh -> bridge; repeated screen reads never collect',async()=>{
 const {createInvestmentReadHttp}=require('../server/investment-read-http-v1.cjs');
 const {create}=require('../js/investment-read-source-v1.js');
 const endpoint='https://fixture.invalid/api/investment-read-v1',origin='https://ui.invalid';
 let canonical=history,providerReads=0,factsReads=0,clock=100;
 const ledger={readForAnalysis:async()=>canonical},now=()=>clock;
 const publish=createCoachBridge({ledger,now,authenticate:async s=>s==='session-A'?scope.owner:null,resolveAccount:async()=>scope.account,authorize:async()=>true,readFacts:async(_o,_a,{revision,asOf})=>{factsReads++;return {revision,source:'synthetic',asOf,expiresAt:200,metadata:[],holdingCoverage:{complete:true,asOf},holdings:[]};},attest:async()=>true});
 const r=fixture({ledger,now,loadWork:async()=>({session:'session-A',scope,requiredEnd:80,syncDue:false}),sync:async()=>{providerReads++;return {status:'ready'};},publish});
 const h=createInvestmentReadHttp({endpoint,origin,now,allowSynthetic:true,resolveSession:async token=>token==='session-A'?{owner:scope.owner,account:scope.account,generation:scope.generation,expiresAt:200}:null,authorize:async()=>true,readCoach:s=>r.read(s),readPerformance:async()=>null});
 const src=create({currentSession:()=>scope.generation,now,request:async action=>(await h(new Request(endpoint,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({action,token:'session-A'})}))).json()});
 a.equal(await src.refresh('personalCoachV1'),false);a.equal((await r.tick()).status,'ready');a.equal(await src.refresh('personalCoachV1'),true);a.equal(src.coach.getSnapshot().source,'synthetic');a.equal(await src.refresh('personalCoachV1',{force:true}),true);a.deepEqual([providerReads,factsReads],[0,1]);
 canonical={...history,end:81};a.equal(await src.refresh('personalCoachV1',{force:true}),false);a.equal(src.coach.getSnapshot(),null);a.deepEqual([providerReads,factsReads],[0,1]);
});
