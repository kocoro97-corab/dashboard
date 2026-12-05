'use strict';
// Saved public inputs only. Existing SectorRotation.assess owns all formulas.
const days=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const time=x=>Number.isSafeInteger(x)&&x>0;
const token=x=>typeof x==='string'&&x.length>0&&x.length<=128&&!/[\x00-\x1f]/.test(x);
const positive=x=>Number.isFinite(x)&&x>0;
const nonneg=x=>Number.isFinite(x)&&x>=0;
const currency={KR:'KRW',US:'USD'};
const periods=[1,5,20,60];
const sym=x=>typeof x==='string'&&/^(?:[0-9]{6}(?:\.(?:KS|KQ))?|[A-Z^][A-Z0-9.^=-]{0,19})$/.test(x);
function localDay(t,market){const a=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:market==='KR'?'Asia/Seoul':'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(t).map(p=>[p.type,p.value]));return `${a.year}-${a.month}-${a.day}`;}
function createSectorEvidence({verify,assess,now=Date.now}={}){
 if(![verify,assess,now].every(x=>typeof x==='function'))throw Error('SECTOR_EVIDENCE_CONFIG');
 async function prepare(input,{signal}={}){
  const t=now(),v=structuredClone(input),s=v?.schedule;
  const fail=m=>{throw Error(m)};
  if(!time(t)||!s||!Object.hasOwn(currency,s.market)||!days(s.day)||!time(s.cutoff)||s.cutoff>t||localDay(s.cutoff,s.market)!==s.day||s.session!=='REGULAR_CLOSE'||!token(s.calendarRevision)||!Array.isArray(s.days)||!s.days.length||s.days.length>370||s.days.at(-1)!==s.day||!s.days.every((d,i,a)=>days(d)&&(!i||a[i-1]<d)))fail('SECTOR_CALENDAR');
  if(!Array.isArray(v.candidates)||v.candidates.length>150||!token(v.basis)||!sym(v.benchmarkSymbol)||!(s.market==='KR'?['^KS11']:['SPY','^GSPC']).includes(v.benchmarkSymbol))fail('SECTOR_SCOPE');
  let expires=Infinity;const calendarSet=new Set(s.days),missing=[];
  const proof=async(kind,id,r)=>{if(signal?.aborted)return false;try{return await verify({kind,id,record:structuredClone(r),schedule:structuredClone(s),asOf:t},{signal})===true&&!signal?.aborted;}catch{return false;}};
  if(!await proof('calendar',s.market,s))fail('SECTOR_CALENDAR_PROOF');
  const base=r=>r&&r.market===s.market&&r.currency===currency[s.market]&&r.basis===v.basis&&r.session===s.session&&token(r.source)&&token(r.rightsRef)&&token(r.revision)&&time(r.validUntil)&&r.validUntil>t;
  function retain(r){expires=Math.min(expires,r.validUntil);}
  function bars(r){if(!base(r)||!Array.isArray(r.bars)||!r.bars.length||r.bars.length>370||r.bars.at(-1)?.date!==s.day||r.bars.at(-1)?.closeAt!==s.cutoff||!r.bars.every((b,i,a)=>b&&calendarSet.has(b.date)&&(!i||a[i-1].date<b.date)&&b.final===true&&positive(b.close)&&time(b.closeAt)&&b.closeAt<=s.cutoff&&localDay(b.closeAt,s.market)===b.date))return null;return r.bars.map(b=>({date:b.date,close:b.close}));}
  const b=v.benchmark,bb=bars(b);
  if(!bb||b.symbol!==v.benchmarkSymbol||!await proof('benchmark',b.symbol,b))fail('SECTOR_BENCHMARK');retain(b);
  const byDate=new Map(bb.map(x=>[x.date,x])),suffix=[];
  for(let i=s.days.length-1;i>=0;i--){const x=byDate.get(s.days[i]);if(!x)break;suffix.unshift(x);}
  const coverage=Object.fromEntries(periods.map(n=>[n+'d',suffix.length>=n+1?'ready':'insufficient']));
  const engineInput={market:s.market,nowDay:s.day,benchmark:{market:s.market,symbol:b.symbol,source:b.source,verified:true,bars:suffix},candidates:[]};
  const counts=new Map();for(const r of v.candidates)counts.set(r?.id,(counts.get(r?.id)??0)+1);
  for(const r of v.candidates){
   const id=r?.id;const cb=bars(r);
   if(!cb||typeof id!=='string'||!/^[A-Za-z0-9^._=-]{1,35}$/.test(id)||counts.get(id)!==1||(!token(r.name)||r.name.length>100)||!['industry','theme','sector_etf_proxy'].includes(r.type)||r.type==='sector_etf_proxy'&&s.market!=='US'||!await proof('series',id,r)){missing.push({id:typeof id==='string'?id:'UNKNOWN',reason:'SERIES_UNVERIFIED'});continue;}
   retain(r);const c={id,name:r.name,market:r.market,currency:r.currency,type:r.type,source:r.source,verified:true,bars:cb};
   const m=r.membership;
   if(m&&m.day===s.day&&m.groupId===id&&token(m.revision)&&time(m.validUntil)&&m.validUntil>t&&Array.isArray(m.symbols)&&m.symbols.length<=400&&m.symbols.every(sym)&&new Set(m.symbols).size===m.symbols.length&&await proof('membership',id,m)){
    retain(m);const rows=Array.isArray(r.members)&&r.members.length<=400?r.members:[],counts=new Map();for(const x of rows)counts.set(x?.symbol,(counts.get(x?.symbol)??0)+1);
    const allowed=new Set(m.symbols),found=new Map();
    for(const x of rows){if(!allowed.has(x?.symbol)||counts.get(x.symbol)!==1||!base(x)||x.day!==s.day||x.final!==true||x.observedAt!==s.cutoff||!Number.isFinite(x.changePct)||Math.abs(x.changePct)>10000||!await proof('member',x.symbol,x))continue;retain(x);found.set(x.symbol,{symbol:x.symbol,name:token(x.name)?x.name:x.symbol,changePct:x.changePct,turnover:x.turnoverCurrency===currency[s.market]&&nonneg(x.turnover)?x.turnover:null,source:x.source,sourceVerified:true});}
    c.membersAsOf=s.day;c.members=m.symbols.map(symbol=>found.get(symbol)??{symbol,changePct:null,turnover:null,sourceVerified:false});c.turnoverCurrency=currency[s.market];
    if(m.fullUniverse===true)c.universeCount=m.symbols.length;
    if(found.size!==m.symbols.length)missing.push({id,reason:'MEMBER_COVERAGE_PARTIAL'});
   }else if(m||r.members)missing.push({id,reason:'MEMBERSHIP_UNVERIFIED'});
   engineInput.candidates.push(c);
  }
  const end=now();if(signal?.aborted)fail('SECTOR_CANCELLED');if(!time(end)||end<t||end>=expires)fail('SECTOR_EXPIRED');
  return {engineInput,context:{market:s.market,day:s.day,cutoff:s.cutoff,calendarRevision:s.calendarRevision,classification:'historical-reference',benchmarkCoverage:coverage,requested:v.candidates.length,admitted:engineInput.candidates.length,expiresAt:expires},missing};
 }
 async function evaluate(input,opts){const p=await prepare(input,opts);if(opts?.signal?.aborted)throw Error('SECTOR_CANCELLED');const result=assess(p.engineInput);if(!result||typeof result.then==='function')throw Error('SECTOR_ENGINE');return {result,context:p.context,missing:p.missing};}
 return Object.freeze({prepare,evaluate});
}
export {createSectorEvidence};
