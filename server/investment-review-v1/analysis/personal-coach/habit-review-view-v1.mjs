// Aggregate-only read projection; no raw episode, private reference, revision or account in browser DTO.
const ids=new Set(['chase','rapid','stop','early','giveback','adds','frequency','post-loss']);
const count=x=>Number.isSafeInteger(x)&&x>=0;
const time=x=>Number.isSafeInteger(x)&&x>0;
const text=x=>typeof x==='string'&&x.length>0&&x.length<=400;
const metric=x=>x===null||Number.isFinite(x);
// Reuse the report's closed-position aggregates. These are descriptive only,
// not a new priority score or a count of individual fills. Cap browser payload.
const MAX_GROUPS=100, MIN_HISTORY=3;
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString().slice(0,10)===x;
const groupLabel=x=>typeof x==='string'&&x.length>0&&x.length<=100&&x===x.trim()&&!/[\p{Cc}\p{Cf}\p{Cs}<>]/u.test(x);
function projectBreakdown(b,asOf){
 try{
  const latest=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(asOf);
  if(!b||!date(b.from)||!date(b.to)||b.from>b.to||b.to>latest||!count(b.total)||b.total>20000||!Array.isArray(b.rows)||b.rows.length!==Math.min(b.total,MAX_GROUPS))return null;
  const seen=new Set();const rows=b.rows.map(r=>{
   if(!['industry','theme'].includes(r?.dimension)||!groupLabel(r.key)||!['KRW','USD'].includes(r.currency)||!count(r.n)||r.n<1||r.n>10000||![r.weightedReturn,r.winRate,r.payoff].every(metric))throw Error('GROUP');
   const k=JSON.stringify([r.dimension,r.currency,r.key]);if(seen.has(k))throw Error('DUPLICATE_GROUP');seen.add(k);
   const eligible=r.n>=MIN_HISTORY&&r.key!=='unknown';
   if(eligible&&(!Number.isFinite(r.weightedReturn)||!Number.isFinite(r.winRate)||r.winRate<0||r.winRate>1||r.payoff!==null&&r.payoff<0))throw Error('METRIC');
   return {dimension:r.dimension,key:r.key,currency:r.currency,n:r.n,weightedReturn:eligible?r.weightedReturn:null,winRate:eligible?r.winRate:null,payoff:eligible?r.payoff:null};
  });return {from:b.from,to:b.to,total:b.total,rows};
 }catch{return null;}
}
export function breakdownFromReport(periods,asOf){
 const range=Array.isArray(periods)?periods.find(p=>p.kind==='range'):null;
 if(!range||!Array.isArray(range.stats))return null;
 const rows=range.stats.filter(r=>['industry','theme'].includes(r?.dimension));
 return projectBreakdown({from:range.from,to:range.to,total:rows.length,rows:rows.slice(0,MAX_GROUPS)},asOf);
}
export function projectHabitReview(v,now,revision){
 try{
  if(v?.source!=='actual'||v.revision!==revision||!/^[a-f0-9]{64}$/.test(revision)||!time(v.asOf)||!time(v.expiresAt)||v.asOf>now||v.expiresAt<=now||v.expiresAt<=v.asOf||!Array.isArray(v.habits)||v.habits.length!==ids.size||!Array.isArray(v.comparisons)||v.comparisons.length>2)return null;
  const seen=new Set(),currencies=new Set();
  const habits=v.habits.map(h=>{if(!ids.has(h.id)||seen.has(h.id)||!text(h.label)||!text(h.interpretation)||![h.observed,h.eligible,h.unknown].every(count)||h.observed>h.eligible)throw Error('HABIT');seen.add(h.id);return {id:h.id,label:h.label,observed:h.observed,eligible:h.eligible,unknown:h.unknown,interpretation:h.interpretation};});
  const comparisons=v.comparisons.map(c=>{if(!['KRW','USD'].includes(c.currency)||currencies.has(c.currency)||!text(c.label)||!text(c.reason)||![c.actualN,c.modelN,c.matchedN].every(count)||c.matchedN>Math.min(c.actualN,c.modelN)||![c.actualMean,c.modelMean,c.delta].every(metric))throw Error('COMPARISON');currencies.add(c.currency);const ok=c.matchedN>=3&&c.actualN===c.matchedN&&c.modelN===c.matchedN&&[c.actualMean,c.modelMean,c.delta].every(Number.isFinite)&&Math.abs(c.actualMean-c.modelMean-c.delta)<=1e-10*Math.max(1,Math.abs(c.delta));return {label:c.label,currency:c.currency,actualN:c.actualN,modelN:c.modelN,matchedN:c.matchedN,actualMean:ok?c.actualMean:null,modelMean:ok?c.modelMean:null,delta:ok?c.delta:null,reason:c.reason};});
  const breakdown=projectBreakdown(v.breakdown,v.asOf);
  return {source:'actual',revision,asOf:v.asOf,expiresAt:v.expiresAt,habits,comparisons,...(breakdown?{breakdown}:{})};
 }catch{return null;}
}
