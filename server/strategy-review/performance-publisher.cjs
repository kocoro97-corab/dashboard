'use strict';
// Trusted host only. Never accept owner, manifest, result or proof from a browser.
// No network, orders or database writes. Scope resolver/attestations are injected
// by the authenticated host; there is intentionally no default grant.
const {analyzeCohort,comparisonDimensions}=require('./cohort-review.cjs');
const oracle=require('../../js/strategy-validation-v1.js');
const {normalize}=require('../../js/strategy-performance-v1.js');
const {createHash}=require('node:crypto');
const ok=(v,m)=>{if(!v)throw Error(m);};
const stamp=v=>Number.isSafeInteger(v)&&v>=0&&v<=253402300799999;
const iso=v=>{ok(stamp(v),'CLOCK');return new Date(v).toISOString();};
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(a),Math.abs(b));
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const empty=()=>({schemaVersion:1,status:'unavailable'});
const day=(at,market)=>new Intl.DateTimeFormat('en-CA',{timeZone:market==='KR'?'Asia/Seoul':'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(at));
// Independent arithmetic check: cash received minus cash spent / cash spent.
// V4 entry/exit already incorporate modeled slippage. Never subtract it again.
function checkCash(s,r){const spent=r.entry+r.entry*s.buyCostBps/10000;
 const received=r.exit-r.exit*s.sellCostBps/10000;
 ok(spent>0&&received>0&&near((received-spent)/spent,r.netReturn),'CASH_MISMATCH');}
function record(snapshot,context,r,proof){
 const s=snapshot.signal;
 const style=s.mode==='intraday'?'day':'swing';
 // The existing UI groups by strategy. Include all comparable dimensions,
 // not only a version name. No unsupported holding or realized scope.
 const strategy=`${s.strategyVersion}/${s.horizon}d/${s.intervalMinutes??'daily'}/${s.trigger?.kind??'next-open'}`;
 const comparisonKey=digest(comparisonDimensions(s));
 const base={id:digest([snapshot.digest,s.id]),tradeDate:day(s.recordedAt,s.market),strategy,style,market:s.market,industry:context.industry,symbol:s.listingId,scope:'new',signalAt:iso(s.recordedAt),entryAt:null,exitAt:null,netReturn:null,capitalBasisVerified:false,capitalBasisId:null,capitalReturn:null,comparisonKey,regime:context.regime,theme:context.theme,role:context.role};
 if(r.status==='no-trade')return {...base,status:'unfilled',failureReason:r.reason};
 ok(r.status==='closed','INCOMPLETE');checkCash(s,r);
 // Swing only supplies dates. Resolve modeled open and outcome-available time
 // from verified sessions/bars; don't invent an intrabar fill timestamp.
 let entryAt,exitAt;
 if(style==='day'){
  entryAt=r.entryAt;exitAt=r.exitKnownAt;
  ok(stamp(r.exitBarOpenAt)&&r.exitBarOpenAt>=entryAt&&r.exitKnownAt>r.exitBarOpenAt&&r.signalAvailableAt<entryAt,'INTRADAY_CLOCK');
 }else{
  ok(Array.isArray(proof?.sessions)&&Array.isArray(proof?.bars),'SWING_PROOF');
  const e=proof.sessions.filter(t=>t.day===r.entryDay&&t.market===s.market),x=proof.sessions.filter(t=>t.day===r.exitDay&&t.market===s.market),b=proof.bars.filter(t=>t.day===r.exitDay&&t.listingId===s.listingId&&t.currency===s.currency&&t.final===true);
  ok(e.length===1&&x.length===1&&b.length===1&&stamp(e[0].openAt)&&stamp(x[0].closeAt)&&stamp(b[0].availableAt)&&b[0].availableAt>=x[0].closeAt,'SWING_CLOCK');
  entryAt=e[0].openAt;exitAt=b[0].availableAt;
 }
 ok(stamp(entryAt)&&stamp(exitAt)&&entryAt>s.recordedAt&&exitAt>entryAt&&exitAt<=r.asOf,'MODEL_CLOCK');
 return {...base,status:'closed',entryAt:iso(entryAt),exitAt:iso(exitAt),netReturn:r.netReturn,failureReason:r.netReturn<0?r.reason:null};
}
// Existing independent oracle is not run against fabricated fills. Its distinct
// execution-reference cost contract is retained; a report is explicitly not a
// certification of the V4 simulated trade or a live execution permission.
function auditExecutionEvidence(input){const result=oracle.verify(structuredClone(input));return {...result,source:'separate-execution-evidence',simulationCertified:false,groundTruthVerified:false,liveTradeAuthorized:false};}
function createPerformancePublisher({authenticate,resolveStudy,authorizeView,attestManifest,attestResult,now=Date.now,leaseMs=30000}={}){
 ok([authenticate,resolveStudy,authorizeView,attestManifest,attestResult,now].every(f=>typeof f==='function')&&Number.isInteger(leaseMs)&&leaseMs>0&&leaseMs<=60000,'PUBLISH_CONFIG');
 return async(session)=>{
  try{
   const start=now();ok(stamp(start),'CLOCK');const owner=await authenticate(session);ok(typeof owner==='string'&&owner.length>0&&owner.length<=256,'AUTH');
   const bundle=structuredClone(await resolveStudy(owner,start));
   ok(bundle&&stamp(bundle.validUntil)&&bundle.validUntil>start&&Array.isArray(bundle.results)&&bundle.results.length<=10000&&Array.isArray(bundle.manifest?.payload?.entries)&&bundle.manifest.payload.entries.length<=10000,'SCOPE');
   ok(await authorizeView(owner,session,bundle,start)===true,'DENIED');
   const {manifest,results}=bundle;const proofs=bundle.proofs??{};
   ok(await attestManifest(owner,structuredClone(manifest),start)===true,'MANIFEST');
   const expected=new Map(manifest.payload.entries.map(e=>[e.snapshot.signal.id,e]));
   const checked=new Set();
   for(const r of results){const entry=expected.get(r.id);ok(entry&&!checked.has(r.id),'ROSTER');
    const proof=Object.hasOwn(proofs,r.id)?proofs[r.id]:null;
    ok(await attestResult(owner,structuredClone(entry.snapshot),structuredClone(r),structuredClone(proof),start)===true,'RESULT_RIGHTS');checked.add(r.id);}
   const report=analyzeCohort(manifest,results,{asOf:start,attest:()=>true,attestResult:(s,r)=>checked.has(r.id)});
   // Do not drop missing, pending or unverified rows and then publish winners.
   if(report.received!==report.total||results.some(r=>!['closed','no-trade'].includes(r.status)))return empty();
   const byId=new Map(results.map(r=>[r.id,r]));
   const records=manifest.payload.entries.map(({snapshot,context})=>record(snapshot,context,byId.get(snapshot.signal.id),Object.hasOwn(proofs,snapshot.signal.id)?proofs[snapshot.signal.id]:null));
   ok(normalize(records).rejected===0,'UI_CONTRACT');
   const end=now();ok(stamp(end)&&end>=start&&end<bundle.validUntil&&end<start+leaseMs,'LEASE');
   ok(await authenticate(session)===owner&&await authorizeView(owner,session,bundle,end)===true,'SESSION_CHANGED');
   const done=now();ok(stamp(done)&&done>=end&&done<bundle.validUntil&&done<start+leaseMs,'LEASE');
   const p=manifest.payload,reviewPolicy={schemaVersion:1,minClosed:p.minClosed,minDays:p.minDays,minSymbols:p.minSymbols,model:'simulated-ohlcv',manifestDigest:manifest.digest};
   return {schemaVersion:1,status:'ready',source:'backtest',asOf:iso(start),expiresAt:iso(Math.min(bundle.validUntil,start+leaseMs)),records,reviewPolicy,resultRevision:digest({reviewPolicy,records})};
  }catch{return empty();}
 };
}
module.exports=Object.freeze({createPerformancePublisher,auditExecutionEvidence});
