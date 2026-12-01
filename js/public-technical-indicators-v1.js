/* Existing daily formulas; no fetching, prices, portfolio inputs or trading decisions. */
(function(root){
'use strict';
const VERSION='daily-technical-v1',LIMIT=64;
const average=(a,n)=>a.length<n?null:a.slice(-n).reduce((s,x)=>s+x,0)/n;
const volume=(vol,finiteLast)=>{
 const prior=vol.slice(-21,-1),last=vol.at(-1);
 const valid=prior.length===20&&prior.every(v=>Number.isFinite(v)&&v>=0)&&
  (finiteLast?Number.isFinite(last):typeof last==='number')&&last>=0;
 const mean=valid?average(prior,20):null;
 return mean>0?last/mean:null;
};
// Definition-specific calendar, range and source identity. Raw stock detail can
// include a forming bar, so do not alias it to closed-only or adjusted series.
const sourceKey=source=>{
 const {symbol,provider,currency,exchange,basis,session}=source||{};
 if(![symbol,provider,currency,exchange,basis,session].every(x=>typeof x==='string'&&x.length>0&&x.length<=40))return null;
 return JSON.stringify([VERSION,'yahoo-detail-daily',symbol,provider,currency,exchange,basis,session]);
};
const same=(a,b)=>a?.length===b.length&&b.every((x,i)=>Object.is(x,a[i]));
const signatureFor=(rows,fields,skipCurrent)=>rows.flatMap((row,i)=>[row.t,
 ...(!skipCurrent||i!==rows.length-1?fields.map(f=>row[f]??null):[])]);
const defs={
 last:[1,['c'],r=>r.at(-1)?.c],
 change:[2,['c'],r=>r.at(-2)?.c>0?(r.at(-1).c/r.at(-2).c-1)*100:null],
 ma5:[5,['c'],r=>average(r.map(x=>x.c),5)],
 ma20:[20,['c'],r=>average(r.map(x=>x.c),20)],
 ma60:[60,['c'],r=>average(r.map(x=>x.c),60)],
 rsi:[15,['c'],r=>{
  if(r.length<15)return null;
  const gains=[],losses=[];
  for(let i=1;i<r.length;i++){const d=r[i].c-r[i-1].c;gains.push(Math.max(0,d));losses.push(Math.max(0,-d))}
  const g=average(gains,14),l=average(losses,14);
  return l===0?(g===0?50:100):100-100/(1+g/l);
 }],
 high20:[21,['h'],r=>r.length===21?Math.max(...r.slice(0,-1).map(x=>x.h)):null,true],
 low20:[21,['l'],r=>r.length===21?Math.min(...r.slice(0,-1).map(x=>x.l)):null,true],
 volumeRatio:[21,['v'],r=>volume(r.map(x=>x.v),false)]
};
function create(){
 const bySource=new Map(),comparisons=new Map();
 let hits=0,calls=0;
 const timings={inputValidationMs:0,comparisonsMs:0,calcMs:0,restoreMs:0,restores:0,memoryRawHits:0,displayMs:0,displays:0};
 const clock=()=>root.performance?.now?.()??Date.now();
 const measure=(stage,started)=>{if(Object.hasOwn(timings,stage))timings[stage]+=Math.max(0,clock()-started)};
 const note=name=>{if(Object.hasOwn(timings,name))timings[name]++};
 function seed(bars,source,metrics){
  const key=sourceKey(source);if(!key||bySource.has(key))return false;
  const entries={};
  for(const [name,[width,fields,,skipCurrent]] of Object.entries(defs))
   entries[name]={value:metrics[name],signature:signatureFor(bars.slice(-width),fields,skipCurrent)};
  bySource.set(key,{entries,result:Object.freeze({...metrics})});
  if(bySource.size>LIMIT)bySource.delete(bySource.keys().next().value);
  return true;
 }
 function detail(bars,source){
  const key=sourceKey(source);
  const prev=key?bySource.get(key):null,result={},entries={};
  for(const [name,[width,fields,compute,skipCurrent]] of Object.entries(defs)){
   const started=clock(),rows=bars.slice(-width),signature=signatureFor(rows,fields,skipCurrent);
   const old=prev?.entries[name];
   const match=old&&same(old.signature,signature);measure('comparisonsMs',started);
   if(match){entries[name]=old;hits++}
   else{const t=clock();entries[name]={signature,value:compute(rows)};measure('calcMs',t);calls++}
   result[name]=entries[name].value;
  }
  if(prev&&Object.keys(entries).every(name=>entries[name]===prev.entries[name])){
   bySource.delete(key);bySource.set(key,prev);return prev.result;
  }
  const {last,ma20,ma5}=result;
  result.trend=ma20===null?'추세 판단 대기':last>ma20&&ma5>ma20?'상승 추세 관찰':last<ma20&&ma5<ma20?'하락 추세 관찰':'혼조 · 방향 확인 필요';
  Object.freeze(result);
  if(key){bySource.delete(key);bySource.set(key,{entries,result});if(bySource.size>LIMIT)bySource.delete(bySource.keys().next().value)}
  return result;
 }
 // Aligned callers prove all intermediate dates exist before supplying the
 // exact endpoint inputs. Keep formulas as separate contracts rather than
 // conflating UTC, exchange-session and strict closed-series outputs.
 function alignedClose(value,benchmark,n,inputs,calculate){
  const identity=s=>[s?.symbol,s?.exchange,s?.currency,s?.instrumentType,s?.basisObservation,
   s?.sessionProof?.status,s?.sessionProof?.zone];
  if(!value?.symbol||!benchmark?.symbol)return calculate();
  const key=JSON.stringify([VERSION,'sector-exchange-aligned',identity(value),identity(benchmark),n]);
  const old=comparisons.get(key);
  if(old&&same(old.inputs,inputs)){comparisons.delete(key);comparisons.set(key,old);return old.result}
  const result=Object.freeze(calculate());
  comparisons.delete(key);comparisons.set(key,{inputs:[...inputs],result});
  if(comparisons.size>512)comparisons.delete(comparisons.keys().next().value);
  return result;
 }
 return Object.freeze({detail,seed,clock,measure,note,instrumentation:()=>({...timings}),alignedClose,stats:()=>({calls,hits,entries:bySource.size}),clear:()=>{bySource.clear();comparisons.clear();calls=0;hits=0;for(const k of Object.keys(timings))timings[k]=0}});
}
const cache=create(),api=Object.freeze({VERSION,create,...cache,averageClose(rows,n,field='c'){return rows.length>=n?rows.slice(-n).reduce((sum,r)=>sum+r[field],0)/n:null},volumeChange(vol){
 const ratio=volume(vol,true);return ratio===null?null:(ratio-1)*100;
}});
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestPublicTechnicalIndicatorsV1=api;
})(globalThis);
