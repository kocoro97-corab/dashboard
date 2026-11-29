const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('js/page-sectors.js','utf8');
const start=src.indexOf('const SERIES_CACHE='),end=src.indexOf('function seriesDay(');
const create=()=>vm.runInNewContext(src.slice(start,end)+'\n({series,clearSeries})',
 {AbortController,Date,root:{MYInvestDataFreshnessPolicyV1:require('../js/data-freshness-policy-v1.js')}});
const endTime=1707000000;
function payload(symbol,price,{last=endTime,quote=last,skip=-1,quotedPrice=price}={}){
 const domestic=symbol==='^KS11'||symbol.endsWith('.KS');
 const times=Array.from({length:80},(_,i)=>last-(79-i)*86400);
 const closes=times.map((_,i)=>i===79?price:100+i);
 return JSON.stringify({chart:{result:[{timestamp:times.filter((_,i)=>i!==skip),
  meta:{symbol,currency:domestic?'KRW':'USD',exchangeName:domestic?'KSC':'PCX',
   instrumentType:symbol.startsWith('^')?'INDEX':'ETF',regularMarketTime:quote,regularMarketPrice:quotedPrice},
  indicators:{quote:[{close:closes.filter((_,i)=>i!==skip)}]}}]}});
}
const deferred=()=>{
 let resolve,reject,reads=0,physicalSignal;
 const ctx={data:{publicRead:(_url,{signal})=>{
  reads++;physicalSignal=signal;
  return new Promise((y,n)=>{resolve=y;reject=n}); // Simulate an upstream ignoring cancellation.
 }}};
 return {ctx,resolve:value=>resolve(value),reject:error=>reject(error),
  signal:()=>physicalSignal,count:()=>reads};
};
const cancel={message:'READ_CANCELLED'};

