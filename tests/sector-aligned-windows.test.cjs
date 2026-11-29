const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const page=fs.readFileSync('js/page-sectors.js','utf8');
const slice=(a,b)=>page.slice(page.indexOf(a),page.indexOf(b));
const periods=[1,5,20,60];
let dates=0;
class MeasuredDate extends Date { toISOString(){dates++;return super.toISOString()} }
const realm={Date:MeasuredDate};
const {alignedWindow}=vm.runInNewContext(slice('function seriesDay(','let US_UNIVERSE')+'\n({alignedWindow})',realm);
const make=(count,start=0,step=1,daily=true)=>{
 const t=Array.from({length:count},(_,i)=>1704067200+(i+start)*86400);
 return {times:t,bars:t.map((_,i)=>100+(i+start)*step),volume:t.map((_,i)=>i+7),
   sessionProof:{status:daily?'ready':'unavailable'},sessionDates:daily?t.map(x=>new Date(x*1000).toISOString().slice(0,10)):null};
};
function omit(value,i){return {...value,...Object.fromEntries(['times','bars','volume','sessionDates'].map(k=>[k,value[k]?.filter((_,j)=>j!==i)]))}}
const json=x=>JSON.parse(JSON.stringify(x));
function old(value,benchmark,n){
 const ret=(bars,n)=>bars.length>n&&bars.at(-1-n)>0?(bars.at(-1)/bars.at(-1-n)-1)*100:null;
 const day=(s,i)=>s.sessionProof?.status==='ready'?s.sessionDates?.[i]||null:Number.isSafeInteger(s.times[i])?new MeasuredDate(s.times[i]*1000).toISOString().slice(0,10):null;
 if(benchmark.times.length<=n)return null;
 const days=benchmark.times.slice(-n-1).map((_,i)=>day(benchmark,benchmark.times.length-n-1+i));
 if(days.some(d=>!d))return null;
 const positions=new Map(value.times.map((_,i)=>[day(value,i),i]));
 const indices=days.map(d=>positions.get(d));if(indices.some(i=>i===undefined))return null;
 const closes=indices.map(i=>value.bars[i]),change=ret(closes,n),base=ret(benchmark.bars,n);
 return change===null||base===null?null:{change,relative:change-base,asof:benchmark.times.at(-1)*1000,close:closes.at(-1),volume:value.volume?.[indices.at(-1)]};
}
test('all four windows exactly preserve established comparison and gap rules',()=>{
 for(const proof of [true,false]){
  const benchmark=make(85,0,1,proof),stock=make(85,0,2,proof);
  const shifted=make(85,1,2,proof),short=make(40,45,2,proof);
  for(const sample of [stock,omit(stock,73),omit(stock,84),shifted,short])
   for(const n of periods)assert.deepEqual(json(alignedWindow(sample,benchmark,n)),old(sample,benchmark,n));
  assert.ok(alignedWindow(omit(stock,73),benchmark,5));
  assert.equal(alignedWindow(omit(stock,73),benchmark,20),null);
 }
});
test('one date alignment per source pair; distinct or corrected benchmark recomputes',()=>{
 const b=make(100,0,1,false),s=make(100,0,2,false);
 dates=0;
 const reference=periods.map(n=>old(s,b,n));const previous=dates;
 dates=0;
 assert.deepEqual(periods.map(n=>json(alignedWindow(s,b,n))),reference);
 const next=dates;
 assert.deepEqual([previous,next],[490,161]);
 for(const n of periods)alignedWindow(s,b,n);
 assert.equal(dates,next);
 const corrected={...b,bars:b.bars.map((x,i)=>i===99?x+5:x)};
 assert.deepEqual(json(alignedWindow(s,corrected,60)),old(s,corrected,60));
 assert.notEqual(alignedWindow(s,corrected,60).relative,alignedWindow(s,b,60).relative);
});

test('published series and nested arrays reject mutation; corrections and late reads replace or cancel',async()=>{
 const suffix=slice('const SERIES_CACHE=', 'let US_UNIVERSE');
 const api=vm.runInNewContext(suffix+'\n({series,clearSeries,alignedWindow})',
   {Date,AbortController,root:{MYInvestDataFreshnessPolicyV1:require('../js/data-freshness-policy-v1.js'),MYInvestExchangeSessionProof:require('../js/exchange-session-proof.js')}});
 const count=62,last=Math.floor((Date.now()-86400000)/1000);
 const timestamps=Array.from({length:count},(_,i)=>last-(count-1-i)*86400);
 function payload(symbol,price,omit=-1){
  const times=timestamps.filter((_,i)=>i!==omit);
  return JSON.stringify({chart:{result:[{timestamp:times,meta:{symbol,currency:'USD',exchangeName:'PCX',
   exchangeTimezoneName:'America/New_York',instrumentType:'ETF'},
   indicators:{quote:[{close:timestamps.map((_,i)=>i===count-1?price:100+i).filter((_,i)=>i!==omit),
     volume:times.map(()=>35)}]}}]}});
 }
 let value=164,baseValue=200,missing=12;
 const ctx={data:{publicRead:async url=>url.includes('/SPY?')?payload('SPY',baseValue):payload('XLK',value,missing)}};
 const [stock,base]=await Promise.all([api.series(ctx,'XLK'),api.series(ctx,'SPY')]);
 for(const x of [stock,stock.bars,stock.times,stock.volume,stock.sessionDates,stock.sessionProof,stock.sessionProof.closedDates])
  assert.ok(Object.isFrozen(x));
 assert.equal(Reflect.set(stock.bars,0,555),false);
 assert.throws(()=>stock.times.push(last+1),{name:'TypeError'});
 assert.equal(api.alignedWindow(stock,base,60),null);
 const earlier=api.alignedWindow(stock,base,5).relative;
 api.clearSeries();value=174;baseValue=204;missing=-1;
 const [stock2,base2]=await Promise.all([api.series(ctx,'XLK'),api.series(ctx,'SPY')]);
 assert.notEqual(stock,stock2);assert.notEqual(base,base2);
 assert.notEqual(api.alignedWindow(stock2,base,5).relative,earlier);
 assert.notEqual(api.alignedWindow(stock2,base2,5).relative,api.alignedWindow(stock2,base,5).relative);
 assert.ok(api.alignedWindow(stock2,base2,60));

 api.clearSeries();
 let staleReleases;let old=true;
 const race={data:{publicRead:()=>old?new Promise(r=>{staleReleases=r}):Promise.resolve(payload('SPY',277))}};
 const stale=api.series(race,'SPY');
 const rejected=assert.rejects(stale,{message:'READ_CANCELLED'});
 api.clearSeries();old=false;
 const latest=await api.series(race,'SPY');
 staleReleases(payload('SPY',150));
 await rejected;
 assert.equal(latest.bars.at(-1),277);
 assert.equal(await api.series(race,'SPY'),latest);
});
