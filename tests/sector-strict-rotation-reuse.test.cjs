'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const paths=['sector-rotation-adapter','sector-rotation-engine','sector-cache-rotation-bridge'];
const scripts=(base=path.resolve(__dirname,'..'))=>paths.map(n=>fs.readFileSync(path.join(base,'js',n+'.js'),'utf8'));
const ts=s=>Date.parse(s+'T14:30:00Z')/1000;
const fixed=Date.parse('2026-12-10T19:00:00Z');
const days=Array.from({length:252},(_,i)=>new Date(Date.parse('2026-11-30T00:00:00Z')-(251-i)*86400000).toISOString().slice(0,10));
const factory=(symbol,step=1,d=days,proof={},mutate=false)=>{
 const freeze=mutate?x=>x:Object.freeze;
 return freeze({symbol,currency:'USD',exchange:'PCX',instrumentType:'ETF',times:freeze(d.map(ts)),bars:freeze(d.map((_,i)=>100+step*i)),volume:freeze(d.map(()=>123)),sessionDates:freeze([...d]),
 sessionProof:freeze({status:'ready',zone:'America/New_York',closedDates:freeze([...d]),...proof})});
};
const codes=['XLB','XLC','XLE','XLF','XLI','XLK','XLP','XLRE','XLU','XLV','XLY'];
const makeRows=()=>codes.map((symbol,i)=>({symbol,name:symbol,v:factory(symbol,i+1)}));
const load=(sources=scripts())=>{
 const c=vm.createContext({fixed,counter:0});
 vm.runInContext("Date.now=()=>fixed; const parse=Date.parse; Date.parse=(...args)=>{counter++;return parse(...args)};",c);
 sources.forEach(s=>vm.runInContext(s,c));
 const calc=(market)=>{c.counter=0; return {value:JSON.parse(JSON.stringify(c.MYInvestSectorCacheRotationBridge.evaluate(market))),parses:c.counter}};
 return {calc,c};
};
test('fixed suffix exactly matches the original comparison for all 3740 cases',()=>{
 const engine=require('../js/sector-rotation-engine.js');
 const legacy=(bars,ref)=>{const index=new Map(bars.map(e=>[e.date,e]));return Object.fromEntries(engine.PERIODS.map(n=>{
  if(ref.length<n+1)return [n,{status:'insufficient',reason:'기준지수 거래일 부족'}];
  const aligned=ref.slice(-(n+1)).map(x=>index.get(x.date));
  if(aligned.some(x=>!x))return [n,{status:'insufficient',reason:'구성자산 거래일 누락'}];
  const [a,b]=[aligned[0],aligned.at(-1)];
  return [n,{status:'ready',returnPct:(b.close/a.close-1)*100,asOf:b.date,startDate:a.date,observations:n+1,turnover:b.turnover??null,turnoverUnit:null}];
 }))};
 let count=0;
 for(let len=1;len<=85;len++){
  const ref=days.slice(-len).map((date,i)=>({date,close:10+i,turnover:800+i}));
  for(let miss=-1;miss<len;miss++){
   const bars=ref.filter((_,i)=>i!==miss);
   assert.deepEqual(engine.compareAtDays(bars,ref),legacy(bars,ref));count++;
  }
 }
 assert.equal(count,3740);
});
test('immutable warm proof only reparses the day gate; correction/benchmark/proof and clock matches full recomputation',()=>{
 const rows=makeRows(),benchmark=factory('SPY'),nowDay='2026-12-10';
 const args={rows,benchmark,nowDay};
 const {calc,c}=load();
 const cold=calc(args),warm=calc({...args,rows:[...rows]});
 assert.equal(cold.value.status,'descriptive');
 assert.deepEqual(warm.value,cold.value);
 assert.ok(warm.parses<=3);assert.ok(cold.parses>warm.parses);
 const correct={...rows[0].v,bars:Object.freeze(rows[0].v.bars.map((v,i)=>i===251?v+4:v))};
 const corrected={...args,rows:[{...rows[0],v:Object.freeze(correct)},...rows.slice(1)]};
 const revised=calc(corrected);
 assert.deepEqual(revised.value,load().calc(corrected).value);
 assert.ok(revised.parses>=504&&revised.parses<650);
 assert.notDeepEqual(revised.value.candidates[0],cold.value.candidates[0]);
 assert.deepEqual(revised.value.candidates.slice(1),cold.value.candidates.slice(1));
 const spy={...args,benchmark:factory('SPY',2,days.filter((_,i)=>i!==240))};
 assert.deepEqual(calc(spy).value,load().calc(spy).value);
 const proofOnly={...args,rows:[{...rows[0],v:Object.freeze({...rows[0].v,sessionProof:Object.freeze({...rows[0].v.sessionProof,status:'unavailable'})})},...rows.slice(1)]};
 assert.deepEqual(calc(proofOnly).value,load().calc(proofOnly).value);
 assert.equal(calc(proofOnly).value.candidates.length,10);
 assert.equal(calc({...args,nowDay:'2026-12-11'}).value.status,'insufficient');
 const clockInput={rows:[{...rows[0],v:factory('XLB')}],benchmark:factory('SPY'),nowDay};
 assert.equal(calc(clockInput).value.status,'descriptive');
 c.fixed=Date.parse('2026-11-29T12:00:00Z');
 assert.equal(calc(clockInput).value.status,'unavailable');
 const mutable=makeRows();mutable[0].v=factory('XLB',1,days,{},true);
 const changing={...args,rows:mutable};c.fixed=fixed;
 const old=calc(changing);mutable[0].v.bars[251]+=7;
 assert.notDeepEqual(calc(changing).value.candidates[0],old.value.candidates[0]);
 console.log(JSON.stringify({coldDateParses:cold.parses,warmDateParses:warm.parses,correctedDateParses:revised.parses}));
});
if(process.env.STRICT_ROTATION_BASELINE)test('exact baseline result and recomputation counts',()=>{
 const current=load(), old=load(scripts(process.env.STRICT_ROTATION_BASELINE)),args={rows:makeRows(),benchmark:factory('SPY'),nowDay:'2026-12-10'};
 const a=old.calc(args),b=old.calc({...args,rows:[...args.rows]}),v=current.calc(args),w=current.calc({...args,rows:[...args.rows]});
 for(const r of [b,v,w])assert.deepEqual(r.value,a.value);
 console.log(JSON.stringify({baselineCold:a.parses,baselineWarm:b.parses,candidateCold:v.parses,candidateWarm:w.parses}));
});
test('same market history changes only when early close provenance or the calendar changes',()=>{
 const extra=['2026-11-26','2026-11-27','2026-11-28'];
 const spy=factory('SPY',1,extra,{sourceCloseDay:'2026-11-27',sourceCloseClock:'13:00'});
 const before=factory('XLB',1,extra,{sourceCloseDay:'2026-11-27',sourceCloseClock:'16:00'});
 const after=Object.freeze({...before,sessionProof:Object.freeze({...before.sessionProof,sourceCloseClock:'13:00'})});
 const {calc,c}=load();
 c.holiday='earlyUS';
 vm.runInContext("MYInvestMarketHolidays={coverage:[2026],list:()=>[{date:'2026-11-27',category:holiday,verified:true}]}",c);
 const bridge=v=>calc({benchmark:spy,nowDay:'2026-11-28',rows:[{symbol:'XLB',name:'XLB',v}]});
 assert.equal(bridge(before).value.status,'unavailable');
 assert.equal(bridge(after).value.candidates[0].periods['1d'].status,'ready');
 c.holiday='holidayUS';
 assert.equal(bridge(after).value.candidates[0].periods['1d'].startDate,'2026-11-26');
});
