// Convert trusted account-wide measurements into the existing pilot host contract.
// A per-invocation count, sampled estimate, or missing value cannot authorize work.
const DAY=86400000, MAX_AGE=300000;
export const FREE_DAILY_LIMITS=Object.freeze({'worker-requests':100000,'d1-reads':5000000,'d1-writes':100000});
const valid=n=>Number.isSafeInteger(n)&&n>=0;
const result=reason=>Object.freeze({status:'held',reason});
export function makeCfFreeUsageSnapshot({nowMs,sample,policy}={}){
 if(!valid(nowMs)||nowMs===0||sample?.plan!=='workers-free'||sample?.scope!=='account'||
 sample?.evidence!=='complete-or-bounded-upper-tally') return result('UNVERIFIED_USAGE_SCOPE');
 const from=Math.floor(nowMs/DAY)*DAY, end=from+DAY;
 const {periodStart,through,measuredAt}=sample;
 if(periodStart!==from||![through,measuredAt].every(valid)||through<from||
  through>measuredAt||measuredAt>nowMs||nowMs-through>=MAX_AGE)
   return result('USAGE_STALE_OR_WRONG_UTC_DAY');
 const list=sample.metrics, names=Object.keys(FREE_DAILY_LIMITS);
 if(!Array.isArray(list)||list.length!==names.length||
    new Set(list.map(r=>r?.name)).size!==names.length) return result('USAGE_FIELDS_INVALID');
 const resources=[];
 for(const name of names){
  const m=list.find(r=>r?.name===name), p=policy?.[name], limit=FREE_DAILY_LIMITS[name];
  // This bound must cover the unreported interval AND concurrent callers until expiry.
  if(!m||!p||![m.used,m.concurrentUpper,p.requiredRemaining,p.perJobUpper].every(valid)||
   p.perJobUpper===0||!valid(m.used+m.concurrentUpper)||!valid(p.requiredRemaining+p.perJobUpper))
     return result('USAGE_FIELDS_INVALID');
  const remaining=Math.max(0,limit-m.used-m.concurrentUpper);
  if(remaining<p.requiredRemaining+p.perJobUpper) return result('INSUFFICIENT_HEADROOM');
  resources.push(Object.freeze({name,remaining,requiredRemaining:p.requiredRemaining,perJobUpper:p.perJobUpper}));
 }
 return Object.freeze({status:'ready',validUntil:Math.min(through+MAX_AGE,end),
  usage:Object.freeze({approved:true,sampledAt:through,resources:Object.freeze(resources)})});
}
