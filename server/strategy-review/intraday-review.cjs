'use strict';
// Pure offline long-only intraday simulation. Never submits or fetches orders.
const {createHash}=require('node:crypto');
const daily=require('./strategy-review.cjs');
const ok=(v,m)=>{if(!v)throw Error(m);};
const num=v=>typeof v==='number'&&Number.isFinite(v);
const price=v=>num(v)&&v>0&&v<=1e12;
const stamp=v=>Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const model='next-observable-open-long-intraday-v1';
function sealIntraday(plan){
 const {mode,intervalMinutes,trigger,quantity,maxParticipationBps,buySlippageBps,sellSlippageBps,entryDeadline,...common}=plan;
 ok(mode==='intraday'&&common.horizon===1,'INTRADAY_MODE');
 const core=daily.seal({...common,mode:'swing'}).signal;
 ok([1,5].includes(intervalMinutes),'INTERVAL');
 ok(Number.isSafeInteger(quantity)&&quantity>0&&quantity<=1e9,'QUANTITY');
 ok(Number.isInteger(maxParticipationBps)&&maxParticipationBps>0&&maxParticipationBps<=10000,'PARTICIPATION');
 for(const b of [buySlippageBps,sellSlippageBps])ok(num(b)&&b>=0&&b<=1000,'SLIPPAGE');
 ok(stamp(entryDeadline)&&entryDeadline>core.recordedAt,'ENTRY_DEADLINE');
 ok(exact(trigger,['kind','level','minVolume','minTurnover'])&&['immediate','breakout','pullback'].includes(trigger.kind),'TRIGGER');
 ok(Number.isSafeInteger(trigger.minVolume)&&trigger.minVolume>=0&&num(trigger.minTurnover)&&trigger.minTurnover>=0,'TRIGGER_LIQUIDITY');
 if(trigger.kind==='immediate')ok(trigger.level===null&&trigger.minVolume===0&&trigger.minTurnover===0,'IMMEDIATE_TRIGGER');
 else ok(price(trigger.level)&&trigger.level>core.stop&&trigger.level<core.target,'TRIGGER_LEVEL');
 const signal={...core,mode,intervalMinutes,trigger:{kind:trigger.kind,level:trigger.level,minVolume:trigger.minVolume,minTurnover:trigger.minTurnover},quantity,maxParticipationBps,buySlippageBps,sellSlippageBps,entryDeadline};
 return {schemaVersion:1,signal,digest:hash(signal)};
}
function verifyIntraday(s){ok(exact(s,['schemaVersion','signal','digest'])&&s.schemaVersion===1,'SNAPSHOT');const r=sealIntraday(s.signal);ok(r.digest===s.digest,'DIGEST');return r.signal;}
function evaluateIntraday(snapshot,input={}){
 const s=verifyIntraday(snapshot);const {session,bars,asOf,calendarVerified,priceBasisVerified,analysisAllowed}=input;
 ok(stamp(asOf)&&asOf>=s.recordedAt,'AS_OF');
 const base={id:s.id,digest:snapshot.digest,listingId:s.listingId,market:s.market,currency:s.currency,strategyVersion:s.strategyVersion,horizon:1,mode:s.mode,intervalMinutes:s.intervalMinutes,model,asOf};
 const result=(status,fields={})=>({...base,status,...fields});
 if(calendarVerified!==true||priceBasisVerified!==true||analysisAllowed!==true)return result('unverified',{reason:'CALENDAR_PRICE_OR_RIGHTS'});
 const step=s.intervalMinutes*60000;
 ok(exact(session,['day','market','openAt','closeAt'])&&typeof session.day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(session.day)&&Number.isFinite(Date.parse(session.day))&&new Date(Date.parse(session.day)).toISOString().slice(0,10)===session.day&&session.market===s.market&&stamp(session.openAt)&&stamp(session.closeAt)&&session.closeAt>session.openAt&&(session.closeAt-session.openAt)%step===0&&session.closeAt-session.openAt<=86400000&&s.recordedAt<session.closeAt&&s.entryDeadline<=session.closeAt,'SESSION');
 ok(Array.isArray(bars)&&bars.length<=(session.closeAt-session.openAt)/step,'COVERAGE');
 const byOpen=new Map();
 for(const b of bars){
  ok(exact(b,['listingId','currency','openAt','closeAt','open','high','low','close','volume','turnover','availableAt','final'])&&b.listingId===s.listingId&&b.currency===s.currency&&stamp(b.openAt)&&b.openAt>=session.openAt&&b.openAt<session.closeAt&&(b.openAt-session.openAt)%step===0&&b.closeAt===b.openAt+step&&!byOpen.has(b.openAt),'BAR_ID_OR_GRID');
  ok([b.open,b.high,b.low,b.close].every(price)&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close)&&b.low<=b.high&&Number.isSafeInteger(b.volume)&&b.volume>=0&&(b.turnover===null||num(b.turnover)&&b.turnover>=0)&&stamp(b.availableAt)&&b.availableAt>=b.closeAt&&typeof b.final==='boolean','BAR_VALUES');
  byOpen.set(b.openAt,b);
 }
 let ready=s.trigger.kind==='immediate'?s.recordedAt:null,entry=null,entryAt=null,signalAt=null;
 const liquidity=b=>b.volume>0&&s.quantity/b.volume<=s.maxParticipationBps/10000;
 for(let t=session.openAt;t<session.closeAt;t+=step){
  // No partial signal bar, or entry at a boundary simultaneous with knowledge.
  if(t<=s.recordedAt)continue;
  if(entry===null&&t>=s.entryDeadline){return asOf>=s.entryDeadline?result('no-trade',{reason:'ENTRY_WINDOW_ENDED'}):result('pending',{reason:'ENTRY_WINDOW_OPEN'});}
  const b=byOpen.get(t);
  if(!b||!b.final||b.availableAt>asOf||b.closeAt>asOf)return result('pending',{reason:'MISSING_OR_UNAVAILABLE_BAR',missingOpenAt:t});
  if(entry===null&&ready!==null&&t>ready){
   if(b.open<=s.stop||b.open>=s.target)return result('no-trade',{reason:'OPEN_OUTSIDE_PLAN',observedOpen:b.open});
   entry=b.open*(1+s.buySlippageBps/10000);entryAt=t;
   if(entry>=s.target)return result('no-trade',{reason:'SLIPPAGE_OUTSIDE_PLAN'});
   // Full bar volume is used only as an ex-post capacity screen, not as an entry signal.
   if(!liquidity(b))return result('unverified',{reason:'ENTRY_CAPACITY',entryAt});
  }else if(entry===null&&s.trigger.kind!=='immediate'&&(ready===null||b.availableAt<ready)){
   // A later candle can become observable before a delayed earlier hit.
   // Only replace the candidate with an earlier known qualifying observation.
   if(s.trigger.minTurnover>0&&b.turnover===null)return result('unverified',{reason:'TURNOVER_UNAVAILABLE'});
   const liquid=b.volume>0&&b.volume>=s.trigger.minVolume&&(s.trigger.minTurnover===0||b.turnover>=s.trigger.minTurnover);
   const hit=s.trigger.kind==='breakout'?b.close>=s.trigger.level:b.low<=s.trigger.level&&b.close>=s.trigger.level;
   if(liquid&&hit){ready=b.availableAt;signalAt=b.closeAt;}
   continue;
  }
  if(entry===null)continue;
  let raw=null,reason=null,ambiguous=false;
  if(t!==entryAt&&b.open<=s.stop){raw=b.open;reason='STOP_GAP';}
  else if(t!==entryAt&&b.open>=s.target){raw=b.open;reason='TARGET_GAP';}
  else if(b.low<=s.stop&&b.high>=s.target){raw=s.stop;reason='BOTH_TOUCHED_STOP_FIRST';ambiguous=true;}
  else if(b.low<=s.stop){raw=s.stop;reason='STOP';}
  else if(b.high>=s.target){raw=s.target;reason='TARGET';}
  else if(b.closeAt===session.closeAt){raw=b.close;reason='SESSION_CLOSE';}
  if(raw!==null){
   // If entry and exit share a bar, count both quantities against capacity.
   if(!liquidity(b)||(t===entryAt&&2*s.quantity/b.volume>s.maxParticipationBps/10000))return result('unverified',{reason:'EXIT_CAPACITY',entryAt});
   const exit=raw*(1-s.sellSlippageBps/10000);
   return result('closed',{entry,exit,entryAt,exitBarOpenAt:t,exitKnownAt:b.availableAt,signalAt,signalAvailableAt:ready,reason,ambiguous,holdingBars:(t-entryAt)/step+1,grossReturn:exit/entry-1,netReturn:exit*(1-s.sellCostBps/10000)/(entry*(1+s.buyCostBps/10000))-1,rMultiple:(exit-entry)/(entry-s.stop),execution:'simulated-ohlcv-capacity-proxy'});
  }
 }
 return asOf>=session.closeAt?result('no-trade',{reason:'NO_ELIGIBLE_ENTRY'}):result('pending',{reason:'SESSION_NOT_CLOSED'});
}
// Reuse existing cohort evaluator but refuse mixed intervals, modes, or models.
function summarizeIntraday(rows){ok(Array.isArray(rows)&&rows.every(r=>r?.mode==='intraday'&&r.model===model&&[1,5].includes(r.intervalMinutes)),'INTRADAY_ROWS');ok(new Set(rows.map(r=>r.intervalMinutes)).size<=1,'MIXED_INTERVAL');return daily.summarize(rows);}
module.exports=Object.freeze({sealIntraday,verifyIntraday,evaluateIntraday,summarizeIntraday});
