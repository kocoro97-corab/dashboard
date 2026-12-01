const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {test}=require('node:test');
const read=file=>fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
const c=vm.createContext({AbortController});
c.window=c; c.root=c;
for(const f of ['calendar-market-holidays','exchange-session-proof','sector-rotation-adapter','sector-rotation-engine','sector-cache-rotation-bridge'])
 vm.runInContext(read('js/'+f+'.js'),c);
const sector=read('js/page-sectors.js');
const method=(start,end)=>sector.slice(sector.indexOf(start),sector.indexOf(end,sector.indexOf(start)));
vm.runInContext("const ordinaryBasis=['raw','split-adjusted','total-return-adjusted'];"+method('function immutableSeries','function reuseOrCorrect')+method('async function readSeries','function seriesDay'),c);
const ts=s=>Date.parse(s)/1000;
const prior=['2026-11-23','2026-11-24','2026-11-25'];
async function inspect(bar,now,evidence=false){
 c.time=Date.parse(now);
 vm.runInContext("Date.now=()=>time",c);
 const days=bar?[...prior,bar]:prior;
 const meta={currency:'USD',exchangeName:'NMS',instrumentType:'ETF',exchangeTimezoneName:'America/New_York'};
 if(evidence){
  const start=ts(bar+'T14:30:00Z'),end=ts(bar+'T18:00:00Z');
  meta.currentTradingPeriod={regular:{start,end}};
  meta.regularMarketTime=end-30;
 }
 async function price(symbol,step){
  const response=JSON.stringify({chart:{result:[{meta:{...meta,symbol},
    timestamp:days.map(d=>ts(d+'T14:30:00Z')),
    indicators:{quote:[{close:days.map((_,i)=>100+i*step),volume:days.map(()=>100)}]}}]}});
  return (await c.readSeries({seriesRead:()=>Promise.resolve(response)},symbol,new AbortController().signal)).value;
 }
 const benchmark=await price('SPY',1),v=await price('XLK',2);
 const nowDay=c.MYInvestExchangeSessionProof.localDay(c.time,'America/New_York');
 const derived=c.MYInvestSectorCacheRotationBridge.evaluate({market:'US',benchmark,
  rows:[{symbol:'XLK',name:'synthetic',v}],nowDay});
 const single=derived.candidates?.[0]?.periods?.['1d'];
 return {fixtureDate:bar,now,evidence,closeDates:benchmark.sessionDates,strictStatus:single?.status,strictDate:single?.asOf};
}
test('strict daily sector output excludes closed dates, needs matching early-close receipt across midnight',async()=>{
 const out=[];
 for(const a of [['2026-11-26','2026-11-26T23:00:00Z'],['2026-11-26','2026-11-27T05:01:00Z'],[null,'2026-11-27T05:01:00Z'],['2026-11-27','2026-11-27T18:06:00Z'],['2026-11-27','2026-11-28T05:01:00Z'],['2026-11-27','2026-11-27T18:04:59Z',true],['2026-11-27','2026-11-27T18:05:00Z',true]])out.push(await inspect(...a));
 assert.deepEqual(out.map(r=>r.strictDate),['2026-11-25','2026-11-25','2026-11-25','2026-11-25','2026-11-25','2026-11-25','2026-11-27']);
 assert.ok(out.every(r=>r.strictStatus==='ready'));
 assert.equal(out[1].closeDates.at(-1),'2026-11-26','ordinary raw path is unaffected');
 console.log(JSON.stringify({synthetic:true,records:out},null,2));
});
