'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {sealCohort,analyzeCohort,contextDigest,netReturn}=require('../server/strategy-review/cohort-review.cjs');
const {seal,evaluate}=require('../server/strategy-review/strategy-review.cjs');
const {sealIntraday,evaluateIntraday}=require('../server/strategy-review/intraday-review.cjs');
const t=s=>Date.parse(s+'T00:00:00Z'); const from=t('2026-01-05'),to=t('2026-01-10'),asOf=t('2026-01-15');
function row(i,{regime='risk-on',role='leader',industry='tech',theme='chips',symbol,recordedAt,mode='swing',status='closed',exit=105,buyCostBps=10}={}){
 const r=recordedAt??from+i*86400000;const context={regime,role,industry,theme,refId:'ctx',availableAt:r-1};
 const plan={id:'id'+i,listingId:'KR:KRX:'+(symbol??String(i+1).padStart(6,'0')),market:'KR',currency:'KRW',mode,intent:'candidate',strategyVersion:'v1',recordedAt:r,evidenceCutoff:r-1,evidenceRefs:[{id:'ctx',sha256:contextDigest(context),availableAt:r-1}],horizon:1,stop:90,target:110,buyCostBps,sellCostBps:20};
 let snapshot,result;
 if(mode==='swing'){snapshot=seal(plan);const openAt=r+86400000,closeAt=openAt+23400000,day=new Date(openAt).toISOString().slice(0,10);result=evaluate(snapshot,{sessions:[{day,market:'KR',openAt,closeAt}],bars:status==='pending'?[]:[{day,listingId:plan.listingId,currency:'KRW',open:status==='no-trade'?110:100,high:status==='no-trade'?112:Math.max(100,exit),low:Math.min(100,exit),close:exit,availableAt:closeAt,final:true}],asOf,calendarVerified:status!=='unverified',priceBasisVerified:true});}
 else{const openAt=r+60000,closeAt=openAt+60000; snapshot=sealIntraday({...plan,intervalMinutes:1,trigger:{kind:'immediate',level:null,minVolume:0,minTurnover:0},quantity:1,maxParticipationBps:1000,buySlippageBps:10,sellSlippageBps:20,entryDeadline:closeAt});result=evaluateIntraday(snapshot,{session:{day:new Date(r).toISOString().slice(0,10),market:'KR',openAt,closeAt},bars:[{listingId:plan.listingId,currency:'KRW',openAt,closeAt,open:100,high:105,low:95,close:105,volume:1000,turnover:null,availableAt:closeAt,final:true}],asOf,calendarVerified:true,priceBasisVerified:true,analysisAllowed:true});}
 return {snapshot,context,result};
}
function report(rows,over={},results=rows.map(x=>x.result)){const manifest=sealCohort({studyId:'s1',policyVersion:'p1',from,to,minClosed:2,minDays:2,minSymbols:2,stressBps:10,entries:rows.map(({snapshot,context})=>({snapshot,context})),...over});return analyzeCohort(manifest,results,{asOf,attest:()=>true,attestResult:()=>true});}
const overall=x=>x.reports.find(r=>r.dimension==='overall');
test('actual engine results: common net, separate payoff and profit factor',()=>{const rows=[row(0,{exit:105}),row(1,{exit:95}),row(2,{exit:106})],r=overall(report(rows));const n=rows.map(x=>x.result.netReturn);a.equal(r.assessment,'descriptive-only');a.equal(r.winRate,2/3);a.ok(Math.abs(r.meanNetReturn-n.reduce((x,y)=>x+y)/3)<1e-12);a.ok(Math.abs(r.profitFactor-2*r.profitLossRatio)<1e-12);a.ok(r.stressMeanNetReturn<r.meanNetReturn);a.equal(r.maxDrawdown,null);});
test('no-trade included in denominator, not zero return',()=>{const r=overall(report([row(0),row(1),row(2,{status:'no-trade'})]));a.equal(r.total,3);a.equal(r.closedRate,2/3);a.equal(r.winRate,1);});
for(const status of ['pending','unverified'])test(status+' blocks reported profitability',()=>{const r=overall(report([row(0),row(1),row(2,{status})]));a.equal(r.assessment,'incomplete');a.equal(r.meanNetReturn,null);});
test('missing outcome retained',()=>{const x=[row(0),row(1),row(2)];const r=overall(report(x,{},x.slice(0,2).map(y=>y.result)));a.equal(r.counts.missing,1);a.equal(r.winRate,null);});
test('same day cluster not adequate',()=>{const r=overall(report([row(0),row(1,{recordedAt:from})]));a.equal(r.assessment,'insufficient-sample');});
test('same listing cluster not adequate',()=>{const r=overall(report([row(0,{symbol:'000001'}),row(1,{symbol:'000001'})]));a.equal(r.assessment,'insufficient-sample');});
test('regime and industry separated, unknown withheld',()=>{const r=report([row(0),row(1,{regime:'risk-off',industry:'banks'}),row(2,{regime:'unknown'})],{minClosed:1,minDays:1,minSymbols:1});a.equal(r.reports.filter(x=>x.dimension==='regime').length,3);a.equal(r.reports.find(x=>x.dimension==='regime'&&x.value==='unknown').assessment,'unclassified');});
test('mode separated',()=>{const r=report([row(0),row(1,{mode:'intraday'})],{minClosed:1,minDays:1,minSymbols:1});a.equal(r.reports.filter(x=>x.dimension==='overall').length,2);});
test('tampered classification rejected',()=>{const x=row(0);x.context.regime='risk-off';a.throws(()=>report([x]),/CONTEXT_EVIDENCE/);});
test('future classification rejected',()=>{const x=row(0);x.context.availableAt=from+1;a.throws(()=>report([x]),/CONTEXT/);});
test('duplicate manifest ID rejected',()=>a.throws(()=>report([row(0),row(0)]),/ROSTER_ID/));
test('duplicate result rejected',()=>{const x=[row(0),row(1)];a.throws(()=>report(x,{},[x[0].result,x[0].result]),/RESULT_ROSTER/);});
test('unknown result rejected',()=>a.throws(()=>report([row(0)],{},[row(1).result]),/RESULT_ROSTER/));
test('tampered return rejected',()=>{const x=row(0);a.throws(()=>report([x],{},[{...x.result,netReturn:.9}]),/RETURN_MISMATCH/);});
test('future result rejected',()=>{const x=row(0);a.throws(()=>report([x],{},[{...x.result,asOf:asOf+1}]),/RESULT_ID_OR_TIME/);});
test('nonclosed return rejected',()=>{const x=row(0,{status:'pending'});a.throws(()=>report([x],{},[{...x.result,netReturn:0}]),/NONCLOSED_RETURN/);});
test('manifest attestation required',()=>{const x=row(0),m=sealCohort({studyId:'s',policyVersion:'p',from,to,minClosed:1,minDays:1,minSymbols:1,stressBps:10,entries:[x]});a.throws(()=>analyzeCohort(m,[x.result],{asOf,attest:()=>false,attestResult:()=>true}),/MANIFEST_UNATTESTED/);m.payload.minClosed=2;a.throws(()=>analyzeCohort(m,[x.result],{asOf,attest:()=>true,attestResult:()=>true}),/MANIFEST_DIGEST/);});
test('cost formula and slippage not counted twice',()=>{a.equal(netReturn(100,110,10,20),110*.998/(100*1.001)-1);const x=row(0,{mode:'intraday'});const r=overall(report([x],{minClosed:1,minDays:1,minSymbols:1}));a.equal(r.meanNetReturn,x.result.netReturn);});

