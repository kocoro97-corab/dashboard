'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {analysisKey,dependencyKey,buildIndex,planRecovery,isCurrentJob} = require('../js/public-analysis-dependency-v1.js');
const base = {
 market:'US', group:'theme', id:'chips', scope:'2026-11-25.final.v1',
 period:20, benchmark:'SPY', formula:'relative-strength', members:['AAA','BBB'], membershipRevision:'m1'
};
const us60 = {...base,period:60};
const us5 = {...base,period:5};
const usIndustry = {...base,group:'industry',id:'hardware',members:['AAA','CCC']};
const kr = {...base, market:'KR', benchmark:'^KS11',members:['000001.KS'],group:'industry'};
function input(spec,kind,id) {
 const {market,scope,period} = spec;
 return {market,scope,kind,id, ...(['series','benchmark'].includes(kind) ? {period} : {})};
}
const dep=(...args)=>dependencyKey(input(...args));
const memberId=s=>s.group+':'+s.id;
const change=(input,before='r1',after='r2')=>({input,before,after});
const ordered=(...specs)=>specs.map(analysisKey).sort();
const good=revision=>({status:'verified',revision});
function sources(s) {
 const entries=[['membership',memberId(s),s.membershipRevision],['benchmark',s.benchmark,'b1'],
  ['analysis',s.formula,'f1'],...s.members.map(x=>['series',x,'r1'])];
 return new Map(entries.map(([kind,id,rev])=>[dep(s,kind,id),good(rev)]));
}
const save=(s,obs=sources(s))=>({
 key:analysisKey(s), rows:new Map(planRecovery(s,null,obs).calculate.map(x=>
  [x.symbol,{verified:true,resultId:x.symbol,inputs:x.inputs}]))
});
test('window-specific correction, unknown targets, absent to confirmed, same revision, and market isolation', () => {
 const i=buildIndex([base,us5,us60,usIndustry,kr]);
 assert.deepEqual(i.impacted([change(input(base,'series','AAA'))]),ordered(base,usIndustry));
 assert.deepEqual(i.impacted([change(input(us60,'series','AAA'),null,'x1')]),ordered(us60));
 assert.deepEqual(i.impacted([change(input(base,'series','AAA'),'x','x'),change(input(base,'series','DDD'))]),[]);
 assert.deepEqual(i.impacted([change(input(kr,'series','000001.KS'))]),ordered(kr));
 assert.deepEqual(i.impacted([change(input({...base,scope:'intraday'},'series','AAA'))]),[]);
});
test('benchmark, membership and formula fan-out only to declared dependants', () => {
 const i=buildIndex([base,us5,us60,usIndustry,kr]);
 assert.deepEqual(i.impacted([change(input(base,'benchmark','SPY'))]),ordered(base,usIndustry));
 assert.deepEqual(i.impacted([change(input(base,'membership',memberId(base)))]),ordered(base,us5,us60));
 assert.deepEqual(i.impacted([change(input(base,'analysis',base.formula)),
  change(input(base,'benchmark','SPY'))]),ordered(base,us5,us60,usIndustry));
});
test('exact verified revisions and identities allow reuse without fetch or recalculation', () => {
 const p=planRecovery(base,save(base),sources(base));
 assert.equal(p.status,'ready');
 assert.deepEqual(p.fresh,['AAA','BBB']);
 for(const k of ['previousOnly','unavailable','fetch','calculate'])assert.deepEqual(p[k],[]);
});
test('only failed rows retry, retaining ready rows and separately marking prior snapshots', () => {
 const obs=sources(base), missing=dep(base,'series','BBB'), prev=save(base);
 obs.set(missing,{status:'failed',revision:'r1'});
 const p=planRecovery(base,prev,obs);
 assert.equal(p.status,'partial');
 assert.deepEqual(p.fresh,['AAA']);
 assert.deepEqual(p.previousOnly,['BBB']);
 assert.deepEqual(p.fetch,[missing]);
 assert.deepEqual(p.calculate,[]);
 obs.set(missing,good('r2'));
 const q=planRecovery(base,prev,obs);
 assert.equal(q.status,'partial');
 assert.deepEqual(q.calculate.map(x=>x.symbol),['BBB']);
 assert.deepEqual(q.fetch,[]);
 assert.equal(prev.rows.get('BBB').inputs[3].revision,'r1');
 assert.equal(planRecovery(base,save(base,obs),obs).status,'ready');
});
test('shared benchmark failure preserves dated rows but cannot qualify them as fresh', () => {
 const obs=sources(base), benchmark=dep(base,'benchmark','SPY');
 obs.delete(benchmark);
 const p=planRecovery(base,save(base),obs);
 assert.equal(p.status,'stale');
 assert.deepEqual(p.previousOnly,['AAA','BBB']);
 assert.deepEqual(p.fetch,[benchmark]);
 assert.deepEqual(p.calculate,[]);
 const q=planRecovery(base,null,obs);
 assert.equal(q.status,'failed');
 assert.deepEqual(q.unavailable,['AAA','BBB']);
 assert.deepEqual(q.fresh,[]);
});
test('membership mismatch halts old-universe row fetches and rebuilds only current member set', () => {
 const obs=sources(base), prev=save(base);
 obs.set(dep(base,'membership',memberId(base)),good('m2'));
 obs.delete(dep(base,'series','BBB'));
 const p=planRecovery(base,prev,obs);
 assert.equal(p.status,'stale');
 assert.equal(p.reloadMembership,true);
 assert.deepEqual(p.fetch,[]);
 assert.deepEqual(p.calculate,[]);
 const revised={...base,members:['AAA','CCC'],membershipRevision:'m2'};
 const q=planRecovery(revised,prev,obs);
 assert.deepEqual(q.previousOnly,['AAA']);
 assert.deepEqual(q.unavailable,['CCC']);
 assert.deepEqual(q.calculate.map(x=>x.symbol),['AAA']);
 assert.deepEqual(q.fetch,[dep(base,'series','CCC')]);
});
test('same revision label cannot make a changed benchmark identity or formula identity fresh', () => {
 for(const changed of [{...base,benchmark:'QQQ'},{...base,formula:'alternate'}]) {
  const obs=sources(changed);
  const p=planRecovery(changed,save(base),obs);
  assert.equal(p.status,'stale');
  assert.deepEqual(p.calculate.map(x=>x.symbol),['AAA','BBB']);
 }
});
test('formula missing is not a provider request; cross-window records and malformed inputs are excluded', () => {
 const obs=sources(base);
 obs.delete(dep(base,'analysis',base.formula));
 const p=planRecovery(base,save(us60),obs);
 assert.equal(p.status,'failed');
 assert.equal(p.formulaUnavailable,true);
 assert.deepEqual(p.fetch,[]);
 assert.deepEqual(p.previousOnly,[]);
 assert.throws(()=>buildIndex([base,base]),/DUPLICATE/);
 assert.throws(()=>buildIndex([{...base,members:['AAA','AAA']}]),/MEMBER_SET/);
 assert.throws(()=>buildIndex([{...base,members:new Array(2)}]),/MEMBER_SET/);
 assert.throws(()=>dependencyKey({...input(base,'membership','chips'),period:5}),/DEPENDENCY_PERIOD/);
});
test('late results require the same scoped membership, symbol and benchmark revisions at commit', () => {
 const obs=sources(base);
 const plan=planRecovery(base,null,obs);
 const job={key:plan.key,...plan.calculate[0]};
 assert.equal(isCurrentJob(base,obs,job),true);
 assert.equal(isCurrentJob(us60,obs,job),false);
 obs.set(dep(base,'series','BBB'),good('r2')); // Different row is independent.
 assert.equal(isCurrentJob(base,obs,job),true);
 obs.set(dep(base,'benchmark','SPY'),good('b2'));
 assert.equal(isCurrentJob(base,obs,job),false);
 obs.set(dep(base,'benchmark','SPY'),good('b1'));
 obs.set(dep(base,'membership',memberId(base)),good('m2'));
 assert.equal(isCurrentJob(base,obs,job),false);
});
test('admitted volume corrections affect only windows consuming volume for that day',()=>{
 const {projectDailyChanges}=require('../js/public-analysis-dependency-v1.js');
 const revisionDecision={commit:true,status:'correct',changes:[{day:'2026-11-13',fields:['volume']}]};
 const windows=[{period:5,precise:true,dates:['2026-11-20'],fields:['close','volume']},
  {period:20,precise:true,dates:['2026-11-13'],fields:['close']},
  {period:60,precise:true,dates:['2026-11-13'],fields:['close','volume']},
  {period:1,precise:false}];
 const args={market:'US',kind:'series',scope:base.scope,id:'AAA',windows,revisionDecision};
 assert.deepEqual(projectDailyChanges(args).map(row=>row.period),[60,1]);
 assert.deepEqual(projectDailyChanges({...args,revisionDecision:{...revisionDecision,commit:false}}),[]);
 assert.deepEqual(projectDailyChanges({...args,revisionDecision:{...revisionDecision,basisChanged:true}}).map(row=>row.period),[5,20,60,1]);
});
test('cancelled and incomplete outcomes cannot admit a completed snapshot',()=>{
 const obs=sources(base),prev=save(base);
 assert.equal(planRecovery(base,prev,obs).mayCommitComplete,true);
 const stopped=planRecovery(base,prev,obs,{cancelled:true});
 assert.equal(stopped.status,'cancelled');assert.deepEqual(stopped.fresh,['AAA','BBB']);
 assert.equal(stopped.mayCommitComplete,false);assert.deepEqual(stopped.fetch,[]);
 obs.delete(dep(base,'series','BBB'));
 assert.equal(planRecovery(base,prev,obs).mayCommitComplete,false);
 assert.equal(planRecovery(base,null,obs).mayCommitComplete,false);
});
test('new close advances all rolling windows for the issuer and for benchmark consumers',()=>{
 const {projectDailyChanges}=require('../js/public-analysis-dependency-v1.js');
 const all=[1,5,20,60].map(period=>({...base,period}));
 const benchmarkUsers=all.map(spec=>({...spec,group:'industry',id:'hw',members:['CCC']}));
 const index=buildIndex([...all,...benchmarkUsers,kr]);
 const current='2026-11-25',future='2026-11-27';
 const windows=all.map(w=>({period:w.period,precise:true,dates:[current],fields:['close']}));
 const update={commit:true,status:'extend',changes:[{kind:'append',day:future,fields:['close','volume']}]};
 for(const [kind,id,affected] of [['series','AAA',all],['benchmark','SPY',[...all,...benchmarkUsers]]]){
  const inputs=projectDailyChanges({market:'US',kind,scope:base.scope,id,windows,revisionDecision:update});
  assert.deepEqual(inputs.map(x=>x.period),[1,5,20,60]);
  assert.deepEqual(index.impacted(inputs.map(input=>change(input))),ordered(...affected));
  assert.deepEqual(projectDailyChanges({market:'US',kind,scope:base.scope,id,revisionDecision:update,
   windows:windows.map(w=>({...w,rolling:false}))}),[]);
 }
});
test('incremental close/fill/volume invalidation yields the same end-to-end results as recompute',()=>{
 const {projectDailyChanges}=require('../js/public-analysis-dependency-v1.js');
 const days=Array.from({length:65},(_,i)=>new Date(Date.UTC(2026,7,1+i)).toISOString().slice(0,10));
 const prices=days.map((day,i)=>({day,close:100+i,volume:200+i}));
 const reference=days.map((day,i)=>({day,close:200+2*i,volume:500+i}));
 const windows=[1,5,20,60], pack=(rows,benchmark)=>Object.fromEntries(windows.map(n=>{
  const s=rows.at(-1),q=benchmark.at(-1),v=rows.find(x=>x.day===benchmark.at(-1-n).day);
  return [n,v?{relative:s.close/v.close-q.close/benchmark.at(-1-n).close,close:s.close}:null];
 }));
 const recalc=(before,after,beforeBench,afterBench,changes,kind)=>{
  const actual=pack(before,beforeBench),full=pack(after,afterBench);
  const windowsUsed=windows.map(period=>({period,precise:true,fields:['close'],
   dates:beforeBench.slice(-1-period).map(x=>x.day)}));
  const affected=projectDailyChanges({market:'US',kind,scope:base.scope,id:kind==='series'?'AAA':'SPY',
   windows:windowsUsed,revisionDecision:{commit:true,status:'correct',changes}});
  for(const i of affected)actual[i.period]=full[i.period];
  assert.deepEqual(actual,full);
  return affected.map(x=>x.period);
 };
 const tomorrow={day:'2026-10-05',close:190,volume:350};
 assert.deepEqual(recalc(prices,[...prices,tomorrow],reference,[...reference,{...tomorrow,close:400}],
  [{kind:'append',day:tomorrow.day,fields:['close']}],'benchmark'),windows);
 const edited=prices.map((x,i)=>i===44?{...x,close:x.close+10}:x);
 assert.deepEqual(recalc(prices,edited,reference,reference,[{kind:'correct',day:days[44],fields:['close']}],'series'),[20,60]);
 assert.deepEqual(recalc(edited,edited,reference,reference,[{kind:'correct',day:days[44],fields:['volume']}],'series'),[]);
 assert.deepEqual(recalc(prices.filter((_,i)=>i!==44),prices,reference,reference,[{kind:'fill',day:days[44],fields:['close']}],'series'),[20,60]);
});
