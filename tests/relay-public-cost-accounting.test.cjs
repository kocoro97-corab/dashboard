/* Read-only synthetic path accounting. No external calls or runtime instrumentation. */
const {test}=require('node:test'),assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const {themes}=require('../data/us-theme-instruments.json');
const token='d'.repeat(64),origin='https://kocoro97-corab.github.io';
const host='myinvest-v2-dev-relay.synthetic.workers.dev';
const upstream='https://script.google.com/macros/s/SYNTHETIC_COST_ACCOUNTING/exec';
const expected={freshTestEnvironment:true,testEnvironment:'nh-staging',scriptHash:'a'.repeat(64),
 sheetHash:'b'.repeat(64),sourceDigest:'c'.repeat(64),gatewayVersion:2,storeEngine:'account-store-v2'};
const symbols=[...new Set(['SPY',...themes.flatMap(theme=>theme.instruments.map(row=>row.symbol))])];
const providerSymbol=code=>'https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(code)+'?interval=1d&range=1y';
const res=body=>Response.json(body);
for(const redirected of [false,true])test('public request accounting, GAS redirect = '+redirected,async()=>{
 const {createHandler,RelayGate}=await import('../relay/worker/worker.mjs');
 const counts={actions:0,preflight:0,gasTargetPost:0,gasSessionPost:0,gasRedirectGet:0,yahooGet:0,yahooBytes:0,acquire:0,release:0};
 const clock=performance.now(),saved=new Map(),echo=new Map();let tail=Promise.resolve(),validSession=true;
 const store={async get(k){return structuredClone(saved.get(k))},async put(k,v){saved.set(k,structuredClone(v))},
  transaction(fn){const result=tail.then(()=>fn(this));tail=result.catch(()=>{});return result}};
 const gate=new RelayGate({storage:store});
 const env={MYINVEST_ENABLED:'true',MYINVEST_GAS_URL:upstream,MYINVEST_PUBLIC_HOST:host,
  MYINVEST_EXPECTED_METADATA:JSON.stringify(expected),MYINVEST_PUBLIC_MARKET:'true',
  MYINVEST_ACCOUNT_READS:'false',MYINVEST_EXTERNAL_STORE:'false',
  GATE:{idFromName:()=>1,get:()=>({fetch:(url,options)=>{
   const route=new URL(url).pathname==='/'?'acquire':new URL(url).pathname.slice(1);
   assert.ok(['acquire','release'].includes(route));counts[route]++;
   return gate.fetch(new Request(url,options));
  }})}};
 const fetcher=async(url,options)=>{
  const u=new URL(url);
  if(url===upstream){
   assert.equal(options.method,'POST');
   const payload=JSON.parse(options.body);
   let reply;
   if(payload.action==='appVersion'){counts.gasTargetPost++;reply={success:true,...expected}}
   else {assert.equal(payload.action,'sessionInfo');assert.equal(payload.token,token);
    counts.gasSessionPost++;reply={success:validSession}}
   if(!redirected)return res(reply);
   const target='https://script.googleusercontent.com/macros/echo?fixture='+echo.size;
   echo.set(target,reply);return new Response(null,{status:302,headers:{Location:target}});
  }
  if(u.hostname==='script.googleusercontent.com'){
   counts.gasRedirectGet++;assert.equal(options.method,'GET');assert.equal(options.body,undefined);
   assert.deepEqual(options.headers,{Accept:'application/json'});return res(echo.get(url));
  }
  assert.equal(u.hostname,'query1.finance.yahoo.com');
  assert.equal(options.method,'GET');assert.equal(options.body,undefined);assert.ok(!JSON.stringify(options.headers).includes(token));
  const payload=JSON.stringify({chart:{fixture:u.pathname.split('/').at(-1),bars:[100,101,102]}});
  counts.yahooGet++;counts.yahooBytes+=Buffer.byteLength(payload);
  return new Response(payload);
 };
 const handler=createHandler({fetcher});
 const base={Origin:origin,'Content-Type':'application/json','X-MyInvest-Dev-Client':'dashboard-v2-dev',
  'CF-Connecting-IP':'192.0.2.1'};
 const make=(symbol,method='POST')=>new Request('https://'+host+'/api',{method,headers:{...base,
  ...(method==='OPTIONS'?{'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,content-type,x-myinvest-dev-client'}:
    {Authorization:'Bearer '+token})},body:method==='POST'?JSON.stringify({action:'publicFetch',url:providerSymbol(symbol)}):undefined});
 counts.preflight++;assert.equal((await handler(make('SPY','OPTIONS'),env)).status,204);
 for(const symbol of symbols){
  const reply=await handler(make(symbol),env);counts.actions++;
  assert.equal(reply.status,200);assert.equal((await reply.json()).success,true);
 }
 assert.equal(symbols.length,31);
 for(const key of ['actions','gasSessionPost','yahooGet','acquire','release'])assert.equal(counts[key],31);
 assert.equal(counts.gasTargetPost,1);assert.equal(counts.gasRedirectGet,redirected?32:0);
 assert.ok(counts.yahooBytes>0);
 const summary={...counts,upstreamCalls:counts.gasTargetPost+counts.gasSessionPost+counts.gasRedirectGet+counts.yahooGet,
  wallMs:Math.round(performance.now()-clock),realNetworkCalls:0};
 assert.equal(summary.upstreamCalls,redirected?95:63);
 console.log(JSON.stringify(summary));
 // No short-circuit or permission reuse: revoked fixture session must not fetch.
 validSession=false;assert.equal((await handler(make('SPY'),env)).status,401);
 assert.equal(counts.yahooGet,31);assert.equal(counts.gasSessionPost,32);
});
