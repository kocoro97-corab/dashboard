const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const FUTURE_EXPIRY=(()=>{const d=new Date(Date.now()+40*864e5);return d.toISOString().slice(0,10).replace(/-/g,'')})(); // fixtures must not expire with the calendar
const FUTURE_CODE=prefix=>prefix+FUTURE_EXPIRY[3]+'123456789ABC'[Number(FUTURE_EXPIRY.slice(4,6))-1]+'000';
function setup({relay=true,body='[]',ok=true}={}){
  const nodes={},calls=[];const ctx=vm.createContext({LS:()=>null,DEF:{KR:[],US:[]},FUT:{},$:id=>nodes[id]??={innerHTML:'',textContent:''},
    MYP:()=>'',window:{MYINVEST_TRANSPORT_CONFIG:{publicMarket:true}},AbortController,setTimeout:()=>1,clearTimeout:()=>{},
    DashboardTransport:{isRelay:()=>relay,publicRead:async url=>{calls.push(url);return {ok,text:async()=>body}}},fetch:()=>{throw Error('UNEXPECTED_DIRECT_REQUEST')}});
  vm.runInContext(fs.readFileSync('js/market.js','utf8'),ctx);return {ctx,calls};
}
test('the explicit relay works without an exported operating GAS default',async()=>{
  const f=setup({body:'{"synthetic":true}'});assert.equal(await f.ctx.getTxt('https://synthetic.public.example/data'),'{"synthetic":true}');assert.equal(f.calls.length,1);
});
test('valid short JSON including empty chart pages is not a network failure',async()=>{
  for(const body of ['[]','{}']){const f=setup({body});assert.equal(await f.ctx.getTxt('https://synthetic.public.example/data'),body);assert.equal(vm.runInContext('NET.fail',f.ctx),0)}
});
test('missing direct configuration does not create a fallback request',async()=>{
  const f=setup({relay:false});assert.equal(await f.ctx.getTxt('https://synthetic.public.example/data'),null);assert.equal(f.calls.length,0);
});
test('empty bodies and HTTP failures remain failures rather than quote data',async()=>{
  for(const options of [{body:'   '},{ok:false}]){const f=setup(options);assert.equal(await f.ctx.getTxt('https://synthetic.public.example/data'),null);assert.equal(vm.runInContext('NET.fail',f.ctx),1)}
});
test('V2 requested symbols extend existing collector without using unsupported indicator IDs as Yahoo symbols',async()=>{const f=setup(),wanted=[];Object.assign(f.ctx,{sess:()=> 'KR',hms:()=> 'synthetic-time',NHF:{},fillNaver:async list=>{wanted.push(...list)},fillQuotes:async()=>{},renderCards:()=>{},updateTickGauge:()=>{},generateScenario:()=>{}});await f.ctx.refreshMarket(['GC=F','^IRX','k3','k4','TICK','https://private.invalid','GC=F']);assert.deepEqual(wanted.sort(),['GC=F','^IRX']);assert.equal(f.calls.length,0)});
test('received Daum future is adapted for V2 without changing the legacy future record',async()=>{const f=setup();f.ctx.FUT.k3='KR4A016C0004';f.ctx.getJSON=async()=>({tradePrice:360,prevClosingPrice:358});f.ctx.hms=()=> 'synthetic-time';await f.ctx.fillFutures();assert.equal(vm.runInContext('Q.k3.p',f.ctx),360);assert.equal(vm.runInContext('Q.k3.prev',f.ctx),358);assert.equal(vm.runInContext('FQ.k3.p',f.ctx),360);assert.equal(vm.runInContext('SRC.k3',f.ctx),'D')});
test('Yahoo quote identity and finite positive price must match the requested market symbol',async()=>{const f=setup();for(const meta of [{symbol:'WRONG',regularMarketPrice:100},{symbol:'GC=F',regularMarketPrice:null},{symbol:'GC=F',regularMarketPrice:-1}]){f.ctx.getJSON=async()=>({chart:{result:[{meta}]}});assert.equal(await f.ctx.quote('GC=F'),null)}f.ctx.getJSON=async()=>({chart:{result:[{meta:{symbol:'GC=F',regularMarketPrice:100,chartPreviousClose:99,regularMarketTime:1000}}]}});assert.equal((await f.ctx.quote('GC=F')).observedAt,1000000)});
test('Naver price without a change retains an unknown comparison rather than fabricating flat',()=>{const f=setup();assert.equal(vm.runInContext('nq({closePrice:"100"}).prev',f.ctx),null);assert.equal(vm.runInContext('nq({closePrice:"100",compareToPreviousClosePrice:"0"}).prev',f.ctx),100)});
test('requested k4 alone enters NH collector and successful NH quote reaches canonical Q',async()=>{const f=setup();Object.assign(f.ctx,{NHF:{k3:'A01',k4:'A06'},sess:()=> 'KR',hms:()=> 'test',fillNaver:async()=>{},fillQuotes:async()=>{},renderCards:()=>{},updateTickGauge:()=>{},generateScenario:()=>{}});let items;f.ctx.nhFetch=async value=>{items=value;return {ok:true,data:{k4:{p:1500,prev:1490,observedAt:Date.now()-30000,code:FUTURE_CODE('A06'),expiry:FUTURE_EXPIRY,contractVerified:true,volume:123}},errors:{}}};await f.ctx.refreshMarket(['k4']);assert.equal(items.length,1);assert.equal(items[0].k,'k4');assert.equal(items[0].c,'A06');assert.equal(vm.runInContext('Q.k4.p',f.ctx),1500);assert.equal(vm.runInContext('NQ.k4.p',f.ctx),1500);assert.equal(vm.runInContext('SRC.k4',f.ctx),'H');assert.ok(vm.runInContext('Q.k4.observedAt',f.ctx)>0);f.ctx.nhFetch=async()=>({ok:false});await f.ctx.fillNH(['k4']);assert.equal(vm.runInContext('Q.k4',f.ctx),undefined)});
test('wrong NH product cannot overwrite k4 and stale provider metadata is cleared',async()=>{const f=setup();Object.assign(f.ctx,{NHF:{k3:'A01',k4:'A06'},hms:()=> 'test'});vm.runInContext("Q.k4={p:1};SRC.k4='H';QT.k4=1",f.ctx);f.ctx.nhFetch=async()=>({ok:true,data:{k4:{p:100,prev:99,code:FUTURE_CODE('A01')}},errors:{}});await f.ctx.fillNH(['k4']);assert.equal(vm.runInContext('Q.k4',f.ctx),undefined);assert.equal(vm.runInContext('SRC.k4',f.ctx),undefined);assert.equal(vm.runInContext('QT.k4',f.ctx),undefined)});
test('a futures response from the previous session is discarded before state/error mutation',async()=>{const f=setup();let token='a'.repeat(64),release;Object.assign(f.ctx,{LS:()=>token,NHF:{k4:'A06'},hms:()=> 'test'});f.ctx.nhFetch=()=>new Promise(r=>release=r);const job=f.ctx.fillNH(['k4']);token='b'.repeat(64);release({ok:true,data:{k4:{p:1500,prev:1490,code:FUTURE_CODE('A06'),expiry:FUTURE_EXPIRY,contractVerified:true,observedAt:Date.now()-30000}},errors:{}});assert.equal((await job).discarded,true);assert.equal(vm.runInContext('Q.k4',f.ctx),undefined)});
test('late fallback provider responses cannot repopulate a changed session',async()=>{
 for(const kind of ['futures','tick']){
  const f=setup();let session='old-session',finish;f.ctx.LS=()=>session;
  f.ctx.window.MyInvestMarketSourcePriority={resolve:()=>new Promise(r=>{finish=r})};
  const running=f.ctx.fillAuthorizedMarketSources(kind==='futures');session='new-session';
  finish({quote:{p:1200,prev:1190,observedAt:Date.now(),contractCode:FUTURE_CODE('A06'),expiry:FUTURE_EXPIRY,provider:kind==='futures'?'NH_PLUG_WS':'IBKR'},attempts:[]});await running;
  assert.equal(vm.runInContext('Q.k4',f.ctx),undefined);assert.equal(vm.runInContext('Q.TICK',f.ctx),undefined);
 }
});

