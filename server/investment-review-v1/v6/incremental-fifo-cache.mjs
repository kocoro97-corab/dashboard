'use strict';
// Private host cache. Only proven flat-opening FIFO is cached. Never use for broker P&L.
import { createHash } from 'node:crypto';
import { normalizeFill,listingCurrencyCompatible } from './trade-ledger.mjs';
import { evaluateFifo } from './fifo-performance.mjs';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const VERSION='fifo-listing-v1';
const bad=()=>({analysis:{status:'unavailable',reason:'CACHE_DENIED'},computed:0,reused:0});
function createIncrementalFifoCache({storage,authorize}={}){
 if(typeof storage?.transaction!=='function'||typeof authorize!=='function')throw Error('FIFO_CACHE_CONFIG');
 return async function evaluate(owner,account,input){
  if(typeof owner!=='string'||!owner||typeof account!=='string'||!account||await authorize(owner,account)!==true)return bad();
  const history=structuredClone(input),fallback=()=>({analysis:evaluateFifo(history),computed:null,reused:0});
  if(history?.status!=='available'||history.openingFlat!==true||!Number.isSafeInteger(history.start)||!Number.isSafeInteger(history.end)||history.start<0||history.end>8640000000000000||history.start>=history.end||!Array.isArray(history.fills))return fallback();
  const groups=new Map(),seen=new Set(),currencies=new Map(),sells=[];let prev;
  try{for(const raw of history.fills){const f=normalizeFill(raw);if(seen.has(f.id)||f.at<history.start||f.at>=history.end||prev&&(prev.at>f.at||prev.at===f.at&&prev.sequence>=f.sequence)||!listingCurrencyCompatible(f.listingId,f.currency)||currencies.has(f.listingId)&&currencies.get(f.listingId)!==f.currency)return fallback();seen.add(f.id);currencies.set(f.listingId,f.currency);prev=f;if(!groups.has(f.listingId))groups.set(f.listingId,[]);groups.get(f.listingId).push(f);if(f.side==='SELL')sells.push(f);}}catch{return fallback();}
  if(groups.size>1000)return fallback();
  const key='personal-coach:derived:'+VERSION+':'+hash([owner,account]);
  return storage.transaction(async tx=>{
   if(await authorize(owner,account)!==true)return bad();
   const prior=await tx.get(key);
   // A storage wait can cross a permission change. Check before any branch
   // that might return derived analysis, including the full-analysis fallback.
   if(await authorize(owner,account)!==true)return bad();
   const cache=prior?.version===VERSION&&prior?.start===history.start&&Array.isArray(prior.entries)?new Map(prior.entries.filter(x=>Array.isArray(x)&&x.length===2)):new Map();
   const entries=[],results=new Map();let computed=0,reused=0;
   for(const [listingId,fills] of groups){
    const fingerprint=hash([VERSION,history.start,fills]);const saved=cache.get(listingId);let analysis;
    if(saved?.fingerprint===fingerprint&&saved.analysis?.status==='calculated'&&saved.integrity===hash([fingerprint,saved.analysis])){analysis=saved.analysis;reused++;}
    else{analysis=evaluateFifo({...history,fills});computed++;}
    if(analysis.status!=='calculated')return fallback();
    // Range end is metadata only; reuse unchanged listing calculations when an empty/new window is appended.
    entries.push([listingId,{fingerprint,analysis,integrity:hash([fingerprint,analysis])}]);results.set(listingId,{analysis,idx:0});
   }
   const totals=new Map(),closed=[];
   for(const f of sells){const r=results.get(f.listingId),row=r.analysis.closed[r.idx++];if(!row||row.closedAt!==f.at||row.quantity!==f.quantity||row.currency!==f.currency)return fallback();closed.push(row);let t=totals.get(f.currency);if(!t){t={sellFills:0,wins:0,losses:0,flat:0,netPnl:0n,matchedCost:0n};totals.set(f.currency,t);}const pnl=BigInt(row.netPnlMinor);t.sellFills++;t[pnl>0n?'wins':pnl<0n?'losses':'flat']++;t.netPnl+=pnl;t.matchedCost+=BigInt(row.matchedCostMinor);}
   const analysis={status:'calculated',basis:'FIFO_ANALYTICAL_NOT_BROKER',start:history.start,end:history.end,byCurrency:[...totals].map(([currency,t])=>({...t,currency,netPnl:String(t.netPnl),matchedCost:String(t.matchedCost)})),closed,open:[...results.values()].flatMap(r=>r.analysis.open)};
   if(await authorize(owner,account)!==true)return bad();
   const next={version:VERSION,start:history.start,entries};
   if(hash(prior??null)!==hash(next))await tx.put(key,next);
   return {analysis,computed,reused};
  });
 };
}
export default Object.freeze({createIncrementalFifoCache});
export { createIncrementalFifoCache };
