const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('js/transport.js','utf8');
function setup(config){const calls=[],ctx=vm.createContext({URL,location:{protocol:'https:',hostname:'synthetic.example'},MYINVEST_TRANSPORT_CONFIG:config,MYP:()=> 'https://script.google.com/macros/s/SYNTHETIC/exec',LS:()=> 'a'.repeat(64),fetch:async(...args)=>{calls.push(args);return {ok:true,status:200,json:async()=>({success:true,text:'synthetic public data'})}}});vm.runInContext(source,ctx);return {ctx,calls,api:ctx.DashboardTransport}}
test('relay sends credentials only in POST body to explicit endpoint, with no redirects/cookies',async()=>{const f=setup({mode:'relay',endpoint:'https://relay.synthetic.example/api'});await f.api.post({action:'login',user:'synthetic',pass:'SYNTHETIC_PRIVATE_PASSWORD'});assert.equal(f.calls.length,1);const [url,opt]=f.calls[0];assert.equal(url,'https://relay.synthetic.example/api');assert.ok(!url.includes('PRIVATE'));assert.equal(opt.redirect,'error');assert.equal(opt.credentials,'omit');assert.equal(JSON.parse(opt.body).pass,'SYNTHETIC_PRIVATE_PASSWORD')});
test('session travels in bearer header and is removed from client JSON body',async()=>{const f=setup({mode:'relay',endpoint:'https://relay.synthetic.example/api'});await f.api.post({action:'sessionInfo',token:'a'.repeat(64)});assert.equal(f.calls[0][1].headers.Authorization,'Bearer '+'a'.repeat(64));assert.equal(JSON.parse(f.calls[0][1].body).token,undefined)});
test('relay errors never fall back to original GAS endpoint or replay the payload',async()=>{const f=setup({mode:'relay',endpoint:'https://relay.synthetic.example/api'});f.ctx.fetch=async(...args)=>{f.calls.push(args);throw Error('SYNTHETIC_PRIVATE_BODY')};await assert.rejects(f.api.post({action:'login',pass:'synthetic'}));assert.equal(f.calls.length,1);assert.equal(f.calls[0][0],'https://relay.synthetic.example/api')});
test('invalid relay URL blocks before sending any credential',()=>{for(const endpoint of ['http://relay.example/api','https://user:pass@relay.example/api','https://relay.example/api?token=synthetic','https://relay.example/api#token','https://relay.example/other']){const f=setup({mode:'relay',endpoint});assert.throws(()=>f.api.post({action:'login'}),e=>e.code==='RELAY_CONFIG_INVALID');assert.equal(f.calls.length,0)}});
test('HTTP loopback is development-only and cannot be enabled from a Pages origin',()=>{const f=setup({mode:'relay',endpoint:'http://127.0.0.1:9999/api',development:true});assert.throws(()=>f.api.post({action:'login'}));f.ctx.location={protocol:'http:',hostname:'127.0.0.1'};assert.doesNotThrow(()=>f.api.post({action:'appVersion'}))});
test('protected malformed token stops locally and unauthenticated probe remains available',async()=>{const f=setup({mode:'relay',endpoint:'https://relay.synthetic.example/api'});assert.throws(()=>f.api.post({action:'sessionInfo',token:'bad'}),e=>e.code==='AUTH_REQUIRED');await f.api.post({action:'sessionInfo'});assert.equal(f.calls.length,1)});
test('public proxy URL is placed in JSON body, not relay URL query',async()=>{const f=setup({mode:'relay',endpoint:'https://relay.synthetic.example/api'});const r=await f.api.publicRead('https://stock.naver.com/synthetic');assert.equal(await r.text(),'synthetic public data');assert.equal(f.calls[0][0],'https://relay.synthetic.example/api');assert.equal(JSON.parse(f.calls[0][1].body).url,'https://stock.naver.com/synthetic')});
test('legacy direct mode preserves existing plain POST without automatic mode changes',async()=>{const f=setup();await f.api.post({action:'appVersion'});assert.equal(f.calls[0][0],'https://script.google.com/macros/s/SYNTHETIC/exec');assert.equal(f.calls[0][1].headers['Content-Type'],'text/plain;charset=utf-8')});
test('interrupted relay mutation reports uncertain outcome without automatic retry',async()=>{const f=setup({mode:'relay',endpoint:'https://relay.synthetic.example/api'});f.ctx.fetch=async(...args)=>{f.calls.push(args);throw Error('synthetic interrupted network')};await assert.rejects(f.api.post({action:'saveExternalHoldings',token:'a'.repeat(64)}),e=>e.code==='RELAY_WRITE_OUTCOME_UNKNOWN');assert.equal(f.calls.length,1)});
test('public-development access code is only a header and keeps normal referrer privacy',async()=>{const f=setup({mode:'relay',endpoint:'https://relay.synthetic.example/api',devAccessCode:'SYNTHETIC_DEV_ACCESS_ONLY'});await f.api.post({action:'login',user:'synthetic',pass:'SYNTHETIC_PRIVATE_PASSWORD'});const [url,opt]=f.calls[0];assert.equal(opt.headers['X-MyInvest-Dev-Key'],'SYNTHETIC_DEV_ACCESS_ONLY');assert.ok(!url.includes('SYNTHETIC'));assert.ok(!opt.body.includes('ACCESS_ONLY'));assert.equal(opt.referrerPolicy,'strict-origin-when-cross-origin')});
test('invalid development access code blocks before a request',()=>{const f=setup({mode:'relay',endpoint:'https://relay.synthetic.example/api',devAccessCode:'bad'});assert.throws(()=>f.api.post({action:'appVersion'}),e=>e.code==='DEV_ACCESS_REQUIRED');assert.equal(f.calls.length,0)});
test('development marker is sent only from the exact approved development page',async()=>{const f=setup({mode:'relay',endpoint:'https://relay.synthetic.example/api',devAccessCode:'SYNTHETIC_DEV_ACCESS_ONLY',devSession:true});f.ctx.location=new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/');await f.api.post({action:'appVersion'});assert.equal(f.calls[0][1].headers['X-MyInvest-Dev-Client'],'dashboard-v2-dev');assert.equal(f.calls[0][1].referrerPolicy,'strict-origin-when-cross-origin')});
test('another page cannot accidentally label itself as the development client',()=>{for(const url of ['https://kocoro97-corab.github.io/dashboard/','https://other.example/dashboard-v2-dev/','https://kocoro97-corab.github.io/dashboard-v2-dev/?token=synthetic']){const f=setup({mode:'relay',endpoint:'https://relay.synthetic.example/api',devAccessCode:'SYNTHETIC_DEV_ACCESS_ONLY',devSession:true});f.ctx.location=new URL(url);assert.throws(()=>f.api.post({action:'login'}),e=>e.code==='RELAY_CONFIG_INVALID');assert.equal(f.calls.length,0)}});
test('only registered hash routes pass the development client boundary',async()=>{
  for(const hash of ['#/home','#/accounts/ocr','#/market','#token=synthetic','#/home?token=synthetic','#/other']){
    const f=setup({mode:'relay',endpoint:'https://synthetic.trycloudflare.com/api',devSession:true});f.ctx.location=new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/index.html'+hash);f.ctx.AppRouter=require('../js/app-router.js');
    if(f.ctx.AppRouter.validHash(hash)){await f.api.post({action:'appVersion'});assert.equal(f.calls.length,1)}else{assert.throws(()=>f.api.post({action:'appVersion'}),e=>e.code==='RELAY_CONFIG_INVALID');assert.equal(f.calls.length,0)}
  }
});
test('persistent relay endpoint cannot be changed to replay a token elsewhere',()=>{const endpoint='https://relay.synthetic.workers.dev/api',f=setup({mode:'relay',endpoint,persistentRelay:true});f.ctx.MYINVEST_PERSISTENT_RELAY={endpoint};f.ctx.MYINVEST_TRANSPORT_CONFIG.endpoint='https://other.synthetic.workers.dev/api';assert.throws(()=>f.api.post({action:'sessionInfo',token:'a'.repeat(64)}),e=>e.code==='RELAY_CONFIG_INVALID');assert.equal(f.calls.length,0)});
test('persistent login has no developer secret and still omits cookies and redirects',async()=>{const endpoint='https://relay.synthetic.workers.dev/api',f=setup({mode:'relay',endpoint,persistentRelay:true,devSession:true});f.ctx.MYINVEST_PERSISTENT_RELAY={endpoint};f.ctx.location=new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/');await f.api.post({action:'login',user:'synthetic',pass:'SYNTHETIC_PASSWORD'});assert.equal(f.calls[0][1].headers['X-MyInvest-Dev-Key'],undefined);assert.equal(f.calls[0][1].redirect,'error');assert.equal(f.calls[0][1].credentials,'omit')});
test('lost account catalog write response remains uncertain without retry',async()=>{const f=setup({mode:'relay',endpoint:'https://relay.synthetic.workers.dev/api'});f.ctx.fetch=async(...a)=>{f.calls.push(a);throw Error('synthetic')};await assert.rejects(f.api.post({action:'saveExternalAccounts',token:'a'.repeat(64)}),e=>e.code==='RELAY_WRITE_OUTCOME_UNKNOWN');assert.equal(f.calls.length,1)});
test('persistent platform HTML error after a write has uncertain outcome',async()=>{const endpoint='https://relay.synthetic.workers.dev/api',f=setup({mode:'relay',endpoint,persistentRelay:true});f.ctx.MYINVEST_PERSISTENT_RELAY={endpoint};f.ctx.fetch=async()=>new Response('<html>synthetic edge failure</html>',{status:502});await assert.rejects(f.api.post({action:'saveExternalHoldings',token:'a'.repeat(64)}),e=>e.code==='RELAY_WRITE_OUTCOME_UNKNOWN')});
test('persistent known storage conflict response remains readable without retry',async()=>{const endpoint='https://relay.synthetic.workers.dev/api',f=setup({mode:'relay',endpoint,persistentRelay:true});f.ctx.MYINVEST_PERSISTENT_RELAY={endpoint};let count=0;f.ctx.fetch=async()=>{count++;return new Response(JSON.stringify({success:false,code:'STORE_CONFLICT',layer:'storage'}),{headers:{'Content-Type':'application/json'}})};const r=await f.api.post({action:'saveExternalAccounts',token:'a'.repeat(64)});assert.equal((await r.json()).code,'STORE_CONFLICT');assert.equal(count,1)});
test('public read diagnostics retain only known codes and numeric status, never provider messages',async()=>{for(const code of ['RELAY_PUBLIC_URL_DENIED','AUTH_REQUIRED','PRIVATE_TOKEN']){const f=setup({mode:'relay',endpoint:'https://relay.synthetic.workers.dev/api'});f.ctx.fetch=async()=>({ok:false,status:403,json:async()=>({success:false,code,message:'PRIVATE_BODY',url:'PRIVATE_URL'})});await assert.rejects(f.api.publicRead('https://stock.naver.com/synthetic'),e=>{assert.equal(e.code,code==='PRIVATE_TOKEN'?'RELAY_PUBLIC_FAILED':code);assert.equal(e.http,403);assert.ok(!JSON.stringify(e).includes('PRIVATE'));return true});assert.equal(f.calls.length,0)}});

test('private owner auth uses only the pinned reader; market, accounts and OAuth retain primary routing',async()=>{
 const primary='https://myinvest-v2-dev-relay.kocoro97.workers.dev/api',reader='https://myinvest-v2-private-original-preview.kocoro97.workers.dev/api';
 const f=setup({mode:'relay',endpoint:primary,persistentRelay:true,devSession:true,privateBriefings:true});
 f.ctx.location=new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/#/news');f.ctx.AppRouter={validHash:()=>true};f.ctx.MYINVEST_PERSISTENT_RELAY={endpoint:primary};
 f.ctx.MYINVEST_PRIVATE_BRIEFING_RELAY={profile:'isolated-private-original',endpoint:reader};
 for(const action of ['login','privateMorningBriefing','logout','sessionInfo','publicFetch','googleCalendarStatus','nhAccounts','externalHoldings']){
  await f.api.post({action,...(action==='login'?{user:'SYNTHETIC',pass:'SYNTHETIC_PASSWORD'}:{token:'a'.repeat(64)})});
  const [url,options]=f.calls.at(-1);assert.equal(url,['login','logout','privateMorningBriefing'].includes(action)?reader:primary);
  assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');
 }
});
test('login submitted while the private probe runs waits for it and then uses the binding reader',async()=>{
 const primary='https://myinvest-v2-dev-relay.kocoro97.workers.dev/api',reader='https://myinvest-v2-private-original-preview.kocoro97.workers.dev/api';
 let settle;const pending=new Promise(resolve=>{settle=resolve});
 const f=setup({mode:'relay',endpoint:primary,persistentRelay:true,devSession:true,privateBriefings:false,privateProbePending:pending});
 f.ctx.location=new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/');f.ctx.AppRouter={validHash:()=>true};f.ctx.MYINVEST_PERSISTENT_RELAY={endpoint:primary};
 f.ctx.MYINVEST_PRIVATE_BRIEFING_RELAY={profile:'isolated-private-original',endpoint:reader};
 const login=f.api.post({action:'login',user:'SYNTHETIC',pass:'SYNTHETIC_PASSWORD'});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(f.calls.length,0);
 f.ctx.MYINVEST_TRANSPORT_CONFIG.privateBriefings=true;settle();await login;
 assert.equal(f.calls.length,1);assert.equal(f.calls[0][0],reader);
 // A settled or failed probe leaves login on the primary relay as before.
 const g=setup({mode:'relay',endpoint:primary,persistentRelay:true,devSession:true,privateBriefings:false,privateProbePending:Promise.reject(Error('synthetic'))});
 g.ctx.location=new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/');g.ctx.AppRouter={validHash:()=>true};g.ctx.MYINVEST_PERSISTENT_RELAY={endpoint:primary};
 await g.api.post({action:'login',user:'SYNTHETIC',pass:'SYNTHETIC_PASSWORD'});assert.equal(g.calls[0][0],primary);
});
test('private capability probe cannot replay credentials or use a caller-selected endpoint',async()=>{
 const primary='https://myinvest-v2-dev-relay.kocoro97.workers.dev/api',reader='https://myinvest-v2-private-original-preview.kocoro97.workers.dev/api';
 const f=setup({mode:'relay',endpoint:primary,persistentRelay:true,devSession:true,privateBriefings:false});
 f.ctx.location=new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/');f.ctx.MYINVEST_PERSISTENT_RELAY={endpoint:primary};
 f.ctx.MYINVEST_PRIVATE_BRIEFING_RELAY={profile:'isolated-private-original',endpoint:reader};
 await f.api.post({action:'appVersion'},{privateBriefingProbe:true});assert.equal(f.calls[0][0],reader);
 assert.throws(()=>f.api.post({action:'privateMorningBriefing',token:'a'.repeat(64)}),e=>e.code==='PRIVATE_BRIEFING_UNAVAILABLE');
 assert.throws(()=>f.api.post({action:'appVersion',token:'a'.repeat(64)},{privateBriefingProbe:true}));
 assert.throws(()=>f.api.post({action:'login',pass:'SYNTHETIC_PASSWORD'},{privateBriefingProbe:true}));
 f.ctx.MYINVEST_PRIVATE_BRIEFING_RELAY.endpoint='https://unapproved.synthetic.workers.dev/api';
 assert.throws(()=>f.api.post({action:'appVersion'},{privateBriefingProbe:true}),e=>e.code==='RELAY_CONFIG_INVALID');
 assert.equal(f.calls.length,1);
});

test('development transport separates pre-response rejection and interrupted body without raw data',async()=>{
 const endpoint='https://myinvest-v2-dev-relay.kocoro97.workers.dev/api';
 const f=setup({mode:'relay',endpoint,devSession:true,persistentRelay:true,publicMarket:true}),rows=[];
 f.ctx.location=new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/#/home');
 f.ctx.AppRouter={validHash:hash=>hash==='#/home'};
 f.ctx.MYINVEST_PERSISTENT_RELAY={endpoint};f.ctx.DevelopmentDiagnostics={note:x=>rows.push(x)};
 const input={action:'publicFetch',url:'https://polling.finance.naver.com/api/realtime/domestic/index/KOSPI',token:'a'.repeat(64)};
 f.ctx.fetch=async()=>{throw new TypeError('private-canary')};
 await assert.rejects(f.api.post(input),/private-canary/);
 f.ctx.fetch=async()=>({status:200,arrayBuffer:async()=>{},clone:()=>({arrayBuffer:async()=>{throw new TypeError('private-body')}})});
 await assert.rejects(f.api.post(input),/private-body/);
 assert.deepEqual(JSON.parse(JSON.stringify(rows)),[
 {source:'transport',layer:'browser',code:'FRONTEND_NETWORK',http:null,context:'public/relay-no-response'},
 {source:'transport',layer:'browser',code:'FRONTEND_NETWORK',http:200,context:'public/relay-body-interrupted'}]);
});

test('identical daily chart follows market → sectors → stocks without replay; prior consumers cannot receive it',async()=>{
 const endpoint='https://relay.synthetic.workers.dev/api';
 const f=setup({mode:'relay',endpoint,persistentRelay:true,devSession:true,publicMarket:true});
 f.ctx.MYINVEST_PERSISTENT_RELAY={endpoint};
 f.ctx.location=new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/#/market');f.ctx.AppRouter={validHash:h=>['#/market','#/sectors','#/stocks'].includes(h)};
 const controllers=Array.from({length:3},()=>new AbortController());
 const url='https://query1.finance.yahoo.com/v8/finance/chart/005930.KS?interval=1d&range=1y';
 let finish;
 f.ctx.fetch=(...args)=>{f.calls.push(args);return new Promise(resolve=>{finish=resolve})};
 const prior=f.api.publicRead(url,{signal:controllers[0].signal});
 const priorRejected=assert.rejects(prior,e=>e.code==='READ_CANCELLED');
 await new Promise(r=>setImmediate(r));
 assert.equal(f.calls.length,1);
 f.ctx.location.hash='#/sectors';
 f.api.cancelReads({keepSharedPublic:true,destinationPage:'sectors'});
 controllers[0].abort();
 const theme=f.api.publicRead(url,{signal:controllers[1].signal});
 const themeRejected=assert.rejects(theme,e=>e.code==='READ_CANCELLED');
 f.ctx.location.hash='#/stocks';
 f.api.cancelReads({keepSharedPublic:true,destinationPage:'stocks'});
 controllers[1].abort();
 const stock=f.api.publicRead(url,{signal:controllers[2].signal});
 finish({ok:true,status:200,json:async()=>({success:true,text:'verified-by-consumer'})});
 await Promise.all([priorRejected,themeRejected]);
 assert.equal(await (await stock).text(),'verified-by-consumer');
 assert.equal(f.calls.length,1);assert.equal(f.api.readState().sharedJoins,2);
});

test('daily chart sharing does not survive session invalidation or start an aborted queued read',async()=>{
 const endpoint='https://relay.synthetic.workers.dev/api';
 const f=setup({mode:'relay',endpoint,persistentRelay:true,devSession:true,publicMarket:true});
 f.ctx.MYINVEST_PERSISTENT_RELAY={endpoint};f.ctx.location=new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/#/market');f.ctx.AppRouter={validHash:h=>['#/market','#/sectors','#/stocks'].includes(h)};
 const chart=s=>'https://query1.finance.yahoo.com/v8/finance/chart/'+s+'?interval=1d&range=1y';
 const finish=[];f.ctx.fetch=(...args)=>{f.calls.push(args);return new Promise(r=>finish.push(r))};
 const a=f.api.publicRead(chart('SPY')), b=f.api.publicRead(chart('AAPL'));
 const checkA=assert.rejects(a),checkB=assert.rejects(b);
 const controller=new AbortController(),c=f.api.publicRead(chart('MSFT'),{signal:controller.signal});
 const checkC=assert.rejects(c,e=>e.code==='READ_CANCELLED');
 controller.abort();
 await new Promise(r=>setImmediate(r));assert.equal(f.calls.length,2);
 f.api.cancelReads();
 for(const done of finish)done({ok:true,status:200,json:async()=>({success:true,text:'old-session'})});
 await Promise.all([checkA,checkB,checkC]);
 await new Promise(r=>setImmediate(r));assert.equal(f.calls.length,2);
});

test('explicit daily refresh does not join an earlier ordinary read',async()=>{
 const endpoint='https://relay.synthetic.workers.dev/api';
 const f=setup({mode:'relay',endpoint,persistentRelay:true,devSession:true,publicMarket:true});
 f.ctx.MYINVEST_PERSISTENT_RELAY={endpoint};
 f.ctx.location=new URL('https://kocoro97-corab.github.io/dashboard-v2-dev/#/stocks');f.ctx.AppRouter={validHash:()=>true};
 const url='https://query1.finance.yahoo.com/v8/finance/chart/005930.KS?interval=1d&range=1y';
 const resolve=[];f.ctx.fetch=(...args)=>{f.calls.push(args);return new Promise(r=>resolve.push(r))};
 const a=f.api.publicRead(url),b=f.api.publicRead(url,{dailyForce:true});
 await new Promise(r=>setImmediate(r));assert.equal(f.calls.length,2);
 resolve.forEach((done,i)=>done({ok:true,status:200,json:async()=>({success:true,text:String(i)})}));
 assert.equal(await (await a).text(),'0');assert.equal(await (await b).text(),'1');
});
