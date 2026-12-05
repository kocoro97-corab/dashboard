'use strict';
// Host-only contract. No AI calls, network or orders. All money is currency minor units.
const {createHash}=require('node:crypto');
const unavailable=reason=>({status:'unavailable',reason});
const id=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
const time=x=>Number.isSafeInteger(x)&&x>=0&&x<=8640000000000000;
const amount=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,29})$/.test(x);
const signed=x=>typeof x==='string'&&/^(0|-?[1-9][0-9]{0,29})$/.test(x);
const pos=x=>amount(x)&&BigInt(x)>0n;
const curr=x=>['KRW','USD'].includes(x);
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const scope=(o,a)=>typeof o==='string'&&o.length>0&&o.length<=256&&id(a);
const horizon=x=>['DAY','SWING','LONG','UNKNOWN'].includes(x);
const bps=(n,d)=>d>0n?String(n*10000n/d):null;
const sum=(r,k)=>r.reduce((s,x)=>s+BigInt(x[k]),0n);
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
// Only trusted host callbacks may attest complete, supported FIFO results and point-in-time labels.
// Labels correspond to closed[] index, including UNKNOWN for unclassifiable or mixed entry lots.
async function buildPersonalEvidence({owner,account,input,authorize,attest,now=Date.now}){
 if(!scope(owner,account)||![authorize,attest,now].every(f=>typeof f==='function'))return unavailable('CONFIG');
 let x;try{x=structuredClone(input);}catch{return unavailable('INVALID');}
 const t=now();if(!time(t)||await authorize(owner,account)!==true)return unavailable('DENIED');
 if(!exact(x,['analysis','labels','policy','observedAt','validUntil','proofRef'])||!time(x.observedAt)||!time(x.validUntil)||x.observedAt>t||x.validUntil<=t||x.validUntil<=x.observedAt||!id(x.proofRef))return unavailable('STALE_OR_INVALID');
 const a=x.analysis,p=x.policy;
 if(a?.status!=='calculated'||a.basis!=='FIFO_ANALYTICAL_NOT_BROKER'||!time(a.start)||!time(a.end)||a.start>=a.end||a.end>x.observedAt||!Array.isArray(a.closed)||a.closed.length>100000||!Array.isArray(x.labels)||x.labels.length!==a.closed.length)return unavailable('INCOMPLETE');
 if(!exact(p,['policyId','minClosedFills','minSessions'])||!id(p.policyId)||![p.minClosedFills,p.minSessions].every(n=>Number.isSafeInteger(n)&&n>=2&&n<=100000))return unavailable('POLICY');
 const groups=new Map(),all=new Map();
 for(let i=0;i<a.closed.length;i++){
  const r=a.closed[i],l=x.labels[i];
  if(!id(r?.listingId)||!curr(r.currency)||!time(r.closedAt)||r.closedAt<a.start||r.closedAt>=a.end||!Number.isSafeInteger(r.quantity)||r.quantity<=0||!pos(r.matchedCostMinor)||!signed(r.netProceedsMinor)||!signed(r.netPnlMinor)||BigInt(r.netProceedsMinor)-BigInt(r.matchedCostMinor)!==BigInt(r.netPnlMinor))return unavailable('INVALID_CLOSE');
  if(!exact(l,['index','strategy','horizon','marketRegime','sessionId','classificationAt','entryAt'])||l.index!==i||![l.strategy,l.marketRegime,l.sessionId].every(id)||!horizon(l.horizon)||!time(l.classificationAt)||!time(l.entryAt)||l.classificationAt>l.entryAt||l.entryAt>r.closedAt)return unavailable('LABEL_INVALID');
  const k=JSON.stringify([r.currency,l.strategy,l.horizon,l.marketRegime]);
  if(!groups.has(k))groups.set(k,{currency:r.currency,strategy:l.strategy,horizon:l.horizon,marketRegime:l.marketRegime,rows:[],sessions:new Set()});
  const g=groups.get(k);g.rows.push(r);g.sessions.add(l.sessionId);
  if(!all.has(r.currency))all.set(r.currency,[]);all.get(r.currency).push(r);
 }
 // Cross-check all close rows against FIFO totals (not broker or account returns).
 if(!Array.isArray(a.byCurrency)||a.byCurrency.length!==all.size)return unavailable('TOTAL_MISMATCH');
 const seen=new Set();for(const r of a.byCurrency){const rows=all.get(r.currency);if(!rows||seen.has(r.currency)||r.sellFills!==rows.length||r.netPnl!==String(sum(rows,'netPnlMinor'))||r.matchedCost!==String(sum(rows,'matchedCostMinor')))return unavailable('TOTAL_MISMATCH');seen.add(r.currency);}
 if(await attest(owner,account,structuredClone(x))!==true)return unavailable('UNVERIFIED');
 if(await authorize(owner,account)!==true)return unavailable('DENIED');
 const finishedAt=now();if(!time(finishedAt)||finishedAt<t||finishedAt>=x.validUntil)return unavailable('STALE_OR_INVALID');
 const evidence=[...groups.values()].map(g=>{
  const {rows,sessions,...keys}=g,n=rows.length, wins=rows.filter(r=>BigInt(r.netPnlMinor)>0n),losses=rows.filter(r=>BigInt(r.netPnlMinor)<0n);
  const pnl=sum(rows,'netPnlMinor'),cost=sum(rows,'matchedCostMinor'),gain=sum(wins,'netPnlMinor'),loss=-sum(losses,'netPnlMinor');
  const eligible=n>=p.minClosedFills&&sessions.size>=p.minSessions&&g.horizon!=='UNKNOWN'&&g.strategy!=='UNKNOWN'&&g.marketRegime!=='UNKNOWN';
  return {...keys,closedFills:n,distinctSessions:sessions.size,eligible,netPnlMinor:String(pnl),matchedCostMinor:String(cost),costWeightedReturnBps:eligible?bps(pnl,cost):null,winRateBps:eligible?bps(BigInt(wins.length),BigInt(n)):null,profitFactorX10000:eligible?bps(gain,loss):null,averageWinLossRatioX10000:eligible?bps(gain*BigInt(losses.length),loss*BigInt(wins.length)):null};
 });
 return {status:'available',kind:'ACTUAL_FIFO_ANALYTICAL',basis:a.basis,period:{start:a.start,end:a.end},observedAt:x.observedAt,validUntil:x.validUntil,policyId:p.policyId,evidenceVersion:digest(x),groups:evidence};
}

module.exports={buildPersonalEvidence};
