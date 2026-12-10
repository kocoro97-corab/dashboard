const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
function setup(enabled=true){
  const state={token:'a'.repeat(64),remaining:300000,now:1000,calls:[],fail:false},nodes={};
  const config={devSession:enabled,publicMarket:enabled,endpoint:'https://synthetic-chart.trycloudflare.com/api'};
  class Clock extends Date{static now(){return state.now}}
  const node=id=>nodes[id]??={textContent:'',innerHTML:'',style:{},classList:{toggle(){}},addEventListener(type,fn){this[type]=fn},clientWidth:0};
  const ctx=vm.createContext({AbortController,Date:Clock,window:{MYINVEST_TRANSPORT_CONFIG:config,addEventListener(){}},document:{querySelectorAll:()=>[]},
    $:node,LS:()=>state.token,sessionLeftMs:()=>state.remaining,isKR:x=>/^\d{6}$/.test(x),KY:{},CFG:{KR:[],US:[]},nf:x=>String(x),
    nnum:x=>x==null?null:Number(String(x).replace(/,/g,'')),getJSON:async url=>{
      state.calls.push(url);if(state.fail)return null;
      if(url.includes('/price?'))return [{localTradedAt:'2026-11-12',closePrice:'100'},{localTradedAt:'2026-11-13',closePrice:'102'}];
      return {chart:{result:[{timestamp:[1794441600,1794528000],indicators:{quote:[{open:[99,100],high:[101,103],low:[98,99],close:[100,102]}]}}]}};
    }});
  vm.runInContext(fs.readFileSync('js/chart.js','utf8'),ctx,{filename:'chart.js'});
  const load=(symbol='^KS11',i=0)=>{ctx.symbol=symbol;ctx.period=i;return vm.runInContext('QX={y:symbol,name:"Synthetic chart",t:""};loadQ(period)',ctx)};
  return {ctx,state,config,nodes,load};
}
test('revisiting the same public daily chart avoids both network reads and labels its age',async()=>{
  const f=setup();await f.load();assert.equal(f.state.calls.length,2);
  f.state.now+=15000;await f.load();assert.equal(f.state.calls.length,2);assert.ok(f.nodes.qi.textContent.includes('캐시 · 15초 전 수신'));
});
test('cache expires from the original receipt, not from the last selection',async()=>{
  const f=setup();await f.load();f.state.now+=15000;await f.load();f.state.now+=16000;await f.load();assert.equal(f.state.calls.length,4);
});
test('US chart cache is separated by symbol and chart period',async()=>{
  const f=setup();await f.load('SYNTHA',1);await f.load('SYNTHB',1);await f.load('SYNTHA',2);assert.equal(f.state.calls.length,3);
  await f.load('SYNTHA',1);assert.equal(f.state.calls.length,3);
});
test('a changed login session or relay cannot reuse the previous cache',async()=>{
  for(const change of [f=>{f.state.token='b'.repeat(64)},f=>{f.config.endpoint='https://different-chart.trycloudflare.com/api'}]){
    const f=setup();await f.load();change(f);await f.load();assert.equal(f.state.calls.length,4);
  }
});
test('logout and local session expiry remove cached results from eligibility',async()=>{
  for(const change of [f=>{f.state.token=null},f=>{f.state.remaining=0}]){
    const f=setup();await f.load();change(f);assert.equal(vm.runInContext('chartCacheScope()',f.ctx),null);
    assert.equal(vm.runInContext('Q_CACHE.size',f.ctx),0);
  }
});
test('explicit full refresh invalidates cached chart data',async()=>{
  const f=setup();await f.load();f.ctx.clearChartCache();await f.load();assert.equal(f.state.calls.length,4);
});
test('the normal nondevelopment path keeps its existing network behavior',async()=>{
  const f=setup(false);await f.load();await f.load();assert.equal(f.state.calls.length,4);
});
test('failed responses are not cached as successful chart data',async()=>{
  const f=setup();f.state.fail=true;await f.load();const n=f.state.calls.length;await f.load();assert.equal(f.state.calls.length,2*n);assert.equal(vm.runInContext('Q_CACHE.size',f.ctx),0);
});
test('public chart cache stays bounded',async()=>{
  const f=setup();for(let i=0;i<15;i++)await f.load('SYNTH'+i,1);assert.equal(vm.runInContext('Q_CACHE.size',f.ctx),12);
});
test('a response started under an old session is not cached for the next login',async()=>{
  const f=setup(),release=[];f.ctx.getJSON=()=>new Promise(resolve=>release.push(resolve));
  const loading=f.load();f.state.token='b'.repeat(64);
  for(const resolve of release)resolve([{localTradedAt:'2026-11-12',closePrice:'100'},{localTradedAt:'2026-11-13',closePrice:'102'}]);
  await loading;assert.equal(vm.runInContext('Q_CACHE.size',f.ctx),0);
});
test('legacy Yahoo daily fallback publishes complete receipt without changing chart rows',async()=>{
 const f=setup(),published=[];const scope={};
 f.ctx.window.MYInvestPublicOhlcvReceiptsV1={supportsIndexChart:()=>false,completeDailyUrl:u=>u.endsWith('interval=1d&range=1y'),begin:()=>scope,read:()=>null,rememberCompleteDaily:(...args)=>published.push(args)};
 f.ctx.getTxt=async u=>{f.state.calls.push(u);return JSON.stringify({chart:{result:[{timestamp:[1794441600,1794528000],indicators:{quote:[{open:[99,100],high:[101,103],low:[98,99],close:[100,102]}]}}]}})};
 await f.load('AAPL');assert.equal(published.length,1);assert.strictEqual(published[0][2],scope);assert.equal(published[0][3],f.state.now);
 assert.equal(vm.runInContext('QD.length',f.ctx),2);assert.equal(vm.runInContext('QD[1].c',f.ctx),102);
});
test('only the latest selected period starts after receipt hydration',async()=>{
  const f=setup(),ready=[];
  f.ctx.window.MYInvestPublicOhlcvReceiptsV1={supportsIndexChart:()=>false,waitUntilReady:()=>new Promise(resolve=>ready.push(resolve))};
  const first=f.load('SYNTH',1);
  const latest=vm.runInContext('loadQ(2)',f.ctx);
  assert.equal(f.state.calls.length,0);
  ready.forEach(resolve=>resolve());
  await Promise.all([first,latest]);
  assert.equal(f.state.calls.length,1);
  assert.match(f.state.calls[0],/interval=1mo&range=10y$/);
  assert.equal(vm.runInContext('qrg',f.ctx),2);
});
test('an old chart response cannot overwrite a new period after leaving the screen',async()=>{
  const f=setup(),base=f.ctx.getJSON;let finish;
  f.ctx.getJSON=url=>url.includes('interval=1wk')?new Promise(resolve=>{finish=resolve}):base(url);
  const old=f.load('SYNTH',1);
  f.nodes.chartsec['dashboard:pageleave']();
  assert.equal(vm.runInContext('qInterrupted',f.ctx),true);
  await vm.runInContext('loadQ(2)',f.ctx);
  finish({chart:{result:[{timestamp:[1794441600],indicators:{quote:[{open:[9],high:[11],low:[8],close:[10]}]}}]}});
  await old;
  assert.equal(f.nodes.qp.textContent,'102');
  assert.equal(vm.runInContext('qrg',f.ctx),2);
  assert.equal(vm.runInContext('qPending || qInterrupted',f.ctx),false);
});
test('leaving before receipt hydration starts no chart read and retains the requested period',async()=>{
  const f=setup();let ready;
  f.ctx.window.MYInvestPublicOhlcvReceiptsV1={waitUntilReady:()=>new Promise(resolve=>{ready=resolve})};
  const abandoned=f.load('SYNTH',2);
  f.nodes.chartsec['dashboard:pageleave']();
  ready();await abandoned;
  assert.equal(f.state.calls.length,0);
  assert.equal(vm.runInContext('qInterrupted && qRequested===2 && qrg===0',f.ctx),true);
});

