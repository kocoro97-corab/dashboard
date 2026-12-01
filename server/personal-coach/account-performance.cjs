'use strict';
const {evaluateFifo,evaluateWithVerifiedOpening}=require('./fifo-performance.cjs');
const {listingCurrencyCompatible}=require('./trade-ledger.cjs');
const unavailable=reason=>({status:'unavailable',reason});
const id=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
const amount=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,19})$/.test(x);
const signed=x=>typeof x==='string'&&/^(0|-?[1-9][0-9]{0,19})$/.test(x);
const currency=x=>x==='KRW'||x==='USD';
const time=x=>Number.isSafeInteger(x)&&x>=0&&x<=8640000000000000;
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const range=x=>time(x?.start)&&time(x?.end)&&x.start<x.end;
const scope=(owner,account)=>typeof owner==='string'&&owner.length>0&&owner.length<=256&&id(account);
// Host-owned callbacks must verify account, opening lots, chronology and source completeness.
async function evaluateAccountFifo({owner,account,history,opening,authorize,attestOpening}){
 if(!scope(owner,account)||typeof authorize!=='function'||typeof attestOpening!=='function')return unavailable('CONFIG');
 try{history=structuredClone(history);opening=structuredClone(opening);}catch{return unavailable('OPENING_INVALID');}
 if(await authorize(owner,account)!==true)return unavailable('DENIED');
 if(!range(history)||history.status!=='available'||typeof history.openingFlat!=='boolean')return unavailable('HISTORY_UNAVAILABLE');
 if(history.openingFlat===true&&opening==null){const r=evaluateFifo(history);return await authorize(owner,account)===true?r:unavailable('DENIED');}
 if(!exact(opening,['asOf','proofRef','lots'])||opening.asOf!==history.start||!id(opening.proofRef)||!Array.isArray(opening.lots)||opening.lots.length>10000)return unavailable('OPENING_INVALID');
 const copy=structuredClone(opening),seen=new Set();
 if(history.openingFlat===false&&!copy.lots.length)return unavailable('OPENING_CONFLICT');
 for(const l of copy.lots){if(!exact(l,['lotId','listingId','currency','quantity','costMinor','acquiredAt'])||!id(l.lotId)||seen.has(l.lotId)||!id(l.listingId)||!currency(l.currency)||!listingCurrencyCompatible(l.listingId,l.currency)||!Number.isSafeInteger(l.quantity)||l.quantity<=0||!amount(l.costMinor)||BigInt(l.costMinor)<=0n||!time(l.acquiredAt)||l.acquiredAt>=history.start)return unavailable('OPENING_INVALID');seen.add(l.lotId);}
 // Preserve caller-independent ordering; equal timestamps need independently verified source lot order.
 if(copy.lots.some((l,i)=>i>0&&copy.lots[i-1].acquiredAt>l.acquiredAt))return unavailable('OPENING_ORDER');
 if(await attestOpening(owner,account,structuredClone(copy),{start:history.start,end:history.end})!==true)return unavailable('OPENING_UNVERIFIED');
 const r=evaluateWithVerifiedOpening(history,copy.lots);return await authorize(owner,account)===true?r:unavailable('DENIED');
}
// Settlement ledger, independent of trade-date fills. Never infer settlement cash from gross fills.
const cashTypes=new Set(['DEPOSIT','WITHDRAWAL','TRADE_SETTLEMENT','DIVIDEND','FEE','TAX','FX_IN','FX_OUT','OTHER']);
async function reconcileCash({owner,account,input,authorize,attestCash}){
 if(!scope(owner,account)||typeof authorize!=='function'||typeof attestCash!=='function')return unavailable('CONFIG');
 if(await authorize(owner,account)!==true)return unavailable('DENIED');
 if(!exact(input,['start','end','proofRef','balances','events'])||!range(input)||!id(input.proofRef)||!Array.isArray(input.balances)||!input.balances.length||!Array.isArray(input.events)||input.events.length>100000)return unavailable('CASH_INVALID');
 const x=structuredClone(input),books=new Map(),seen=new Set();
 for(const b of x.balances){if(!exact(b,['currency','openingMinor','closingMinor'])||!currency(b.currency)||books.has(b.currency)||!signed(b.openingMinor)||!signed(b.closingMinor))return unavailable('CASH_INVALID');books.set(b.currency,{currency:b.currency,opening:BigInt(b.openingMinor),closing:BigInt(b.closingMinor),movement:0n,deposits:0n,withdrawals:0n,fxIn:0n,fxOut:0n,dividends:0n});}
 for(const e of x.events){if(!exact(e,['id','currency','at','type','deltaMinor'])||!id(e.id)||seen.has(e.id)||!books.has(e.currency)||!time(e.at)||e.at<x.start||e.at>=x.end||!cashTypes.has(e.type)||!signed(e.deltaMinor))return unavailable('CASH_INVALID');seen.add(e.id);const v=BigInt(e.deltaMinor),b=books.get(e.currency);if(v===0n||(['DEPOSIT','DIVIDEND','FX_IN'].includes(e.type)&&v<0n)||(['WITHDRAWAL','FEE','TAX','FX_OUT'].includes(e.type)&&v>0n))return unavailable('CASH_SIGN');b.movement+=v;if(e.type==='DEPOSIT')b.deposits+=v;if(e.type==='WITHDRAWAL')b.withdrawals-=v;if(e.type==='FX_IN')b.fxIn+=v;if(e.type==='FX_OUT')b.fxOut-=v;if(e.type==='DIVIDEND')b.dividends+=v;}
 if(await attestCash(owner,account,structuredClone(x))!==true)return unavailable('CASH_UNVERIFIED');
 if(await authorize(owner,account)!==true)return unavailable('DENIED');
 const byCurrency=[...books.values()].map(b=>({currency:b.currency,openingMinor:String(b.opening),closingMinor:String(b.closing),movementMinor:String(b.movement),depositMinor:String(b.deposits),withdrawalMinor:String(b.withdrawals),externalNetMinor:String(b.deposits-b.withdrawals),fxInMinor:String(b.fxIn),fxOutMinor:String(b.fxOut),dividendMinor:String(b.dividends),differenceMinor:String(b.closing-b.opening-b.movement)}));
 return {status:byCurrency.every(b=>b.differenceMinor==='0')?'reconciled':'mismatch',start:x.start,end:x.end,byCurrency,accountReturn:null};
}
// Comparison is not a substitute for broker reporting. No currency conversion or tolerance by default.
async function compareBrokerPnl({owner,account,analysis,statement,authorize,attestStatement}){
 if(!scope(owner,account)||typeof authorize!=='function'||typeof attestStatement!=='function')return unavailable('CONFIG');
 if(await authorize(owner,account)!==true)return unavailable('DENIED');
 analysis=structuredClone(analysis);statement=structuredClone(statement);
 if(analysis?.status!=='calculated'||analysis.basis!=='FIFO_ANALYTICAL_NOT_BROKER'||!range(analysis)||!exact(statement,['start','end','proofRef','basis','byCurrency'])||statement.start!==analysis.start||statement.end!==analysis.end||!id(statement.proofRef)||statement.basis!=='FIFO_NET_SAME_SCOPE'||!Array.isArray(statement.byCurrency)||!Array.isArray(analysis.byCurrency))return unavailable('INCOMPARABLE');
 const st=structuredClone(statement),a=new Map(),b=new Map();
 for(const r of analysis.byCurrency){if(!currency(r?.currency)||a.has(r.currency)||!signed(r.netPnl))return unavailable('INCOMPARABLE');a.set(r.currency,BigInt(r.netPnl));}
 for(const r of st.byCurrency){if(!exact(r,['currency','netPnlMinor'])||!currency(r.currency)||b.has(r.currency)||!signed(r.netPnlMinor))return unavailable('INCOMPARABLE');b.set(r.currency,BigInt(r.netPnlMinor));}
 if(!a.size||a.size!==b.size||[...a.keys()].some(k=>!b.has(k)))return unavailable('INCOMPARABLE');
 if(await attestStatement(owner,account,structuredClone(st))!==true)return unavailable('STATEMENT_UNVERIFIED');
 if(await authorize(owner,account)!==true)return unavailable('DENIED');
 const byCurrency=[...a].map(([currency,v])=>({currency,analyticalMinor:String(v),brokerMinor:String(b.get(currency)),differenceMinor:String(v-b.get(currency))}));
 return {status:byCurrency.every(r=>r.differenceMinor==='0')?'matched':'mismatch',byCurrency,start:st.start,end:st.end};
}
module.exports=Object.freeze({evaluateAccountFifo,reconcileCash,compareBrokerPnl});
