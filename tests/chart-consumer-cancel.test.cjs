const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const chart=fs.readFileSync('js/chart.js','utf8');
test('legacy chart aborts its consumer on symbol and period changes and page leave',async()=>{
 const handlers={},calls=[],elem={classList:{toggle(){}},addEventListener(k,fn){handlers[k]=fn;},scrollIntoView(){},clientWidth:0};
 const ctx=vm.createContext({AbortController,encodeURIComponent,Date,MYINVEST_TRANSPORT_CONFIG:{devSession:true,publicMarket:true},LS:()=> 'mock',sessionLeftMs:()=>10000,$:()=>elem,document:{querySelectorAll:()=>[]},addEventListener(){},DashboardTransport:{isRelay:()=>true},isKR:()=>false,getTxt(){},getJSON:(_,{signal})=>read(signal)});
 ctx.window=ctx;
 function read(signal){calls.push(signal);return new Promise(r=>signal.addEventListener('abort',()=>r(null),{once:true}));}
 ctx.MYInvestPublicOhlcvReceiptsV1={supportsIndexChart:()=>false,completeDailyUrl:()=>true,begin:()=>({}),readDailyCoalesced:(_,_scope,{signal})=>read(signal)};
 vm.runInContext(chart,ctx);
 ctx.showQ('AAPL','Apple','',1);await new Promise(r=>setImmediate(r));
 assert.equal(calls.length,1);ctx.showQ('MSFT','Microsoft','',1);await new Promise(r=>setImmediate(r));
 assert.equal(calls.length,2);assert.equal(calls[0].aborted,true);
 const last=ctx.loadQ(1);await new Promise(r=>setImmediate(r));assert.equal(calls[1].aborted,true);assert.equal(calls.length,3);
 handlers['dashboard:pageleave']();await last;assert.equal(calls[2].aborted,true);
});
