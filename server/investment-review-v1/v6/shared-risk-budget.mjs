'use strict';
// Attested host-only remaining headroom snapshot. Minor units; no FX netting.
// Order is explicit host policy, not a return forecast or trade authorization.
const id=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
const money=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,14})$/.test(x);
const time=x=>Number.isSafeInteger(x)&&x>=0&&x<=253402300799999;
const currency=x=>['KRW','USD'].includes(x);
const key=p=>JSON.stringify([p.listingId,p.currency,p.scope,p.horizon,p.strategy]);
const listingKey=p=>JSON.stringify([p.currency,p.listingId]);
const sectorKey=p=>JSON.stringify([p.currency,p.sector]);
const eligible=p=>['entry-review','add-review'].includes(p.action);
const min=(...x)=>x.reduce((a,b)=>a<b?a:b);
function unique(rows,k,valid){if(!Array.isArray(rows)||rows.length>200||!rows.every(valid))throw Error('BUDGET_INVALID');const m=new Map(rows.map(x=>[k(x),x]));if(m.size!==rows.length)throw Error('BUDGET_DUPLICATE');return m;}
function prepareSharedRisk(plans,snapshot,{revision,asOf,now}){
 try{
  const s=structuredClone(snapshot);
  if(!time(asOf)||!time(now)||asOf>now||!id(revision)||!s||s.revision!==revision||!id(s.policyId)||!id(s.proofRef)||!time(s.observedAt)||s.observedAt>asOf||!time(s.validUntil)||s.validUntil<=now||s.validUntil<=s.observedAt)throw Error('BUDGET_STALE');
  const cash=unique(s.currencies,x=>x.currency,x=>x&&currency(x.currency)&&money(x.cashMinor)&&money(x.lossBudgetMinor));
  const listings=unique(s.listings,listingKey,x=>x&&currency(x.currency)&&id(x.listingId)&&id(x.sector)&&money(x.headroomMinor));
  const sectors=unique(s.sectors,sectorKey,x=>x&&currency(x.currency)&&id(x.sector)&&money(x.headroomMinor));
  const costs=unique(s.candidates,key,x=>x&&currency(x.currency)&&id(x.listingId)&&['new','holding'].includes(x.scope)&&['DAY','SWING'].includes(x.horizon)&&id(x.strategy)&&['entryCostPerShareMinor','exitCostPerShareMinor','adverseExitSlippageMinor'].every(k=>money(x[k])));
  const adds=plans.filter(eligible),keys=new Set(adds.map(key));
  if(keys.size!==adds.length||costs.size!==keys.size||[...keys].some(k=>!costs.has(k)))throw Error('BUDGET_COVERAGE');
  const prepared=plans.map(p=>{
   if(!eligible(p))return {...p,risk:undefined};
   const c=cash.get(p.currency),l=listings.get(listingKey(p)),d=l&&sectors.get(sectorKey(l)),f=costs.get(key(p));
   if(!c||!l||!d||s.validUntil<p.validUntil)throw Error('BUDGET_COVERAGE');
   return {...p,risk:{listingId:p.listingId,currency:p.currency,observedAt:s.observedAt,validUntil:s.validUntil,entryHighMinor:p.entryHighMinor,stopMinor:p.stopMinor,entryCostPerShareMinor:f.entryCostPerShareMinor,exitCostPerShareMinor:f.exitCostPerShareMinor,adverseExitSlippageMinor:f.adverseExitSlippageMinor,cashMinor:c.cashMinor,lossBudgetMinor:c.lossBudgetMinor,listingHeadroomMinor:l.headroomMinor,sectorHeadroomMinor:d.headroomMinor,policyId:s.policyId}};
  });
  const scopes=new Map(prepared.filter(eligible).map(p=>[key(p),{
   action:p.action,entryHighMinor:p.entryHighMinor,stopMinor:p.stopMinor,validUntil:p.validUntil}]));
  return {prepared,cash,listings,sectors,costs,scopes,validUntil:s.validUntil};
 }catch{return null;}
}
function allocateSharedRisk(plans,budget){
 if(!budget)return null;
 const output=plans.map(p=>({...p})),byKey=new Map(output.filter(eligible).map(p=>[key(p),p]));
 if(byKey.size!==budget.costs.size||output.filter(eligible).length!==byKey.size)return null;
 const cash=new Map([...budget.cash].map(([k,v])=>[k,{cash:BigInt(v.cashMinor),loss:BigInt(v.lossBudgetMinor)}]));
 const listing=new Map([...budget.listings].map(([k,v])=>[k,BigInt(v.headroomMinor)]));
 const sector=new Map([...budget.sectors].map(([k,v])=>[k,BigInt(v.headroomMinor)]));
 const used=new Set();
 for(const [k,f] of budget.costs){
  const p=byKey.get(k),s=budget.scopes.get(k);
  if(!p||!s||p.action!==s.action||String(p.entryHighMinor)!==s.entryHighMinor
     ||String(p.stopMinor)!==s.stopMinor||!time(p.validUntil)||p.validUntil>s.validUntil)return null;
  const prior=p.quantity;p.quantity=p.plannedCostMinor=p.modeledLossMinor=null;
  if(prior===null||!Number.isSafeInteger(prior)||prior<0||p.reviewPriority==='nonpositive-history'||p.reviewPriority==='watch-only')continue;
  const lk=listingKey(p),l=budget.listings.get(lk),sk=sectorKey(l),c=cash.get(p.currency);
  if(used.has(lk))continue; // Alternative strategies for the same position are not additive.
  const cost=BigInt(p.entryHighMinor)+BigInt(f.entryCostPerShareMinor),loss=cost-BigInt(p.stopMinor)+BigInt(f.exitCostPerShareMinor)+BigInt(f.adverseExitSlippageMinor);
  if(cost<=0n||loss<=0n)return null;
  const n=min(BigInt(prior),c.cash/cost,c.loss/loss,listing.get(lk)/cost,sector.get(sk)/cost);
  const total=n*cost,risk=n*loss;
  if([n,total,risk].some(x=>x>BigInt(Number.MAX_SAFE_INTEGER)))return null;
  p.quantity=Number(n);p.plannedCostMinor=Number(total);p.modeledLossMinor=Number(risk);
  c.cash-=total;c.loss-=risk;listing.set(lk,listing.get(lk)-total);sector.set(sk,sector.get(sk)-total);if(n>0n)used.add(lk);
 }
 return output;
}
export default Object.freeze({prepareSharedRisk,allocateSharedRisk});
export { prepareSharedRisk, allocateSharedRisk };
