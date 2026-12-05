// Aggregate-only read projection; no raw episode, private reference, revision or account in browser DTO.
const ids=new Set(['chase','rapid','stop','early','giveback','adds','frequency','post-loss']);
const count=x=>Number.isSafeInteger(x)&&x>=0;
const time=x=>Number.isSafeInteger(x)&&x>0;
const text=x=>typeof x==='string'&&x.length>0&&x.length<=400;
const metric=x=>x===null||Number.isFinite(x);
export function projectHabitReview(v,now,revision){
 try{
  if(v?.source!=='actual'||v.revision!==revision||!/^[a-f0-9]{64}$/.test(revision)||!time(v.asOf)||!time(v.expiresAt)||v.asOf>now||v.expiresAt<=now||v.expiresAt<=v.asOf||!Array.isArray(v.habits)||v.habits.length!==ids.size||!Array.isArray(v.comparisons)||v.comparisons.length>2)return null;
  const seen=new Set(),currencies=new Set();
  const habits=v.habits.map(h=>{if(!ids.has(h.id)||seen.has(h.id)||!text(h.label)||!text(h.interpretation)||![h.observed,h.eligible,h.unknown].every(count)||h.observed>h.eligible)throw Error('HABIT');seen.add(h.id);return {id:h.id,label:h.label,observed:h.observed,eligible:h.eligible,unknown:h.unknown,interpretation:h.interpretation};});
  const comparisons=v.comparisons.map(c=>{if(!['KRW','USD'].includes(c.currency)||currencies.has(c.currency)||!text(c.label)||!text(c.reason)||![c.actualN,c.modelN,c.matchedN].every(count)||c.matchedN>Math.min(c.actualN,c.modelN)||![c.actualMean,c.modelMean,c.delta].every(metric))throw Error('COMPARISON');currencies.add(c.currency);const ok=c.matchedN>=3&&c.actualN===c.matchedN&&c.modelN===c.matchedN&&[c.actualMean,c.modelMean,c.delta].every(Number.isFinite)&&Math.abs(c.actualMean-c.modelMean-c.delta)<=1e-10*Math.max(1,Math.abs(c.delta));return {label:c.label,currency:c.currency,actualN:c.actualN,modelN:c.modelN,matchedN:c.matchedN,actualMean:ok?c.actualMean:null,modelMean:ok?c.modelMean:null,delta:ok?c.delta:null,reason:c.reason};});
  return {source:'actual',revision,asOf:v.asOf,expiresAt:v.expiresAt,habits,comparisons};
 }catch{return null;}
}
