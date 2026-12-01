'use strict';
// Offline pure evaluator. No network, orders, account fields or storage writes.
const {createHash}=require('node:crypto');
const check=(ok,msg)=>{if(!ok)throw new Error(msg);};
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const positive=n=>finite(n)&&n>0&&n<=1e12;
const time=n=>Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000;
const day=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(Date.parse(s)).toISOString().slice(0,10)===s;
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const token=s=>typeof s==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(s);
const exact=(x,fields)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===fields.length&&fields.every(k=>Object.hasOwn(x,k));
const sf=['id','listingId','market','currency','mode','intent','strategyVersion','recordedAt','evidenceCutoff','evidenceRefs','horizon','stop','target','buyCostBps','sellCostBps'];
function payload(x){
 check(exact(x,sf),'SIGNAL_SCHEMA');
 check(token(x.id)&&token(x.strategyVersion)&&['KR','US'].includes(x.market)&&x.currency===(x.market==='KR'?'KRW':'USD'),'SIGNAL_ID');
 check(typeof x.listingId==='string'&&/^(KR|US):[A-Z0-9._-]{1,24}:[A-Z0-9.-]{1,24}$/.test(x.listingId)&&x.listingId.startsWith(x.market+':')&&(x.market==='KR'?/^\d{6}$/:/^[A-Z][A-Z0-9.-]{0,14}$/).test(x.listingId.split(':')[2]),'LISTING');
 check(x.mode==='swing'&&x.intent==='candidate','ONLY_SWING_CANDIDATE');
 check(time(x.recordedAt)&&time(x.evidenceCutoff)&&x.evidenceCutoff<=x.recordedAt,'FUTURE_EVIDENCE');
 check(Array.isArray(x.evidenceRefs)&&x.evidenceRefs.length>0&&x.evidenceRefs.length<=100,'EVIDENCE');
 const refs=x.evidenceRefs.map(e=>{check(exact(e,['id','sha256','availableAt'])&&token(e.id)&&typeof e.sha256==='string'&&/^[a-f0-9]{64}$/.test(e.sha256)&&time(e.availableAt)&&e.availableAt<=x.evidenceCutoff,'EVIDENCE_TIME_OR_SCHEMA');return {id:e.id,sha256:e.sha256,availableAt:e.availableAt};}).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
 check(new Set(refs.map(e=>e.id)).size===refs.length,'DUPLICATE_EVIDENCE');
 check(Number.isInteger(x.horizon)&&x.horizon>=1&&x.horizon<=60&&positive(x.stop)&&positive(x.target)&&x.stop<x.target,'PLAN');
 for(const k of ['buyCostBps','sellCostBps'])check(finite(x[k])&&x[k]>=0&&x[k]<=1000,'COST');
 return {id:x.id,listingId:x.listingId,market:x.market,currency:x.currency,mode:x.mode,intent:x.intent,strategyVersion:x.strategyVersion,recordedAt:x.recordedAt,evidenceCutoff:x.evidenceCutoff,evidenceRefs:refs,horizon:x.horizon,stop:x.stop,target:x.target,buyCostBps:x.buyCostBps,sellCostBps:x.sellCostBps};
}
function seal(x){const p=payload(x);return {schemaVersion:1,signal:p,digest:sha(p)};}
function verify(snapshot){check(exact(snapshot,['schemaVersion','signal','digest'])&&snapshot.schemaVersion===1,'SNAPSHOT');const sealed=seal(snapshot.signal);check(sealed.digest===snapshot.digest,'DIGEST');return sealed.signal;}
// Caller must provide a verified exchange calendar, starting with the first
// session whose opening strictly follows recordedAt. Coverage is not proven here.
function evaluate(snapshot,{sessions,bars,asOf,calendarVerified=false,priceBasisVerified=false}={}){
 const s=verify(snapshot);check(time(asOf)&&asOf>=s.recordedAt,'AS_OF');
 const base={id:s.id,digest:snapshot.digest,listingId:s.listingId,market:s.market,currency:s.currency,strategyVersion:s.strategyVersion,horizon:s.horizon,model:'next-open-long-v1',asOf};
 const result=(status,extra={})=>({...base,status,...extra});
 if(calendarVerified!==true||priceBasisVerified!==true)return result('unverified',{reason:'CALENDAR_OR_PRICE_BASIS'});
 check(Array.isArray(sessions)&&sessions.length===s.horizon&&Array.isArray(bars)&&bars.length<=sessions.length,'COVERAGE_SCHEMA');
 let prior=s.recordedAt,prevDay='';const byDay=new Map();
 for(const t of sessions){check(exact(t,['day','market','openAt','closeAt'])&&day(t.day)&&t.market===s.market&&time(t.openAt)&&time(t.closeAt)&&t.openAt>prior&&t.closeAt>t.openAt&&t.day>prevDay,'SESSION_ORDER');prior=t.closeAt;prevDay=t.day;byDay.set(t.day,t);}
 const found=new Map();
 for(const b of bars){check(exact(b,['day','listingId','currency','open','high','low','close','availableAt','final'])&&byDay.has(b.day)&&b.listingId===s.listingId&&b.currency===s.currency&&!found.has(b.day),'BAR_ID_OR_DUPLICATE');
 check([b.open,b.high,b.low,b.close].every(positive)&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close)&&b.low<=b.high&&time(b.availableAt)&&b.availableAt>=byDay.get(b.day).closeAt&&typeof b.final==='boolean','BAR_VALUES');found.set(b.day,b);}
 let entry=null,entryDay=null;
 for(let i=0;i<sessions.length;i++){
  const t=sessions[i],b=found.get(t.day);
  if(!b||!b.final||b.availableAt>asOf||t.closeAt>asOf)return result('pending',{reason:t.closeAt>asOf?'SESSION_NOT_CLOSED':'MISSING_OR_UNAVAILABLE_BAR',missingDay:t.day});
  if(i===0){entry=b.open;entryDay=t.day;if(entry<=s.stop||entry>=s.target)return result('no-trade',{reason:'OPEN_OUTSIDE_PLAN',entryDay,observedOpen:entry});}
  let exit=null,reason=null,ambiguous=false;
  if(i>0&&b.open<=s.stop){exit=b.open;reason='STOP_GAP';}
  else if(i>0&&b.open>=s.target){exit=b.open;reason='TARGET_GAP';}
  else if(b.low<=s.stop&&b.high>=s.target){exit=s.stop;reason='BOTH_TOUCHED_STOP_FIRST';ambiguous=true;}
  else if(b.low<=s.stop){exit=s.stop;reason='STOP';}
  else if(b.high>=s.target){exit=s.target;reason='TARGET';}
  else if(i===sessions.length-1){exit=b.close;reason='HORIZON_CLOSE';}
  if(exit!==null){const netReturn=exit*(1-s.sellCostBps/10000)/(entry*(1+s.buyCostBps/10000))-1;return result('closed',{entry,entryDay,exit,exitDay:t.day,reason,ambiguous,holdingSessions:i+1,grossReturn:exit/entry-1,netReturn,rMultiple:(exit-entry)/(entry-s.stop)});}
 }
 throw Error('UNREACHABLE');
}
// Equal-weight independent trade statistics, NOT a portfolio return series.
function summarize(rows){check(Array.isArray(rows),'ROWS');const ids=new Set();let wins=0,losses=0,flat=0,sum=0,gain=0,loss=0,ambiguous=0;const counts={closed:0,pending:0,'no-trade':0,unverified:0};let cohort=null;
 for(const r of rows){check(r&&token(r.id)&&!ids.has(r.id)&&Object.hasOwn(counts,r.status),'RESULT_ID_OR_STATUS');ids.add(r.id);const key=JSON.stringify([r.market,r.currency,r.strategyVersion,r.horizon,r.model,r.asOf]);if(cohort===null)cohort=key;check(key===cohort,'MIXED_COHORT');counts[r.status]++;if(r.status!=='closed')continue;check(finite(r.netReturn)&&typeof r.ambiguous==='boolean','RESULT_RETURN');const n=r.netReturn;sum+=n;if(n>0){wins++;gain+=n;}else if(n<0){losses++;loss-=n;}else flat++;if(r.ambiguous)ambiguous++;}
 const n=counts.closed;return {total:rows.length,counts,wins,losses,flat,ambiguous,winRate:n?wins/n:null,meanNetReturn:n?sum/n:null,profitFactor:loss>0?gain/loss:null,profitFactorStatus:loss>0?'defined':'undefined-no-loss',complete:counts.pending===0&&counts.unverified===0,portfolioReturn:null,maxDrawdown:null};
}
module.exports=Object.freeze({seal,verify,evaluate,summarize});
