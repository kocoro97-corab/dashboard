const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../js/public-ohlcv-receipts-v1.js'),'utf8');
const url='https://query1.finance.yahoo.com/v8/finance/chart/%5EKS11?interval=1d&range=1y';
const raw=JSON.stringify({chart:{result:[{meta:{symbol:'^KS11',currency:'KRW'}}]}});
function fixture(){
 let epoch=0;
 const base=Date.now();let now=base;const time={now:()=>now};
 const context={
  Date:time,AbortController,location:{hash:'#/sectors'},MYINVEST_TRANSPORT_CONFIG:{devSession:true,endpoint:'synthetic-A'},
  DashboardShell:{getStatus:()=>({authenticated:true,publicConnected:true})},
  DashboardTransport:{readState:()=>({generation:epoch})},
  MYInvestDataFreshnessPolicyV1:{ageExpired:(at,ttl,now)=>now<at||now-at>=ttl,observationScope:()=>1}
 };
 vm.runInNewContext(source,context);
 return {context,base,tick:()=>++now,api:context.MYInvestPublicOhlcvReceiptsV1,navigate:()=>{epoch++;context.location.hash='#/market'}};
}
test('a completed exact Yahoo receipt survives navigation but an in-flight old route cannot publish',()=>{
 const {base,api,navigate}=fixture(),a=api.begin();
 assert.equal(api.remember(url,raw,a,base-1),true);
 navigate();
 assert.equal(api.current(a),false);
 assert.equal(api.remember(url,raw,a,base),false);
 assert.equal(api.read(url).at,base-1);
 assert.equal(api.read(url.replace('1y','3mo')),null);
});
test('the same config object with a changed relay does not expose the old receipt or block a new one',()=>{
 const {base,api,context}=fixture(),a=api.begin();
 assert.equal(api.remember(url,raw,a,base),true);
 context.MYINVEST_TRANSPORT_CONFIG.endpoint='synthetic-B';
 assert.equal(api.current(a),false);
 assert.equal(api.read(url),null);
 assert.equal(api.remember(url,raw,a,base),false);
 assert.equal(api.remember(url,raw,api.begin(),base),true);
 assert.equal(api.read(url).at,base);
});
test('future receipt and cached DTO after disconnect or logout never bypass session state',()=>{
 const {base,api,context}=fixture(),a=api.begin();
 assert.equal(api.remember(url,raw,a,base+1),false);
 assert.equal(api.remember(url,raw,a,base-1),true);
 assert.equal(api.read(url,base-2),null);
 assert.equal(api.read(url,base-1+300000),null);
 context.DashboardShell.getStatus=()=>({authenticated:false,publicConnected:false});
 assert.equal(api.read(url),null);
 api.clear();
 context.DashboardShell.getStatus=()=>({authenticated:true,publicConnected:true});
 assert.equal(api.read(url),null);
 assert.equal(api.remember(url,raw,a,base),false);
});
test('index chart reuse is limited to exact matching range, symbol, OHLC and timestamp contract',()=>{
 const {base,api}=fixture(),scope=api.begin(),week=url.replace('1d&range=1y','1wk&range=2y'),year=url.replace('1d&range=1y','1mo&range=max');
 const result=()=>({meta:{symbol:'^KS11',currency:'KRW'},timestamp:[Math.floor(base/1000)-1200,Math.floor(base/1000)-600],
  indicators:{quote:[{open:[10,11],high:[13,14],low:[9,10],close:[11,12],volume:[null,220]}]}});
 const make=(fn=()=>{})=>{const r=result();fn(r);return JSON.stringify({chart:{result:[r]}})};
 assert.equal(api.supportsIndexChart(week),true);
 assert.equal(api.supportsIndexChart(year),true);
 for(const wrong of [week.replace('2y','1y'),year.replace('max','5y'),week+'&foo=1',
                     week.replace('%5EKS11','SPY'),week.replace('%5E','%5e'),url]){
  assert.equal(api.supportsIndexChart(wrong),false);
  if(wrong!==url)assert.equal(api.remember(wrong,make(),scope,base),false);
 }
 assert.equal(api.remember(week,make(r=>r.timestamp.reverse()),scope,base),false);
 assert.equal(api.remember(week,make(r=>r.indicators.quote[0].high[0]=1),scope,base),false);
 assert.equal(api.remember(week,make(r=>r.indicators.quote[0].close.pop()),scope,base),false);
 assert.equal(api.remember(week,make(r=>r.meta.currency='USD'),scope,base),false);
 assert.equal(api.remember(week,make(r=>r.meta.symbol='^KQ11'),scope,base),false);
 assert.equal(api.remember(week,make(),scope,base),true);
 assert.equal(api.read(week).at,base);
 assert.equal(api.read(year),null);
});
test('index chart entries cannot evict the ordinary analysis cohort',()=>{
 const {base,api}=fixture(),scope=api.begin();
 for(let i=0;i<32;i++){
  const symbol='TEST'+i,location=url.replace('%5EKS11',symbol);
  assert.equal(api.remember(location,raw.replace('^KS11',symbol).replace('KRW','USD'),scope,base),true);
 }
 const t=Math.floor(base/1000)-600;
 for(const [sym,currency] of [['^KS11','KRW'],['^KQ11','KRW'],['^GSPC','USD'],['^IXIC','USD'],['^SOX','USD']])
  for(const key of ['1wk&range=2y','1mo&range=max']) {
   const u=url.replace('%5EKS11',encodeURIComponent(sym)).replace('1d&range=1y',key);
   assert.equal(api.remember(u,JSON.stringify({chart:{result:[{meta:{symbol:sym,currency},timestamp:[t-600,t],
    indicators:{quote:[{open:[12,12],close:[11,11],high:[14,14],low:[9,9]}]}}]}}),scope,base),true);
  }
 assert.equal(api.read(url.replace('%5EKS11','TEST0')).at,base);
});
test('legacy daily reverse sharing admits complete exact OHLC only and does not renew the source timestamp',()=>{
 const {base,api,navigate}=fixture(),scope=api.begin();
 const timestamps=Array.from({length:21},(_,i)=>Math.floor(base/1000)-(21-i)*86400);
 const make=(fn=()=>{})=>{const r={meta:{symbol:'^KS11',currency:'KRW'},timestamp:[...timestamps],indicators:{quote:[{open:timestamps.map(()=>10),high:timestamps.map(()=>13),low:timestamps.map(()=>9),close:timestamps.map(()=>11)}]}};fn(r);return JSON.stringify({chart:{result:[r]}})};
 assert.equal(api.rememberCompleteDaily(url,raw,scope,base),false);
 assert.equal(api.rememberCompleteDaily(url,make(r=>r.indicators.quote[0].high[0]=1),scope,base),false);
 assert.equal(api.rememberCompleteDaily(url.replace('1y','3mo'),make(),scope,base),false);
 assert.equal(api.rememberCompleteDaily(url,make(r=>r.meta.currency='USD'),scope,base),false);
 assert.equal(api.rememberCompleteDaily(url,make(),scope,base-1),true);
 navigate();assert.equal(api.read(url).at,base-1);
 assert.equal(api.rememberCompleteDaily(url,make(),scope,base),false);
 assert.equal(api.read(url,base-1+300000),null);
});
test('an old non-macro response cannot overwrite a later-started completed receipt in the same bucket',()=>{
 const {api,tick}=fixture(),old=api.begin(),latest=api.begin(),at=tick();
 const correction=raw.replace('"KRW"','"KRW","regularMarketPrice":123');
 assert.equal(api.remember(url,correction,latest,at),true);
 assert.equal(api.remember(url,raw,old,tick()),false);
 assert.equal(api.read(url).raw,correction);
});

