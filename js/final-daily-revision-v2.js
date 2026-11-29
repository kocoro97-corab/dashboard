/* Pure decision contract. Verification must be supplied by an independent source adapter. */
(function(root){
'use strict';
const MAX_HISTORY_ROWS=1600;
const fields=Object.freeze(['open','high','low','close','volume']);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9._:^=-]{1,128}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const date=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&
 new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const price=x=>Number.isFinite(x)&&x>0;
const validBar=(r,i,rows)=>r&&date(r.day)&&(!i||r.day>rows[i-1].day)&&
 ['open','high','low','close'].every(k=>price(r[k]))&&r.high>=Math.max(r.open,r.close)&&
 r.low<=Math.min(r.open,r.close)&&Number.isSafeInteger(r.volume)&&r.volume>=0;
const approvedBasis=new Set(['raw','split-adjusted','total-return-adjusted']);
const version=x=>Number.isSafeInteger(x)&&x>=0;
function valid(x){
 return x&&['KR','US'].includes(x.market)&&id(x.instrument)&&x.currency===(x.market==='KR'?'KRW':'USD')&&
  id(x.source)&&approvedBasis.has(x.basis)&&id(x.adjustmentVersion)&&sha(x.digest)&&version(x.revision)&&
  Array.isArray(x.rows)&&x.rows.length>0&&x.rows.length<=MAX_HISTORY_ROWS&&Array.from(x.rows).every(validBar);
}
function scope(x){
 return JSON.stringify([x.market,x.instrument,x.currency,x.source]);
}
function evaluate(previous,candidate,attestation){
 const keep=(reason,changes=[])=>({status:'preserve',reason,changes,commit:false});
 if(!valid(candidate)||previous&&!valid(previous))return keep('INVALID_RECORD');
 const a=attestation;
 if(a?.verified!==true||a.subject!==scope(candidate)||a.digest!==candidate.digest||
    a.revision!==candidate.revision||a.basis!==candidate.basis||a.adjustmentVersion!==candidate.adjustmentVersion||
    !Array.isArray(a.tradingDays)||a.tradingDays.length!==candidate.rows.length||
    Array.from(a.tradingDays).some((day,i)=>day!==candidate.rows[i].day))return keep('UNVERIFIED_BINDING');
 const prevByDay=new Map(previous?.rows.map(row=>[row.day,row])||[]);
 const candidateByDay=new Map(candidate.rows.map(row=>[row.day,row]));
 if(previous&&scope(candidate)!==scope(previous))return keep('IDENTITY_CHANGED');
 if(previous&&candidate.revision<previous.revision)return keep('SOURCE_REVISION_REGRESSION');
 const basisChanged=Boolean(previous&&(candidate.basis!==previous.basis||candidate.adjustmentVersion!==previous.adjustmentVersion));
 let removed=false;const changes=[];
 for(const [day,old] of prevByDay){
  const next=candidateByDay.get(day);
  if(!next){removed=true;changes.push({day,kind:'remove',fields:[...fields]});continue}
  const diff=fields.filter(k=>old[k]!==next[k]);
  if(diff.length)changes.push({day,kind:'correct',fields:diff});
 }
 const finalBefore=previous?.rows.at(-1).day;
 for(const row of candidate.rows)if(!prevByDay.has(row.day))
  changes.push({day:row.day,kind:finalBefore&&row.day<=finalBefore?'fill':'append',fields:[...fields]});
 if(previous&&candidate.revision===previous.revision)
  return candidate.digest===previous.digest&&!basisChanged&&!changes.length?
   {status:'unchanged',changes:[],commit:false}:keep('REVISION_COLLISION',changes);
 // Sources publishing a rolling window may require a broader adapter contract;
 // never drop already confirmed observations from this normalized range.
 if(removed)return keep('COVERAGE_REGRESSION',changes);
 const corrected=changes.some(x=>x.kind==='correct');
 if(corrected&&a.correctionConfirmed!==true)return keep('CORRECTION_UNCONFIRMED',changes);
 if(basisChanged&&!(a.adjustmentConfirmed===true&&a.fullBasisRebuild===true))
  return keep('BASIS_CHANGE_UNCONFIRMED',changes);
 // Calendar days, revision, and digest come from the validated close adapter.
 // Current/received quote times are deliberately not consulted.
 if(previous&&!changes.length&&!basisChanged)return {status:'metadata-only',changes:[],commit:true,basisChanged:false};
 return {status:basisChanged?'rebase':corrected?'correct':changes.length?'extend':'unchanged',
  changes,commit:Boolean(changes.length||basisChanged),basisChanged};
}
const api=Object.freeze({evaluate,scope,fields,valid,MAX_HISTORY_ROWS});
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestFinalDailyRevisionV2=api;
})(globalThis);
