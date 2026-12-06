'use strict';
// Host-owned read-only publication boundary. Not an HTTP route, no provider or DB writes.
import {projectHoldingReview} from '../analysis/personal-coach/holding-review-view-v1.mjs';
import {projectHabitReview} from '../analysis/personal-coach/habit-review-view-v1.mjs';
import {equalEvidence as equalTree} from '../analysis/evidence-equality.mjs';
import {equalFlatRecord as equal,validScope,validPin} from './review-web-primitives.mjs';
const time=x=>Number.isSafeInteger(x)&&x>0;
const id=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
const requireThat=(x)=>{if(!x)throw Error('REVIEW_UNAVAILABLE')};
const pick=(x,keys)=>{requireThat(x&&typeof x==='object'&&!Array.isArray(x));return Object.fromEntries(keys.filter(k=>Object.hasOwn(x,k)).map(k=>{const v=x[k];requireThat(v===null||typeof v==='boolean'||typeof v==='string'&&v.length<=300||typeof v==='number'&&Number.isFinite(v));return [k,v]}))};
const rows=(x,max,fn)=>{requireThat(Array.isArray(x)&&x.length<=max);return x.map(fn)};
const phrases=x=>rows(x,30,v=>{requireThat(typeof v==='string'&&v.length<=300);return v});
function strategy(x,historical=false){const p=pick(x,['status','reason']);requireThat(['saved-reference','not-ready'].includes(p.status));if(p.status==='saved-reference'){p.view={...pick(x.view,['status','label','action']),blocking:phrases(x.view.blocking),reasons:phrases(x.view.reasons),conditions:phrases(x.view.conditions)};if(historical)requireThat(['insufficient','review-required','observed'].includes(p.view.status)&&['no-action','review-only'].includes(p.view.action)&&typeof p.view.label==='string');}return p;}
function market(m,t,historicalUntil=null){requireThat(m.status==='historical-reference'&&m.canonical===false&&m.action==='review-only'&&['KR','US'].includes(m.market)&&time(m.cutoff)&&m.cutoff<=t&&time(m.expiresAt)&&(historicalUntil===null?m.expiresAt>t:m.expiresAt>m.cutoff)&&[1,5,20,60].includes(m.period));const ids=new Set();return {...pick(m,['status','canonical','market','day','cutoff','period','expiresAt','partial','action']),...(historicalUntil===null?{}:{evidenceExpiresAt:m.expiresAt,expiresAt:historicalUntil}),marketContext:{regime:{risk:pick(m.marketContext.regime.risk,['level']),execution:pick(m.marketContext.regime.execution,['day','swing'])}},candidateGroups:rows(m.candidateGroups,100,x=>pick(x,['id','expected','observed','status','groupRelativePp'])),items:rows(m.items,500,x=>{requireThat(x.market===m.market&&typeof x.listingId==='string'&&/^(KR|US):[A-Z0-9._-]{1,24}:[A-Z0-9.-]{1,24}$/.test(x.listingId)&&x.listingId.split(':')[0]===m.market&&x.listingId.split(':')[2]===x.symbol&&!ids.has(x.listingId)&&x.action==='review-only');ids.add(x.listingId);return {...pick(x,['listingId','symbol','market','classification','action']),groups:rows(x.groups,100,g=>pick(g,['id','changePct','marketRelativePp'])),issues:rows(x.issues,100,()=>({})),strategies:{day:strategy(x.strategies.day,historicalUntil!==null),swing:strategy(x.strategies.swing,historicalUntil!==null)}}})};}
function performance(p,t){if(p===null)return null;requireThat(p.status==='ready'&&p.orderPermitted===false&&time(p.asOf)&&p.asOf<=t&&time(p.expiresAt)&&p.expiresAt>t&&p.actual.basis==='FIFO_ANALYTICAL_NOT_BROKER');return {...pick(p,['status','asOf','expiresAt','comparisonStatus','orderPermitted']),actual:{basis:p.actual.basis,period:pick(p.actual.period,['start','end']),groups:rows(p.actual.groups,100000,g=>pick(g,['currency','horizon','strategy','marketRegime','closedFills','eligible','costWeightedReturnBps','winRateBps','profitFactorX10000']))},comparison:p.comparison===null?null:{reports:rows(p.comparison.reports,10000,g=>pick(g,['market','horizon','strategy','paired','assessment','actualMeanNetReturn','simulatedMeanNetReturn']))}};}
function risk(r,t){if(r===null)return null;requireThat(r.status==='ready'&&r.orderPermitted===false&&r.automaticRiskIncrease===false&&time(r.asOf)&&r.asOf<=t&&time(r.expiresAt)&&r.expiresAt>t);const keys=new Set(),scopes=new Map();return {...pick(r,['status','asOf','expiresAt','orderPermitted','automaticRiskIncrease']),plans:rows(r.plans,100,x=>{const p=pick(x,['listingId','currency','scope','horizon','strategy','action','validUntil','entryLowMinor','entryHighMinor','stopMinor','targetMinor','quantity','riskStatus']);const key=JSON.stringify([p.listingId,p.horizon,p.strategy]);requireThat(typeof p.listingId==='string'&&/^(KR|US):[A-Z0-9._-]{1,24}:[A-Z0-9.-]{1,24}$/.test(p.listingId)&&p.currency===(p.listingId.startsWith('KR:')?'KRW':'USD')&&['new','holding'].includes(p.scope)&&['DAY','SWING'].includes(p.horizon)&&!keys.has(key)&&(!scopes.has(p.listingId)||scopes.get(p.listingId)===p.scope)&&time(p.validUntil)&&p.validUntil>t&&[p.entryLowMinor,p.entryHighMinor,p.stopMinor,p.targetMinor].every(time)&&p.stopMinor<p.entryLowMinor&&p.entryLowMinor<=p.entryHighMinor&&p.entryHighMinor<p.targetMinor&&(p.scope==='new'?['watch','entry-review']:['hold-review','add-review','reduce-review','exit-review']).includes(p.action));keys.add(key);scopes.set(p.listingId,p.scope);requireThat(p.quantity===null||Number.isSafeInteger(p.quantity)&&p.quantity>=0&&['entry-review','add-review'].includes(p.action)&&['existing-conditional-ceiling','no-capacity'].includes(p.riskStatus));return p})};}
function createInvestmentReviewSnapshot({resolveScope,authorize,readRevision,readSavedBundle,attestBundle,readHistoricalMarkets,attestHistoricalMarkets,readHistoricalHoldingBundle,attestHistoricalHoldingBundle,now=Date.now}={}){
 requireThat([resolveScope,authorize,readRevision,readSavedBundle,attestBundle,now].every(f=>typeof f==='function'));
 const historical=typeof readHistoricalMarkets==='function'&&typeof attestHistoricalMarkets==='function';
 requireThat(historical||readHistoricalMarkets===undefined&&attestHistoricalMarkets===undefined);
 const historicalHolding=historical&&typeof readHistoricalHoldingBundle==='function'&&typeof attestHistoricalHoldingBundle==='function';
 requireThat(historicalHolding||readHistoricalHoldingBundle===undefined&&attestHistoricalHoldingBundle===undefined);
 // Reuse an original persisted private bundle; never renew its evidence or derive
 // current holdings from it. The host must prove closing basis, preservation,
 // current inventory revision, original binding, rights and latest eligible record.
 async function readHoldingReference(scope,t,signal,allowed,saved,accessUntil){try{
  requireThat(historicalHolding&&await allowed());
  const pin=structuredClone(await readRevision(scope.owner,scope.account,{signal}));
  // An expired trading lease does not authorize current trading. Only the exact
  // stable revision is used here, with a fresh independent archive attestation.
  requireThat(validPin(pin)&&/^[a-f0-9]{64}$/.test(pin.revision)&&time(pin.validUntil)&&await allowed());
  const record=structuredClone(await readHistoricalHoldingBundle(structuredClone(scope),{asOf:t,signal}));
  requireThat(record&&Object.keys(record).length===2&&Object.hasOwn(record,'bundle')&&time(record.validUntil)&&record.validUntil>now());
  const b=record.bundle,h=b?.holdingReview;
  requireThat(b?.source==='actual'&&equal(b.binding,{owner:scope.owner,account:scope.account,generation:b.binding?.generation})&&id(b.binding.generation)&&b.revision===pin.revision&&time(b.validUntil)&&time(h?.asOf)&&h.asOf<=t&&h.asOf<b.validUntil);
  const original=projectHoldingReview(h,h.asOf,pin.revision);
  requireThat(original&&Array.isArray(b.markets)&&b.markets.length>0&&b.markets.length<=2&&new Set(b.markets.map(m=>m.market)).size===b.markets.length);
  // Only records whose exact market evidence is still selected by the approved
  // public close reader may be shown. A missing or corrected basis fails closed.
  requireThat(b.markets.every(m=>m.cutoff<=original.asOf&&saved.markets.some(current=>equalTree(current,m)))&&original.items.every(x=>b.markets.some(m=>m.market===x.listingId.split(':')[0])));
  const expiresAt=Math.min(accessUntil,record.validUntil);
  requireThat(await allowed()&&await attestHistoricalHoldingBundle(structuredClone(scope),structuredClone(record),{asOf:t,signal})===true&&await allowed()&&now()<expiresAt);
  const basis=b.markets.map(m=>({market:m.market,day:m.day,cutoff:m.cutoff}));
  return {pin,view:{source:'actual',mode:'close-reference',asOf:original.asOf,evidenceExpiresAt:Math.min(original.expiresAt,b.validUntil),expiresAt,total:original.total,basis,items:original.items.map(h=>({...h,conditions:h.conditions.map(c=>({...c,label:c.label==='현재 분석 기준'?'당시 분석 기준':c.label}))}))}};
 }catch{return null;}}
 // Optional existing archive projection. The host must select the latest entitled
 // published close per market, verify exact saved records, current revisions and
 // rights. A short access lease is NOT a renewal of old trading evidence.
 async function readHistorical(session,scope,t,signal){try{
  requireThat(historical&&validScope(scope)&&time(t)&&typeof scope.owner==='string'&&scope.owner.length>0&&scope.owner.length<=256&&id(scope.account)&&id(scope.generation));
  const live=()=>!signal?.aborted&&time(now())&&now()>=t&&(!Object.hasOwn(scope,'expiresAt')||now()<scope.expiresAt);
  const allowed=async()=>live()&&equal(await resolveScope(session),scope)&&await authorize(scope.owner,scope.account,session)===true&&live()&&equal(await resolveScope(session),scope)&&live();
  requireThat(await allowed());
  const saved=structuredClone(await readHistoricalMarkets(structuredClone(scope),{asOf:t,signal}));
  requireThat(saved&&Object.keys(saved).length===2&&Array.isArray(saved.markets)&&saved.markets.length>0&&saved.markets.length<=2&&time(saved.validUntil)&&saved.validUntil>now());
  const expiresAt=Math.min(saved.validUntil,scope.expiresAt??Infinity,t+30000);
  const markets=rows(saved.markets,2,m=>market(m,t,expiresAt));
  requireThat(new Set(markets.map(m=>m.market)).size===markets.length&&markets.every(m=>typeof m.day==='string'&&/^\d{4}-\d\d-\d\d$/.test(m.day)&&Number.isFinite(Date.parse(m.day))&&new Date(m.day).toISOString().slice(0,10)===m.day));
  requireThat(await allowed());
  const holding=historicalHolding?await readHoldingReference(scope,t,signal,allowed,saved,expiresAt):null;
  requireThat(await allowed()&&await attestHistoricalMarkets(structuredClone(scope),structuredClone(saved),{asOf:t,signal})===true&&await allowed());
  let reference=null;
  if(holding){try{if(equal(await readRevision(scope.owner,scope.account,{signal}),holding.pin)&&await allowed()&&now()<holding.view.expiresAt)reference=holding.view;}catch{}}
  requireThat(await allowed()&&live()&&now()<expiresAt);
  if(reference&&now()>=reference.expiresAt)reference=null;
  return {source:'actual',mode:'historical-only',asOf:t,expiresAt,markets,performance:null,risk:null,...(reference?{historicalHoldingReview:reference}:{})};
 }catch{return null;}}
 return async function read(session,{signal}={}){let t,scope;try{
 t=now();requireThat(time(t)&&!signal?.aborted);scope=structuredClone(await resolveScope(session));requireThat(validScope(scope)&&typeof scope.owner==='string'&&scope.owner.length>0&&scope.owner.length<=256&&id(scope.account)&&id(scope.generation));
 const live=()=>!signal?.aborted&&time(now())&&now()>=t&&(!Object.hasOwn(scope,'expiresAt')||now()<scope.expiresAt);
 const allowed=async()=>live()&&equal(await resolveScope(session),scope)&&await authorize(scope.owner,scope.account,session)===true&&live()&&equal(await resolveScope(session),scope)&&live();
 requireThat(await allowed());const pin=structuredClone(await readRevision(scope.owner,scope.account,{signal}));requireThat(validPin(pin)&&/^[a-f0-9]{64}$/.test(pin.revision)&&time(pin.validUntil)&&pin.validUntil>t);
 const b=structuredClone(await readSavedBundle(scope.owner,scope.account,{asOf:t,revision:pin.revision,generation:scope.generation,signal}));requireThat(b?.source==='actual'&&equal(b.binding,{owner:scope.owner,account:scope.account,generation:scope.generation})&&b.revision===pin.revision&&time(b.validUntil)&&b.validUntil>t&&b.validUntil<=pin.validUntil);
 requireThat(await allowed()&&await attestBundle(scope.owner,scope.account,structuredClone(b),{revision:pin.revision,generation:scope.generation,signal})===true&&await allowed());
 const markets=rows(b.markets,2,x=>market(x,t));requireThat(new Set(markets.map(m=>m.market)).size===markets.length);const p=performance(b.performance,t),r=risk(b.risk,t);requireThat(!r||!r.plans.some(x=>x.quantity>0)||p!==null);const expiresAt=Math.min(b.validUntil,pin.validUntil,scope.expiresAt??Infinity,...markets.map(m=>m.expiresAt),p?.expiresAt??Infinity,r?.expiresAt??Infinity,...(r?.plans??[]).map(x=>x.validUntil));
 requireThat(await allowed()&&equal(await readRevision(scope.owner,scope.account,{signal}),pin)&&await allowed());const end=now();requireThat(time(end)&&end>=t&&end<expiresAt&&!signal?.aborted);
 const holding=projectHoldingReview(b.holdingReview,end,pin.revision);
 const habits=projectHabitReview(b.habitReview,end,pin.revision);
 return {source:'actual',asOf:t,expiresAt,markets,performance:p,risk:r,...(holding?{holdingReview:{source:holding.source,asOf:holding.asOf,expiresAt:Math.min(holding.expiresAt,expiresAt),total:holding.total,items:holding.items}}:{}),...(habits?{habitReview:{source:habits.source,asOf:habits.asOf,expiresAt:Math.min(habits.expiresAt,expiresAt),habits:habits.habits,comparisons:habits.comparisons,...(habits.breakdown?{breakdown:habits.breakdown}:{})}}:{})};
 }catch{return historical?readHistorical(session,scope,t,signal):null;}};
}
export {createInvestmentReviewSnapshot};
