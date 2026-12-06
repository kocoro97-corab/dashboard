'use strict';
// Host-only decorator for the existing V6 createSavedMarketPlans generator.
// No account collection, prices, ranking, order or persistence. All callbacks
// must be owned by a trusted host; fixture attestations are not live proof.
import {hashEvidence as hash} from '../evidence-hash.mjs';
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:^=-]{1,128}$/.test(x);
const time=x=>Number.isSafeInteger(x)&&x>0;
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(y=>Object.hasOwn(x,y));
const key=x=>JSON.stringify([x.listingId,x.currency]);
const pkey=x=>JSON.stringify([x.listingId,x.currency,x.scope,x.horizon,x.strategy]);
const modes={DAY:'day',SWING:'swing'};
const identity=(id,c)=>typeof id==='string'&&/^(KR|US):[A-Z0-9._-]{1,24}:[A-Z0-9.-]{1,24}$/.test(id)&& (c==='KRW'?/^KR:[^:]+:\d{6}$/.test(id):c==='USD'&&/^US:[^:]+:[A-Z][A-Z0-9.-]{0,14}$/.test(id));
const day=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const price=x=>typeof x==='string'&&/^[1-9][0-9]{0,14}$/.test(x);
const phrase=x=>typeof x==='string'&&x.trim().length>0&&x.length<=240&&!/[\x00-\x1f]/.test(x);
const scopeKeys=['market','day','cutoff','period','venue','source','basis','universe','methodVersion','session','benchmark','groupIds'];
const safePlanKeys=['listingId','currency','scope','horizon','strategy','marketRegime','action','observedAt','validUntil','entryLowMinor','entryHighMinor','stopMinor','targetMinor','condition','invalidation','reason'];
const held=reason=>({status:'unavailable',reason,plans:[]});
function validPlan(p,asOf,now){return exact(p,safePlanKeys)&&identity(p.listingId,p.currency)&&['new','holding'].includes(p.scope)&&Object.hasOwn(modes,p.horizon)&&token(p.strategy)&&p.strategy!=='UNKNOWN'&&token(p.marketRegime)&&p.marketRegime!=='UNKNOWN'&&(p.scope==='new'?p.action==='entry-review':['hold-review','add-review'].includes(p.action))&&time(p.observedAt)&&p.observedAt<=asOf&&time(p.validUntil)&&p.validUntil>now&&p.validUntil>p.observedAt&&[p.condition,p.invalidation,p.reason].every(phrase)&&[p.entryLowMinor,p.entryHighMinor,p.stopMinor,p.targetMinor].every(price)&&BigInt(p.stopMinor)<BigInt(p.entryLowMinor)&&BigInt(p.entryLowMinor)<=BigInt(p.entryHighMinor)&&BigInt(p.entryHighMinor)<BigInt(p.targetMinor);}
function inventory(analysis,facts){const open=analysis?.open,h=facts?.holdings;if(analysis?.status!=='calculated'||facts?.holdingCoverage?.complete!==true||!Array.isArray(open)||!Array.isArray(h)||open.length!==h.length||open.length>10000)return null;const valid=x=>identity(x?.listingId,x?.currency)&&Number.isSafeInteger(x.quantity)&&x.quantity>0;if(!open.every(valid)||!h.every(valid))return null;const map=new Map(open.map(x=>[key(x),x.quantity]));return map.size===open.length&&new Set(h.map(key)).size===h.length&&h.every(x=>map.get(key(x))===x.quantity)?map:null;}
function createComposedMarketPlans({generate,composition,loadPublicScopes,readMarketRevision,readAccountRevision,authorize,attestInventory,attestPlanBinding,enableHoldingAddReview=false,now=Date.now,holdingMaxAgeMs}={}){
 if(![generate,composition?.read,loadPublicScopes,readMarketRevision,readAccountRevision,authorize,attestInventory,attestPlanBinding,now].every(f=>typeof f==='function')||!Number.isSafeInteger(holdingMaxAgeMs)||holdingMaxAgeMs<=0)throw Error('COMPOSED_COACH_CONFIG');
 return async function select(request,{signal}={}){
  try{
   const r=structuredClone(request),{owner,account,analysis,facts,asOf,revision}=r,start=now();
   if(typeof owner!=='string'||!owner||owner.length>256||!token(account)||!token(revision)||!time(start)||!time(asOf)||asOf>start||facts?.asOf!==asOf||facts?.revision!==revision||!time(facts.expiresAt)||!time(facts?.holdingCoverage?.asOf)||facts.holdingCoverage.asOf>asOf)return held('SCOPE');
   let expires=Math.min(facts.expiresAt,facts.holdingCoverage.asOf+holdingMaxAgeMs);
   const live=()=>!signal?.aborted&&time(now())&&now()>=start&&now()<expires;
   const allowed=async()=>live()&&await authorize(owner,account)===true&&live();
   const accountCurrent=async()=>await allowed()&&await readAccountRevision(owner,account,{signal})===revision&&await allowed();
   const owned=inventory(analysis,facts);
   const inventoryCurrent=async()=>await allowed()&&await attestInventory(owner,account,{revision,asOf,analysis:structuredClone(analysis),holdings:structuredClone(facts.holdings),coverage:structuredClone(facts.holdingCoverage)},{signal})===true&&await allowed();
   if(!owned||!await accountCurrent()||!await inventoryCurrent())return held('INVENTORY');
   // Public reads receive only time and market scope, never identity or holdings.
   const scopes=structuredClone(await loadPublicScopes({asOf},{signal}));
   if(!live()||!Array.isArray(scopes)||!scopes.length||scopes.length>2)return held('MARKET_SCOPE');
   const contexts=new Map();
   for(const s of scopes){
    if(!exact(s,scopeKeys)||!['KR','US'].includes(s.market)||contexts.has(s.market)||!day(s.day)||!time(s.cutoff)||s.cutoff>asOf||![1,5,20,60].includes(s.period)||![s.venue,s.source,s.basis,s.universe,s.methodVersion].every(token)||!Array.isArray(s.groupIds)||s.groupIds.length>100||!s.groupIds.every(token)||new Set(s.groupIds).size!==s.groupIds.length||s.session!=='regular'||s.benchmark!==(s.market==='KR'?'^KS11':'SPY'))return held('MARKET_SCOPE');
    const fence=async()=>{const f=await readMarketRevision(structuredClone(s),{signal});return live()&&exact(f,['revision','validUntil'])&&token(f.revision)&&time(f.validUntil)&&f.validUntil>now()?f:null;};
    const before=await fence();if(!before)return held('MARKET_REVISION');
    const c=structuredClone(await composition.read(structuredClone(s),{signal}));
    if(!live()||c?.status!=='historical-reference'||c.canonical!==false||c.action!=='review-only'||c.market!==s.market||c.day!==s.day||c.cutoff!==s.cutoff||c.period!==s.period||c.revision!==before.revision||!time(c.expiresAt)||c.expiresAt<=now()||!Array.isArray(c.items)||c.items.length>500)return held('MARKET_CONTEXT');
    expires=Math.min(expires,before.validUntil,c.expiresAt);
    const rows=new Map();for(const i of c.items){if(!identity(i?.listingId,s.market==='KR'?'KRW':'USD')||i.market!==s.market||i.symbol!==i.listingId.split(':')[2]||i.action!=='review-only'||rows.has(i.listingId)||!['relative-strength','relative-strength-and-issue','issue-only'].includes(i.classification))return held('CANDIDATE_IDENTITY');rows.set(i.listingId,i);}
    contexts.set(s.market,{s,c,rows,fence,before});
   }
   if(!await allowed())return held('SCOPE');
   const base=structuredClone(await generate(structuredClone(r)));
   if(!live()||base?.status!=='ready'||!token(base.batchRef)||!Array.isArray(base.plans)||base.plans.length>100)return held('PLAN_GENERATOR');
   const plans=[],seen=new Set();
   for(const p of base.plans){
    if(!live())return held('EXPIRED');if(!validPlan(p,asOf,now())||seen.has(pkey(p)))return held('PLAN_INVALID');seen.add(pkey(p));
    if((p.scope==='holding')!==owned.has(key(p)))return held('HOLDING_SCOPE');
    const x=contexts.get(p.listingId.split(':')[0]);if(!x)continue;
    const regime=x.c.marketContext?.regime,mode=modes[p.horizon],execution=regime?.execution?.[mode];
    if(regime?.status!=='descriptive'||x.c.marketContext?.eventRisk?.incomplete!==false||!['context-only','caution'].includes(execution))continue;
    const row=x.rows.get(p.listingId),strategy=row?.strategies?.[mode];
    // New exposure requires positive candidate evidence AND unblocked saved strategy.
    // Existing holdings can be reviewed independently of discovery membership;
    // the V6 generator and private binding verifier must attest the exact plan.
    if((p.scope==='new'||p.action==='add-review')&&(execution!=='context-only'||!row||row.classification==='issue-only'||strategy?.status!=='saved-reference'||strategy.view?.status!=='observed'||strategy.view?.action!=='review-only'||!Array.isArray(strategy.view?.blocking)||strategy.view.blocking.length))continue;
    if(p.action==='add-review'&&(enableHoldingAddReview!==true||x.c.marketContext.eventRisk.hasConfirmedCritical!==false))continue;
    const bound={revision,marketRevision:x.before.revision,scope:structuredClone(x.s),marketContext:structuredClone(x.c.marketContext),sectorContext:structuredClone(x.c.sectorContext),candidate:structuredClone(row??null),plan:structuredClone(p),baseRef:base.batchRef};
    // Mandatory independent binding, including intraday/session and price proof,
    // actual holdings for holding scope, and exact V6 strategy evidence.
    if(!await allowed()||await attestPlanBinding(owner,account,bound,{signal})!==true||!await allowed())continue;
    const validUntil=Math.min(p.validUntil,expires);if(validUntil<=now())continue;
    plans.push({...p,validUntil});
   }
   if(!await inventoryCurrent())return held('INVENTORY_CHANGED');
   for(const x of contexts.values()){const after=await x.fence();if(!after||after.revision!==x.before.revision)return held('MARKET_CHANGED');expires=Math.min(expires,after.validUntil);}
   if(!await accountCurrent()||!live())return held('ACCOUNT_CHANGED');
   const final=plans.map(p=>({...p,validUntil:Math.min(p.validUntil,expires)}));if(final.some(p=>p.validUntil<=now()))return held('EXPIRED');
   // Host attestAdvice must independently reproduce/bind this composite reference.
   const batchRef=await hash([base.batchRef,revision,[...contexts].map(([m,x])=>[m,x.before.revision,x.s]),final]);
   if(!live()||!await inventoryCurrent())return held('INVENTORY_CHANGED');
   for(const x of contexts.values()){const after=await x.fence();if(!after||after.revision!==x.before.revision||after.validUntil<expires)return held('MARKET_CHANGED');}
   if(!await accountCurrent()||!live()||final.some(p=>p.validUntil<=now()))return held('ACCOUNT_CHANGED');
   return {status:'ready',batchRef,plans:final};
  }catch{return held('EVIDENCE');}
 };
}
export {createComposedMarketPlans};
