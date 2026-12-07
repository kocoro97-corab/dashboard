'use strict';
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {createCoachPublisher,rules}=require('../server/invest-coach/report.cjs');
const {create:client}=require('../js/invest-coach-session-v1.js');
const DAY=86400000,T=Date.parse('2026-11-30T00:00:00+09:00');
const kr='KR:KRX:000001',kr2='KR:KRX:000002',us='US:NASDAQ:SYNTH';
function trade(id,days,options={}){
 const openAt=T-days*DAY-3*3600000,closeAt=openAt+2*DAY;
 const e={id:'ticket-'+id,revision:'private-revision',listingId:kr,currency:'KRW',openAt,closeAt,
  costMinor:10000,proceedsMinor:12000,feesMinor:100,netMinor:1900,
  decision:{style:'swing',regime:'risk-on',industry:'합성 산업',theme:'합성 테마',availableAt:openAt-1,ref:'private-ref'},
  review:{entry:{availableAt:openAt-1,ref:'private-entry',priorClose:90,price:99.5,sessionHighSoFar:100},
   stop:{planAt:openAt,breachAt:openAt+1000,ref:'private-stop'},
   exit:{asOf:closeAt,ref:'private-exit',peakWhileHeld:.5,returnAtExit:.2,followupAsOf:closeAt+DAY,followupReturn:.1},
   addsComplete:true,adds:[{at:openAt+100,knownAt:openAt+99,ref:'private-add1',unrealizedReturnBefore:-.1},{at:openAt+200,knownAt:openAt+199,ref:'private-add2',unrealizedReturnBefore:-.2}]},
  comparison:{opportunityId:'o'+id,registeredAt:openAt-100,comparisonKey:'preregistered',costBasis:'fees-a'}};
 return Object.assign(e,options);
}
function example(){
 const episodes=[trade(1,10),trade(2,8,{listingId:kr2,costMinor:20000,proceedsMinor:19000,netMinor:-1100}),trade(3,6),trade(4,6,{listingId:us,currency:'USD',comparison:undefined})];
 const holding=(listingId,label,currency,valueMinor,industry='합성 산업')=>({listingId,label,currency,valueMinor,quoteAt:T-1000,context:{availableAt:T-1000,ref:'private-holding-ref',industry,theme:'합성 테마',trend:'down',support:90,resistance:115,referencePrice:95,regime:'risk-off'}});
 return {schemaVersion:1,source:'synthetic',asOf:T,expiresAt:T+50000,coverage:{complete:true,from:T-49*DAY,to:T-1,tradeRevision:'private-trade-revision',manifestCount:episodes.length},episodes,
  holdingCoverage:{complete:true,asOf:T},holdings:[holding(kr,'합성 A','KRW',4000),holding(kr2,'합성 B','KRW',6000),holding(us,'합성 C','USD',10000,'합성 미국 산업')],
  models:episodes.slice(0,3).map((e,i)=>({opportunityId:'o'+(i+1),listingId:e.listingId,currency:e.currency,knownAt:e.openAt-1,readyAt:e.closeAt,netReturn:.1,comparisonKey:'preregistered',costBasis:'fees-a',preRegistered:true})),
  comparisonCoverage:{complete:true,registeredAt:episodes[0].openAt-101,revision:'private-comparison-revision',entries:episodes.slice(0,3).map((e,i)=>({opportunityId:'o'+(i+1),currency:e.currency}))}};
}
function fixture(patch={}){
 const f={time:T,subject:'owner-a',permitted:true,checked:true,input:example(),reads:0};
 f.make=()=>createCoachPublisher({authenticate:async()=>f.subject,authorize:async()=>f.permitted,readSummary:async()=>{f.reads++;return f.input;},attest:async()=>f.checked,now:()=>f.time,...patch});
 f.run=()=>f.make()({token:'private-session'});
 return f;
}
const all=(r,c)=>r.periods[0].stats.find(x=>x.dimension==='all'&&x.currency===c);
const habit=(r,id)=>r.habits.find(x=>x.id===id);
test('closed episodes use exact net/fees, weighted cost, per-currency denominators and KST reports',async()=>{
 const v=await fixture().run(),r=v.report,krw=all(r,'KRW'),usd=all(r,'USD');
 a.equal(v.status,'ready');a.equal(v.expiresAt,T+30000);a.deepEqual([krw.n,krw.wins,krw.netMinor],[3,2,2700]);
 a.equal(krw.winRate,2/3);a.equal(krw.weightedReturn,2700/40000);a.equal(krw.payoff,1900/1100);
 a.equal(usd.n,1);a.equal(usd.netMinor,1900);a.equal(usd.payoff,null);
 a.equal(r.periods[0].to,'2026-11-29');a.ok(r.periods.some(x=>x.kind==='week'));a.ok(r.periods.some(x=>x.kind==='month'));
});
test('trade patterns retain numerator, denominator, unknown and never infer mental state',async()=>{
 const {report:r}=await fixture().run();
 a.equal(habit(r,'chase').observed,4);a.equal(habit(r,'stop').observed,4);
 a.equal(habit(r,'early').observed,3);a.equal(habit(r,'giveback').observed,4);a.equal(habit(r,'adds').observed,4);
 a.equal(habit(r,'post-loss').unknown,1);a.match(habit(r,'post-loss').interpretation,/인과를 뜻하지 않습니다/);
});
test('future decision, incomplete adds and mismatched follow-up horizon stay unknown',async()=>{
 const f=fixture(),q=f.input.episodes[0];q.decision.availableAt=q.openAt+1;q.review.entry.availableAt=q.openAt+1;
 q.review.addsComplete=false;q.review.exit.followupAsOf+=1;
 const {report:r}=await f.run();a.equal(habit(r,'chase').unknown,1);a.equal(habit(r,'adds').unknown,1);a.equal(habit(r,'early').unknown,1);
 a.ok(r.periods[0].stats.some(x=>x.dimension==='style'&&x.key==='unknown'&&x.n===1));
});
test('stale quote invalidates complete denominator and stale holdings give no advice',async()=>{
 const f=fixture();f.input.holdings[0].quoteAt=T-rules.quoteMaxMs-1;
 const {report:r}=await f.run();a.equal(r.holdings[0].weight,null);a.equal(r.holdings[1].weight,null);
 a.equal(r.holdings[1].industryWeight,null);a.equal(r.holdings[0].conditions[0].label,'검토 보류');
 f.input.holdingCoverage.complete=false;a.deepEqual((await f.run()).report.holdings,[]);
});
test('positions use same currency partitions and evidence can shorten UI lease',async()=>{
 const f=fixture();f.input.holdings[0].quoteAt=T-rules.quoteMaxMs+500;
 const v=await f.run();a.equal(v.expiresAt,T+500);a.deepEqual(v.report.holdings.map(x=>x.weight),[.4,.6,1]);
 a.deepEqual(v.report.holdings.map(x=>x.industryWeight),[1,1,1]);a.equal(v.report.holdings[0].historyN,3);
 a.match(v.report.holdings[0].conditions[2].text,/90/);
});
test('proof must include all registered comparisons, cost-compatible, complete, varied',async()=>{
 const f=fixture();let r=(await f.run()).report.comparisons[0];
 a.equal(r.matchedN,3);a.ok(Math.abs(r.delta-((.19-.055+.19)/3-.1))<1e-14);
 f.input.models[1].costBasis='different';
 r=(await f.run()).report.comparisons[0];a.equal(r.matchedN,2);a.equal(r.delta,null);
});
test('coordinated omission from both sides cannot bypass pre-registered universe',async()=>{
 const f=fixture();f.input.comparisonCoverage.entries.push({opportunityId:'absent-on-both',currency:'KRW'});
 let c=(await f.run()).report.comparisons[0];a.equal(c.matchedN,3);a.equal(c.delta,null);
 delete f.input.comparisonCoverage;
 c=(await f.run()).report.comparisons[0];a.equal(c.delta,null);
});
test('non-windowed old opening remains only in finished-return math, incomplete weeks show insufficient frequency',async()=>{
 const f=fixture();f.input.coverage.from=T-14*DAY;
 f.input.episodes[0].openAt=T-40*DAY;
 f.input.episodes[0].review={};f.input.episodes[0].comparison=undefined;
 const {report:r}=await f.run();a.equal(all(r,'KRW').n,3);a.equal(habit(r,'frequency').eligible,0);
});
test('owner denial avoids read; earlier successful response is never returned on owner switch',async()=>{
 const f=fixture();f.permitted=false;
 a.deepEqual(await f.run(),{schemaVersion:1,status:'unavailable'});a.equal(f.reads,0);
 f.permitted=true;
 const publish=createCoachPublisher({authenticate:async()=>f.subject,authorize:async()=>true,
  readSummary:async owner=>{a.equal(owner,'owner-a');f.subject='owner-b';return f.input;},attest:async()=>true,now:()=>T});
 a.equal((await publish('synthetic-session')).status,'unavailable');
});
test('attestation denial, expiry during processing, arithmetic or coverage fault do not return stale output',async()=>{
 const f=fixture();f.checked=false;a.equal((await f.run()).status,'unavailable');
 f.checked=true;f.input.episodes[0].feesMinor++;a.equal((await f.run()).status,'unavailable');f.input=example();
 const pub=createCoachPublisher({authenticate:async()=>f.subject,authorize:async()=>true,readSummary:async()=>f.input,attest:async()=>{f.time+=50001;return true;},now:()=>f.time});
 a.equal((await pub(null)).status,'unavailable');
});
test('browser/report boundary never exposes account, private reference, episode ID, quotes or raw transactions',async()=>{
 const f=fixture();f.input.episodes[0].account='private-account';const v=await f.run(),json=JSON.stringify(v);
 a.match(json,/KR:KRX:000001/);a.doesNotMatch(json,/private-|ticket-|account|tradeRevision|costMinor|proceedsMinor|openAt|closeAt|opportunityId/);
});
test('memory source copies, notifies, rejects stale tickets and clears across owner switches',async()=>{
 let owner='owner-a',clock=T,n=0;const s=client({currentSession:()=>owner,now:()=>clock});
 const a1=s.begin(),a2=s.begin(),p=await fixture().run(),off=s.subscribe(()=>n++);
 a.equal(s.accept(a1,p),false);a.equal(s.accept(a2,p),true);
 p.report.periods.length=0;a.ok(s.getSnapshot().report.periods.length);a.equal(n,1);
 owner='owner-b';a.equal(s.getSnapshot(),null);a.equal(n,2);off();a.equal(s.getSnapshot(),null);
});
test('coach route is registered and does not schedule native reads, and is reachable from strategy',()=>{
 const src=f=>fs.readFileSync(f,'utf8'),w={};w.window=w;vm.runInNewContext(src('js/app-router.js'),w);
 a.equal(w.AppRouter.parse('#/coach').page,'coach');a.match(src('js/page-strategy.js'),/coachLink.href='#\/coach'/);
 a.match(src('js/app-shell.js'),/page=>page==='performance'\|\|page==='coach'/);
 a.match(src('js/app-shell.js'),/route\.page==='coach'\?null/);
 a.match(src('js/app-shell.js'),/MYInvestCoachSourceV1\?\.clear/);
});
test('server output passes real browser-side presentation contract without manufacturing a source',async()=>{
 const {snapshot}=require('../js/page-invest-coach-v1.js');
 const value=await fixture().run(),decoded=snapshot(value,T);
 a.equal(decoded.phase,'ready');a.equal(decoded.source,'synthetic');a.equal(all(decoded.report,'KRW').netMinor,2700);
 a.equal(decoded.report.comparisons[0].matchedN,3);a.equal(decoded.report.holdings.length,3);
 a.equal(snapshot(value,value.expiresAt).phase,'stale');a.equal(snapshot(null,T).phase,'unavailable');
});
test('chronological post-loss review uses eligible non-overlapping windows and known data only',async()=>{
 const f=fixture();const ds=[30,26,22],rows=[];
 for(const [i,d] of ds.entries()){
  const loss=trade('l'+i,d,{proceedsMinor:9000,netMinor:-1100});
  const hold=trade('h'+i,d-3);hold.openAt=loss.closeAt+1000;hold.closeAt=loss.closeAt+3*DAY;hold.review={};hold.comparison=undefined;rows.push(loss,hold);
 }
 f.input.episodes=rows;f.input.coverage.manifestCount=rows.length;f.input.models=[];delete f.input.comparisonCoverage;
 const {report}=await f.run();a.equal(habit(report,'post-loss').eligible,3);a.equal(habit(report,'post-loss').observed,3);
});
test('full recent calendar week compares with personal baseline, not fills or future incomplete weeks',async()=>{
 const f=fixture();f.input.episodes=[trade('wk0',3),trade('wk1',4),trade('wk2',5),trade('wk3',6),trade('base',13)];
 f.input.coverage.manifestCount=5;f.input.models=[];delete f.input.comparisonCoverage;
 const {report}=await f.run();a.equal(habit(report,'frequency').eligible,1);a.equal(habit(report,'frequency').observed,1);
});
test('revocation errors and incompatible model cohorts cannot republish cached metrics',async()=>{
 const f=fixture();const publish=createCoachPublisher({authenticate:async()=>f.subject,authorize:async()=>f.permitted,
 readSummary:async()=>f.input,attest:async()=>{f.permitted=false;return true;},now:()=>T});
 a.deepEqual(await publish('owner'),{schemaVersion:1,status:'unavailable'});
 f.permitted=true;f.input.comparisonCoverage.registeredAt=f.input.episodes[0].openAt+1;
 const {report}=await f.run();a.equal(report.comparisons[0].delta,null);
});
test('private transport extras are never retained by the browser session adapter',async()=>{
 const s=client({currentSession:()=> 'owner-a',now:()=>T}),v=await fixture().run();
 v.rawTrades=[{account:'hidden-test-data'}];v.report.rawHoldings=[{account:'hidden-test-data'}];
 v.report.holdings[0].account='hidden-test-data';v.report.periods[0].stats[0].broker='hidden-test-data';
 a.equal(s.accept(s.begin(),v),true);a.doesNotMatch(JSON.stringify(s.getSnapshot()),/hidden-test-data|rawTrades|rawHoldings/);
});
test('support breach gives holding-only exit review without fake entry or target',async()=>{const f=fixture();const c=f.input.holdings[0].context;c.referencePrice=89;c.trend='up';c.regime='risk-on';const {report:r}=await f.run();const h=r.holdings[0];a.match(h.conditions[0].text,/추가매수 검토 보류/);a.match(h.conditions[2].text,/손절·청산 계획 재검토/);a.equal(h.targetMinor,undefined);});
test('risk-off or down trend blocks addition even above support',async()=>{const {report:r}=await fixture().run();a.match(r.holdings[0].conditions[0].text,/추가매수 검토 보류/);a.match(r.holdings[0].conditions[2].text,/비중축소 검토/);});
test('positive holding context only allows conditional add after separate budget check',async()=>{const f=fixture(),c=f.input.holdings[0].context;c.trend='up';c.regime='risk-on';let h=(await f.run()).report.holdings[0];a.match(h.conditions[0].text,/별도 위험예산/);c.referencePrice=120;h=(await f.run()).report.holdings[0];a.match(h.conditions[0].text,/보류/);});

