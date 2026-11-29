'use strict';
// Shared transaction boundary for scheduled and foreground collectors. Counts
// reserved attempts, even on error; never refunds an ambiguous external call.
// Window IDs/limits/costs are trusted server policy, NOT browser inputs.
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const DAY=86400000;
const validCounter=r=>r&&integer(r.start)&&integer(r.end)&&r.start<r.end&&integer(r.used)&&integer(r.limit)&&r.used<=r.limit&&integer(r.closeReserve)&&r.closeReserve<=r.limit;
const archiveKey=s=>'collect-budget-daily-history-v1:'+s;
const keyOk=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function gate(storage,{now=Date.now,leaseMs=30000}={}){
 if(typeof storage?.transaction!=='function'||typeof now!=='function'||!integer(leaseMs)||leaseMs<1||leaseMs>300000)throw Error('BUDGET_CONFIG');
 const key=k=>'collect-lease-v1:'+k;
 return Object.freeze({
  reserve:async input=>{const {requestKey,kind,sessionEnd,windows}=structuredClone(input??{});if(!keyOk(requestKey)||!['quote','close'].includes(kind)||!integer(sessionEnd)||!Array.isArray(windows)||!windows.length||windows.length>16)throw Error('BUDGET_INPUT');
   const ids=new Set();for(const w of windows){if(!token(w?.scope)||!integer(w.start)||!integer(w.end)||w.start>=w.end||!integer(w.limit)||!integer(w.closeReserve)||w.closeReserve>w.limit||!integer(w.cost)||w.cost<1||ids.has(w.scope))throw Error('BUDGET_WINDOW');ids.add(w.scope);}
   return storage.transaction(async tx=>{const t=now();if(!integer(t)||t>=sessionEnd||windows.some(w=>t<w.start||t>=w.end))return {status:'window-hold'};
    const lk=key(requestKey),old=await tx.get(lk);if(old&&(!integer(old.fence)||!integer(old.until)||!['running','settled'].includes(old.status)))throw Error('LEASE_CORRUPT');if(old?.until>t)return {status:old.status==='running'?'busy':'recent-attempt'};
    const updates=[],archives=[];for(const w of windows){const k='collect-budget-v1:'+w.scope,previous=await tx.get(k);if(previous&&!validCounter(previous))throw Error('BUDGET_CORRUPT');
     if(previous&&(previous.start!==w.start||previous.end!==w.end)&&w.start<previous.end)return {status:'window-conflict',scope:w.scope};
     const same=previous?.start===w.start&&previous?.end===w.end;
     if(same&&(previous.limit!==w.limit||previous.closeReserve!==w.closeReserve))return {status:'policy-conflict',scope:w.scope};
     const used=same?previous.used:0,cap=kind==='quote'?w.limit-w.closeReserve:w.limit;
     if(w.cost>cap-used)return {status:'budget-hold',scope:w.scope};updates.push([k,{start:w.start,end:w.end,used:used+w.cost,limit:w.limit,closeReserve:w.closeReserve}]);
     // Archive the final local counter only on a successful daily rollover.
     if(previous&&!same&&previous.end-previous.start===DAY&&w.end-w.start===DAY&&previous.end<=w.start){const ak=archiveKey(w.scope),h=await tx.get(ak)??[];if(!Array.isArray(h)||h.length>31||h.some(r=>!validCounter(r)||r.end-r.start!==DAY))throw Error('BUDGET_HISTORY_CORRUPT');archives.push([ak,[...h.filter(r=>r.end<=previous.start&&r.start>=w.start-30*DAY),previous].filter(r=>r.start>=w.start-30*DAY).slice(-30)]);}}
    const fence=(old?.fence??0)+1;if(!integer(fence))throw Error('FENCE_OVERFLOW');const until=Math.min(t+leaseMs,sessionEnd,...windows.map(w=>w.end));for(const [k,v] of archives)await tx.put(k,v);for(const [k,v] of updates)await tx.put(k,v);await tx.put(lk,{fence,until,status:'running',kind});return {status:'reserved',fence,until};
   });},
  // Logical collection fence only. Physical provider attempts have their own
  // mandatory budget reservations inside the approved provider router.
  claimRoutedQuote:async ({requestKey,sessionEnd}={})=>{if(!keyOk(requestKey)||!integer(sessionEnd))throw Error('BUDGET_INPUT');return storage.transaction(async tx=>{const t=now();if(!integer(t)||t>=sessionEnd)return {status:'window-hold'};const k=key(requestKey),old=await tx.get(k);if(old&&(!integer(old.fence)||!integer(old.until)||!['running','settled'].includes(old.status)))throw Error('LEASE_CORRUPT');if(old?.until>t)return {status:old.status==='running'?'busy':'recent-attempt'};const fence=(old?.fence??0)+1;if(!integer(fence))throw Error('FENCE_OVERFLOW');const until=Math.min(t+leaseMs,sessionEnd);await tx.put(k,{fence,until,status:'running',kind:'quote'});return {status:'reserved',fence,until};});},
  // Advisory read only; never returns an authorization or resets counters.
  inspectDaily:async ({scope,start,end,limit,closeReserve}={})=>{if(!token(scope)||![start,end,limit,closeReserve].every(integer)||end-start!==DAY||closeReserve>limit||now()<start||now()>=end)throw Error('BUDGET_WINDOW');return storage.transaction(async tx=>{const r=await tx.get('collect-budget-v1:'+scope),h=await tx.get(archiveKey(scope))??[];if(r&&!validCounter(r)||!Array.isArray(h)||h.length>31||h.some(x=>!validCounter(x)||x.end-x.start!==DAY))throw Error('BUDGET_CORRUPT');const same=r?.start===start&&r?.end===end;if(r&&!same&&r.end>start||same&&(r.limit!==limit||r.closeReserve!==closeReserve))throw Error('BUDGET_POLICY_CONFLICT');const used=same?r.used:0,rows=[...h,...(r&&!same&&r.end-r.start===DAY?[r]:[])];const unique=new Map();for(const x of rows)if(x.end<=start&&(start-x.start)%DAY===0&&x.start>=start-30*DAY)unique.set(x.start,x);const avg=n=>{const a=[...unique.values()].filter(x=>x.start>=start-n*DAY);return {sampleDays:a.length,averageUsed:a.length?a.reduce((sum,x)=>sum+x.used,0)/a.length:null};};return {start,end,limit,closeReserve,used,remaining:limit-used,ordinaryRemaining:Math.max(0,limit-closeReserve-used),last7:avg(7),last30:avg(30),basis:'LOCAL_RESERVED_UNITS'};});},
  // Trusted in-process writer only. Publication and fence settlement share a
  // transaction. Never expose this callback or lease data as an HTTP action.
  publishQuote:async(requestKey,fence,write)=>{if(!keyOk(requestKey)||!integer(fence)||typeof write!=='function')return false;return storage.transaction(async tx=>{const k=key(requestKey),r=await tx.get(k);if(r?.status!=='running'||r.kind!=='quote'||r.fence!==fence||r.until<=now())return false;if(await write(tx)!==true) return false;if(r.until<=now())throw Error('QUOTE_LEASE_EXPIRED');await tx.put(k,{...r,status:'settled'});return true;});},
  // Keep the lease window as a minimum cooldown; subsequent ticks must also
  // re-read the latest quote. A successful settle is not a publication proof.
  settle:async(requestKey,fence)=>{if(!keyOk(requestKey)||!integer(fence))return false;return storage.transaction(async tx=>{const k=key(requestKey),r=await tx.get(k);if(r?.status!=='running'||r.fence!==fence||r.until<=now())return false;await tx.put(k,{...r,status:'settled'});return true;});}
 });
}
module.exports=Object.freeze({gate});
