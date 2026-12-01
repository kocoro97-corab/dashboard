'use strict';
const {normalizeFill}=require('./trade-ledger.cjs');
const {createHash}=require('node:crypto');
const fail=reason=>({status:'unavailable',reason});
const id=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
// Abstract host-owned read-only adapter, NOT an NH wire protocol implementation.
// Host supplies page requests using a verified fixed endpoint, and separately proves snapshot coverage.
async function collectTradeWindow({owner,account,start,end,openingFlat,ledger,readPage,authorize,attestPages,now=Date.now,maxPages=100,expectedDigest,expectedTailEnd}){
 if(typeof owner!=='string'||!owner||owner.length>256||!id(account)||!Number.isSafeInteger(start)||start<0||!Number.isSafeInteger(end)||start>=end||end>8640000000000000||end>now()||typeof openingFlat!=='boolean'||!Number.isSafeInteger(maxPages)||maxPages<1||maxPages>1000||typeof ledger?.ingest!=='function'||[readPage,authorize,attestPages].some(x=>typeof x!=='function'))return fail('CONFIG');
 let cursor=null,snapshot=null,total=null;const seen=new Set(),ids=new Set(),fills=[],pages=[];
 for(let i=0;i<maxPages;i++){
  if(await authorize(owner,account,'TRADE_HISTORY_READ')!==true)return fail('DENIED');
  let p;try{p=await readPage(Object.freeze({owner,account,start,end,cursor,kind:'TRADE_HISTORY_READ'}));}catch{return fail('READ_FAILED');}
  if(!p||!id(p.snapshot)||!Number.isSafeInteger(p.total)||p.total<0||p.total>10000||!Array.isArray(p.fills)||!(p.next===null||id(p.next))||Object.keys(p).length!==4)return fail('PAGE_INVALID');
  if(i===0){snapshot=p.snapshot;total=p.total;}else if(snapshot!==p.snapshot||total!==p.total)return fail('SNAPSHOT_CHANGED');
  for(const raw of p.fills){let f;try{f=normalizeFill(raw);}catch{return fail('FILL_INVALID');}if(ids.has(f.id)||f.at<start||f.at>=end)return fail('FILL_SCOPE');ids.add(f.id);fills.push(f);if(fills.length>total)return fail('COUNT_MISMATCH');}
  pages.push({cursor,next:p.next,count:p.fills.length,digest:createHash('sha256').update(JSON.stringify(p.fills)).digest('hex')});
  if(p.next===null){
   if(fills.length!==total)return fail('COUNT_MISMATCH');
   const proof=await attestPages(owner,account,{start,end,openingFlat,snapshot,total,pages:structuredClone(pages),fills:structuredClone(fills)});
   if(!id(proof))return fail('COVERAGE_UNVERIFIED');
   if(await authorize(owner,account,'TRADE_HISTORY_READ')!==true)return fail('DENIED');
   const window={start,end,proofRef:proof,openingFlat,fills};
   if(expectedDigest!==undefined)return typeof ledger.refresh==='function'?ledger.refresh(owner,account,window,expectedDigest):fail('REFRESH_UNAVAILABLE');
   if(expectedTailEnd!==undefined)return ledger.ingest(owner,account,window,{expectedTailEnd});
   return ledger.ingest(owner,account,window);
  }
  if(seen.has(p.next))return fail('CURSOR_LOOP');seen.add(p.next);cursor=p.next;
 }
 return fail('PAGE_LIMIT');
}
module.exports=Object.freeze({collectTradeWindow});