test('legacy TICK gauge never estimates market breadth from index price changes',()=>{
 const f=setup();f.ctx.$('tin').value='';f.ctx.$('tm').style={};
 vm.runInContext('Q["^IXIC"]={p:150,prev:100};Q["^GSPC"]={p:120,prev:100};updateTickGauge()',f.ctx);
 assert.equal(vm.runInContext('TS.g.ok',f.ctx),false);assert.equal(f.ctx.$('tm').hidden,true);assert.match(f.ctx.$('tl2').textContent,/미연결/);
});
test('legacy TICK gauge accepts dated verified provider values including zero, and clears stale samples',()=>{
 const f=setup();f.ctx.$('tin').value='';f.ctx.$('tm').style={};
 vm.runInContext('Q.TICK={p:-700,observedAt:Date.now()};SRC.TICK="X";updateTickGauge()',f.ctx);
 assert.match(f.ctx.$('tl2').textContent,/-700/);assert.match(vm.runInContext('TS.g.src',f.ctx),/dxFeed/);assert.equal(f.ctx.$('tm').hidden,false);
 vm.runInContext('Q.TICK.p=0;updateTickGauge()',f.ctx);assert.match(f.ctx.$('tl2').textContent,/관측값: 0/);
 vm.runInContext('Q.TICK.observedAt=Date.now()-121000;updateTickGauge()',f.ctx);assert.equal(vm.runInContext('TS.g.ok',f.ctx),false);assert.equal(f.ctx.$('tm').hidden,true);
 vm.runInContext('Q.TICK.observedAt=Date.now();SRC.TICK="M";updateTickGauge()',f.ctx);assert.equal(vm.runInContext('TS.g.ok',f.ctx),false);
});
test('manual TICK remains explicit and does not become an authenticated provider observation',()=>{
 const f=setup();f.ctx.$('tin').value='125';f.ctx.$('tm').style={};f.ctx.$('tm').hidden=true;f.ctx.setTick();
 assert.equal(f.ctx.$('tm').hidden,false);assert.match(f.ctx.$('tl2').textContent,/입력값: 125/);assert.equal(vm.runInContext('Q.TICK',f.ctx),undefined);
});
test('failed refresh keeps the last quote and original receipt with an explicit stale marker',async()=>{
 const f=setup();vm.runInContext('Q.AAA={p:100,prev:99,observedAt:123};QT.AAA=77;SRC.AAA="Y"',f.ctx);f.ctx.quote=async()=>null;await f.ctx.fillQuotes(['AAA']);assert.equal(vm.runInContext('Q.AAA.p',f.ctx),100);assert.equal(vm.runInContext('QT.AAA',f.ctx),77);assert.equal(vm.runInContext('Q.AAA.refreshFailed',f.ctx),true);
 f.ctx.quote=async()=>({p:101,prev:99,observedAt:456});await f.ctx.fillQuotes(['AAA']);assert.equal(vm.runInContext('Q.AAA.refreshFailed',f.ctx),undefined);assert.equal(vm.runInContext('Q.AAA.p',f.ctx),101);
});
test('departed market bulk collector does not start the rest of an old route queue',async()=>{
 const f=setup();f.ctx.window.location={hash:'#/market'};const release=[],calls=[];f.ctx.quote=s=>{calls.push(s);return new Promise(r=>release.push(r))};const running=f.ctx.fillQuotes(['AAA','BBB','CCC','DDD','EEE','FFF']);f.ctx.window.location.hash='#/news';release.forEach(r=>r({p:100,prev:99}));await running;assert.equal(calls.length,4);assert.equal(vm.runInContext('Object.keys(Q).length',f.ctx),0);
});


test('an obsolete sector view can abort its public read without a fallback or a failure counter',async()=>{
 const f=setup({body:'{"synthetic":true}'});
 const controller=new AbortController();
 let forwarded=null,calls=0;
 f.ctx.DashboardTransport.publicRead=(url,options)=>{
  calls++;forwarded=options?.signal;
  return new Promise((resolve,reject)=>{
   options.signal.addEventListener('abort',()=>reject(Object.assign(Error('READ_CANCELLED'),{code:'READ_CANCELLED'})),{once:true});
  });
 };
 const promise=f.ctx.getTxt('https://synthetic.public.example/cancellable',{signal:controller.signal});
 assert.strictEqual(forwarded,controller.signal);
 controller.abort();
 assert.equal(await promise,null);
 assert.equal(calls,1);
 assert.equal(vm.runInContext('NET.fail',f.ctx),0);
});

test('first Naver quote is published while another Naver source is still pending',async()=>{
 const f=setup(),seen=[];let release;
 f.ctx.getJSON=url=>{
  if(url.includes('domestic/index/KOSDAQ'))return new Promise(resolve=>{release=resolve});
  if(url.includes('domestic/index/KOSPI'))return Promise.resolve([{closePrice:'2500',compareToPreviousClosePrice:'20'}]);
  return Promise.resolve({});
 };
 const found=new Set();
 const pending=f.ctx.fillNaver(['^KS11','^KQ11'],found,symbol=>seen.push(symbol));
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(seen,['^KS11']);
 assert.equal(vm.runInContext('Q["^KS11"].p',f.ctx),2500);
 release([{closePrice:'800',compareToPreviousClosePrice:'5'}]);
 await pending;
 assert.deepEqual(seen,['^KS11','^KQ11']);
});

test('visible market renders first valid quote before remaining fallback work settles',async()=>{
 const f=setup(),seen=[];let finishFallback;
 const pendingFallback=new Promise(resolve=>{finishFallback=resolve});
 Object.assign(f.ctx,{
  fillNaver:async (requested,found,onQuote)=>{
   if(!requested.includes('AAA'))return;
   vm.runInContext('Q.AAA={p:100,prev:98}',f.ctx);
   found.add('AAA');onQuote('AAA');
  },
  fillQuotes:async()=>{seen.push('fallback-start');await pendingFallback},
  fillAuthorizedMarketSources:async()=>{},
  renderCards:()=>seen.push('render'),updateTickGauge:()=>{},generateScenario:()=>{}
 });
 const running=f.ctx.refreshMarket(['AAA']);
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(seen.slice(0,2),['render','fallback-start']);
 finishFallback();await running;
 assert.equal(seen[0],'render','the first verified quote was rendered before the fallback began');
});
test('slow equity source does not delay FX or futures, and shared Yahoo fallbacks never exceed four',async()=>{
 const f=setup(),lanes=[],calls=[];let release,active=0,peak=0;
 const slow=new Promise(r=>{release=r});
 f.ctx.fillNaver=async (syms,_found,_onQuote,options)=>{
  lanes.push({syms:Array.from(syms),flow:options.includeFlow});
  if(syms.includes('^KS11'))await slow;
 };
 f.ctx.quote=async symbol=>{
  calls.push(symbol);active++;peak=Math.max(peak,active);
  await new Promise(r=>setImmediate(r));
  active--;return {p:100,prev:99};
 };
 const visible=[];
 const all=f.ctx.refreshPublicQuoteLanes(['^KS11','BBB','KRW=X','DX-Y.NYB','GC=F','CL=F','ES=F','YM=F','NQ=F'],s=>visible.push(s));
 for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));
 assert.equal(calls.length,8);
 assert.ok(visible.includes('KRW=X')&&visible.includes('ES=F')&&!visible.includes('^KS11')&&visible.includes('BBB'));
 assert.equal(lanes.filter(row=>row.flow).length,1);
 release();await all;
 assert.equal(calls.length,9);assert.equal(new Set(calls).size,9);assert.equal(peak,4);
});
test('a rejected quote lane does not cancel or discard verified peers',async()=>{
 const f=setup(),seen=[];
 f.ctx.fillNaver=async list=>{if(list.includes('^KS11'))throw Error('ADAPTER_OFFLINE')};
 f.ctx.quote=async()=>({p:120,prev:110});
 await f.ctx.refreshPublicQuoteLanes(['^KS11','^GSPC','KRW=X','NQ=F'],id=>seen.push(id));
 assert.deepEqual(seen.sort(),['KRW=X','NQ=F','^GSPC']);
 assert.equal(vm.runInContext('Q["^KS11"]',f.ctx),undefined);
});

