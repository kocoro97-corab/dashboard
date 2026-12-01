'use strict';
// Numeric references only. The host must independently attest the full original
// daily/intraday packet, regular calendar, source revision and current context.
const {analyzeReference}=require('../../js/work-trading-strategy.js');
const {classify}=require('../../js/stock-setup-engine.js');
const stamp=x=>Number.isSafeInteger(x)&&x>0&&x<=253402300799999;
const positive=x=>Number.isFinite(x)&&x>0;
const dateFormat=zone=>new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
const formats={KR:dateFormat('Asia/Seoul'),US:dateFormat('America/New_York')};
const localDay=(t,market)=>formats[market]?.format(t);
function validBars(bars,max,observedAt){
 return Array.isArray(bars)&&bars.length<=max&&Array.from(bars).every((b,i)=>b?.closed===true&&stamp(b.t)&&b.t<=observedAt&&(!i||b.t>bars[i-1].t)&&[b.o,b.h,b.l,b.c].every(positive)&&b.h>=Math.max(b.o,b.c)&&b.l<=Math.min(b.o,b.c)&&b.h>=b.l&&[b.volume,b.turnover].every(v=>Number.isFinite(v)&&v>=0));
}
function validDailyBars(bars,market,day,observedAt){
 if(!Object.hasOwn(formats,market)||!validBars(bars,370,observedAt)||bars.at(-1)?.t!==observedAt)return false;
 let previous='';
 for(const bar of bars){const d=localDay(bar.t,market);if(d<=previous||d>day)return false;previous=d;}
 return previous===day;
}
function pullbackReference(bars){
 if(bars.length<60||!validBars(bars,370,bars.at(-1).t))return null;
 const b=bars.map(x=>({...x,v:x.volume}));
 const setup=classify(b,'swing');
 if(setup.trend!=='up'||!setup.candidates.some(x=>x.type==='pullback_ma20'))return null;
 const model=analyzeReference({mode:'swing',interval:'1d',bars});
 if(model.status!=='ok'||model.risks.includes('HIGH_VOLATILITY')||model.momentumPct<=0)return null;
 const entry=bars.at(-1).c,ma20=bars.slice(-20).reduce((s,x)=>s+x.c/20,0),stop=Math.min(ma20,...bars.slice(-5).map(x=>x.l)),target=setup.priorHigh20;
 // Previous resistance, not a manufactured upside target. Require 2R before
 // tick rounding; no numeric plan for a broken or already exceeded resistance.
 if(!(positive(stop)&&stop<entry&&entry<target&&(target-entry)>=2*(entry-stop)))return null;
 return {entry,stop,target,rewardRisk:(target-entry)/(entry-stop)};
}
function intradayReference(x,asOf,now){
 const p=x?.intraday,j=x?.job;
 if(!j||!Object.hasOwn(formats,j.market)||!stamp(asOf)||!stamp(now)||asOf>now)return null;
 if(!p||!['1m','5m'].includes(p.interval)||p.market!==j.market||p.listingId!==x.listingId||p.currency!==x.currency||p.session!=='regular'||p.priorTradingDay!==j.day||typeof p.day!=='string'||p.day<=j.day)return null;
 const step=p.interval==='1m'?60000:300000;
 if(![p.openAt,p.closeAt,p.observedAt,p.availableAt,p.validUntil,p.contextAt].every(stamp)||p.openAt<=j.target||p.openAt>=p.closeAt||(p.closeAt-p.openAt)%step!==0||p.observedAt<=p.openAt||p.observedAt>=p.closeAt||p.observedAt>p.availableAt||p.availableAt>asOf||p.contextAt<p.observedAt||p.contextAt>asOf||asOf>=p.closeAt||now>=p.closeAt||p.validUntil<=now||now-p.observedAt>2*step||p.observedAt>now||[p.openAt,p.closeAt,p.observedAt].some(t=>localDay(t,j.market)!==p.day))return null;
 // Previous close context is only the baseline. Require independently attested
 // fresh intraday market/sector/event context as well as complete session bars.
 if(p.context?.risk!=='low'||p.context?.direction!=='up'||p.context?.sectorStrong!==true||p.context?.eventsClear!==true||p.context?.coverageComplete!==true||p.context?.marketRegime!==x.marketRegime)return null;
 const bars=p.bars;
 if(!validBars(bars,500,p.observedAt)||bars.length<21||bars.at(-1).t!==p.observedAt||!bars.every((b,i)=>b.t===p.openAt+(i+1)*step))return null;
 const r=analyzeReference({mode:'day',interval:p.interval,bars});
 if(!positive(bars.at(-1).volume)||!positive(bars.at(-1).turnover)||r.status!=='ok'||r.signal!=='breakout_candidate'||!r.plan)return null;
 const expiry=Math.min(p.closeAt,p.validUntil,p.observedAt+2*step);
 if(expiry<=now)return null;
 return {plan:r.plan,observedAt:p.observedAt,expiry};
}
module.exports=Object.freeze({validBars,validDailyBars,pullbackReference,intradayReference});
