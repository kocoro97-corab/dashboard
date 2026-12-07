'use strict';
// Trusted server-side boundary for pre-normalized, already authorized input.
// No collection, storage, order access, or empirical source attestation.
const MAX_EPISODES=10000,MAX_HOLDINGS=2000,MAX_MODELS=10000,MAX_ADDS=1000;
const plain=x=>x!==null&&typeof x==='object'&&(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:/-]{1,160}$/.test(x);
const text=x=>typeof x==='string'&&x.length>=1&&x.length<=100&&x===x.trim()&&!/[\p{Cc}\p{Cf}\p{Cs}<>]/u.test(x);
const stamp=x=>Number.isSafeInteger(x)&&x>0&&x<=253402300799999;
const minor=x=>Number.isSafeInteger(x)&&x>=0;
const price=x=>typeof x==='number'&&Number.isFinite(x)&&x>0&&x<=1e12;
const returns=x=>typeof x==='number'&&Number.isFinite(x)&&x>=-1&&x<=1e6;
const decisionStyles=new Set(['day','swing','long','unknown']);
const regimes=new Set(['risk-on','neutral','risk-off','unknown']);
const trends=new Set(['up','flat','down']);
const sources=new Set(['actual','synthetic']);
const check=(pass,code)=>{if(!pass)throw new Error(code);};
function identity(listingId,currency){
 if(typeof listingId!=='string')return false;
 return currency==='KRW'&&/^KR:[A-Z0-9._-]{1,24}:[0-9]{6}$/.test(listingId)
  ||currency==='USD'&&/^US:[A-Z0-9._-]{1,24}:[A-Z][A-Z0-9.-]{0,14}$/.test(listingId);
}
const dimension=x=>text(x)?x:'unknown';
function decisionOf(d,openAt){
 if(!plain(d)||!stamp(d.availableAt)||d.availableAt>openAt||!token(d.ref))return {style:'unknown',regime:'unknown',industry:'unknown',theme:'unknown',availableAt:null,ref:null};
 return {style:decisionStyles.has(d.style)?d.style:'unknown',regime:regimes.has(d.regime)?d.regime:'unknown',
  industry:dimension(d.industry),theme:dimension(d.theme),availableAt:d.availableAt,ref:d.ref};
}
function comparisonOf(c,openAt){
 if(!plain(c)||!token(c.opportunityId)||!token(c.comparisonKey)||!token(c.costBasis)||!stamp(c.registeredAt)||c.registeredAt>openAt)return null;
 return {opportunityId:c.opportunityId,comparisonKey:c.comparisonKey,costBasis:c.costBasis,registeredAt:c.registeredAt};
}
function reviewOf(r,openAt,closeAt,asOf){
 if(!plain(r))return null;
 const out={};
 const e=r.entry;
 if(plain(e)&&stamp(e.availableAt)&&e.availableAt<=openAt&&token(e.ref)&&price(e.priorClose)
 &&price(e.price)&&price(e.sessionHighSoFar)&&e.sessionHighSoFar>=e.price){
  out.entry={availableAt:e.availableAt,ref:e.ref,priorClose:e.priorClose,price:e.price,sessionHighSoFar:e.sessionHighSoFar};
 }
 const s=r.stop;
 if(plain(s)&&stamp(s.planAt)&&stamp(s.breachAt)&&s.planAt<s.breachAt&&s.breachAt>=openAt&&s.breachAt<=closeAt&&token(s.ref)){
  out.stop={planAt:s.planAt,breachAt:s.breachAt,ref:s.ref};
 }
 const x=r.exit;
 if(plain(x)&&stamp(x.asOf)&&x.asOf===closeAt&&token(x.ref)&&returns(x.peakWhileHeld)&&returns(x.returnAtExit)
 &&x.peakWhileHeld>=x.returnAtExit){
  out.exit={asOf:x.asOf,ref:x.ref,peakWhileHeld:x.peakWhileHeld,returnAtExit:x.returnAtExit};
  if(stamp(x.followupAsOf)&&x.followupAsOf>closeAt&&x.followupAsOf<=asOf&&returns(x.followupReturn)){
   out.exit.followupAsOf=x.followupAsOf;out.exit.followupReturn=x.followupReturn;
  }
 }
 if(Array.isArray(r.adds)&&r.adds.length<=MAX_ADDS){
  const counts=new Map(),adds=[];
  for(const a of r.adds){
   // Exclude a duplicate time rather than using arrival order as a tiebreaker.
   if(!plain(a)||!stamp(a.at)||a.at<=openAt||a.at>=closeAt)continue;
   counts.set(a.at,(counts.get(a.at)||0)+1);
   if(!stamp(a.knownAt)||a.knownAt>a.at||!token(a.ref)||!returns(a.unrealizedReturnBefore))continue;
   adds.push({at:a.at,knownAt:a.knownAt,ref:a.ref,unrealizedReturnBefore:a.unrealizedReturnBefore});
  }
  const unique=adds.filter(a=>counts.get(a.at)===1).sort((a,b)=>a.at-b.at);
  if(unique.length||r.addsComplete===true&&r.adds.length===0)out.adds=unique;
  if(r.addsComplete===true&&unique.length===r.adds.length)out.addsComplete=true;
 }
 return Object.keys(out).length?out:null;
}
function holdingContext(c,asOf){
 if(!plain(c)||!stamp(c.availableAt)||c.availableAt>asOf||!token(c.ref)||!trends.has(c.trend))return null;
 const support=price(c.support)?c.support:null,resistance=price(c.resistance)?c.resistance:null;
 if(support!==null&&resistance!==null&&support>=resistance)return null;
 return {availableAt:c.availableAt,ref:c.ref,industry:dimension(c.industry),theme:dimension(c.theme),trend:c.trend,
  support,resistance,referencePrice:price(c.referencePrice)?c.referencePrice:null,
  regime:regimes.has(c.regime)?c.regime:'unknown'};
}
function modelOf(m,asOf){
 if(!plain(m)||!token(m.opportunityId)||!identity(m.listingId,m.currency)||!stamp(m.knownAt)||!stamp(m.readyAt)||
 m.knownAt>m.readyAt||m.readyAt>asOf||!returns(m.netReturn)||!token(m.comparisonKey)||
 !token(m.costBasis)||m.preRegistered!==true)return null;
 return {opportunityId:m.opportunityId,listingId:m.listingId,currency:m.currency,knownAt:m.knownAt,readyAt:m.readyAt,netReturn:m.netReturn,
  comparisonKey:m.comparisonKey,costBasis:m.costBasis,preRegistered:true};
}
function verifyHoldings(rows,asOf){
 check(Array.isArray(rows)&&rows.length<=MAX_HOLDINGS&&stamp(asOf),'COACH_INPUT_HOLDINGS');
 const listingIds=new Set();
 const holdings=[];
 for(const h of rows){
  check(plain(h)&&identity(h.listingId,h.currency)&&!listingIds.has(h.listingId)&&text(h.label),'COACH_INPUT_HOLDING_ID');
  check(minor(h.valueMinor)&&stamp(h.quoteAt)&&h.quoteAt<=asOf,'COACH_INPUT_HOLDING_VALUE');
  listingIds.add(h.listingId);
  holdings.push({listingId:h.listingId,label:h.label,currency:h.currency,valueMinor:h.valueMinor,quoteAt:h.quoteAt,context:holdingContext(h.context,asOf)});
 }
 return holdings;
}
function verifyInput(input,{now=Date.now()}={}){
 check(plain(input)&&input.schemaVersion===1&&sources.has(input.source),'COACH_INPUT_SCHEMA');
 const {asOf,expiresAt,coverage,holdingCoverage}=input;
 check(stamp(now)&&stamp(asOf)&&stamp(expiresAt)&&asOf<=now&&asOf<expiresAt&&now<expiresAt,'COACH_INPUT_CLOCK');
 check(plain(coverage)&&coverage.complete===true&&stamp(coverage.from)&&stamp(coverage.to)&&
 coverage.from<=coverage.to&&coverage.to<=asOf&&token(coverage.tradeRevision)&&minor(coverage.manifestCount)&&
 coverage.manifestCount<=MAX_EPISODES,'COACH_INPUT_COVERAGE');
 check(Array.isArray(input.episodes)&&input.episodes.length===coverage.manifestCount,'COACH_INPUT_MANIFEST_COUNT');
 check(plain(holdingCoverage)&&typeof holdingCoverage.complete==='boolean'&&stamp(holdingCoverage.asOf)&&holdingCoverage.asOf<=asOf,'COACH_INPUT_HOLDING_COVERAGE');
 check(Array.isArray(input.holdings)&&input.holdings.length<=MAX_HOLDINGS,'COACH_INPUT_HOLDINGS');
 const ids=new Set();
 const episodes=[];
 for(const e of input.episodes){
  check(plain(e)&&token(e.id)&&!ids.has(e.id)&&token(e.revision)&&identity(e.listingId,e.currency),'COACH_INPUT_EPISODE_ID');
  check(stamp(e.openAt)&&stamp(e.closeAt)&&e.openAt<e.closeAt&&e.closeAt>=coverage.from&&e.closeAt<=coverage.to,'COACH_INPUT_EPISODE_CLOCK');
  check(minor(e.costMinor)&&e.costMinor>0&&minor(e.proceedsMinor)&&minor(e.feesMinor)&&Number.isSafeInteger(e.netMinor)&&
   BigInt(e.proceedsMinor)-BigInt(e.costMinor)-BigInt(e.feesMinor)===BigInt(e.netMinor),'COACH_INPUT_EPISODE_NET');
  ids.add(e.id);
  const review=reviewOf(e.review,e.openAt,e.closeAt,asOf);
  const comparison=comparisonOf(e.comparison,e.openAt);
  episodes.push({id:e.id,revision:e.revision,listingId:e.listingId,currency:e.currency,openAt:e.openAt,closeAt:e.closeAt,
   costMinor:e.costMinor,proceedsMinor:e.proceedsMinor,feesMinor:e.feesMinor,netMinor:e.netMinor,
   decision:decisionOf(e.decision,e.openAt),...(review?{review}:{}),...(comparison?{comparison}:{})});
 }
 const holdings=verifyHoldings(input.holdings,asOf);
 const models=[];
 if(Array.isArray(input.models)&&input.models.length<=MAX_MODELS){
  const counts=new Map();
  for(const m of input.models)if(plain(m)&&token(m.opportunityId))counts.set(m.opportunityId,(counts.get(m.opportunityId)||0)+1);
  for(const m of input.models){const v=modelOf(m,asOf);if(v&&counts.get(v.opportunityId)===1)models.push(v);}
 }
 let comparisonCoverage=null;
 const c=input.comparisonCoverage;
 if(plain(c)&&c.complete===true&&stamp(c.registeredAt)&&c.registeredAt<=asOf&&token(c.revision)&&Array.isArray(c.entries)&&c.entries.length<=MAX_MODELS){
  const safe=c.entries.filter(e=>plain(e)&&token(e.opportunityId)&&['KRW','USD'].includes(e.currency));
  if(safe.length===c.entries.length&&new Set(safe.map(e=>e.opportunityId)).size===safe.length)
   comparisonCoverage={complete:true,registeredAt:c.registeredAt,revision:c.revision,entries:safe.map(e=>({opportunityId:e.opportunityId,currency:e.currency}))};
 }
 return {schemaVersion:1,source:input.source,asOf,expiresAt,
  ...(comparisonCoverage?{comparisonCoverage}:{}),
  coverage:{complete:true,from:coverage.from,to:coverage.to,tradeRevision:coverage.tradeRevision,manifestCount:coverage.manifestCount},
  holdingCoverage:{complete:holdingCoverage.complete,asOf:holdingCoverage.asOf},episodes,holdings,models};
}
module.exports=Object.freeze({verifyInput,verifyHoldings});
