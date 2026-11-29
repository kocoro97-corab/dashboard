'use strict';
// Server-owned inputs only. Does not select new trading candidates, fetch, or
// publish quotes. Dynamic reasons originate in existing approved analyzers.
const {createHash}=require('node:crypto');
const {quoteTtl}=require('./collection-cadence-v1.cjs');
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
const timestamp=x=>Number.isSafeInteger(x)&&x>=0;
const reasons=['holding','watch','issue','leader','swing','base'];
const venues={KR:['KRX','NXT','CONSOLIDATED'],US:['US_VENUE','CONSOLIDATED']};
const lanes=['REGULAR','PRE','AFTER'];
const fail=m=>{throw Error(m);};
function identity(x){if(!x||!Object.hasOwn(venues,x.market)||!venues[x.market].includes(x.venue)||x.currency!==(x.market==='KR'?'KRW':'USD')||!token(x.symbol)||!token(x.source))fail('QUOTE_IDENTITY');return [x.market,x.venue,x.currency,x.symbol,x.source].join('|');}
function clean(x){return {market:x.market,venue:x.venue,currency:x.currency,symbol:x.symbol,source:x.source};}
const sessionKey=x=>[x.market,x.venue,x.source].join('|');
const requestKey=(id,s)=>createHash('sha256').update(JSON.stringify([id,s.id,s.lane,s.start,s.end])).digest('hex');
function plan({now,foreground=false,candidates,quotes,sessions}){
 if(!timestamp(now)||typeof foreground!=='boolean'||![candidates,quotes,sessions].every(Array.isArray))fail('PLAN_INPUT');
 const by=new Map(),observations=new Map(),clocks=new Map();
 for(const s of sessions){if(!s||!Object.hasOwn(venues,s.market)||!venues[s.market].includes(s.venue)||!token(s.source)||!token(s.id)||!['CLOSED',...lanes].includes(s.lane)||!timestamp(s.start)||!timestamp(s.end)||s.start>=s.end||!timestamp(s.validUntil)||!timestamp(s.observedAt)||s.observedAt>now||typeof s.verified!=='boolean')fail('SESSION_INPUT');const k=sessionKey(s);if(clocks.has(k))fail('SESSION_DUPLICATE');clocks.set(k,s);}
 for(const c of candidates){const k=identity(c);if(!reasons.includes(c.reason)||(!['holding','watch'].includes(c.reason)&&!timestamp(c.expiresAt)))fail('REASON_INPUT');let r=by.get(k);if(!r){r={target:clean(c),reasons:new Set(),expired:new Set()};by.set(k,r);}if(c.expiresAt!==undefined&&!timestamp(c.expiresAt))fail('REASON_INPUT');(c.expiresAt!==undefined&&c.expiresAt<=now?r.expired:r.reasons).add(c.reason);}
 for(const q of quotes){const k=identity(q);if(!token(q.sessionId)||!lanes.includes(q.lane)||!timestamp(q.observedAt)||!timestamp(q.receivedAt)||q.observedAt>q.receivedAt||q.receivedAt>now||!Number.isFinite(q.price)||q.price<=0||typeof q.verified!=='boolean')fail('QUOTE_INPUT');if(observations.has(k))fail('QUOTE_DUPLICATE');observations.set(k,q);}
 const result=[];
 for(const [id,c] of by){const rs=reasons.filter(r=>c.reasons.has(r)),priority=rs.length?reasons.indexOf(rs[0]):reasons.length,s=clocks.get(sessionKey(c.target)),q=observations.get(id),ttl=quoteTtl(priority,foreground);
  const active=s?.verified===true&&s.validUntil>=now&&s.start<=now&&now<s.end&&lanes.includes(s.lane);
  const usable=q?.verified===true;const fresh=active&&usable&&q.sessionId===s.id&&q.lane===s.lane&&q.observedAt>=s.start&&now-q.observedAt<ttl;
  const comparison=fresh&&q.source==='ROUTED_PUBLIC'&&q.basis==='EQUITY:raw'&&s.lane==='REGULAR'&&timestamp(s.previousCloseAt)&&s.previousCloseAt>0&&s.previousCloseAt<s.start&&q.previousCloseVerified===true&&q.previousCloseAt===s.previousCloseAt&&Number.isFinite(q.previousClose)&&q.previousClose>0;
  const status=!rs.length?'inactive':!active?'session-hold':fresh?'reuse':'due';
  result.push({target:c.target,reasons:rs,priority,ttlMs:ttl,status,display:usable?{price:q.price,observedAt:q.observedAt,receivedAt:q.receivedAt,sessionId:q.sessionId,lane:q.lane,fresh:!!fresh,...(q.source==='ROUTED_PUBLIC'&&token(q.provider)&&token(q.listing)&&token(q.basis)?{provider:q.provider,listing:q.listing,basis:q.basis}:{}),...(comparison?{previousClose:q.previousClose,previousCloseAt:q.previousCloseAt,previousCloseVerified:true,nativeUntil:Math.min(q.observedAt+30000,s.end,s.validUntil)}:{})}:null,...(status==='due'?{requestKey:requestKey(id,s),sessionId:s.id,lane:s.lane,sessionEnd:s.end}: {})});
 }
 // Oldest verified observation first within each priority. All deferred rows
 // remain explicit; caller must not treat a plan as universe completeness.
 result.sort((a,b)=>a.priority-b.priority||(a.display?.observedAt??-1)-(b.display?.observedAt??-1)||identity(a.target).localeCompare(identity(b.target)));
 return result;
}
module.exports=Object.freeze({plan});