test('result attestation required and denied result rejected',()=>{const x=row(0),m=sealCohort({studyId:'s',policyVersion:'p',from,to,minClosed:1,minDays:1,minSymbols:1,stressBps:10,entries:[x]});a.throws(()=>analyzeCohort(m,[x.result],{asOf,attest:()=>true}),/RESULTS/);a.throws(()=>analyzeCohort(m,[x.result],{asOf,attest:()=>true,attestResult:()=>false}),/RESULT_UNATTESTED/);});

test("different cost assumptions never pooled",()=>{const r=report([row(0),row(1,{buyCostBps:40})],{minClosed:1,minDays:1,minSymbols:1});const groups=r.reports.filter(x=>x.dimension==='overall');a.equal(groups.length,2);a.notEqual(groups[0].comparisonKey,groups[1].comparisonKey);a.deepEqual(groups.map(x=>x.costAssumptions.buyCostBps).sort((a,b)=>a-b),[10,40]);});

test('independent cohort arithmetic cannot override a future trigger clock',()=>{
 const x=row(0,{mode:'intraday'}),r=x.result;
 for(const patch of [
  {signalAvailableAt:r.entryAt},{signalAvailableAt:r.entryAt+1},
  {exitBarOpenAt:r.entryAt-1},{exitKnownAt:r.exitBarOpenAt},
  {entryAt:x.snapshot.signal.entryDeadline},
 ]){
  a.throws(()=>report([x],{},[{...r,...patch}]),/INTRADAY_TIMING/);
 }
});
