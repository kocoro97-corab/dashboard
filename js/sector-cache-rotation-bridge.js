(function(root){'use strict';
/**
 * Pure bridge from page-sectors SERIES_CACHE to the verified US sector ETF
 * rotation engine. No fetch or writes; no breadth/flow invented from ETFs.
 */
let prepared=new WeakMap();
const dataFrozen=(obj,keys)=>!!obj&&Object.isFrozen(obj)&&keys.every(k=>{
 const desc=Object.getOwnPropertyDescriptor(obj,k);
 return desc?'value' in desc:!(k in obj);
});
const frozenPrimitiveList=list=>Array.isArray(list)&&Object.isFrozen(list)&&list.every((v,i)=>Object.hasOwn(Object.getOwnPropertyDescriptor(list,i)??{},'value')&&(v==null||typeof v==='string'||typeof v==='number'));
const canMemo=v=>dataFrozen(v,['symbol','currency','exchange','instrumentType','bars','times','volume','sessionDates','sessionProof'])&&
 dataFrozen(v.sessionProof,['status','zone','sourceCloseDay','sourceCloseClock','closedDates'])&&
 [v.bars,v.times,v.sessionDates,v.sessionProof.closedDates].every(frozenPrimitiveList)&&
 (v.volume==null||frozenPrimitiveList(v.volume));
function specialSchedule(schedule){
 if(!schedule?.list)return null;
 const known=new Map();
 // Bounded in-page snapshot; it identifies special sessions, never data finality.
 for(const year of schedule.coverage??[])for(const event of schedule.list(year))
  if(event.verified===true)known.set(event.date,event.category);
 return known;
}
function strictSpecialDays(bars,series,known){
 if(!known)return bars;
 const hasEarlyEvidence=date=>series.sessionProof?.sourceCloseDay===date&&series.sessionProof?.sourceCloseClock==='13:00';
 // Do not silently short-count a required trading day in a strict window.
 // If an unproven scheduled early-close is an interior day, only the
 // subsequent contiguous suffix is eligible. A pending tail, conversely,
 // keeps the preceding result available until its source receipt arrives.
 const first=bars[0]?.date,last=bars.at(-1)?.date;
 let fence='';
 for(const [day,kind] of known)if(kind==='earlyUS'&&day>=first&&day<last&&!hasEarlyEvidence(day)&&day>fence)fence=day;
 return bars.filter(row=>row.date>fence&&known.get(row.date)!=='holidayUS'&&
  (known.get(row.date)!=='earlyUS'||hasEarlyEvidence(row.date)));
}
function prepare(value,symbol,adapter,known,signature){
 const now=Date.now(),old=prepared.get(value);
 // Same data and proof can be reused after successful timestamp validation.
 // Don't reuse after a clock rewind: later timestamps could become future data.
 if(old&&old.adapter===adapter&&old.signature===signature&&old.symbol===symbol&&now>=old.checkedAt)return old.result;
 const adapted=adapter.adaptCached(value,{symbol,market:'US'});
 if(adapted.status!=='ready')return adapted;
 const bars=strictSpecialDays(adapted.bars,value,known);
 if(!canMemo(value))return {...adapted,bars};
 const result={...adapted,bars:Object.freeze(bars.map(bar=>Object.freeze({...bar})))};
 prepared.set(value,{checkedAt:now,adapter,signature,symbol,result});return result;
}
function evaluate({market='US',benchmark,rows=[],nowDay}={}){
 if(market!=='US'||!Array.isArray(rows)||!Array.isArray(benchmark?.bars))
  return {status:'unavailable',reason:'검증된 미국 섹터 ETF 캐시 미연결'};
 const adapter=root.MYInvestSectorSeriesAdapter,engine=root.MYInvestSectorRotation;
 if(!adapter?.adaptCached||!engine?.assess)
  return {status:'unavailable',reason:'엄격한 산업 로테이션 모듈 미연결'};
 const known=specialSchedule(root.MYInvestMarketHolidays);
 const signature=known?JSON.stringify([...known].sort()):null;
 const base=prepare(benchmark,'SPY',adapter,known,signature);
 if(base.status!=='ready')return {status:'unavailable',reason:'SPY 검증 거래일 또는 종가 미확인'};
 const baseBars=base.bars;
 if(baseBars.length<2)return {status:'unavailable',reason:'거래일 또는 조기 폐장 관측 증거 부족'};
 const candidates=[];
 for(const r of rows){
  if(!r?.v||typeof r.symbol!=='string')continue;
  const value=prepare(r.v,r.symbol,adapter,known,signature);
  if(value.status!=='ready')continue;
  const bars=value.bars;if(bars.length<2)continue;
  candidates.push({id:r.symbol,name:typeof r.name==='string'?r.name.slice(0,100):r.symbol,
    market:'US',currency:'USD',type:'sector_etf_proxy',verified:true,
    source:value.source,bars});
 }
 if(!candidates.length)return {status:'unavailable',reason:'동일 거래일 확정봉을 가진 섹터 ETF 없음'};
 const result=engine.assess({
  market:'US',benchmark:{market:'US',symbol:'SPY',verified:true,source:base.source,bars:baseBars},
  candidates,nowDay
 });
 return {...result,scope:'제공된 ETF 중 검증된 확정 일봉 표본 · 미국 전체 산업·자금유입 아님'};
}
const api=Object.freeze({evaluate,clear(){prepared=new WeakMap()}});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestSectorCacheRotationBridge=api;
})(globalThis);