test('reload chart reuses verified compatible raw bars despite a changed analysis method',async()=>{
 const f=setup();f.ctx.window.MYInvestFinalPublicSeriesIdbV1={readStockTechnical:async()=>({
  fresh:false,rawFresh:true,currentMethod:false,data:{legacyCompatible:true,receivedAt:f.state.now-100,
   bars:[{t:900,o:99,h:101,l:98,c:100},{t:950,o:100,h:103,l:99,c:102}]}
 })};
 await f.load('AAPL');assert.equal(f.state.calls.length,0);assert.equal(f.nodes.qp.textContent,'102');
 assert.match(f.nodes.qi.textContent,/같은 원천 수신 자료/);
});
test('old, out-of-scope, incompatible and future-dated stored bars never bypass a chart request',async()=>{
 for(const [rawFresh,compatible,age] of [[false,true,100],[true,false,100],[true,true,30000],[true,true,-1]]){
  const f=setup();f.state.now=50000;f.ctx.window.MYInvestFinalPublicSeriesIdbV1={readStockTechnical:async()=>({
   rawFresh,data:{legacyCompatible:compatible,receivedAt:f.state.now-age,bars:[{t:900,o:7,h:7,l:7,c:7}]}
  })};await f.load('AAPL');assert.equal(f.state.calls.length,1);assert.equal(f.nodes.qp.textContent,'102');
 }
});