test('home waits only for its own missing or expired inputs and reuses valid in-memory overlaps',async()=>{
 const f=setup(),urls=[];let now=1000000,other=0;
 Object.assign(f.ctx,{Date:class extends Date{static now(){return now}},NHF:{},hms:()=>'',renderCards(){},updateTickGauge(){},generateScenario(){},
  fillAuthorizedMarketSources:async()=>{other++},
  getJSON:async url=>{urls.push(url);return [{reutersCode:'FX_USDKRW',closePrice:'1300'},{reutersCode:'US10YT=RR',closePrice:'4'}]}});
 f.ctx.window.MYInvestDataFreshnessPolicyV1=require('../js/data-freshness-policy-v1.js');
 vm.runInContext("CFG.KR=[{y:'GC=F'}];Q['^GSPC']={p:100,prev:99};QT['^GSPC']=Date.now()",f.ctx);
 await f.ctx.refreshMarket(['^GSPC','KRW=X'],{homeOnly:true});
 const first=urls.splice(0);
 assert.deepEqual(first,['https://stock.naver.com/api/securityService/marketindex/majors/rpc']);
 await f.ctx.refreshMarket(['^GSPC','KRW=X','^TNX'],{homeOnly:true});
 assert.deepEqual(urls.splice(0),['https://stock.naver.com/api/securityService/marketindex/majors/bond']);
 await f.ctx.refreshMarket(['KRW=X','^TNX'],{homeOnly:true});
 assert.equal(urls.length,0);assert.equal(other,0);
 now+=60000;
 f.ctx.DashboardTransport.readState=()=>({pausedMs:60000,generation:0});
 const held=await f.ctx.refreshMarket(['KRW=X','^TNX'],{homeOnly:true,force:true});
 assert.equal(held.dataState,'degraded');assert.equal(urls.length,0);
 assert.equal(vm.runInContext("Q['KRW=X'].p",f.ctx),1300);
});
test('home public reads leave cooldown without starting a fallback or touching the retained receipt',async()=>{
 const f=setup(),events=new EventTarget(),calls=[];
 let paused=0;
 Object.assign(f.ctx.window,{addEventListener:events.addEventListener.bind(events),removeEventListener:events.removeEventListener.bind(events)});
 Object.assign(f.ctx,{hms:()=>'',renderCards(){},updateTickGauge(){},generateScenario(){},
  getJSON:async(url,options)=>{calls.push(url);assert.ok(options.signal);paused=60000;events.dispatchEvent(new Event('myinvest:read-cooldown'));return null}});
 f.ctx.DashboardTransport.readState=()=>({pausedMs:paused,generation:0});
 vm.runInContext("Q['^GSPC']={p:100,prev:99};QT['^GSPC']=1",f.ctx);
 const result=await f.ctx.refreshMarket(['^GSPC'],{homeOnly:true,force:true});
 assert.equal(result.dataState,'degraded');
 assert.equal(calls.length,1,'no Yahoo fallback during relay cooldown');
 assert.equal(vm.runInContext("QT['^GSPC']",f.ctx),1);
 assert.equal(vm.runInContext("Q['^GSPC'].refreshFailed",f.ctx),undefined);
});

test('an obsolete market owner cannot write prices or clear the new route busy indicator',async()=>{
 const f=setup(),views=[],requests=[];
 f.ctx.window.location={hash:'#/home'};
 Object.assign(f.ctx,{NHF:{},hms:()=>'',renderCards:()=>views.push(f.ctx.window.location.hash),
  updateTickGauge(){},generateScenario(){},getJSON:url=>{
    if(url.endsWith('index/KOSPI'))return new Promise(resolve=>requests.push(resolve));
    return Promise.resolve(null);
  }});
 const old=f.ctx.refreshMarket(['^KS11'],{homeOnly:true});
 f.ctx.window.location.hash='#/market';
 const current=f.ctx.refreshMarket(['^KS11']);
 assert.equal(requests.length,2);
 requests[0]([{closePrice:'200'}]);
 await old;
 assert.equal(vm.runInContext("Q['^KS11']",f.ctx),undefined);
 assert.equal(vm.runInContext('MK_BUSY',f.ctx),true);
 assert.deepEqual(views,[]);
 requests[1]([{closePrice:'300'}]);await current;
 assert.equal(vm.runInContext("Q['^KS11'].p",f.ctx),300);
 assert.equal(vm.runInContext('MK_BUSY',f.ctx),false);
 assert.deepEqual([...new Set(views)],['#/market']);
});

test('background provider completion after route exit cannot repaint status or repopulate the current route',async()=>{
 const f=setup();let release,paints=0;
 f.ctx.window.location={hash:'#/market'};
 Object.assign(f.ctx,{NHF:{},hms:()=>'',renderCards:()=>paints++,updateTickGauge(){},generateScenario(){},getJSON:async()=>null});
 f.ctx.window.MyInvestMarketSourcePriority={resolve:()=>new Promise(r=>release=r)};
 const old=f.ctx.refreshMarket();
 await new Promise(r=>setImmediate(r));assert.equal(typeof release,'function');
 f.ctx.window.location.hash='#/news';
 release({attempts:[],quote:{p:1,observedAt:Date.now(),provider:'IBKR'}});
 await old;
 assert.equal(paints,0);
 assert.equal(f.ctx.$('mkSt').textContent,'');
 assert.equal(vm.runInContext('Q.TICK',f.ctx),undefined);
});

test('home abort budget leaves requests bounded and retains older quote receipts without marking them fresh',async()=>{
 const f=setup(),events=new EventTarget(),pending=new Map();
 let lastTimer=0;
 Object.assign(f.ctx.window,{addEventListener:events.addEventListener.bind(events),removeEventListener:events.removeEventListener.bind(events)});
 Object.assign(f.ctx,{NHF:{},hms:()=>'',renderCards(){},updateTickGauge(){},generateScenario(){},
  setTimeout:(fn,ms)=>{pending.set(++lastTimer,{fn,ms});return lastTimer},
  clearTimeout:id=>pending.delete(id),
  getJSON:(_url,{signal})=>new Promise(resolve=>signal.addEventListener('abort',()=>resolve(null),{once:true}))});
 vm.runInContext("Q['^KS11']={p:100,prev:99};QT['^KS11']=1",f.ctx);
 const collecting=f.ctx.refreshMarket(['^KS11'],{homeOnly:true,force:true});
 assert.equal(pending.get(1).ms,12000);
 pending.get(1).fn();
 assert.equal((await collecting).dataState,'degraded');
 assert.equal(pending.size,0);
 assert.equal(vm.runInContext("QT['^KS11']",f.ctx),1);
 assert.equal(vm.runInContext("Q['^KS11'].refreshFailed",f.ctx),undefined);
});

