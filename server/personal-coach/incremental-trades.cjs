'use strict';
// Server-owned normalized NH read adapter. No vendor wire format, routes or order calls.
const {collectTradeWindow}=require('./read-only-collector.cjs');
async function syncTradeHistory({ledger,owner,account,initialStart,end,windowMs,reviewWindows=2,maxWindows=10,readPage,authorize,attestPages,proveOpening,signal,now=Date.now}){
 const result=(status,reason,changes,reads)=>({status,reason,changes,reads,dirtyFrom:changes.length?Math.min(...changes.map(x=>x.start)):null});
 let changes=[],reads=0;
 const allowed=async(...args)=>!signal?.aborted&&await authorize(...args)===true&&!signal?.aborted;
 try{
  if(![initialStart,end,windowMs,reviewWindows,maxWindows].every(Number.isSafeInteger)||initialStart<0||end<=initialStart||end>8640000000000000||end>now()||windowMs<1||reviewWindows<0||reviewWindows>30||maxWindows<1||maxWindows>100||![readPage,authorize,attestPages,proveOpening].every(f=>typeof f==='function'))return result('unavailable','CONFIG',changes,reads);
  if(await allowed(owner,account,'TRADE_HISTORY_READ')!==true)return result('unavailable','DENIED',changes,reads);
  const state=await ledger.checkpoint(owner,account);if(state.status==='blocked')return result('unavailable','CONFLICT',changes,reads);
  const ws=state.windows; if(ws.length&&(ws[0].start!==initialStart||ws.at(-1).end>end))return result('unavailable','SCOPE_CHANGED',changes,reads);
  const work=reviewWindows?ws.slice(-reviewWindows).map(w=>({...w,expectedDigest:w.digest})):[];
  let expectedTailEnd=ws.at(-1)?.end??null,next=expectedTailEnd??initialStart;
  // Reserve progress capacity even if the review range is large.
  if(work.length>=maxWindows&&next<end)work.splice(0,work.length-maxWindows+1);
  while(next<end&&work.length<maxWindows){const e=Math.min(end,next+windowMs);work.push({start:next,end:e,expectedTailEnd});next=e;expectedTailEnd=e;}
  for(const w of work.slice(0,maxWindows)){
   if(await allowed(owner,account,'TRADE_HISTORY_READ')!==true)return result('unavailable','DENIED',changes,reads);
   const openingFlat=w.openingFlat??await proveOpening(owner,account,w.start);
   if(typeof openingFlat!=='boolean')return result('unavailable','OPENING_UNKNOWN',changes,reads);
   const r=await collectTradeWindow({owner,account,start:w.start,end:w.end,openingFlat,ledger,authorize:allowed,attestPages,now,expectedDigest:w.expectedDigest,expectedTailEnd:w.expectedTailEnd,readPage:async req=>{if(signal?.aborted)throw Error('CANCELLED');reads++;return readPage(req,{signal});}});
   if(!['stored','reused','corrected'].includes(r.status))return result('unavailable',r.reason||r.status,changes,reads);
   if(r.status!=='reused')changes.push({start:w.start,end:w.end,status:r.status});
  }
  if(signal?.aborted||await allowed(owner,account,'TRADE_HISTORY_READ')!==true)return result('unavailable','DENIED',changes,reads);
  const final=await ledger.checkpoint(owner,account);
  if(final.status==='blocked')return result('unavailable','CONFLICT',changes,reads);
  if(final.windows.length&&(final.windows[0].start!==initialStart||final.windows.at(-1).end>end))return result('unavailable','SCOPE_CHANGED',changes,reads);
  return result(final.status==='available'&&final.windows.at(-1).end===end?'ready':'partial',null,changes,reads);
 }catch{return result('unavailable','SYNC_FAILED',changes,reads);}
}
module.exports=Object.freeze({syncTradeHistory});
