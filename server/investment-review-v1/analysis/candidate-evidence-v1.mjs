'use strict';
// Read-only enrichment of the existing public candidate discovery output.
// No candidate promotion, new ranking formula, external request or account access.
const periods=[1,5,20,60];
const isDay=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const time=x=>Number.isSafeInteger(x)&&x>0;
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:^=-]{1,128}$/.test(x);
const check=(b,m)=>{if(!b)throw Error(m);};
const eq=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
const unique=(a,key)=>{const m=new Map();for(const x of a){const k=key(x);check(token(k)&&!m.has(k),'CANDIDATE_DUPLICATE');m.set(k,x);}return m;};
const array=(x,max)=>Array.isArray(x)&&x.length<=max;
const validListing=(x,m)=>x?.market===m&&typeof x.listingId==='string'&&/^(KR|US):[A-Z0-9._-]{1,24}:[A-Z0-9.-]{1,24}$/.test(x.listingId)&&x.listingId.split(':')[0]===m&&x.listingId.split(':')[2]===x.symbol&&(m==='KR'?/^\d{6}$/:/^[A-Z][A-Z0-9.-]{0,14}$/).test(x.symbol);
const almost=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b));
function createCandidateEvidence({verify,readVersion,leaderClass,now=Date.now}={}){
 check([verify,readVersion,leaderClass,now].every(f=>typeof f==='function'),'CANDIDATE_CONFIG');
 async function evaluate(input,{signal}={}){
  const t=now(),{scope:s,catalog:c,sector:v,discovery:d}=structuredClone(input??{});
  const live=()=>{check(!signal?.aborted,'CANDIDATE_CANCELLED');const at=now();check(time(at)&&at>=t,'CANDIDATE_CLOCK');};
  live();check(time(t)&&s&&['KR','US'].includes(s.market)&&isDay(s.day)&&time(s.cutoff)&&s.cutoff<=t&&periods.includes(s.period)&&[s.venue,s.source,s.basis,s.universe,s.methodVersion].every(token)&&s.session==='regular'&&array(s.groupIds,100)&&s.groupIds.every(token)&&new Set(s.groupIds).size===s.groupIds.length&&s.benchmark===(s.market==='KR'?'^KS11':'SPY'),'CANDIDATE_SCOPE');
  const ver=await readVersion(structuredClone(s),{signal});live();check(token(ver),'CANDIDATE_VERSION');
  check(c?.verified===true&&c.market===s.market&&c.venue===s.venue&&c.universe===s.universe&&token(c.revision)&&time(c.validUntil)&&c.validUntil>t&&array(c.rows,500),'CANDIDATE_CATALOG');
  check(v?.expectedDay===s.day&&v.cutoff===s.cutoff&&time(v.checkedAt)&&v.checkedAt<=t&&t-v.checkedAt<3600000&&array(v.stocks,500)&&array(v.groups,100)&&array(v.membership,100),'CANDIDATE_SECTOR');
  check(d?.status==='saved-reference'&&d.market===s.market&&d.expectedDay===s.day&&d.cutoff===s.cutoff&&d.period===s.period&&time(d.expiresAt)&&d.expiresAt>t&&array(d.items,500),'CANDIDATE_DISCOVERY');
  // Host must authenticate exact scope (including venue, basis, version, rights),
  // not accept a client-supplied `verified` or a bare boolean as source proof.
  for(const [kind,record] of [['catalog',c],['sector',v],['discovery',d]]){check(await verify({kind,scope:structuredClone(s),record:structuredClone(record),version:ver,asOf:t},{signal})===true,'CANDIDATE_PROOF');live();}
  const byId=unique(c.rows,r=>r.listingId),bySymbol=new Map(),ambiguous=new Set();
  for(const r of c.rows){check(validListing(r,s.market)&&array(r.groups,100)&&r.groups.every(token)&&new Set(r.groups).size===r.groups.length,'CANDIDATE_LISTING');if(bySymbol.has(r.symbol))ambiguous.add(r.symbol);bySymbol.set(r.symbol,r);}
  const stocks=unique(v.stocks,r=>r.symbol),groups=unique(v.groups,r=>r.id),membership=unique(v.membership,r=>r.id),existing=unique(d.items,r=>r.listingId);
  const win=w=>w&&Number.isFinite(w.change)&&w.change>=-100&&Number.isFinite(w.relative)&&Number.isFinite(w.change-w.relative)&&time(w.asof)&&w.asof<=s.cutoff&&new Date(w.asof).toISOString().slice(0,10)===s.day;
  const outGroups=[],byGroup=new Map();
  for(const id of s.groupIds){
   const g=groups.get(id);
   const rows=c.rows.filter(r=>r.groups.includes(id)),m=membership.get(id),gw=g?.metrics?.windows?.[s.period];
   const base={id,expected:rows.length,observed:0,status:'unavailable',observations:[]};
   const verified=rows.length>0&&rows.every(r=>!ambiguous.has(r.symbol))&&array(m?.members,500)&&m.members.every(token)&&new Set(m.members).size===m.members.length&&eq(m.members,rows.map(r=>r.symbol))&&g?.status==='ready'&&win(gw);
   if(!verified){outGroups.push({...base,reason:'GROUP_SCOPE_OR_COVERAGE'});continue;}
   const data=rows.map(r=>({r,w:stocks.get(r.symbol)?.metrics?.windows?.[s.period]}));
   const good=data.filter(({w})=>win(w)&&Number.isFinite(w.relative-gw.relative)&&w.asof===gw.asof&&almost(w.change-w.relative,gw.change-gw.relative));
   // Existing saved sector runtime publishes an equal-weight sample. Reject
   // mismatched group aggregates instead of deriving new leaders from them.
   if(good.length!==rows.length||!almost(good.reduce((a,x)=>a+x.w.change,0)/rows.length,gw.change)||!almost(good.reduce((a,x)=>a+x.w.relative,0)/rows.length,gw.relative)){outGroups.push({...base,observed:good.length,reason:'GROUP_METRICS_INCONSISTENT'});continue;}
   const observations=good.map(({r,w})=>({listingId:r.listingId,symbol:r.symbol,marketClass:leaderClass({change:w.change,relative:w.relative}),changePct:w.change,marketRelativePp:w.relative,groupRelativePp:gw.relative,stockVsGroupPp:w.relative-gw.relative,groupPosition:almost(w.relative,gw.relative)?'equal-group':w.relative>gw.relative?'above-group':'below-group',asOf:w.asof}));
   const row={...base,observed:good.length,status:'descriptive',groupRelativePp:gw.relative,observations};outGroups.push(row);byGroup.set(id,row);
  }
  const items=[];for(const [id,i] of existing){
   const r=byId.get(id);if(!r||ambiguous.has(r.symbol)||i.symbol!==r.symbol||i.market!==s.market||i.action!=='review-only'||!array(i.leaderGroups,100)||!array(i.issues,500))continue;
   const validGroups=[],seen=new Set();for(const l of i.leaderGroups){
    if(!token(l?.id)||seen.has(l.id)){continue;}seen.add(l.id);
    const g=byGroup.get(l.id),w=g?.observations.find(x=>x.listingId===id);
    if(!w||!r.groups.includes(l.id)||l.period!==s.period||l.asof!==w.asOf||!almost(l.change,w.changePct)||!almost(l.relative,w.marketRelativePp)||!almost(l.groupRelative,w.groupRelativePp)||w.changePct<=0||w.marketRelativePp<=0||w.groupRelativePp<=0)continue;
    validGroups.push({id:l.id,...w});
   }
   const issues=[],seenIssues=new Set();for(const a of i.issues){if(token(a?.id)&&time(a.updatedAt)&&a.updatedAt<=t&&!seenIssues.has(a.id)){issues.push({id:a.id,updatedAt:a.updatedAt});seenIssues.add(a.id);}}
   // News-only remains an issue observation; below-group never means buy.
   if(!validGroups.length&&!issues.length)continue;
   items.push({listingId:id,symbol:r.symbol,market:s.market,classification:validGroups.length?(issues.length?'relative-strength-and-issue':'relative-strength'):'issue-only',groups:validGroups,issues,action:'review-only'});
  }
  const endVer=await readVersion(structuredClone(s),{signal});live();const expiresAt=Math.min(c.validUntil,d.expiresAt,v.checkedAt+3600000);check(now()<expiresAt,'CANDIDATE_EXPIRED');
  if(endVer!==ver)return {status:'evidence-changed',groups:[],items:[]};
  return {status:'descriptive',market:s.market,day:s.day,cutoff:s.cutoff,period:s.period,benchmark:s.benchmark,version:ver,expiresAt,groups:outGroups,items,coverage:{upstreamCandidates:d.items.length,retainedCandidates:items.length,ambiguousSymbols:[...ambiguous].sort(),partial:d.coverage?.partial!==false||outGroups.some(g=>g.status!=='descriptive')||items.length!==d.items.length},note:'표본 상대강도 관찰 · 산업 대비 후행은 매수 신호가 아님'};
 }
 return Object.freeze({evaluate});
}
export {createCandidateEvidence};