test('a known older observation does not replace a newer quote or advance its receipt',async()=>{
 const f=setup();vm.runInContext('Q.AAA={p:100,prev:99,observedAt:400};QT.AAA=77;SRC.AAA="Y"',f.ctx);
 f.ctx.quote=async()=>({p:70,prev:69,observedAt:300});
 await f.ctx.fillQuotes(['AAA']);
 assert.equal(vm.runInContext('Q.AAA.p',f.ctx),100);
 assert.equal(vm.runInContext('QT.AAA',f.ctx),77);
});

test('home-origin futures signal cannot submit or update a cancelled read',async()=>{
 const f=setup(),gate=new AbortController();gate.abort();
 let postCalls=0;
 Object.assign(f.ctx,{LS:()=> 'synthetic-session',NHF:{k3:'A01'},hms:()=>'',post:async()=>{postCalls++}});
 assert.equal((await f.ctx.nhFetch([], {signal:gate.signal})).ok,false);
 assert.equal((await f.ctx.fillNH(['k3'],{signal:gate.signal})).discarded,true);
 assert.equal(postCalls,0);
});

test('global mixed symbols revalidate individual stocks at 30s and cache only complete receipts',async()=>{
 const f=setup(),quotes=[];let now=1000000,missing=true;
 Object.assign(f.ctx,{Date:class extends Date{static now(){return now}},NHF:{},hms:()=>'',renderCards(){},
  updateTickGauge(){},generateScenario(){},getJSON:async()=>null,
  quote:async id=>{quotes.push(id);return id==='MISS'&&missing?null:{p:100,prev:99,observedAt:now}}});
 f.ctx.window.MYInvestDataFreshnessPolicyV1=require('../js/data-freshness-policy-v1.js');
 vm.runInContext("for(const id of ['SPY','005930','^GSPC','KRW=X']){Q[id]={p:100};QT[id]=Date.now()-30000}",f.ctx);
 const poll=()=>f.ctx.refreshMarket(['SPY','005930','^GSPC','KRW=X','MISS'],{isCurrent:()=>true});
 const partial=await poll();
 assert.equal(partial.dataState,'degraded');
 assert.match(f.ctx.$('mkSt').textContent,/일부 미수신/);
 assert.deepEqual(quotes.sort(),['005930.KS','MISS','SPY']);
 assert.equal(vm.runInContext("QT['^GSPC']",f.ctx),now-30000);
 missing=false;quotes.length=0;now+=1;
 const recovered=await poll();
 assert.equal(recovered.dataState,'ready');
 assert.deepEqual(quotes,['MISS']);
 assert.equal(recovered.expiresAt,now+29999);
});

test('a force refresh with no new result does not revalidate an earlier quote',async()=>{
 const f=setup();let now=1000000;
 Object.assign(f.ctx,{Date:class extends Date{static now(){return now}},NHF:{},hms:()=>'',renderCards(){},
  updateTickGauge(){},generateScenario(){},getJSON:async()=>null,quote:async()=>null});
 f.ctx.window.MYInvestDataFreshnessPolicyV1=require('../js/data-freshness-policy-v1.js');
 vm.runInContext("Q.SPY={p:100,observedAt:Date.now()-1000};QT.SPY=Date.now()-500",f.ctx);
 assert.equal((await f.ctx.refreshMarket(['SPY'],{force:true,isCurrent:()=>true})).dataState,'degraded');
 assert.equal(vm.runInContext('Q.SPY.p',f.ctx),100);
 assert.equal(vm.runInContext('QT.SPY',f.ctx),now-500);
 assert.equal(vm.runInContext('Q.SPY.refreshFailed',f.ctx),true);
});

test('global and domestic quote batches never infer instrument identity by position or unrelated fields',async()=>{
 const f=setup(),seen=new Set();
 f.ctx.getJSON=async url=>url.includes('domestic/stock')?
   [{itemCode:'999999',closePrice:'900',decorativeValue:'005930'},{itemCode:'000660',closePrice:'200'}]:
   [{closePrice:'800'},{reutersCode:'.DJI',closePrice:'300'}];
 await f.ctx.fillNaver(['005930','000660','^GSPC','^DJI'],seen,null,{includeFlow:false});
 assert.deepEqual([...seen].sort(),['000660','^DJI']);
 assert.equal(vm.runInContext("Q['005930']",f.ctx),undefined);
 assert.equal(vm.runInContext("Q['^GSPC']",f.ctx),undefined);
});

test('legacy market cards show missing comparisons without inventing a price change',()=>{
 // sess is a lexical binding; assigning ctx.sess does not replace it.
 // Exercise the comparison display independently of the host's wall-clock hour.
 const f=setup();vm.runInContext("CFG.KR=CFG.US=[{id:'x',y:'ABC',vis:1,name:'test'}];Q.ABC={p:100,prev:null}",f.ctx);
 f.ctx.Date=class extends Date {getHours(){return 12;}};f.ctx.NHF={};
 f.ctx.renderCards();
 assert.match(f.ctx.$('cards').innerHTML,/등락 미확인/);
 assert.doesNotMatch(f.ctx.$('cards').innerHTML,/NaN|Infinity|∞|\+0%/);
});

test('ready FX and futures leases remove only their legacy calls; uncovered DXY remains live',async()=>{const f=setup(),calls=[],now=Date.now();f.ctx.window.MYInvestMarketSavedPanelV1={useNativeQuote:(s,install)=>['KRW=X','NQ=F'].includes(s)&&typeof install({quote:{p:100,prev:99,observedAt:now-3000},receivedAt:now-2000,source:'Y',until:now+30000})==='function'};f.ctx.getJSON=async url=>{calls.push(url);return [{reutersCode:'.DXY',closePrice:'101',compareToPreviousClosePrice:'1'}]};const found=new Set();await f.ctx.fillNaver(['KRW=X','NQ=F','DX-Y.NYB'],found,null,{includeFlow:false});assert.deepEqual([...found].sort(),['DX-Y.NYB','KRW=X','NQ=F']);assert.equal(calls.length,1);assert.match(calls[0],/majors\/rpc/);assert.equal(vm.runInContext('QT["KRW=X"]',f.ctx),now-2000);});
test('saved quote cannot replace newer receipt when live observation timestamp is missing',async()=>{const f=setup(),now=Date.now();let accepted;f.ctx.window.MYInvestMarketSavedPanelV1={useNativeQuote:(s,install)=>{accepted=install({quote:{p:100,prev:99,observedAt:now-3000},receivedAt:now-2000,source:'Y',until:now+30000});return typeof accepted==='function';}};vm.runInContext(`Q['KRW=X']={p:101,prev:100};QT['KRW=X']=${now}`,f.ctx);f.ctx.getJSON=async()=>[];await f.ctx.fillNaver(['KRW=X'],new Set(),null,{includeFlow:false});assert.equal(accepted,null);assert.equal(vm.runInContext('Q["KRW=X"].p',f.ctx),101);});
test('AB41 ready equity removes only its symbol from domestic batch URL',async()=>{const f=setup(),calls=[],now=Date.now();f.ctx.window.MYInvestMarketSavedPanelV1={useNativeQuote:(s,install)=>s==='005930'&&typeof install({quote:{p:100,prev:99,observedAt:now-3000},receivedAt:now-2000,source:'N',until:now+12000})==='function'};f.ctx.getJSON=async url=>{calls.push(url);return [{itemCode:'000660',closePrice:'200',compareToPreviousClosePrice:'1'}]};const found=new Set();await f.ctx.fillNaver(['005930','000660'],found,null,{includeFlow:false});assert.deepEqual([...found].sort(),['000660','005930']);assert.equal(calls.length,1);assert.match(calls[0],/stock\/000660$/);assert.equal(vm.runInContext('QT["005930"]',f.ctx),now-2000);calls.length=0;await f.ctx.fillNaver(['005930'],new Set(),null,{includeFlow:false});assert.equal(calls.length,0);});

 test('AB45 pending saved quote can eliminate legacy read while flow starts independently',async()=>{const f=setup(),now=Date.now();let finish,ready=false;const calls=[];f.ctx.window.MYInvestMarketSavedPanelV1={waitForNativeQuotes:()=>new Promise(r=>finish=()=>{ready=true;r();}),useNativeQuote:(s,install)=>ready&&typeof install({quote:{p:100,prev:99,observedAt:now-100},receivedAt:now-50,source:'N',until:now+10000})==='function'};f.ctx.getJSON=async u=>{calls.push(u);return []};const found=new Set();const job=f.ctx.fillNaver(['^KS11'],found);assert.equal(calls.length,1);assert.match(calls[0],/integration/);finish();await job;assert.deepEqual([...found],['^KS11']);assert.equal(calls.length,1);});
 test('AB45 failed or empty head start retains normal provider fallback',async()=>{for(const fail of [false,true]){const f=setup();const calls=[];f.ctx.window.MYInvestMarketSavedPanelV1={waitForNativeQuotes:()=>fail?Promise.reject(Error('fixture')):Promise.resolve(),useNativeQuote:()=>false};f.ctx.getJSON=async u=>{calls.push(u);return []};await f.ctx.fillNaver(['^KS11'],new Set(),null,{includeFlow:false});assert.equal(calls.length,1);assert.match(calls[0],/KOSPI/);}});

