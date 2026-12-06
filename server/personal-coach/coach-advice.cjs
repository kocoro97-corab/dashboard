'use strict';
// Host-only, conditional plans, never executable instructions. Facts must be independently attested by caller.
const {buildPersonalEvidence,sizeLongCandidate}=require('./advice-contract.cjs');
const {rankReviewPlans}=require('./review-priority.cjs');
const {listingCurrencyCompatible}=require('./trade-ledger.cjs');
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,96}$/.test(x);
const money=x=>typeof x==='string'&&/^[1-9][0-9]{0,14}$/.test(x);
const stamp=x=>Number.isSafeInteger(x)&&x>=0;
const phrase=x=>typeof x==='string'&&x.trim().length>0&&x.length<=240&&!/[\x00-\x1f]/.test(x);
const outputMoney=x=>Number.isSafeInteger(Number(x))?Number(x):null;
async function buildPlans({owner,account,analysis,plans,evidence,preferences,holdings,heldPositions,authorize,attest,now,asOf,expiresAt}){
 if(plans==null)return [];
 if(!Array.isArray(plans)||plans.length>100||!Array.isArray(holdings)||!Array.isArray(heldPositions)||await authorize(owner,account)!==true)throw Error('PLAN_SCOPE');
 if(preferences!=null&&(!Array.isArray(preferences)||preferences.length>30||preferences.some(p=>!p||!['DAY','SWING','LONG'].includes(p.horizon)||!token(p.strategy)||p.currency!=null&&!['KRW','USD'].includes(p.currency)||p.marketRegime!=null&&(!token(p.marketRegime)||p.marketRegime==='UNKNOWN'))))throw Error('PLAN_PREFERENCE');
 let personal=null;
 if(evidence&&stamp(evidence.observedAt)&&evidence.observedAt<=asOf){personal=await buildPersonalEvidence({owner,account,input:{...evidence,analysis},authorize,attest,now});}
 const out=[],seen=new Set();
 for(const p of plans){
  if(!p||!token(p.listingId)||!['KRW','USD'].includes(p.currency)||!listingCurrencyCompatible(p.listingId,p.currency)||!['new','holding'].includes(p.scope)||!['DAY','SWING'].includes(p.horizon)||!token(p.strategy)||p.strategy==='UNKNOWN'||!token(p.marketRegime)||p.marketRegime==='UNKNOWN'||!stamp(p.observedAt)||p.observedAt>asOf||!stamp(p.validUntil)||p.validUntil<=now()||p.validUntil>expiresAt||!phrase(p.condition)||!phrase(p.invalidation)||!phrase(p.reason)||!money(p.entryLowMinor)||!money(p.entryHighMinor)||!money(p.stopMinor)||!money(p.targetMinor))throw Error('PLAN_INVALID');
  const [lo,hi,stop,target]=[p.entryLowMinor,p.entryHighMinor,p.stopMinor,p.targetMinor].map(BigInt);
  if(!(stop<lo&&lo<=hi&&hi<target))throw Error('PLAN_PRICES');
  const key=JSON.stringify([p.listingId,p.currency,p.scope,p.horizon,p.strategy]);if(seen.has(key))throw Error('PLAN_DUPLICATE');seen.add(key);
  const held=heldPositions.some(h=>h.listingId===p.listingId&&h.currency===p.currency);
  if((p.scope==='holding')!==held||held&&!holdings.some(h=>h.listingId===p.listingId&&h.currency===p.currency))throw Error('PLAN_HOLDING_SCOPE');
  if(!['watch','entry-review','hold-review','reduce-review','exit-review','add-review'].includes(p.action)||p.scope==='new'&&!['watch','entry-review'].includes(p.action)||held&&['watch','entry-review'].includes(p.action))throw Error('PLAN_ACTION');
  const group=personal?.status==='available'&&personal.validUntil>now()?personal.groups.find(g=>g.currency===p.currency&&g.horizon===p.horizon&&g.strategy===p.strategy&&g.marketRegime===p.marketRegime&&g.eligible):null;
  let size=null;
  if(p.risk&&['entry-review','add-review'].includes(p.action)){
   if(p.risk.listingId!==p.listingId||p.risk.currency!==p.currency||p.risk.entryHighMinor!==p.entryHighMinor||p.risk.stopMinor!==p.stopMinor||p.risk.validUntil<p.validUntil||p.risk.observedAt>asOf)throw Error('PLAN_RISK_MISMATCH');
   // Evidence fits one plan only; do not reserve or assign shared money here.
   // Apply the same nonpositive-history ceiling hold with or without
   // a shared budget; lack of a matched historical sample is not a loss sample.
   if(!group||BigInt(group.netPnlMinor)>0n)size=await sizeLongCandidate({owner,account,input:p.risk,authorize,attest,now});
  }
  let quantity=['conditional_ceiling','no_capacity'].includes(size?.status)?size.quantity:null;
  if(quantity!==null&&(outputMoney(size.plannedCostMinor)===null||outputMoney(size.modeledLossMinor)===null))quantity=null;
  out.push({group,plan:{listingId:p.listingId,currency:p.currency,scope:p.scope,horizon:p.horizon,strategy:p.strategy,marketRegime:p.marketRegime,action:p.action,entryLowMinor:Number(lo),entryHighMinor:Number(hi),stopMinor:Number(stop),targetMinor:Number(target),condition:p.condition,invalidation:p.invalidation,reason:p.reason,observedAt:p.observedAt,validUntil:Math.min(p.validUntil,group?personal.validUntil:p.validUntil),preferenceMatch:preferences==null?null:preferences.some(x=>x.horizon===p.horizon&&x.strategy===p.strategy&&(x.currency==null||x.currency===p.currency)&&(x.marketRegime==null||x.marketRegime===p.marketRegime)),historyN:group?.closedFills??null,historyReturn:group?Number(group.costWeightedReturnBps)/10000:null,quantity,plannedCostMinor:quantity===null?null:outputMoney(size.plannedCostMinor),modeledLossMinor:quantity===null?null:outputMoney(size.modeledLossMinor)}});
 }
 if(await authorize(owner,account)!==true)throw Error('PLAN_EXPIRED');
 const finishedAt=now();
 if(!stamp(finishedAt)||finishedAt<asOf||out.some(({plan})=>plan.validUntil<=finishedAt))throw Error('PLAN_EXPIRED');
 return rankReviewPlans(out);
}
module.exports=Object.freeze({buildPlans});
