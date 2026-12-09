'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const NOW=Date.UTC(2026,10,27,4),DAY=86400000;
const source=fs.readFileSync('js/invest-workflow.js','utf8');
function setup(){
 const cfg={window:null,Date:class extends Date{static now(){return NOW}},Q:{}};
 cfg.window=cfg;vm.runInNewContext(source,cfg);
 return {api:cfg.InvestWorkflow,quotes:cfg.Q};
}
const stock={symbol:'AAPL',mode:'swing',market:'US',theme:'SYNTHETIC',benchmark:'SPY',dataScope:'us_theme_sample',
 themeReturn:2,relativeStrength:1,stockRelativeStrength:2,coveragePct:60,observedAt:NOW-DAY};
const data={symbol:'AAPL',currency:'USD',exchange:'NMS',receivedAt:NOW,observedAt:NOW-DAY,bars:Array(60).fill({c:100}),
 metrics:{last:100,ma5:99,ma20:95,ma60:90,rsi:65,volumeRatio:1.2,high20:110,low20:80}};
const benchmark={p:101,prev:100,observedAt:NOW-1000};
const owned={snapshot:()=>({details:[{code:'AAPL',market:'overseas',currency:'USD',instrumentId:'US:XNAS:AAPL',quantity:1,avgPrice:80}],result:{rows:[{identity:true}]}})};

test('independent outcome grid keeps eligible results and documented thresholds',()=>{
 const {api,quotes}=setup();let expected=0;
 // Enumerated conditions label trend alignment independently from implementation.
 const trend=[
  {values:{last:100,ma5:105,ma20:95,ma60:90},eligible:true,risk:false},
  {values:{last:80,ma5:85,ma20:95,ma60:100},eligible:false,risk:true},
  {values:{last:100,ma5:100,ma20:100,ma60:100},eligible:false,risk:false}
 ];
 const market=[{value:benchmark,up:true},{value:{...benchmark,p:99},up:false},{value:null,up:false}];
 for(const isDay of [true,false])for(const held of [true,false])
 for(const t of trend)for(const quoteCase of market)for(const rsi of [65,69.99,70,74.99,75])
 for(const ratio of [1.19,1.2])for(const themeReturn of [-1,1]){
  quotes['^GSPC']=quoteCase.value;
  const r=api.judge({...data,metrics:{...data.metrics,...t.values,rsi,volumeRatio:ratio}},
   {...stock,mode:isDay?'day':'swing',themeReturn},held?owned:null);
  const favorable=[t.eligible,quoteCase.up,rsi<70,ratio===1.2,themeReturn===1].every(Boolean);
  const board=[['판단 불가',isDay],['보유 관리',held],['위험 회피',t.risk||rsi===75],['스윙 기술적 관찰후보',favorable],['관찰',true]];
  assert.equal(r.label,board.find(x=>x[1])[0]);
  expected++;
 }
 assert.equal(expected,720);
});

test('invalid evidence is withheld instead of becoming a positive observation or target',()=>{
 const {api,quotes}=setup();quotes['^GSPC']=benchmark;
 for(const input of [{symbol:'MSFT'},{observedAt:0},{observedAt:NOW+300001},
                     {observedAt:NOW-4*DAY-1},{exchange:null},{bars:null},{bars:data.bars.slice(1)},{metrics:null}]){
  const invalid={...data,...input};
  assert.equal(api.judge(invalid,stock).label,'판단 불가');
  assert.equal(api.scenarios(invalid,stock).length,0);
 }
 for(const field of ['last','ma5','ma20','ma60','rsi']){
  const m=api.judge({...data,metrics:{...data.metrics,[field]:null}},stock);
  assert.equal(m.label,'판단 불가',field);
 }
 for(const quote of [{...benchmark,refreshFailed:true},{...benchmark,observedAt:NOW-DAY},
                     {...benchmark,p:0},{...benchmark,observedAt:NOW+300001}]){
  quotes['^GSPC']=quote;
  const r=api.judge(data,stock);assert.equal(r.label,'관찰');assert.equal(r.marketRate,null);
 }
 quotes['^GSPC']=benchmark;
 const optional=api.judge({...data,metrics:{...data.metrics,volumeRatio:null}},stock);
 assert.equal(optional.label,'관찰');
 for(const patch of [{themeReturn:undefined},{observedAt:null},{observedAt:NOW-4*DAY-1},{observedAt:NOW+300001}]){
  const output=api.judge(data,{...stock,...patch,themeReceivedAt:NOW});
  assert.equal(output.label,'관찰');
  assert.match(output.unfavorable.join(' '),/테마 적합성 미확인/);
 }
});

test('group evidence limits qualification to the documented markets, fields and times',()=>{
 const {api}=setup();
 for(const [market,symbol,scope,benchmark] of [['US','AAPL','us_theme_sample','SPY'],['KR','005930','kr_industry_sample','^KS11']]){
  const row={...stock,market,symbol,dataScope:scope,benchmark},chart={...data,symbol};
  assert.equal(api.opportunity(row,chart,null,NOW).status,'qualified_watch');
  for(const opt of [{coveragePct:59.99},{benchmark:'INVALID'},{relativeStrength:0},
                    {stockRelativeStrength:null},{observedAt:NOW-4*DAY-1},{observedAt:NOW+300001}]){
   assert.equal(api.opportunity({...row,...opt},chart,null,NOW).status,'insufficient');
  }
  assert.equal(api.opportunity({...row,mode:'day'},chart,null,NOW).status,'intraday_unverified');
  assert.equal(api.opportunity(row,{...chart,symbol:'WRONG'},null,NOW).status,'insufficient');
 }
});

test('price levels retain 1R and 2R relationships and suppress non-finite outputs',()=>{
 const {api}=setup();let count=0;
 for(const high of [100,140,180])for(const mean of [95,105,120])for(const low of [80,90,100]){
  const rs=api.scenarios({...data,metrics:{...data.metrics,high20:high,ma20:mean,low20:low}},stock);
  const expected=[high,mean].filter(entry=>entry>low);
  assert.deepEqual(Array.from(rs,r=>r.entry),expected);
  for(const r of rs){assert.equal(r.stop,low);assert.equal(r.target1-r.entry,r.entry-low);assert.equal(r.target2-r.target1,r.entry-low)}
  count++;
 }
 assert.equal(count,27);
 assert.equal(api.scenarios({...data,metrics:{...data.metrics,high20:1e308,low20:120}},stock).length,0);
});

test('an analyzer result for a different symbol cannot populate the requested view or cache',async()=>{
 const {api}=setup();
 api.registerAnalyzer(async()=>({...data,symbol:'MSFT'}));
 await assert.rejects(api.ensure(stock),/ANALYSIS_IDENTITY_MISMATCH/);
 api.registerAnalyzer(async()=>data);
 assert.equal((await api.ensure(stock)).symbol,stock.symbol);
});
