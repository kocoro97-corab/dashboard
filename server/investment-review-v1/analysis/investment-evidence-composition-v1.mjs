'use strict';
// Private host composition, regular-close reference only. No order, accounts,
// network, storage writes or new scoring. Host dependencies MUST be trusted.
import {createMarketEvidence} from './market-regime-evidence-v1.mjs';
import {createSectorEvidence} from './sector-evidence-v1.mjs';
import {createCandidateEvidence} from './candidate-evidence-v1.mjs';
import {equalEvidence as isDeepStrictEqual} from './evidence-equality.mjs';
const modes=['day','swing'], periods=[1,5,20,60];
const time=n=>Number.isSafeInteger(n)&&n>0;
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:^=-]{1,128}$/.test(x);
const day=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const keys=['market','day','cutoff','period','venue','source','basis','universe','methodVersion','session','benchmark','groupIds'];
const held=(reason,status='not-ready')=>({status,reason,items:[]});
const fail=(reason,status)=>{throw Object.assign(Error(reason),{hold:status??'not-ready',reason});};
const ensure=(v,r)=>{if(!v)fail(r);};
function scopeOK(s){return exact(s,keys)&&['KR','US'].includes(s.market)&&day(s.day)&&time(s.cutoff)&&periods.includes(s.period)&&[s.venue,s.source,s.basis,s.universe,s.methodVersion].every(token)&&s.session==='regular'&&s.benchmark===(s.market==='KR'?'^KS11':'SPY')&&Array.isArray(s.groupIds)&&s.groupIds.length<=100&&s.groupIds.every(token)&&new Set(s.groupIds).size===s.groupIds.length;}
function sameScope(a,b){return scopeOK(b)&&keys.every(k=>k==='groupIds'?JSON.stringify([...a[k]].sort())===JSON.stringify([...b[k]].sort()):a[k]===b[k]);}
function safeView(v){return exact(v,['status','label','blocking','reasons','conditions','action'])&&['insufficient','review-required','observed'].includes(v.status)&&['no-action','review-only'].includes(v.action)&&typeof v.label==='string'&&v.label.length<=300&&[v.blocking,v.reasons,v.conditions].every(a=>Array.isArray(a)&&a.length<=30&&a.every(x=>typeof x==='string'&&x.length<=300));}
const identity=(r,s)=>r?.market===s.market&&typeof r.listingId==='string'&&/^(KR|US):[A-Z0-9._-]{1,24}:[A-Z0-9.-]{1,24}$/.test(r.listingId)&&r.listingId.split(':')[0]===s.market&&r.listingId.split(':')[2]===r.symbol&&(s.market==='KR'?/^\d{6}$/:/^[A-Z][A-Z0-9.-]{0,14}$/).test(r.symbol);
function createInvestmentEvidenceComposition({loadSavedBundle,readRevision,verify,marketAssess,sectorAssess,leaderClass,strategy,now=Date.now}={}){
 if(![loadSavedBundle,readRevision,verify,marketAssess,sectorAssess,leaderClass,now,strategy?.readSaved].every(f=>typeof f==='function'))throw Error('COMPOSITION_CONFIG');
 async function read(scope,{signal}={}){
  try{
   const s=structuredClone(scope),start=now();let expires=Infinity;
   const live=()=>{if(signal?.aborted)fail('CANCELLED','cancelled');const n=now();if(!time(n)||n<start)fail('CLOCK');if(n>=expires)fail('EXPIRED','expired');};
   live();ensure(scopeOK(s)&&s.cutoff<=start,'SCOPE');
   const fence=async()=>{const r=await readRevision(structuredClone(s),{signal});live();ensure(exact(r,['revision','validUntil'])&&token(r.revision)&&time(r.validUntil)&&r.validUntil>now(),'REVISION_UNAVAILABLE');return r;};
   const before=await fence();expires=before.validUntil;live();
   const proof=async(kind,record)=>{live();const r=await verify({kind,scope:structuredClone(s),revision:before.revision,record:structuredClone(record)},{signal});live();return r===true;};
   // One saved-only input load, no request to providers. Host must bind the
   // exact bundle, the current calendar, listing universe and rights to revision.
   const b=structuredClone(await loadSavedBundle(structuredClone(s),{signal}));live();
   ensure(exact(b,['market','sector','candidate','strategyInput']),'BUNDLE');
   ensure(await proof('bundle',b),'BUNDLE_PROOF');
   const m=b.market?.schedule,q=b.sector?.schedule,c=b.candidate?.scope,d=b.strategyInput?.sector;
   ensure(m?.market===s.market&&m.day===s.day&&m.closeAt===s.cutoff&&m.session==='REGULAR_CLOSE'&&q?.market===s.market&&q.day===s.day&&q.cutoff===s.cutoff&&q.session==='REGULAR_CLOSE'&&q.calendarRevision===m.calendarRevision&&b.sector.benchmarkSymbol===s.benchmark&&b.sector.basis===s.basis&&sameScope(s,c),'LAYER_SCOPE');
   ensure(d&&['market','venue','source','basis','methodVersion','universe','session','cutoff'].every(k=>d[k]===s[k])&&d.expectedDay===s.day&&b.strategyInput.period===s.period,'STRATEGY_SCOPE');
   ensure(isDeepStrictEqual(b.strategyInput.catalog,b.candidate.catalog),'CATALOG_SCOPE');
   ensure(Array.isArray(b.strategyInput.groupScopes)&&JSON.stringify(b.strategyInput.groupScopes.map(g=>g?.id).sort())===JSON.stringify([...s.groupIds].sort()),'GROUP_SCOPE');
   // Market adapter does not return its retained expiry; record verified input
   // expiries here. Calendar/event rights are also covered by host fence.
   const marketVerify=async r=>{const yes=await proof('market:'+r.kind,r);if(yes){for(const k of ['validUntil','freshUntil'])if(time(r.record?.[k]))expires=Math.min(expires,r.record[k]);live();}return yes;};
   const mp=await createMarketEvidence({verify:marketVerify,assess:marketAssess,now}).prepare(b.market,{signal});live();
   const regime=marketAssess(mp.engineInput);ensure(regime?.region===s.market&&['descriptive','insufficient'].includes(regime.status)&&modes.every(k=>['undetermined','caution','context-only'].includes(regime.execution?.[k]))&&regime.risk,'MARKET_RESULT');
   const sector=await createSectorEvidence({verify:r=>proof('sector:'+r.kind,r),assess:sectorAssess,now}).evaluate(b.sector,{signal});live();
   ensure(sector.context.market===s.market&&sector.context.day===s.day&&sector.context.cutoff===s.cutoff&&time(sector.context.expiresAt)&&sector.result?.market===s.market&&['descriptive','insufficient'].includes(sector.result.status),'SECTOR_RESULT');expires=Math.min(expires,sector.context.expiresAt);live();
   // Existing candidate adapter authenticates each component. Its version reads
   // are pinned to this private call; real revision checked before/after here.
   const candidates=await createCandidateEvidence({verify:r=>proof('candidate:'+r.kind,r),readVersion:async()=>before.revision,leaderClass,now}).evaluate(b.candidate,{signal});live();
   ensure(candidates.status==='descriptive'&&candidates.market===s.market&&candidates.day===s.day&&candidates.cutoff===s.cutoff&&candidates.period===s.period&&candidates.version===before.revision&&time(candidates.expiresAt),'CANDIDATE_RESULT');expires=Math.min(expires,candidates.expiresAt);live();
   // These are separate descriptive methods: sector series vs constituent
   // sample averages. Do not equate them or produce a synthetic score.
   let strategies=null,reason=null;
   if(regime.status!=='descriptive'||sector.result.status!=='descriptive'||mp.engineInput.eventRisk.incomplete){reason='CONTEXT_INCOMPLETE';}
   else if(candidates.items.some(x=>x.classification!=='issue-only')){
    // Existing 5-6 runtime saved-first path; no tick, no cache writes here.
    const r=await strategy.readSaved(structuredClone(b.strategyInput),{signal});live();
    if(r?.status==='evidence-changed')fail('STRATEGY_CHANGED','evidence-changed');
    if(r?.status==='expired')fail('STRATEGY_EXPIRED','expired');
    if(r?.status==='cancelled')fail('CANCELLED','cancelled');
    if(r?.status==='saved-reference'){
     ensure(r.market===s.market&&r.day===s.day&&r.period===s.period&&r.cutoff===s.cutoff&&r.runs===0&&time(r.expiresAt)&&Array.isArray(r.items)&&r.items.length<=500,'STRATEGY_RESULT');
     expires=Math.min(expires,r.expiresAt);live();
     // An independent host must bind exact strategy input evidence to the
     // current market/sector/event/discovery records, not attest a DTO alone.
     // If the host cannot prove this relation no strategies are exposed.
     if(await proof('strategy-binding',{input:b.strategyInput,discovery:b.candidate.discovery,market:mp.engineInput,sector:sector.context,candidates,strategies:r}))strategies=r;
     else reason='STRATEGY_BINDING_UNVERIFIED';
    }else reason='STRATEGY_NOT_READY';
   }else reason='NO_RELATIVE_STRENGTH_CANDIDATE';
   const byId=new Map();
   if(strategies)for(const r of strategies.items){ensure(identity(r,s)&&!byId.has(r.listingId),'STRATEGY_IDENTITY');byId.set(r.listingId,r);}
   const items=candidates.items.map(c=>{
    ensure(identity(c,s)&&c.action==='review-only','CANDIDATE_IDENTITY');
    const r=byId.get(c.listingId);const out={listingId:c.listingId,symbol:c.symbol,market:c.market,classification:c.classification,groups:c.groups,issues:c.issues,action:'review-only',strategies:{}};
    for(const mode of modes){const x=r?.strategies?.[mode];let why=reason;
     if(c.classification==='issue-only')why='ISSUE_OBSERVATION_ONLY';else if(regime.execution[mode]==='undetermined')why='MODE_CONTEXT_UNDETERMINED';else if(!x||x.status!=='ready')why=why??'SAVED_STRATEGY_MISSING';else if(!safeView(x.view))why='STRATEGY_VIEW_INVALID';
     out.strategies[mode]=why?{status:'not-ready',reason:why}:{status:'saved-reference',view:structuredClone(x.view)};
    }return out;
   });
   const after=await fence();if(after.revision!==before.revision)fail('REVISION_CHANGED','evidence-changed');expires=Math.min(expires,after.validUntil);live();
   const partial=mp.missing.length>0||mp.engineInput.eventRisk.incomplete||regime.status!=='descriptive'||sector.missing.length>0||sector.result.status!=='descriptive'||candidates.coverage.partial||strategies?.partial===true||items.some(r=>modes.some(m=>r.strategies[m].status!=='saved-reference'));
   return {status:'historical-reference',canonical:false,market:s.market,day:s.day,cutoff:s.cutoff,period:s.period,revision:before.revision,expiresAt:expires,partial,marketContext:{regime,supplemental:mp.supplemental,missing:mp.missing,eventRisk:mp.engineInput.eventRisk},sectorContext:{result:sector.result,context:sector.context,missing:sector.missing,method:'sector-series'},candidateCoverage:candidates.coverage,candidateGroups:candidates.groups,items,method:'constituent-sample-relative-strength',action:'review-only'};
  }catch(e){if(signal?.aborted)return held('CANCELLED','cancelled');return e?.hold?held(e.reason,e.hold):held('EVIDENCE_UNAVAILABLE');}
 }
 return Object.freeze({read});
}
export {createInvestmentEvidenceComposition};