test('same and different contexts share one public read of the same instrument',async()=>{
 const a=deferred(), b=deferred(),{series}=create();
 const one=series(a.ctx,'XLK'),two=series(a.ctx,'XLK'),three=series(b.ctx,'XLK');
 assert.deepEqual([a.count(),b.count()],[1,0]);
 a.resolve(payload('XLK',200));
 const r=await Promise.all([one,two,three]);
 assert.equal(r[0],r[1]);assert.equal(r[0],r[2]);
});
for(const symbol of ['SPY','005930.KS'])test(symbol+' cannot roll back when the superseded response completes last',async()=>{
 const {series}=create(),a=deferred(),b=deferred();
 const old=assert.rejects(series(a.ctx,symbol),cancel);
 const latest=series(b.ctx,symbol,{refresh:true});
 assert.equal(a.signal().aborted,true);
 b.resolve(payload(symbol,300));
 const expected=await latest;
 a.resolve(payload(symbol,200));
 await old;
 assert.equal(expected.bars.at(-1),300);
 assert.equal(await series(a.ctx,symbol),expected);
});
test('newest failure preserves the pre-existing verified snapshot; late old input cannot enter cache',async()=>{
 const {series}=create(),seed=deferred(),a=deferred(),b=deferred();
 const first=series(seed.ctx,'SPY');seed.resolve(payload('SPY',250));const valid=await first;
 // A background refresh can start from an expired cache in the real page.
 // Test that route with a clock-controlled fresh realm in the following test.
 const failed=assert.rejects(series(b.ctx,'SPY',{refresh:true}),/network/);
 b.reject(Error('network'));await failed;
 assert.equal(await series(a.ctx,'SPY'),valid);
 const blank=create(),old=assert.rejects(blank.series(a.ctx,'SPY'),cancel);
 const newer=assert.rejects(blank.series(b.ctx,'SPY',{refresh:true}),/network/);
 b.reject(Error('network'));await newer;
 a.resolve(payload('SPY',200));await old;
 const recovered=deferred(),fresh=blank.series(recovered.ctx,'SPY');
 recovered.resolve(payload('SPY',350));assert.equal((await fresh).bars.at(-1),350);
});
test('background cancellation detaches only that subscriber; foreground still completes',async()=>{
 const {series}=create(),a=deferred(),b=deferred(),bg=new AbortController(),ui=new AbortController();
 const old=assert.rejects(series({...a.ctx,signal:bg.signal},'^KS11'),cancel);
 const view=series({...b.ctx,signal:ui.signal},'^KS11');
 bg.abort();
 assert.equal(a.signal().aborted,false);assert.equal(b.count(),0);
 a.resolve(payload('^KS11',300));await old;
 assert.equal((await view).bars.at(-1),300);
});
test('screen switch with no subscribers and logout retire the physical read and reject late commits',async()=>{
 const {series,clearSeries}=create(),a=deferred(),b=deferred(),c=deferred(),ui=new AbortController();
 const detached=assert.rejects(series({...a.ctx,signal:ui.signal},'SPY'),cancel);
 ui.abort();assert.equal(a.signal().aborted,true);
 const fresh=assert.rejects(series(b.ctx,'SPY'),cancel);
 clearSeries();assert.equal(b.signal().aborted,true);
 const next=series(c.ctx,'SPY');c.resolve(payload('SPY',300));const good=await next;
 a.resolve(payload('SPY',200));b.resolve(payload('SPY',215));
 await Promise.all([detached,fresh]);assert.equal(await series(a.ctx,'SPY'),good);
});
test('source-day regression and gap removal fail closed; same-day correction and gap refill are accepted',async()=>{
 const {series}=create();
 const read=(price,options,refresh=true)=>series({data:{publicRead:async()=>payload('XLK',price,options)}},'XLK',{refresh});
 const first=await read(200,{skip:50});
 await assert.rejects(read(300,{last:endTime-86400}),/REGRESSION/);
 assert.equal(await read(300,{},false),first);
 const corrected=await read(195,{});
 assert.notEqual(corrected,first);assert.equal(corrected.bars.length,80);
 assert.equal(corrected.bars.at(-1),195);assert.ok(Object.isFrozen(corrected.bars));
 await assert.rejects(read(300,{skip:60}),/REGRESSION/);
 await assert.rejects(read(194,{quote:endTime-5,quotedPrice:140}),/REGRESSION/);
 const staleQuote=await read(195,{quote:endTime-5,quotedPrice:140});
 assert.equal(staleQuote.bars.at(-1),195);
 assert.deepEqual([staleQuote.currentPrice,staleQuote.currentObservedAt],[195,endTime*1000]);
});

test('plain chart with an older quote cannot rewrite prior close or volume when new day is also present',async()=>{
 const {series}=create();
 const first=JSON.parse(payload('SPY',200));
 const r=first.chart.result[0],q=r.indicators.quote[0];
 q.volume=r.timestamp.map(()=>20);
 const ctx={data:{publicRead:async()=>JSON.stringify(first)}};
 const old=await series(ctx,'SPY');
 const read=async mutate=>{
  const original=structuredClone(first),next=original.chart.result[0];
  next.timestamp.push(next.timestamp.at(-1)+86400);
  next.indicators.quote[0].close.push(300);next.indicators.quote[0].volume.push(25);
  next.meta.regularMarketTime--;
  mutate(next.indicators.quote[0]);
  return series({data:{publicRead:async()=>JSON.stringify(original)}},'SPY',{refresh:true});
 };
 await assert.rejects(read(row=>{row.close[0]=50;row.close[1]=60}),/REGRESSION/);
 await assert.rejects(read(row=>{row.volume[0]=0}),/REGRESSION/);
 assert.equal(await series(ctx,'SPY'),old);
 const clean=await read(()=>{});
 assert.equal(clean.bars.at(-1),300);
 assert.equal(clean.volume.at(-1),25);
 assert.equal(clean.currentObservedAt,old.currentObservedAt);
});