test('exact concurrent daily consumers share one loader; aborting one leaves another intact',async()=>{
 const {api}=fixture(), first=new AbortController(), second=new AbortController();
 let calls=0,finish,transportSignal;
 const loader=signal=>{calls++;transportSignal=signal;return new Promise(r=>{finish=r});};
 const x=api.readDailyCoalesced(url,api.begin(),{signal:first.signal,loader});
 const y=api.readDailyCoalesced(url,api.begin(),{signal:second.signal,loader});
 await new Promise(r=>setImmediate(r));
 assert.equal(calls,1);first.abort();
 await assert.rejects(x,/READ_CANCELLED/);assert.equal(transportSignal.aborted,false);
 finish('fixture response');assert.equal(await y,'fixture response');
});
test('same pending URL cannot publish to changed session or route; forced and different reads do not join',async()=>{
 const {api,navigate}=fixture();let calls=0;const finish=[];
 const loader=()=>{calls++;return new Promise(r=>finish.push(r));};
 const a=api.readDailyCoalesced(url,api.begin(),{loader});
 const b=api.readDailyCoalesced(url,api.begin(),{loader,force:true});
 const c=api.readDailyCoalesced(url.replace('1y','3mo'),api.begin(),{loader});
 await new Promise(r=>setImmediate(r));assert.equal(calls,3);
 navigate();finish.forEach(f=>f('fixture'));
 await assert.rejects(a,/READ_CANCELLED/);await Promise.all([b,c]);
});
test('when both consumers cancel, retire the logical loader before issuing another',async()=>{
 const {api}=fixture(), v=new AbortController();let calls=0,finish,underlying;
 const loader=s=>{calls++;underlying=s;return new Promise(r=>{finish=r;});};
 const a=api.readDailyCoalesced(url,api.begin(),{loader,signal:v.signal});
 await new Promise(r=>setImmediate(r));v.abort();await assert.rejects(a,/READ_CANCELLED/);
 assert.equal(underlying.aborted,true);
 const b=api.readDailyCoalesced(url,api.begin(),{loader});assert.equal(calls,1);finish('old');
 await new Promise(r=>setImmediate(r));assert.equal(calls,2);finish('new');assert.equal(await b,'new');
});
test('a cancelled waiter settles before the revoked loader drains; remaining waiter starts once',async()=>{
 const {api}=fixture(), first=new AbortController(), waiting=new AbortController();
 let calls=0;const finish=[];
 const loader=()=>{calls++;return new Promise(r=>finish.push(r));};
 const old=api.readDailyCoalesced(url,api.begin(),{loader,signal:first.signal});
 await new Promise(r=>setImmediate(r));first.abort();await assert.rejects(old,/READ_CANCELLED/);
 const removed=api.readDailyCoalesced(url,api.begin(),{loader,signal:waiting.signal});
 const survivor=api.readDailyCoalesced(url,api.begin(),{loader});
 let cancelled=false;const seen=removed.catch(e=>{assert.match(e.message,/READ_CANCELLED/);cancelled=true;});
 waiting.abort();await new Promise(r=>setImmediate(r));
 assert.equal(cancelled,true);assert.equal(calls,1);finish[0]('old');
 await new Promise(r=>setImmediate(r));assert.equal(calls,2);finish[1]('new');
 await seen;assert.equal(await survivor,'new');
});
test('서버 저장본이 준 지난 본문은 새로 받은 자료로 나눠 쓰지 않는다',()=>{
 const {base,api,context}=fixture(),a=api.begin();context.isSavedCopy=(u,t)=>u===url&&t===raw;
 assert.equal(api.remember(url,raw,a,base),false);assert.equal(api.read(url),null);
 context.isSavedCopy=()=>false;assert.equal(api.remember(url,raw,a,base),true);assert.equal(api.read(url).at,base);
});
