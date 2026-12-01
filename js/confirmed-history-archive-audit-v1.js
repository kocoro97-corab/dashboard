/* Read-only archive audit. No storage schema change or authority creation. */
(function(root){'use strict';
const cjs=typeof module==='object'&&module.exports;
const archive=cjs?require('./final-public-ohlcv-record-v1.js'):root.MYInvestFinalPublicOhlcvRecordV1;
const date=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const MAX_DAYS=12000,MAX_SEGMENTS=64;
async function audit({scope,expectedDays,segments,priorOnly=false}={}){
 const hold=reason=>Object.freeze({status:'hold',reason,canonical:false,rows:Object.freeze([]),missing:Object.freeze([])});
 // Capture caller evidence before awaits. These are trusted inputs, not proof by themselves.
 if(!Array.isArray(expectedDays)||expectedDays.length>MAX_DAYS||!Array.isArray(segments)||segments.length>MAX_SEGMENTS||segments.some(p=>typeof p?.wire!=='string'||p.wire.length>archive.MAX_ARCHIVE))return hold('INVALID_INPUT');
 let input;try{input=JSON.parse(JSON.stringify({scope,expectedDays,segments,priorOnly}));}catch{return hold('INVALID_INPUT')}
 const s=input.scope,days=input.expectedDays,parts=input.segments;
 if(!archive.keyFor(s)||!['raw','split-adjusted','total-return-adjusted'].includes(s.basis)||typeof s.adjustmentVersion!=='string'||!Array.isArray(days)||!days.length||days.length>MAX_DAYS||days.some((d,i)=>!date(d)||(i&&d<=days[i-1]))||!Array.isArray(parts)||parts.length>MAX_SEGMENTS)return hold('INVALID_INPUT');
 const expected=new Set(days),rows=new Map(),bindings=[];
 for(const part of parts){
  if(!part||typeof part.wire!=='string'||part.wire.length>archive.MAX_ARCHIVE)return hold('INVALID_SEGMENT');
  const envelope=await archive.decodeEnvelope(part.wire,archive.keyFor(s));
  const chosen=archive.choose(envelope,part.receipt,{priorOnly:input.priorOnly===true});
  const r=chosen?.record;
  if(!r||r.basis!==s.basis||r.adjustmentVersion!==s.adjustmentVersion)return hold('UNVERIFIED_SEGMENT');
  for(const row of r.rows){
   if(!expected.has(row.day))continue;
   // Overlap is forbidden even when equal; do not guess which revision owns a day.
   if(rows.has(row.day))return hold('OVERLAPPING_SEGMENTS');
   rows.set(row.day,row);
  }
  bindings.push(Object.freeze({digest:r.digest,revision:r.revision,first:r.rows[0].day,last:r.rows.at(-1).day}));
 }
 const missing=days.filter(d=>!rows.has(d));
 return Object.freeze({status:missing.length?'partial':input.priorOnly?'prior-only':'complete',canonical:false,rows:Object.freeze(days.filter(d=>rows.has(d)).map(d=>rows.get(d))),missing:Object.freeze(missing),bindings:Object.freeze(bindings)});
}
const api=Object.freeze({audit,MAX_DAYS,MAX_SEGMENTS});if(cjs)module.exports=api;else root.MYInvestConfirmedHistoryArchiveAuditV1=api;
})(globalThis);