test('saved display lease expiration repaints after refresh completion without repainting another route',async()=>{
 for(const switched of [false,true]){
  const f=setup(),events=[];let dispose;
  f.ctx.window.location={hash:'#/home'};f.ctx.window.dispatchEvent=e=>events.push(e.type);
  f.ctx.window.MYInvestMarketSavedPanelV1={useNativeQuote:(s,install)=>{const now=Date.now();dispose=install({quote:{p:100,prev:99,observedAt:now-200},source:'N',receivedAt:now-100,until:now+30000});return typeof dispose==='function'}};
  Object.assign(f.ctx,{Event,sess:()=> 'KR',hms:()=> 'test',renderCards:()=>events.push('render'),updateTickGauge:()=>{},generateScenario:()=>{}});
  await f.ctx.refreshMarket(['^KS11'],{homeOnly:true});
  assert.equal(typeof dispose,'function');assert.equal(vm.runInContext('Q["^KS11"].p',f.ctx),100);
  if(switched)f.ctx.window.location.hash='#/news';
  events.length=0;dispose();
  assert.equal(vm.runInContext('Q["^KS11"]',f.ctx),undefined);
  assert.deepEqual(events,switched?[]:['render','myinvest:market-lane']);
 }
});

test('integrated index does not reuse an obsolete dashboard script URL',()=>{
 const html=fs.readFileSync('index.html','utf8');
 assert.match(html,/js\/market\.js\?v=(?:1[2-9]|[2-9]\d)(?:[-"&])/);
 assert.match(html,/js\/page-news\.js\?v=briefing-latency-3"/);
 assert.match(html,/js\/private-original-briefing\.js\?v=9-display-freshness"/);
});

test('flow requests share an in-flight read and reuse its real receipt until expiry',async()=>{
 const f=setup();let clock=1000,calls=0,finish;
 f.ctx.Date=class extends Date{static now(){return clock}};
 f.ctx.getJSON=()=>{calls++;return new Promise(r=>finish=r)};
 const first=f.ctx.fillNaver([],new Set()),second=f.ctx.fillNaver([],new Set());
 assert.equal(calls,1);assert.equal(f.ctx.marketFlowState().status,'loading');
 finish({dealTrendInfo:{foreignValue:0,institutionalValue:'5',personalValue:null,bizdate:'20261128'}});await Promise.all([first,second]);
 assert.equal(f.ctx.marketFlowState().status,'ready');assert.equal(f.ctx.marketFlowState().receivedAt,1000);
 await f.ctx.fillNaver([],new Set());assert.equal(calls,1);
 clock=61000;f.ctx.getJSON=async()=>{calls++;return null};await f.ctx.fillNaver([],new Set());
 assert.equal(calls,2);assert.equal(f.ctx.marketFlowState().status,'stale');assert.equal(f.ctx.marketFlowState().receivedAt,1000);
});
test('failed flow has an explicit retry cooldown, not a successful or fresh quote',async()=>{
 const f=setup();let clock=1000,calls=0;f.ctx.Date=class extends Date{static now(){return clock}};
 f.ctx.getJSON=async()=>{calls++;return {dealTrendInfo:{foreignValue:null,institutionalValue:null,personalValue:null}}};
 await f.ctx.fillNaver([],new Set());await f.ctx.fillNaver([],new Set());
 assert.equal(calls,1);assert.equal(f.ctx.marketFlowState().status,'failed');assert.equal(f.ctx.marketFlowState().receivedAt,null);assert.equal(vm.runInContext('INV',f.ctx),null);
 await f.ctx.fillNaver([],new Set(),null,{forceFlow:true});assert.equal(calls,2);
 clock=31000;await f.ctx.fillNaver([],new Set());assert.equal(calls,3);
});
test('flow from an obsolete route or session never updates receipt or blocks a new session',async()=>{
 const f=setup();let token='first',route='#/market',finish;f.ctx.LS=()=>token;f.ctx.window.location={hash:route};
 f.ctx.getJSON=()=>new Promise(r=>finish=r);const old=f.ctx.fillNaver([],new Set());
 token='second';f.ctx.window.location.hash='#/news';assert.equal(f.ctx.marketFlowState().status,'not-run');
 finish({dealTrendInfo:{foreignValue:7,institutionalValue:8,personalValue:9}});await old;
 assert.equal(f.ctx.marketFlowState().receivedAt,null);assert.equal(vm.runInContext('INV',f.ctx),null);
 f.ctx.getJSON=async()=>({dealTrendInfo:{foreignValue:0,institutionalValue:0,personalValue:0}});await f.ctx.fillNaver([],new Set());assert.equal(f.ctx.marketFlowState().status,'ready');
});
test('public UI cooldown is recorded separately from a failed supplier request',async()=>{
 const f=setup();let receivedOptions;f.ctx.DashboardTransport.publicRead=async(u,o)=>{receivedOptions=o;throw {code:'READ_COOLDOWN'}};
 assert.equal(await f.ctx.getTxt('https://synthetic.public.example/data'),null);assert.equal(receivedOptions.waitForCooldown,false);
 assert.equal(vm.runInContext('NET.fail',f.ctx),0);assert.match(vm.runInContext('NET.log[0]',f.ctx),/READ_COOLDOWN/);
});

test('session cleanup clears flow receipt and pending job before its late response',async()=>{
 const f=setup();let finish;f.ctx.LS=()=> 'synthetic-session';f.ctx.getJSON=()=>new Promise(r=>finish=r);
 const read=f.ctx.fillNaver([],new Set());f.ctx.clearMarketFlow();finish({dealTrendInfo:{foreignValue:9,institutionalValue:0,personalValue:-9}});await read;
 assert.equal(vm.runInContext('INV',f.ctx),null);assert.equal(vm.runInContext('FLOW_READ.token',f.ctx),undefined);
 assert.equal(vm.runInContext('FLOW_READ.pending',f.ctx),null);assert.equal(vm.runInContext('FLOW_READ.receivedAt',f.ctx),null);
});

test('home prioritizes the displayed market and FX without adding any provider requests',async()=>{
 const symbols=['^KS11','^KQ11','^GSPC','KRW=X','^TNX','CL=F'];
 const groups=async opts=>{
  const f=setup(),seen=[];
  Object.assign(f.ctx,{NHF:{},hms:()=>'',renderCards(){},updateTickGauge(){},generateScenario(){},
   fillNaver:async (ids,found)=>{seen.push(...ids);ids.forEach(id=>found.add(id))},
   fillQuotes:async ids=>assert.equal(ids.length,0)});
  await f.ctx.refreshMarket(symbols,opts);
  assert.deepEqual([...seen].sort(),[...symbols].sort());
  return seen;
 };
 assert.deepEqual(await groups({homeOnly:true,homeRegion:'KR'}),['^KS11','^KQ11','KRW=X','^GSPC','^TNX','CL=F']);
 assert.deepEqual(await groups({homeOnly:true,homeRegion:'US'}),['^GSPC','^TNX','KRW=X','^KS11','^KQ11','CL=F']);
 assert.deepEqual(await groups({homeRegion:'US'}),['^KS11','^KQ11','^GSPC','^TNX','KRW=X','CL=F']);
});

test('home starts its existing NH futures batch after the primary lane and before slow auxiliary work',async()=>{
 const f=setup(),started=[],events=[],timers=new Map();let release,finish;
 const root=f.ctx.window;root.dispatchEvent=e=>events.push(e.type);
 Object.assign(f.ctx,{Event,NHF:{k3:'A01'},hms:()=>'',renderCards(){},updateTickGauge(){},generateScenario(){},
  setTimeout:(fn,ms)=>{timers.set(1,{fn,ms});return 1},clearTimeout:id=>timers.delete(id),
  fillNaver:async (ids,found,onQuote)=>{started.push(ids.join(','));if(ids.includes('^TNX'))await new Promise(r=>release=r);
   for(const id of ids){found.add(id);onQuote(id)}},
  fillNH:(ids,opts)=>{started.push('NH:'+ids.join(','));assert.equal(opts.signal.aborted,false);return new Promise(r=>finish=r)},
  fillQuotes:async ids=>assert.equal(ids.length,0)});
 const result=f.ctx.refreshMarket(['^KS11','^KQ11','^TNX','KRW=X','k3'],{homeOnly:true,homeRegion:'KR'});
 assert.deepEqual(started,['^KS11,^KQ11','NH:k3','KRW=X','^TNX']);
 assert.equal(timers.get(1).ms,12000);
 const before=events.length;
 finish({ok:1,fail:0});
 await new Promise(r=>setImmediate(r));
 assert.ok(events.length>before,'the futures result signals a repaint before auxiliary work completes');
 release();await result;
 assert.equal(started.filter(x=>x==='NH:k3').length,1);
 assert.equal(timers.size,0);
});

function nhDisplayFixture(){
 const f=setup();let token='a'.repeat(64),clock=Date.parse('2026-12-07T10:00:00+09:00'),state='VERIFIED';
 Object.assign(f.ctx,{LS:()=>token,Date:class extends Date{static now(){return clock}},NHF:{k3:'A01',k4:'A06'},hms:()=>''});
 Object.assign(f.ctx.window,{MYINVEST_TRANSPORT_CONFIG:{devSession:true,persistentRelay:true,publicFutures:true},
  DevelopmentSession:{getStatus:()=>({state})},MYInvestDataFreshnessPolicyV1:require('../js/data-freshness-policy-v1.js')});
 const ok=(id='k3',patch={})=>({ok:true,data:{[id]:{p:1500,prev:1490,observedAt:clock-500,code:id==='k3'?FUTURE_CODE('A01'):FUTURE_CODE('A06'),expiry:FUTURE_EXPIRY,contractVerified:true,...patch}},errors:{}});
 const run=(r,id='k3')=>{f.ctx.nhFetch=async()=>r;return f.ctx.fillNH([id])};
 return {f,ok,run,now:()=>clock,advance:n=>{clock+=n},rotate:()=>{token='b'.repeat(64)},expire:()=>{state='EXPIRED'}};
}
test('temporary futures failure retains only an unchanged bounded reading for presentation',async()=>{
 const x=nhDisplayFixture(),ctx=x.f.ctx,t=x.now();
 await x.run(x.ok());assert.equal(ctx.previousNhFutureForDisplay('k3'),null);
 x.advance(65000);
 await x.run({ok:false,code:'NH_NETWORK_ERROR'});
 assert.equal(vm.runInContext('Q.k3 ?? NQ.k3 ?? QT.k3',ctx),undefined);
 const prior=ctx.previousNhFutureForDisplay('k3');
 assert.deepEqual(JSON.parse(JSON.stringify(prior)),{price:1500,observedAt:t-500,receivedAt:t});
 assert.equal(ctx.previousNhFutureForDisplay('k4'),null);
 x.advance(55000);
 assert.equal(ctx.previousNhFutureForDisplay('k3'),null);
});
test('NH display fallback is revoked by scope, evidence failure, and auth errors',async()=>{
 for(const fail of ['rotate','expire','forbidden','different-contract','unknown-observation']){
  const x=nhDisplayFixture(),ctx=x.f.ctx;
  await x.run(x.ok('k4'),'k4');await x.run({ok:false,code:'NH_TIMEOUT'},'k4');
  assert.ok(ctx.previousNhFutureForDisplay('k4'));
  if(fail==='rotate')x.rotate();
  if(fail==='expire')x.expire();
  if(fail==='forbidden')await x.run({ok:false,code:'RELAY_RATE_LIMIT',http:403});
  if(fail==='different-contract')await x.run(x.ok('k4',{code:FUTURE_CODE('A01')}),'k4');
  if(fail==='unknown-observation')await x.run(x.ok('k4',{observedAt:null}),'k4');
  assert.equal(ctx.previousNhFutureForDisplay('k4'),null,fail);
 }
});

test('refreshMarket respects independent KR and US sessions without suppressing FX, futures or rates',async()=>{
 const f=setup(),quotes=[];
 let now=Date.parse('2026-12-25T15:00:00Z'),kr='closed'; // NYSE Christmas, real bundled test calendar.
 const policy=require('../js/data-freshness-policy-v1.js');
 Object.assign(f.ctx,{Date:class extends Date{static now(){return now}},NHF:{},hms:()=>'',renderCards(){},
  updateTickGauge(){},generateScenario(){},fillNaver:async()=>{},quote:async id=>{quotes.push(id);return {p:101,prev:100}}});
 Object.assign(f.ctx.window,{MYInvestDataFreshnessPolicyV1:policy,
  MYInvestSectorClosedPreviewV1:require('../js/sector-closed-preview-v1.js'),
  MyInvestKrxSavedClosePanel:{sessionState:()=>kr}});
 const seed=()=>vm.runInContext("for(const s of ['^GSPC','^KS11','KRW=X','ES=F','^TNX']){Q[s]={p:100};QT[s]=Date.now()-120000}",f.ctx);
 const poll=opts=>f.ctx.refreshMarket(['^GSPC','^KS11','KRW=X','ES=F','^TNX'],{homeOnly:true,...opts});
 seed();await poll();assert.deepEqual(quotes.sort(),['ES=F','KRW=X','^TNX']);
 assert.match(f.ctx.$('mkSt').textContent,/마지막 저장 시세 2건/);
 now=Date.parse('2026-12-28T15:00:00Z');quotes.length=0;seed();await poll();assert.deepEqual(quotes.sort(),['ES=F','KRW=X','^GSPC','^TNX']);
 now=Date.parse('2026-11-27T18:20:00Z');kr='regular';quotes.length=0;seed();await poll();
 assert.deepEqual(quotes.sort(),['ES=F','KRW=X','^KS11','^TNX']); // NYSE early close, KR decision stays independent.
 quotes.length=0;seed();await poll({force:true});assert.deepEqual(quotes.sort(),['ES=F','KRW=X','^GSPC','^KS11','^TNX']);
});
test('closed-session cache reuse neither masks missing values nor disables manual revalidation',async()=>{
 const f=setup(),quotes=[];
 Object.assign(f.ctx,{NHF:{},hms:()=>'',renderCards(){},updateTickGauge(){},generateScenario(){},
  fillNaver:async()=>{},quote:async id=>{quotes.push(id);return {p:100,prev:99}}});
 Object.assign(f.ctx.window,{MYInvestDataFreshnessPolicyV1:require('../js/data-freshness-policy-v1.js'),
  MyInvestKrxSavedClosePanel:{sessionState:()=> 'closed'}});
 const run=opts=>f.ctx.refreshMarket(['^KS11'],{homeOnly:true,...opts});
 await run();assert.deepEqual(quotes,['^KS11']);await run();assert.equal(quotes.length,1);
 await run({force:true});assert.equal(quotes.length,2);
});

test('isolated global market deadline marks partial and preserves the existing quote without fallback',async()=>{
 const f=setup(),notes=[],timers=[],requests=[];let finish;
 const w=f.ctx.window;
 w.location={hash:'#/market'};
 Object.assign(w.MYINVEST_TRANSPORT_CONFIG,{devSession:true,persistentRelay:true});
 w.DevelopmentDiagnostics={note:e=>notes.push(e.code)};
 Object.assign(f.ctx,{setTimeout:(fn,ms)=>{timers.push({fn,ms});return 1;},
  hms:()=>'',sess:()=> 'KR',renderCards(){},updateTickGauge(){},generateScenario(){},
  getJSON:async(url,{signal})=>{requests.push({url,signal});return new Promise(r=>{finish=r});}});
 vm.runInContext("Q['^KS11']={p:100,prev:99};QT['^KS11']=1",f.ctx);
 const result=f.ctx.refreshMarket(['^KS11'],{force:true});
 assert.ok(requests.length>0);assert.equal(requests[0].signal.aborted,false);
 timers.find(t=>t.ms===25000).fn();assert.equal((await result).dataState,'degraded');
 assert.equal(requests[0].signal.aborted,true);
 assert.equal(vm.runInContext("Q['^KS11'].p",f.ctx),100);
 assert.deepEqual(notes,['READ_TIMEOUT']);
 const n=requests.length;finish(null);await new Promise(setImmediate);assert.equal(requests.length,n);
});

test('global cooldown leaves 503 recovery in charge, but defers 429 exactly once',async()=>{
 for(const http of [503,429]){
  const f=setup(),events=new EventTarget();let attempts=0,deferred=0,signal;
  const w=f.ctx.window;
  w.location={hash:'#/market'};
  Object.assign(w,{addEventListener:events.addEventListener.bind(events),removeEventListener:events.removeEventListener.bind(events),
   dispatchEvent:events.dispatchEvent.bind(events),MYINVEST_TRANSPORT_CONFIG:{devSession:true,persistentRelay:true,publicMarket:true}});
  f.ctx.Event=Event;
  events.addEventListener('myinvest:public-read-deferred',()=>deferred++);
  Object.assign(f.ctx,{sess:()=> 'KR',hms:()=>'',renderCards(){},updateTickGauge(){},generateScenario(){},
   refreshPublicQuoteLanes:async(want,onQuote,options)=>{
    signal=options.signal;attempts++;
    events.dispatchEvent(Object.assign(new Event('myinvest:read-cooldown'),{http}));
    if(http===503){assert.equal(signal.aborted,false);attempts+=2;}
   }});
  await f.ctx.refreshMarket(['^KS11'],{force:true});
  assert.equal(attempts,http===503?3:1);assert.equal(signal.aborted,http===429);
  assert.equal(deferred,http===429?1:0);
 }
});

test('a 429 lets the bounded cooldown recovery revalidate even a fresh retained quote',async()=>{
 const f=setup(),events=new EventTarget(),calls=[];
 const w=f.ctx.window;
 Object.assign(w,{location:{hash:'#/market'},MYINVEST_TRANSPORT_CONFIG:{devSession:true,persistentRelay:true},
  addEventListener:events.addEventListener.bind(events),removeEventListener:events.removeEventListener.bind(events),
  dispatchEvent:events.dispatchEvent.bind(events),MYInvestDataFreshnessPolicyV1:require('../js/data-freshness-policy-v1.js')});
 f.ctx.Event=Event;
 vm.runInContext("Q['^KS11']={p:100};Q['^KQ11']={p:200};QT['^KS11']=QT['^KQ11']=Date.now()",f.ctx);
 const originalReceipt=vm.runInContext("QT['^KS11']",f.ctx);
 Object.assign(f.ctx,{NHF:{},sess:()=> 'KR',hms:()=>'',renderCards(){},updateTickGauge(){},generateScenario(){},
  refreshPublicQuoteLanes:async(want,onQuote)=>{
   calls.push([...want]);
   if(calls.length===1){
    onQuote('^KQ11');
    events.dispatchEvent(Object.assign(new Event('myinvest:read-cooldown'),{http:429}));
   }else{
    vm.runInContext("Q['^KS11']={p:101};QT['^KS11']=Date.now()",f.ctx);
    onQuote('^KS11');
   }
  }});
 const symbols=['^KS11','^KQ11'];
 assert.equal((await f.ctx.refreshMarket(symbols,{force:true})).dataState,'degraded');
 assert.equal(vm.runInContext("Q['^KS11'].p",f.ctx),100);
 assert.equal(vm.runInContext("QT['^KS11']",f.ctx),originalReceipt);
 assert.equal(vm.runInContext("Q['^KS11'].refreshFailed",f.ctx),true);
 assert.equal(vm.runInContext("Q['^KQ11'].refreshFailed",f.ctx),undefined);
 await f.ctx.refreshMarket(symbols);
 assert.deepEqual(calls,[symbols,['^KS11']]);
 assert.equal(vm.runInContext("Q['^KS11'].p",f.ctx),101);
 assert.equal(vm.runInContext("Q['^KS11'].refreshFailed",f.ctx),undefined);
});

test('cold closed KR waits for the existing saved read only in its own lane; a missing entry alone reaches the source',async()=>{
 const f=setup(),now=Date.parse('2026-12-07T08:40:00+09:00'),quotes=[];
 let release,verified=false;
 const read=new Promise(r=>release=r);
 Object.assign(f.ctx,{Date:class extends Date{static now(){return now}},NHF:{},hms:()=>'',renderCards(){},updateTickGauge(){},generateScenario(){},
  fillNaver:async()=>{},quote:async id=>{quotes.push(id);return {p:100,prev:99}}});
 Object.assign(f.ctx.window,{MYInvestDataFreshnessPolicyV1:require('../js/data-freshness-policy-v1.js'),
  MyInvestKrxSavedClosePanel:{sessionState:()=> 'closed',pendingFinalRead:()=>read,
   finalReuseProof:id=>verified&&id==='^KS11'?{until:now+60000,verifiedAt:now,closeAt:now-2*86400000,
    tradingDay:'2026-12-04',expectedTradingDay:'2026-12-04',revision:1,expectedRevision:1,
    integrity:true,scopeMatches:true,displayAuthorized:true}:null}});
 const p=f.ctx.refreshMarket(['^KS11','^KQ11','^GSPC','KRW=X','ES=F'],{homeOnly:true});
 await new Promise(setImmediate);
 assert.deepEqual(quotes.toSorted(),['ES=F','KRW=X','^GSPC']);
 verified=true;release();await p;
 assert.deepEqual(quotes.toSorted(),['ES=F','KRW=X','^GSPC','^KQ11']);
 assert.equal(vm.runInContext("Q['^KS11']",f.ctx),undefined,'confirmed close does not overwrite live quote data');
});

test('verified development global market admits the existing NH futures lane while public quotes wait',async()=>{
 const f=setup(),stages=[],timers=new Map();let finishPublic,finishNh;
 const root=f.ctx.window;Object.assign(root,{MYINVEST_TRANSPORT_CONFIG:{devSession:true,persistentRelay:true},location:{hash:'#/market'}});
 Object.assign(f.ctx,{Event,NHF:{k4:'A06'},sess:()=> 'KR',hms:()=> '',
  setTimeout:(fn,ms)=>{timers.set(1,{fn,ms});return 1},clearTimeout:id=>timers.delete(id),
  renderCards(){stages.push('paint')},updateTickGauge(){},generateScenario(){},
  fillNaver:async (ids,founds)=>{if(!ids.length)return;stages.push('public');await new Promise(r=>finishPublic=r);for(const id of ids)founds.add(id)},
  fillQuotes:async ids=>assert.equal(ids.length,0),
  fillNH:(ids,opts)=>{stages.push('nh:'+ids.join(','));assert.equal(opts.signal.aborted,false);return new Promise(r=>finishNh=r)}
 });
 const p=f.ctx.refreshMarket(['^GSPC','k4']);
 assert.deepEqual([...stages].sort(),['nh:k4','public']);
 assert.equal(timers.get(1).ms,25000);
 vm.runInContext("Q.k4={p:1500,prev:1490};QT.k4=Date.now();SRC.k4='H'",f.ctx);
 finishNh({ok:1,fail:0});await new Promise(r=>setImmediate(r));
 assert.equal(stages.at(-1),'paint','success paints before unrelated public traffic settles');
 finishPublic();await p;
 assert.equal(stages.filter(x=>x==='nh:k4').length,1);
 assert.equal(timers.size,0);
});

test('parallel development lane still stops its consumer at the existing overall deadline',async()=>{
 const f=setup();let timeout,resolvePublic,resolveFutures,readSignal,count=0;
 Object.assign(f.ctx.window,{MYINVEST_TRANSPORT_CONFIG:{devSession:true,persistentRelay:true},location:{hash:'#/market'}});
 Object.assign(f.ctx,{Event,NHF:{k4:'A06'},sess:()=> 'KR',hms:()=> '',
  setTimeout(fn){timeout=fn;return 1},renderCards(){assert.fail('expired view')},updateTickGauge(){},generateScenario(){},
  fillNaver:ids=>ids.length?new Promise(r=>resolvePublic=r):undefined,fillQuotes:async()=>assert.fail('late public fallback'),
  fillNH:(ids,opts)=>{count++;readSignal=opts.signal;return new Promise(r=>resolveFutures=r)}});
 const p=f.ctx.refreshMarket(['^GSPC','k4']);assert.equal(readSignal.aborted,false);
 timeout();assert.equal((await p).dataState,'degraded');assert.equal(readSignal.aborted,true);
 resolvePublic();resolveFutures({ok:1,fail:0});
 await new Promise(r=>setImmediate(r));assert.equal(count,1);
});

test('cold reload holds NH until the first requested public value, then launches only once',async()=>{
 const f=setup(),order=[];let first,finish;
 const w=f.ctx.window;
 Object.assign(w,{location:{hash:'#/home'},performance:{getEntriesByType:()=>[{type:'reload'}]}});
 Object.assign(f.ctx,{NHF:{k4:'A06'},hms:()=>'',renderCards(){},updateTickGauge(){},generateScenario(){},
  refreshPublicQuoteLanes:async(_want,onQuote,{onPriorityStarted})=>{
   assert.equal(onPriorityStarted,null);order.push('public');first=onQuote;
   await new Promise(r=>{finish=r});
  },
  async fillNH(){order.push('nh');return {ok:0,fail:0}}
 });
 const job=f.ctx.refreshMarket(['^GSPC','k4'],{homeOnly:true});
 assert.deepEqual(order,['public']);
 first('unexpected');await new Promise(setImmediate);assert.deepEqual(order,['public']);
 first('^GSPC');await new Promise(setImmediate);assert.deepEqual(order,['public','nh']);
 first('^GSPC');finish();await job;assert.deepEqual(order,['public','nh']);
});

test('close restore does not wait-gate a different domestic quote; failure falls back normally',async()=>{
 const f=setup(),calls=[];let reject;
 const pending=new Promise((_,fail)=>{reject=fail});
 Object.assign(f.ctx,{fillNaver:async()=>{},quote:async id=>{calls.push(id);return {p:100,prev:99}}});
 const job=f.ctx.refreshPublicQuoteLanes(['^KS11','035720'],null,{includeFlow:false,restoreFinal:()=>pending});
 await new Promise(setImmediate);assert.deepEqual(calls,['035720.KS']);
 reject(Error('archive unavailable'));await job;assert.deepEqual(calls,['035720.KS','^KS11']);
});

test('a verified saved close on cold reload admits NH while unrelated public reads remain pending',async()=>{
 const f=setup(),now=Date.parse('2026-12-07T08:40:00+09:00'),order=[];
 let finishArchive,finishOther,verified=false,resolveNh;
 const archive=new Promise(r=>finishArchive=r);
 const startedNh=new Promise(r=>resolveNh=r);
 Object.assign(f.ctx,{Date:class extends Date{static now(){return now}},NHF:{k4:'A06'},hms:()=>'',renderCards(){},updateTickGauge(){},generateScenario(){},
  fillNaver:async()=>{},quote:async id=>{order.push('quote:'+id);if(id==='^GSPC')await new Promise(r=>finishOther=r);return {p:100,prev:99}},
  fillNH:async()=>{order.push('nh');resolveNh();return {ok:0,fail:0}}});
 Object.assign(f.ctx.window,{location:{hash:'#/home'},performance:{getEntriesByType:()=>[{type:'reload'}]},
  MYInvestDataFreshnessPolicyV1:require('../js/data-freshness-policy-v1.js'),MyInvestKrxSavedClosePanel:{sessionState:()=> 'closed',pendingFinalRead:()=>archive,
   finalReuseProof:id=>verified&&id==='^KS11'?{until:now+60000,verifiedAt:now,closeAt:now-2*86400000,
    tradingDay:'2026-12-04',expectedTradingDay:'2026-12-04',revision:1,expectedRevision:1,integrity:true,scopeMatches:true,displayAuthorized:true}:null}});
 const work=f.ctx.refreshMarket(['^KS11','^GSPC','k4'],{homeOnly:true});
 await new Promise(setImmediate);assert.deepEqual(order,['quote:^GSPC']);
 verified=true;finishArchive();await startedNh;
 assert.deepEqual(order,['quote:^GSPC','nh']);
 assert.equal(vm.runInContext("Q['^KS11']",f.ctx),undefined);
 finishOther();await work;assert.deepEqual(order,['quote:^GSPC','nh']);
});

test('general-news HTTP/parse failure does not turn a verified sibling into failure or claim full readiness',async()=>{
 for(const [feeds,expected] of [[[null,[]],'degraded'],[[null,null],'degraded'],[[[],[]],'ready']]){
  const f=setup(),nodes={};let i=0;
  f.ctx.LS=()=> 'synthetic-session';f.ctx.$=id=>nodes[id]??={textContent:'',firstChild:null,lastChild:null,querySelector:()=>id==='nl_mk'?{}:null};
  f.ctx.fetchNews=async()=>feeds[i++];
  const result=await f.ctx.loadNews({detail:true});
  assert.equal(result.dataState,expected);assert.equal(result.receivedFeeds,feeds.filter(Array.isArray).length);
  if(!feeds[0])assert.match(nodes.nst_mk.textContent,/이전 기사 유지/);
  assert.equal(i,2);
 }
});
