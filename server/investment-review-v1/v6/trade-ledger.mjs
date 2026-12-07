'use strict';
// Host-only normalized equity fills. No network, no NH raw payload, no order routes.
import { createHash } from 'node:crypto';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const ok=(v,c)=>{if(!v)throw Error(c);};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
const time=x=>Number.isSafeInteger(x)&&x>=0&&x<=8640000000000000;
const amount=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,19})$/.test(x);
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
// Opaque legacy identifiers are attested by the host. A market-qualified
// US/KR identifier must never contradict the currency supplied for it.
const listingCurrencyCompatible=(listingId,currency)=>
 typeof listingId==='string'&&(!listingId.startsWith('KR:')||currency==='KRW')&&(!listingId.startsWith('US:')||currency==='USD');
const fields=['id','listingId','currency','side','at','sequence','quantity','grossMinor','feeMinor','taxMinor'];
function normalizeFill(x){
 ok(exact(x,fields)&&id(x.id)&&id(x.listingId)&&['KRW','USD'].includes(x.currency)&&['BUY','SELL'].includes(x.side)&&time(x.at)&&Number.isSafeInteger(x.sequence)&&x.sequence>=0&&Number.isSafeInteger(x.quantity)&&x.quantity>0&&amount(x.grossMinor)&&BigInt(x.grossMinor)>0n&&(x.feeMinor===null||amount(x.feeMinor))&&(x.taxMinor===null||amount(x.taxMinor)),'COACH_FILL');
 return Object.fromEntries(fields.map(k=>[k,x[k]]));
}
const cmp=(a,b)=>a.at-b.at||a.sequence-b.sequence;
function normalizeWindow(x,now){
 ok(exact(x,['start','end','proofRef','openingFlat','fills'])&&time(x.start)&&time(x.end)&&x.start<x.end&&x.end<=now&&id(x.proofRef)&&typeof x.openingFlat==='boolean'&&Array.isArray(x.fills)&&x.fills.length<=10000,'COACH_WINDOW');
 const fills=Array.from(x.fills,normalizeFill).sort(cmp);ok(fills.every(f=>listingCurrencyCompatible(f.listingId,f.currency)),'COACH_WINDOW_CURRENCY');ok(new Set(fills.map(x=>x.id)).size===fills.length&&fills.every((f,i)=>f.at>=x.start&&f.at<x.end&&(!i||cmp(fills[i-1],f)<0)),'COACH_WINDOW_ORDER');
 return {start:x.start,end:x.end,proofRef:x.proofRef,openingFlat:x.openingFlat,fills};
}
function createTradeLedger({storage,authorize,attestWindow,authorizeAnalysis,attestCorrection,now=Date.now}={}){
 ok(typeof storage?.transaction==='function'&&[authorize,attestWindow,authorizeAnalysis,now].every(f=>typeof f==='function'),'COACH_CONFIG');
 const prefix=(owner,account)=>{ok(typeof owner==='string'&&owner.length>0&&owner.length<=256&&id(account),'COACH_SCOPE');return 'personal-coach:v1:'+hash([owner,account]);};
 async function auth(o,a,op){ok(await authorize(o,a,op)===true,'COACH_DENIED');}
 const clock=()=>{const t=now();ok(time(t),'COACH_CLOCK');return t;};
 async function ingest(owner,account,input,{expectedTailEnd}={}){
  ok(expectedTailEnd===undefined||expectedTailEnd===null||time(expectedTailEnd),'COACH_EXPECTED_TAIL');
  const k=prefix(owner,account);await auth(owner,account,'ingest');const w=normalizeWindow(structuredClone(input),clock());
  // The adapter must prove full paging, provenance, identity and supported event scope.
  ok(await attestWindow(owner,account,structuredClone(w))===true,'COACH_UNVERIFIED');
  const digest=hash(w);
  return storage.transaction(async tx=>{
   await auth(owner,account,'ingest');const s=await tx.get(k)||{windows:[],blocked:false};
   if(s.blocked){await auth(owner,account,'ingest');return {status:'blocked'};}
   const same=s.windows.find(x=>x.start===w.start&&x.end===w.end);
   // A renewed independently-attested covering proof does not change the
   // normalized trade facts. Keep the original stored proof/digest immutable.
   if(same&&(same.digest===digest||same.digest===hash({...w,proofRef:same.proofRef}))){await auth(owner,account,'ingest');return {status:'reused',added:0};}
   const block=async reason=>{await auth(owner,account,'ingest');await tx.put(k,{...s,blocked:true,conflict:{reason,digest}});return {status:'conflict',reason};};
   const tail=s.windows.at(-1);
   // Scheduled work was planned outside this transaction, before its page
   // reads. A peer that already advanced the frontier is not an overlap.
   if(expectedTailEnd!==undefined&&(tail?.end??null)!==expectedTailEnd){await auth(owner,account,'ingest');return {status:'superseded'};}
   if(same)return block('WINDOW_CHANGED');
   if(tail&&tail.end!==w.start){if(w.start<tail.end)return block('OVERLAP');await auth(owner,account,'ingest');return {status:'gap'};}
   if(s.windows.length>=10000)throw Error('COACH_WINDOW_LIMIT');
   for(const f of w.fills)if(await tx.get(k+':fill:'+hash(f.id))!==undefined)return block('FILL_REUSED');
   for(const f of w.fills)await tx.put(k+':fill:'+hash(f.id),f);
   const window={start:w.start,end:w.end,openingFlat:w.openingFlat,proofRef:w.proofRef,digest,ids:w.fills.map(f=>f.id)};
   await auth(owner,account,'ingest');await tx.put(k,{...s,windows:[...s.windows,window]});return {status:'stored',added:w.fills.length};
  });
 }
 // Read only window metadata, never historical fills, for incremental scheduling.
 async function checkpoint(owner,account){
  const k=prefix(owner,account);await auth(owner,account,'read');
  return storage.transaction(async tx=>{const s=await tx.get(k);await auth(owner,account,'read');
   return {status:s?.blocked?'blocked':s?.windows.length?'available':'empty',windows:(s?.windows||[]).map(({start,end,digest,openingFlat})=>({start,end,digest,openingFlat}))};});
 }
 // Exact-window correction only, independently attested, with immutable prior versions.
 // No automatic recovery from overlap/duplicate conflicts; those need separate review.
 async function refresh(owner,account,input,expectedDigest){
  const k=prefix(owner,account);await auth(owner,account,'ingest');const w=normalizeWindow(structuredClone(input),clock());
  ok(/^[a-f0-9]{64}$/.test(expectedDigest||'')&&await attestWindow(owner,account,structuredClone(w))===true,'COACH_UNVERIFIED');
  return storage.transaction(async tx=>{
   await auth(owner,account,'ingest');const s=await tx.get(k);if(!s||s.blocked)return {status:'blocked'};
   const idx=s.windows.findIndex(v=>v.start===w.start&&v.end===w.end),old=s.windows[idx];
   if(!old||old.digest!==expectedDigest)return {status:'superseded'};
   const prior=[];for(const i of old.ids){const f=normalizeFill(await tx.get(k+':fill:'+hash(i)));ok(f.id===i,'COACH_CORRUPT');prior.push(f);}
   ok(hash({start:old.start,end:old.end,proofRef:old.proofRef,openingFlat:old.openingFlat,fills:prior})===old.digest,'COACH_CORRUPT');
   const hold=async reason=>{await auth(owner,account,'ingest');await tx.put(k,{...s,blocked:true,conflict:{reason,digest:hash(w)}});return {status:'unavailable',reason};};
   if(w.openingFlat!==old.openingFlat)return hold('OPENING_CHANGED');
   if(hash(prior)===hash(w.fills)){await auth(owner,account,'ingest');return {status:'reused',added:0};}
   if(typeof attestCorrection!=='function'||await attestCorrection(owner,account,{previousDigest:old.digest,previous:structuredClone(prior),replacement:structuredClone(w)})!==true)return hold('CORRECTION_UNVERIFIED');
   const own=new Set(old.ids);for(const f of w.fills)if(!own.has(f.id)&&await tx.get(k+':fill:'+hash(f.id))!==undefined)return hold('FILL_REUSED');
   // Keep removed fills as tombstones (never reuse a historical identity in another window).
   const seq=(old.correctionCount||0)+1;ok(Number.isSafeInteger(seq),'COACH_CORRECTION_LIMIT');
   const auditKey=k+':audit:'+hash([w.start,w.end,seq]);ok(await tx.get(auditKey)===undefined,'COACH_CORRUPT');
   const digest=hash(w);await tx.put(auditKey,{previous:old,previousFills:prior,replacementDigest:digest,recordedAt:clock()});
   const priorById=new Map(prior.map(f=>[f.id,f]));for(const f of w.fills){const p=priorById.get(f.id);if(!p||hash(p)!==hash(f))await tx.put(k+':fill:'+hash(f.id),f);}
   const windows=[...s.windows];windows[idx]={start:w.start,end:w.end,openingFlat:w.openingFlat,proofRef:w.proofRef,digest,ids:w.fills.map(f=>f.id),correctionCount:seq};
   await auth(owner,account,'ingest');await tx.put(k,{...s,windows});return {status:'corrected',added:w.fills.filter(f=>!own.has(f.id)).length,dirtyFrom:w.start};
  });
 }
 async function readForAnalysis(owner,account){
  const k=prefix(owner,account);await auth(owner,account,'read');ok(await authorizeAnalysis(owner,account)===true,'COACH_ANALYSIS_DENIED');
  return storage.transaction(async tx=>{
   const s=await tx.get(k);
   if(!s||!s.windows.length||s.blocked){
    await auth(owner,account,'read');ok(await authorizeAnalysis(owner,account)===true,'COACH_ANALYSIS_DENIED');
    return {status:'unavailable',reason:s?.blocked?'CONFLICT':'NO_HISTORY'};
   }
   const fills=[];const seen=new Set();let end=s.windows[0].start;
   for(const w of s.windows){ok(w.start===end,'COACH_CORRUPT');const rows=[];for(const i of w.ids){const f=normalizeFill(await tx.get(k+':fill:'+hash(i)));ok(f.id===i&&!seen.has(i),'COACH_CORRUPT');seen.add(i);rows.push(f);}
    ok(hash({start:w.start,end:w.end,proofRef:w.proofRef,openingFlat:w.openingFlat,fills:rows})===w.digest,'COACH_CORRUPT');fills.push(...rows);end=w.end;}
   await auth(owner,account,'read');ok(await authorizeAnalysis(owner,account)===true,'COACH_ANALYSIS_DENIED');
   return {status:'available',start:s.windows[0].start,end,openingFlat:s.windows[0].openingFlat,fills};
  });
 }
 return Object.freeze({ingest,readForAnalysis,checkpoint,refresh});
}
export default Object.freeze({createTradeLedger,normalizeFill,listingCurrencyCompatible});
export { createTradeLedger, normalizeFill, listingCurrencyCompatible };