test('range industry/theme projection uses original net cost weighting and separates currencies',async()=>{
 const {breakdownFromReport,projectHabitReview}=require('../server/investment-review-v1/analysis/personal-coach/habit-review-view-v1.mjs');
 const {report:r}=await fixture().run();const b=breakdownFromReport(r.periods,T);
 a.equal(b.total,4);for(const dimension of ['industry','theme']){const k=b.rows.find(x=>x.dimension===dimension&&x.currency==='KRW');const u=b.rows.find(x=>x.dimension===dimension&&x.currency==='USD');a.equal(k.n,3);a.equal(k.weightedReturn,2700/40000);a.equal(k.winRate,2/3);a.equal(k.payoff,1900/1100);a.equal(u.n,1);a.equal(u.weightedReturn,null);}
 a.doesNotMatch(JSON.stringify(b),/netMinor|private-|ticket-|costMinor/);
 const revision='a'.repeat(64),v={source:'actual',revision,asOf:T,expiresAt:T+1000,habits:r.habits,comparisons:r.comparisons,breakdown:b};
 a.deepEqual(projectHabitReview(v,T,revision).breakdown,b);a.equal(projectHabitReview(v,T+1000,revision),null);a.equal(projectHabitReview(v,T,'b'.repeat(64)),null);
 for(const edit of [x=>x.rows[0].winRate=2,x=>x.to='2027-01-01',x=>x.rows[0].key='<script>',x=>x.rows[1]={...x.rows[0]}]){const x=structuredClone(v);edit(x.breakdown);a.equal(projectHabitReview(x,T,revision).breakdown,undefined);}
});
test('bounded group projection explicitly retains total without exporting raw trades',()=>{
 const {breakdownFromReport}=require('../server/investment-review-v1/analysis/personal-coach/habit-review-view-v1.mjs');
 const stats=Array.from({length:101},(_,i)=>({dimension:'industry',key:'group'+i,currency:'KRW',n:3,weightedReturn:.1,winRate:1,payoff:null,netMinor:100,private:'secret'}));
 const b=breakdownFromReport([{kind:'range',from:'2026-11-01',to:'2026-11-29',stats}],T);a.equal(b.total,101);a.equal(b.rows.length,100);a.doesNotMatch(JSON.stringify(b),/secret|netMinor/);
});
