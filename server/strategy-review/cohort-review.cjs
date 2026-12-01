'use strict';
// Offline descriptive analysis. No strategy selection, provider calls or orders.
const {createHash}=require('node:crypto');
const daily=require('./strategy-review.cjs'), intra=require('./intraday-review.cjs');
const ok=(v,m)=>{if(!v)throw Error(m);};
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,96}$/.test(x);
const stamp=x=>Number.isSafeInteger(x)&&x>=0&&x<=8640000000000000;
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const near=(a,b)=>finite(a)&&finite(b)&&Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(a),Math.abs(b));
const models={swing:'next-open-long-v1',intraday:'next-observable-open-long-intraday-v1'};
const statuses=['closed','pending','no-trade','unverified'];
// Cost and capacity assumptions must match before pooling independent trades.
function comparisonDimensions(s){return [s.market,s.currency,s.mode,s.strategyVersion,s.horizon,s.intervalMinutes??null,s.trigger?.kind??'next-open',s.buyCostBps,s.sellCostBps,s.buySlippageBps??null,s.sellSlippageBps??null,s.maxParticipationBps??null,s.quantity??null,s.trigger?.minVolume??null,s.trigger?.minTurnover??null];}
function netReturn(entry,exit,buyBps,sellBps){ok(finite(entry)&&entry>0&&entry<=2e12&&finite(exit)&&exit>0&&exit<=2e12&&[buyBps,sellBps].every(v=>finite(v)&&v>=0&&v<10000),'COST_INPUT');return exit*(1-sellBps/10000)/(entry*(1+buyBps/10000))-1;}
const verify=s=>s?.signal?.mode==='intraday'?intra.verifyIntraday(s):daily.verify(s);
function day(t,market){return new Intl.DateTimeFormat('en-CA',{timeZone:market==='KR'?'Asia/Seoul':'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t));}
// The host must independently attest the manifest was recorded at the time,
// the roster is complete (including delisted names), and source rights persist.
function sealCohort({studyId,policyVersion,from,to,minClosed,minDays,minSymbols,stressBps,entries}){
 ok(token(studyId)&&token(policyVersion)&&stamp(from)&&stamp(to)&&from<to&&[minClosed,minDays,minSymbols].every(x=>Number.isInteger(x)&&x>=1&&x<=100000)&&finite(stressBps)&&stressBps>0&&stressBps<=1000,'POLICY');
 ok(Array.isArray(entries)&&entries.length>0&&entries.length<=100000,'ROSTER');
 const ids=new Set();const rows=entries.map(({snapshot,context})=>{
  const s=verify(snapshot);ok(!ids.has(s.id)&&s.recordedAt>=from&&s.recordedAt<=to,'ROSTER_ID_OR_TIME');ids.add(s.id);
  ok(context&&['risk-on','neutral','risk-off','unknown'].includes(context.regime)&&['leader','follower','unknown'].includes(context.role)&&token(context.industry)&&token(context.theme)&&token(context.refId)&&stamp(context.availableAt)&&context.availableAt<=s.evidenceCutoff,'CONTEXT');
  const ctx={regime:context.regime,role:context.role,industry:context.industry,theme:context.theme,refId:context.refId,availableAt:context.availableAt};
  const ref=s.evidenceRefs.find(r=>r.id===ctx.refId);ok(ref&&ref.availableAt===ctx.availableAt&&ref.sha256===hash(ctx),'CONTEXT_EVIDENCE');
  return {snapshot:structuredClone(snapshot),context:ctx};
 }).sort((a,b)=>a.snapshot.signal.id.localeCompare(b.snapshot.signal.id,'en'));
 const payload={studyId,policyVersion,from,to,minClosed,minDays,minSymbols,stressBps,entries:rows};return {payload,digest:hash(payload)};
}
function analyzeCohort(manifest,results,{asOf,attest,attestResult}={}){
 const m=sealCohort(manifest.payload);ok(m.digest===manifest.digest,'MANIFEST_DIGEST');const p=m.payload;
 ok(stamp(asOf)&&asOf>=p.to&&typeof attest==='function'&&attest(structuredClone(m),asOf)===true,'MANIFEST_UNATTESTED');
 ok(Array.isArray(results)&&results.length<=p.entries.length&&typeof attestResult==='function','RESULTS');
 const expected=new Map(p.entries.map(x=>[x.snapshot.signal.id,x])),seen=new Map();
 for(const r of results){const x=expected.get(r?.id);ok(x&&!seen.has(r.id),'RESULT_ROSTER');const s=x.snapshot.signal;
  ok(r.digest===x.snapshot.digest&&r.market===s.market&&r.currency===s.currency&&r.listingId===s.listingId&&r.strategyVersion===s.strategyVersion&&r.horizon===s.horizon&&r.model===models[s.mode]&&stamp(r.asOf)&&r.asOf>=s.recordedAt&&r.asOf<=asOf&&statuses.includes(r.status),'RESULT_ID_OR_TIME');
  if(s.mode==='intraday')ok(r.mode==='intraday'&&r.intervalMinutes===s.intervalMinutes,'INTERVAL');
  if(r.status==='closed'){
   ok(typeof r.ambiguous==='boolean'&&near(r.netReturn,netReturn(r.entry,r.exit,s.buyCostBps,s.sellCostBps)),'RETURN_MISMATCH');
   if(s.mode==='intraday'){
    const interval=s.intervalMinutes*60000;
    ok(r.execution==='simulated-ohlcv-capacity-proxy'&&stamp(r.entryAt)&&r.entryAt>s.recordedAt&&r.entryAt<s.entryDeadline&&
       stamp(r.signalAvailableAt)&&r.signalAvailableAt<r.entryAt&&
       (s.trigger.kind==='immediate'?r.signalAt===null&&r.signalAvailableAt===s.recordedAt:stamp(r.signalAt)&&r.signalAt>s.recordedAt&&r.signalAt<=r.signalAvailableAt)&&
       stamp(r.exitBarOpenAt)&&r.exitBarOpenAt>=r.entryAt&&(r.exitBarOpenAt-r.entryAt)%interval===0&&
       Number.isInteger(r.holdingBars)&&r.holdingBars===(r.exitBarOpenAt-r.entryAt)/interval+1&&
       stamp(r.exitKnownAt)&&r.exitKnownAt>=r.exitBarOpenAt+interval&&r.exitKnownAt<=r.asOf,'INTRADAY_TIMING');
   }
   else ok(typeof r.entryDay==='string'&&typeof r.exitDay==='string'&&r.entryDay>=day(s.recordedAt,s.market)&&r.exitDay>=r.entryDay&&r.exitDay<=day(r.asOf,s.market),'SWING_TIMING');
  }else ok(r.netReturn==null,'NONCLOSED_RETURN');
  ok(attestResult(structuredClone(x.snapshot),structuredClone(r),asOf)===true,'RESULT_UNATTESTED');
  seen.set(r.id,r);
 }
 const groups=new Map();
 for(const {snapshot,context:c} of p.entries){const s=snapshot.signal,r=seen.get(s.id);const base=comparisonDimensions(s);
  // Each dimension is a separate marginal report, not additive portfolio P&L.
  for(const [dimension,value] of [['overall','all'],['regime',c.regime],['industry',c.industry],['theme',c.theme],['role',c.role],['regimeIndustry',[c.regime,c.industry]]]){
   const key=JSON.stringify([base,dimension,value]);if(!groups.has(key))groups.set(key,{base,dimension,value,rows:[]});groups.get(key).rows.push({s,r,c});
  }
 }
 const reports=[];
 for(const {base,dimension,value,rows} of groups.values()){
  const counts={closed:0,pending:0,'no-trade':0,unverified:0,missing:0};const closed=[];let gains=0,loss=0,wins=0,losses=0,flat=0,stress=0,ambiguous=0;
  const days=new Set(),symbols=new Set();for(const {s,r} of rows){counts[r?.status??'missing']++;if(r?.status!=='closed')continue;closed.push(r);days.add(day(s.recordedAt,s.market));symbols.add(s.listingId);const n=r.netReturn;if(n>0){wins++;gains+=n;}else if(n<0){losses++;loss-=n;}else flat++;stress+=netReturn(r.entry,r.exit,s.buyCostBps+p.stressBps,s.sellCostBps+p.stressBps);ambiguous+=Number(r.ambiguous);}
  const n=closed.length;const incomplete=counts.pending+counts.unverified+counts.missing>0;const unknown=value==='unknown'||(Array.isArray(value)&&value.includes('unknown'));const adequate=!incomplete&&!unknown&&n>=p.minClosed&&days.size>=p.minDays&&symbols.size>=p.minSymbols;
  reports.push({market:base[0],currency:base[1],mode:base[2],strategyVersion:base[3],horizon:base[4],intervalMinutes:base[5],trigger:base[6],comparisonKey:hash(base),costAssumptions:{buyCostBps:base[7],sellCostBps:base[8],buySlippageBps:base[9],sellSlippageBps:base[10],maxParticipationBps:base[11],quantity:base[12],minVolume:base[13],minTurnover:base[14]},dimension,value,total:rows.length,counts,closedRate:n/rows.length,distinctDecisionDays:days.size,distinctListings:symbols.size,ambiguous,assessment:incomplete?'incomplete':unknown?'unclassified':adequate?'descriptive-only':'insufficient-sample',wins,losses,flat,winRate:adequate?wins/n:null,meanNetReturn:adequate?(gains-loss)/n:null,profitLossRatio:adequate&&wins&&losses?(gains/wins)/(loss/losses):null,profitFactor:adequate&&loss>0?gains/loss:null,stressMeanNetReturn:adequate?stress/n:null,portfolioReturn:null,maxDrawdown:null});
 }
 return {studyId:p.studyId,manifestDigest:m.digest,asOf,source:'backtest',intent:'candidate',policyVersion:p.policyVersion,stressBps:p.stressBps,total:p.entries.length,received:seen.size,reports,conclusion:'descriptive-only-not-investment-validity'};
}
module.exports=Object.freeze({netReturn,sealCohort,analyzeCohort,contextDigest:hash,comparisonDimensions});
