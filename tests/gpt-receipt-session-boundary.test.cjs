const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../js/public-ohlcv-receipts-v1.js'),'utf8');
function fixture(){
 let now=Date.now(),kr=1,us=1;
 const ctx={Date:{now:()=>now},location:{hash:'#/market'},MYINVEST_TRANSPORT_CONFIG:{devSession:true,endpoint:'mock'},DashboardShell:{getStatus:()=>({authenticated:true,publicConnected:true})},DashboardTransport:{readState:()=>({generation:0})},MYInvestDataFreshnessPolicyV1:{ageExpired:(a,t,n)=>n<a||n-a>=t,observationScope:m=>m==='KR'?kr:us}};
 vm.runInNewContext(source,ctx);
 const url=s=>'https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(s)+'?interval=1d&range=1y';
 const raw=s=>{const ts=Array.from({length:21},(_,i)=>Math.floor(now/1000)-(21-i)*86400);return JSON.stringify({chart:{result:[{meta:{symbol:s,currency:s==='^KS11'?'KRW':'USD'},timestamp:ts,indicators:{quote:[{open:ts.map(()=>10),high:ts.map(()=>13),low:ts.map(()=>9),close:ts.map(()=>11)}]}}]}})};
 return {api:ctx.MYInvestPublicOhlcvReceiptsV1,url,raw,now:()=>now,edge:m=>{now+=1000;if(m==='KR')kr++;else us++}};
}
test('in-flight US daily response crossing US session is not published',()=>{const f=fixture(),b=f.api.begin();f.edge('US');assert.equal(f.api.rememberCompleteDaily(f.url('XLK'),f.raw('XLK'),b,f.now()),false);assert.equal(f.api.read(f.url('XLK')),null);});
test('KR boundary does not reject unchanged US session',()=>{const f=fixture(),b=f.api.begin();f.edge('KR');assert.equal(f.api.rememberCompleteDaily(f.url('XLK'),f.raw('XLK'),b,f.now()),true);});
test('US boundary does not reject unchanged KR session',()=>{const f=fixture(),b=f.api.begin();f.edge('US');assert.equal(f.api.rememberCompleteDaily(f.url('^KS11'),f.raw('^KS11'),b,f.now()),true);});
test('macro response crossing its own boundary passes through without publishing',async()=>{const f=fixture();let finish;const p=f.api.readMacroDailyThrough(f.url('XLK'),()=>new Promise(r=>finish=r),()=>true);f.edge('US');const raw=f.raw('XLK');finish(raw);assert.equal(await p,raw);assert.equal(f.api.read(f.url('XLK')),null);});
test('fresh post-boundary receipt survives stale pending response',()=>{const f=fixture(),b=f.api.begin();f.edge('US');const u=f.url('XLK'),r=f.raw('XLK');assert.equal(f.api.rememberCompleteDaily(u,r,f.api.begin(),f.now()),true);assert.equal(f.api.rememberCompleteDaily(u,r,b,f.now()),false);assert.equal(f.api.read(u).raw,r);});
