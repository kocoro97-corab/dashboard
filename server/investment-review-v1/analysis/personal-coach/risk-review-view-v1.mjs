'use strict';
// Host-only post-publication guard. Never allocates additional risk or creates plans.
import {equalEvidence as isDeepStrictEqual} from '../evidence-equality.mjs';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const stamp=x=>Number.isSafeInteger(x)&&x>=0;
const int=x=>typeof x==='string'&&/^(0|-?[1-9][0-9]{0,29})$/.test(x);
const ck=(v,m)=>{if(!v)throw Error(m)};
const groupKey=p=>JSON.stringify([p.currency,p.horizon,p.strategy,p.marketRegime]);
const listingKey=p=>JSON.stringify([p.currency,p.listingId]);
const planKey=p=>JSON.stringify([p.listingId,p.currency,p.scope,p.horizon,p.strategy]);
const adds=p=>['entry-review','add-review'].includes(p.action);
const cash=x=>Number.isSafeInteger(x)&&x>=0;
const empty=()=>({schemaVersion:1,status:'unavailable',plans:[],orderPermitted:false});
function groupsOf(performance,t){
 if(performance?.status!=='ready')return new Map();
 ck(performance.orderPermitted===false&&stamp(performance.expiresAt)&&performance.expiresAt>t&&stamp(performance.asOf)&&performance.asOf<=t&&performance.actual?.basis==='FIFO_ANALYTICAL_NOT_BROKER'&&hex(performance.actual.evidenceVersion)&&Array.isArray(performance.actual.groups)&&performance.actual.groups.length<=100000,'PERFORMANCE');
 const groups=new Map();for(const g of performance.actual.groups){
  ck(['KRW','USD'].includes(g.currency)&&['DAY','SWING','LONG','UNKNOWN'].includes(g.horizon)&&id(g.strategy)&&id(g.marketRegime)&&typeof g.eligible==='boolean'&&Number.isSafeInteger(g.closedFills)&&g.closedFills>0&&Number.isSafeInteger(g.distinctSessions)&&g.distinctSessions>0&&g.distinctSessions<=g.closedFills&&int(g.netPnlMinor)&&int(g.matchedCostMinor)&&BigInt(g.matchedCostMinor)>0n&&!groups.has(groupKey(g)),'GROUP');
  ck(!g.eligible||![g.strategy,g.horizon,g.marketRegime].includes('UNKNOWN'),'GROUP');groups.set(groupKey(g),g);
 }return groups;
}
function project(p,t){
 ck(p&&id(p.listingId)&&/^(KR|US):[A-Z0-9._-]{1,24}:[A-Z0-9.-]{1,24}$/.test(p.listingId)&&p.currency===(p.listingId.startsWith('KR:')?'KRW':'USD')&&['new','holding'].includes(p.scope)&&['DAY','SWING'].includes(p.horizon)&&id(p.strategy)&&p.strategy!=='UNKNOWN'&&id(p.marketRegime)&&p.marketRegime!=='UNKNOWN'&&stamp(p.validUntil)&&p.validUntil>t,'PLAN');
 ck((p.scope==='new'?['watch','entry-review']:['hold-review','add-review','reduce-review','exit-review']).includes(p.action),'ACTION');
 ck([p.entryLowMinor,p.entryHighMinor,p.stopMinor,p.targetMinor].every(x=>cash(x)&&x>0)&&p.stopMinor<p.entryLowMinor&&p.entryLowMinor<=p.entryHighMinor&&p.entryHighMinor<p.targetMinor,'PRICE');
 ck([p.quantity,p.plannedCostMinor,p.modeledLossMinor].every(x=>x===null)||adds(p)&&[p.quantity,p.plannedCostMinor,p.modeledLossMinor].every(cash)&&BigInt(p.plannedCostMinor)>=BigInt(p.quantity)*BigInt(p.entryHighMinor)&&BigInt(p.modeledLossMinor)>=BigInt(p.quantity)*BigInt(p.entryHighMinor-p.stopMinor)&&((p.quantity===0)===(p.plannedCostMinor===0))&&((p.quantity===0)===(p.modeledLossMinor===0)),'CEILING');
 const keys=['listingId','currency','scope','horizon','strategy','marketRegime','action','validUntil','entryLowMinor','entryHighMinor','stopMinor','targetMinor','quantity','plannedCostMinor','modeledLossMinor'];
 return Object.fromEntries(keys.map(k=>[k,p[k]]));
}
const hold=(p,reason)=>{p.quantity=p.plannedCostMinor=p.modeledLossMinor=null;p.riskStatus=reason};
// Must be the host's current, independently attested post-V6 publication bundle.
// The revision pins account, market, performance, preferences, policy, allocation.
// Never accept raw browser inputs or use this as an order authorization.
function createRiskReviewView({resolveScope,authorize,readRevision,readBundle,attestBundle,now=Date.now}={}){
 ck([resolveScope,authorize,readRevision,readBundle,attestBundle,now].every(f=>typeof f==='function'),'CONFIG');
 return async function read(session,{signal}={}){
  try{
   const t=now();ck(stamp(t)&&!signal?.aborted,'CLOCK');
   const s=structuredClone(await resolveScope(session));ck(s&&typeof s.owner==='string'&&s.owner.length>0&&s.owner.length<=256&&id(s.account)&&id(s.generation),'SCOPE');
   const allowed=async()=>!signal?.aborted&&isDeepStrictEqual(await resolveScope(session),s)&&await authorize(s.owner,s.account,session)===true&&!signal?.aborted;
   ck(await allowed(),'AUTH');const opts={signal};const pin=structuredClone(await readRevision(s.owner,s.account,opts));
   ck(pin&&hex(pin.revision)&&stamp(pin.validUntil)&&pin.validUntil>t,'PIN');
   const b=structuredClone(await readBundle(s.owner,s.account,{asOf:t,...opts}));
   ck(b&&b.revision===pin.revision&&stamp(b.validUntil)&&b.validUntil>t&&b.validUntil<=pin.validUntil,'BUNDLE');
   ck(await allowed()&&await attestBundle(s.owner,s.account,structuredClone(b),{revision:pin.revision,...opts})===true&&await allowed(),'PROOF');
   const c=b.coach;ck(c?.status==='ready'&&stamp(c.expiresAt)&&c.expiresAt>t&&Array.isArray(c.report?.plans)&&c.report.plans.length<=100,'COACH');
   const perf=b.performance;const groups=groupsOf(perf,t);const seen=new Set(),scopes=new Map(),rows=c.report.plans.map(x=>{const p=project(x,t),k=planKey(p),l=listingKey(p);ck(!seen.has(k)&&(!scopes.has(l)||scopes.get(l)===p.scope),'DUPLICATE_OR_SCOPE');seen.add(k);scopes.set(l,p.scope);return p});
   // The V6 shared allocation is independently attested, not reconstructed here.
   // Additional sanity checks: no independent positive ceilings for multiple adds,
   // and no positive ceilings on alternate strategies for the same listing.
   const additions=rows.filter(adds),positive=additions.filter(p=>p.quantity>0);
   const unsafeShared=additions.length>1&&positive.length>0&&c.report.allocationBasis!=='shared-conditional';
   const dup=new Set(),used=new Set();for(const p of positive){const k=listingKey(p);if(used.has(k))dup.add(k);used.add(k)}
   for(const p of rows){
    const g=groups.get(groupKey(p));p.historyStatus=!g?.eligible?'insufficient':BigInt(g.netPnlMinor)>0n?'positive':'nonpositive';p.closedFills=g?.closedFills??null;p.distinctSessions=g?.distinctSessions??null;
    // Descriptive historical context only. No causal claim or promotion of model results.
    p.reviewClass=['reduce-review','exit-review'].includes(p.action)?'risk-review':p.action==='hold-review'?'holding-review':p.action==='watch'?'watch-only':p.historyStatus==='positive'?'historical-positive-review':p.historyStatus==='nonpositive'?'historical-nonpositive-review':'evidence-review';
    if(!adds(p)){hold(p,'not-additive');continue;}
    if(unsafeShared||dup.has(listingKey(p))){hold(p,'allocation-conflict');continue;}
    if(p.historyStatus==='nonpositive'){hold(p,'nonpositive-history');continue;}
    // Conservative output gate, not a new size formula. Existing V6 could show a
    // conditional size when no history matched. Here insufficient evidence hides it.
    if(p.historyStatus==='insufficient'){hold(p,'insufficient-history');continue;}
    p.riskStatus=p.quantity===null?'existing-ceiling-unavailable':p.quantity===0?'no-capacity':'existing-conditional-ceiling';
   }
   const expiresAt=Math.min(pin.validUntil,b.validUntil,c.expiresAt,perf?.status==='ready'?perf.expiresAt:Infinity,...rows.map(p=>p.validUntil));
   ck(await allowed()&&isDeepStrictEqual(await readRevision(s.owner,s.account,opts),pin)&&await allowed(),'CHANGED');const done=now();ck(stamp(done)&&done>=t&&done<expiresAt,'EXPIRED');
   return {schemaVersion:1,status:'ready',asOf:t,expiresAt,plans:rows,orderPermitted:false,automaticRiskIncrease:false,lossSequenceStatus:'unavailable-from-aggregate',portfolioDrawdown:null,warnings:['CONDITIONAL_CEILINGS_NOT_ORDERS_OR_GUARANTEED_LOSS','NO_AUTOMATIC_REASSIGNMENT_OF_WITHHELD_RISK','HISTORICAL_GROUPS_NOT_CAUSAL','NO_LOSS_CAUSE_INFERENCE_FROM_AGGREGATES']};
  }catch{return empty();}
 };
}
export {createRiskReviewView};
