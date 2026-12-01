'use strict';
// Read only from existing market-close repository. Never collect prices here.
// Independent host attestations are mandatory; no timestamps inferred from cutoff.
const ok=(v,m)=>{if(!v)throw Error(m);};
const stamp=v=>Number.isSafeInteger(v)&&v>=0;
const tok=v=>typeof v==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(v);
function createSavedCloseReader({repository,resolveSchedule,attestPrice}={}){
 ok(typeof repository?.readPublished==='function'&&typeof resolveSchedule==='function'&&typeof attestPrice==='function','BRIDGE_CONFIG');
 return async(owner,snapshot,asOf)=>{
  const s=snapshot.signal;const calendar=await resolveSchedule(owner,s,asOf);const hold={sessions:[],bars:[],calendarVerified:false,priceBasisVerified:false,proofVersion:'unverified'};
  if(calendar?.verified!==true||!tok(calendar.version)||!Array.isArray(calendar.sessions)||calendar.sessions.length!==s.horizon)return hold;
  let last=s.recordedAt,prev='';const sessions=calendar.sessions.map(t=>{ok(t.market===s.market&&/^\d{4}-\d\d-\d\d$/.test(t.day)&&Number.isFinite(Date.parse(t.day))&&new Date(Date.parse(t.day)).toISOString().slice(0,10)===t.day&&t.day>prev&&stamp(t.openAt)&&stamp(t.closeAt)&&t.openAt>last&&t.closeAt>t.openAt,'BRIDGE_SESSION');last=t.closeAt;prev=t.day;return {day:t.day,market:t.market,openAt:t.openAt,closeAt:t.closeAt};});
  const bars=[];let basis=null,verified=true;const proofs=[];const [,venue,symbol]=s.listingId.split(':');
  for(const t of sessions){if(t.closeAt>asOf)break;const j={key:`${s.market}:${t.day}:REGULAR_CLOSE`,market:s.market,day:t.day,phase:'REGULAR_CLOSE',target:t.closeAt,historyLane:'regular-only'};
   const b=await repository.readPublished(j);if(!b)continue;const rows=b.raw.rows.filter(r=>r.symbol===symbol&&r.venue===venue&&r.currency===s.currency);if(rows.length!==1)continue;const r=rows[0];
   const p=await attestPrice(owner,{signal:s,session:t,job:j,bundle:b,row:r,asOf});
   if(p?.verified!==true||p.analysisAllowed!==true||p.final!==true||p.listingId!==s.listingId||!tok(p.basis)||!tok(p.version)||!stamp(p.availableAt)||p.availableAt<t.closeAt){verified=false;continue;}
   if(p.availableAt>asOf)continue;
   if(basis!==null&&basis!==p.basis){verified=false;continue;}basis=p.basis;proofs.push([t.day,p.version,b.manifest.rawRef]);
   ok([r.open,r.high,r.low,r.close].every(n=>typeof n==='number'&&Number.isFinite(n)&&n>0&&n<=1e12)&&r.high>=Math.max(r.open,r.close,r.low)&&r.low<=Math.min(r.open,r.close),'BRIDGE_OHLC');
   bars.push({day:t.day,listingId:s.listingId,currency:s.currency,open:r.open,high:r.high,low:r.low,close:r.close,availableAt:p.availableAt,final:true});
  }
  // proofVersion binds calendar and price proof; changed proof invalidates cache.
  const proofVersion=require('node:crypto').createHash('sha256').update(JSON.stringify([calendar.version,basis,proofs])).digest('hex');
  return {sessions,bars,calendarVerified:true,priceBasisVerified:verified,proofVersion};
 };
}
module.exports=Object.freeze({createSavedCloseReader});
