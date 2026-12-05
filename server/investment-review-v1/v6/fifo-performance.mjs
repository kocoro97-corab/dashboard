'use strict';
// FIFO analytical approximation, not NH/tax realized P&L. Currency minor units only.
import { normalizeFill,listingCurrencyCompatible } from './trade-ledger.mjs';
const unavailable=reason=>({status:'unavailable',reason});
const alloc=(total,from,n,q)=>total*BigInt(from+n)/BigInt(q)-total*BigInt(from)/BigInt(q);
function evaluateFifo(history){return evaluate(history, null);}
function evaluate(history, opening){
 if(history?.status!=='available')return unavailable('HISTORY_UNAVAILABLE');
 if(history.openingFlat!==true&&opening===null)return unavailable('OPENING_POSITION_UNKNOWN');
 if(!Array.isArray(history.fills)||!Number.isSafeInteger(history.start)||!Number.isSafeInteger(history.end)||history.start<0||history.end>8640000000000000||history.start>=history.end)return unavailable('INVALID_HISTORY');
 let rows;try{rows=Array.from(history.fills,normalizeFill);}catch{return unavailable('INVALID_FILL');}
 const seen=new Set(),books=new Map(),totals=new Map(),closed=[],currencies=new Map();
 const compatible=(listingId,currency)=>{
  if(!listingCurrencyCompatible(listingId,currency)||currencies.has(listingId)&&currencies.get(listingId)!==currency)return false;
  currencies.set(listingId,currency);return true;
 };
 if(opening!==null){
  if(history.openingFlat===true&&opening.length)return unavailable('OPENING_CONFLICT');
  for(const lot of opening){if(!compatible(lot.listingId,lot.currency))return unavailable('LISTING_CURRENCY_MISMATCH');const key=JSON.stringify([lot.listingId,lot.currency]);if(!books.has(key))books.set(key,[]);books.get(key).push({qty:lot.quantity,used:0,cost:BigInt(lot.costMinor),at:lot.acquiredAt});}
 }
 for(let i=0;i<rows.length;i++){
  const f=rows[i],prev=rows[i-1];if(seen.has(f.id)||f.at<history.start||f.at>=history.end||prev&&(prev.at>f.at||prev.at===f.at&&prev.sequence>=f.sequence))return unavailable('HISTORY_ORDER');seen.add(f.id);
 }
 for(const f of rows){
  if(!compatible(f.listingId,f.currency))return unavailable(f.side==='SELL'?'UNMATCHED_SELL':'LISTING_CURRENCY_MISMATCH');
  if(f.feeMinor===null||f.taxMinor===null)return unavailable('COST_UNKNOWN');
  const key=JSON.stringify([f.listingId,f.currency]),q=f.quantity,fee=BigInt(f.feeMinor)+BigInt(f.taxMinor),gross=BigInt(f.grossMinor);
  if(!books.has(key))books.set(key,[]);const lots=books.get(key);
  if(f.side==='BUY'){lots.push({qty:q,used:0,cost:gross+fee,at:f.at});continue;}
  let remaining=q,cost=0n;const net=gross-fee;let weightedHoldingMs=0n;
  while(remaining){const lot=lots[0];if(!lot)return unavailable('UNMATCHED_SELL');const n=Math.min(remaining,lot.qty-lot.used);cost+=alloc(lot.cost,lot.used,n,lot.qty);weightedHoldingMs+=BigInt(f.at-lot.at)*BigInt(n);lot.used+=n;remaining-=n;if(lot.used===lot.qty)lots.shift();}
  const pnl=net-cost;const t=totals.get(f.currency)||{sellFills:0,wins:0,losses:0,flat:0,netPnl:0n,matchedCost:0n};t.sellFills++;t[pnl>0n?'wins':pnl<0n?'losses':'flat']++;t.netPnl+=pnl;t.matchedCost+=cost;totals.set(f.currency,t);
  closed.push({listingId:f.listingId,currency:f.currency,closedAt:f.at,quantity:q,matchedCostMinor:String(cost),netProceedsMinor:String(net),netPnlMinor:String(pnl),weightedHoldingMs:String(weightedHoldingMs)});
 }
 const byCurrency=[...totals].map(([currency,t])=>({...t,currency,netPnl:String(t.netPnl),matchedCost:String(t.matchedCost)}));
 const open=[...books].filter(([,lots])=>lots.length).map(([key,lots])=>{const [listingId,currency]=JSON.parse(key);return {listingId,currency,quantity:lots.reduce((s,l)=>s+l.qty-l.used,0),costMinor:String(lots.reduce((s,l)=>s+l.cost-alloc(l.cost,0,l.used,l.qty),0n))};});
 if(open.some(x=>!Number.isSafeInteger(x.quantity)))return unavailable('QUANTITY_OVERFLOW');
 return {status:'calculated',basis:'FIFO_ANALYTICAL_NOT_BROKER',start:history.start,end:history.end,byCurrency,closed,open};
}
// Internal host-only interface. V2 validates and attests opening lots before calling.
export default Object.freeze({evaluateFifo,evaluateWithVerifiedOpening:(history,lots)=>evaluate(history,lots)});
export { evaluateFifo };
