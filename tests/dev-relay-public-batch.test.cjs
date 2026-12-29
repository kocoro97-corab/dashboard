'use strict';
// Dev relay candidate (relay/worker/dev-relay-candidate, from the deployed 27-module snapshot):
// publicFetchBatch and the A01 short contract-name rule. Synthetic upstreams only.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const DIR=path.join(__dirname,'../relay/worker/dev-relay-candidate'),SNAP=path.join(__dirname,'../relay/worker/krx-deployed-snapshot');
const MOD=path.join(DIR,'active-worker-1fd5de3a.mjs');
const GAS='https://script.google.com/macros/s/SYNTHETIC_TEST_DEPLOYMENT/exec',HOST='relay-test.synthetic.workers.dev';
const expected={freshTestEnvironment:true,testEnvironment:'nh-staging',gatewayVersion:2,storeEngine:'account-store-v2',scriptHash:'1'.repeat(64),sheetHash:'2'.repeat(64),sourceDigest:'3'.repeat(64)};
const NEWS='https://news.google.com/rss/search?q='+encodeURIComponent('코스피 OR 증시 OR 나스닥 when:2d')+'&hl=ko&gl=KR&ceid=KR:ko';
const U={kospi:'https://polling.finance.naver.com/api/realtime/domestic/index/KOSPI',kosdaq:'https://polling.finance.naver.com/api/realtime/domestic/index/KOSDAQ',
  world:'https://stock.naver.com/api/polling/worldstock/index?reutersCodes=.INX,.IXIC',bond:'https://stock.naver.com/api/securityService/marketindex/majors/bond',
  rpc:'https://stock.naver.com/api/securityService/marketindex/majors/rpc',es:'https://query1.finance.yahoo.com/v8/finance/chart/ES%3DF?interval=1d&range=1d',
  nq:'https://query1.finance.yahoo.com/v8/finance/chart/NQ%3DF?interval=1d&range=1d',ym:'https://query1.finance.yahoo.com/v8/finance/chart/YM%3DF?interval=1d&range=1d',news:NEWS};

async function harness({upstream=()=>({status:200,body:'{}'}),session=()=>true,advertiseNews=false,delay=()=>0}={}){
  const mod=await import(MOD);
  const rows=new Map(),storage={get:async k=>structuredClone(rows.get(k)),put:async(k,v)=>rows.set(k,structuredClone(v)),transaction:async fn=>fn(storage)};
  const actor=new mod.RelayGate({storage},{}),gateCalls=[];
  const gate={fetch:async(u,o)=>{if(String(u).endsWith('/acquire'))gateCalls.push(JSON.parse(o.body));return actor.fetch(new Request(u,o))}};
  const calls=[],live={now:0,max:0,byHost:{},maxByHost:{}};
  const fetcher=async(url,opts)=>{
    if(url===GAS){const b=JSON.parse(opts.body);calls.push(b.action);
      const v=b.action==='appVersion'?{success:true,...expected,...(advertiseNews?{developmentNewsRss:1}:{})}:b.action==='sessionInfo'?{success:session(),mustChangePassword:false}:b.action==='devNewsRss'?{success:true,body:'<rss>gas</rss>'}:b.action==='nhQuotes'?upstream(b):{success:false};
      return new Response(JSON.stringify(v),{status:200,headers:{'Content-Type':'application/json'}})}
    const host=new URL(url).hostname;calls.push('public:'+host);
    live.now++;live.max=Math.max(live.max,live.now);live.byHost[host]=(live.byHost[host]||0)+1;live.maxByHost[host]=Math.max(live.maxByHost[host]||0,live.byHost[host]);
    try{const d=delay(url);if(d)await new Promise(r=>setTimeout(r,d));const r=upstream(url);return new Response(r.body,{status:r.status})}
    finally{live.now--;live.byHost[host]--}
  };
  const handler=mod.createHandler({fetcher});
  const env={MYINVEST_ENABLED:'true',MYINVEST_EXPECTED_METADATA:JSON.stringify(expected),MYINVEST_GAS_URL:GAS,MYINVEST_PUBLIC_HOST:HOST,MYINVEST_PUBLIC_MARKET:'true',MYINVEST_PUBLIC_FUTURES:'true',MYINVEST_ACCOUNT_READS:'false',MYINVEST_EXTERNAL_STORE:'false',GATE:{idFromName:()=>1,get:()=>gate}};
  let ip=0;
  const send=async(body,token='a'.repeat(64),sameIp=true)=>{
    const r=await handler(new Request('https://'+HOST+'/api',{method:'POST',headers:{Origin:'https://kocoro97-corab.github.io','X-MyInvest-Dev-Client':'dashboard-v2-dev','Content-Type':'application/json','CF-Connecting-IP':sameIp?'192.0.2.1':'192.0.2.'+(++ip%200+2),...(token&&!['appVersion','login'].includes(body.action)?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)}),env);
    return {status:r.status,timing:r.headers.get('Server-Timing'),...(await r.json())};
  };
  return {mod,send,calls,gateCalls,live,rows};
}

test('candidate = deployed snapshot except the reviewed relay entry module',()=>{
  const sums=fs.readFileSync(path.join(SNAP,'DEPLOYED_SHA256SUMS'),'utf8').trim().split('\n').map(l=>l.split(/\s+/)[1]);
  const changed=sums.filter(n=>{const a=fs.readFileSync(path.join(DIR,n)),b=fs.readFileSync(path.join(SNAP,n));return !a.equals(b)});
  // 2026-12-12: 종목 저장 예약 작업(runStockStore)을 붙이려고 예약 진입점도 바뀜(검토 대상 2개).
  // 2026-12-30: 2027년 일정과 이용기간 갱신 값 하나(krx-publication-policy), 밀린 종가 채우기(due-loader, pilot-host).
  assert.deepEqual(changed.sort(),['active-worker-1fd5de3a.mjs','myinvest-index-close-worker-local/worker/krx-pilot-entry-candidate.mjs',
   'myinvest-index-close-worker-local/krx-publication-policy.mjs','myinvest-index-close-worker-local/krx-close-due-loader.mjs','myinvest-index-close-worker-local/worker/krx-pilot-host.mjs'].sort());
});
test('appVersion advertises the batch only with public market reads on',async()=>{
  const h=await harness();const r=await h.send({action:'appVersion'});
  assert.equal(r.developmentPublicBatchVersion,1);assert.equal(r.developmentPublicBatchMax,12);
});
test('batch: one session check, one gate lease counted as N units, per-URL results in request order',async()=>{
  const h=await harness({upstream:url=>({status:200,body:'body:'+url})});
  const urls=[U.kospi,U.kosdaq,U.world,U.es];
  const r=await h.send({action:'publicFetchBatch',urls},'f'.repeat(64));
  assert.equal(r.status,200);assert.equal(r.success,true);
  assert.deepEqual(r.items.map(x=>[x.url,x.ok,x.text,x.source]),urls.map(u=>[u,true,'body:'+u,'direct']));
  assert.ok(r.items.every(x=>!Number.isNaN(Date.parse(x.receivedAt))));
  assert.equal(h.calls.filter(x=>x==='sessionInfo').length,1);
  const acq=h.gateCalls.filter(x=>x.units!==undefined);assert.equal(acq.length,1);assert.equal(acq[0].units,4);
  assert.match(r.timing,/batch;desc=n4;dur=\d+/);
});
test('batch: partial failure keeps the other results; upstream status surfaced per item',async()=>{
  const h=await harness({upstream:url=>url===U.bond?{status:503,body:'x'}:url===U.rpc?{status:302,body:''}:{status:200,body:'ok'}});
  const r=await h.send({action:'publicFetchBatch',urls:[U.kospi,U.bond,U.rpc,U.es]});
  assert.equal(r.success,true);
  assert.deepEqual(r.items.map(x=>[x.ok,x.code||null,x.upstreamHttp||null]),[[true,null,null],[false,'RELAY_PUBLIC_FAILED',503],[false,'RELAY_REDIRECT_DENIED',null],[true,null,null]]);
});
test('batch: per-provider parallelism and global cap are enforced',async()=>{
  const h=await harness({delay:()=>30});
  const urls=[U.kospi,U.kosdaq,U.world,U.bond,U.rpc,U.es,U.nq,U.ym];
  const r=await h.send({action:'publicFetchBatch',urls});assert.ok(r.items.every(x=>x.ok));
  assert.ok(h.live.max<=6,'global '+h.live.max);assert.ok((h.live.maxByHost['query1.finance.yahoo.com']||0)<=2);
  assert.ok((h.live.maxByHost['stock.naver.com']||0)<=3);assert.ok(h.live.max>=4,'actually parallel: '+h.live.max);
});
test('batch: news goes through the TEST GAS when advertised and records its source',async()=>{
  const h=await harness({advertiseNews:true});
  const r=await h.send({action:'publicFetchBatch',urls:[U.news,U.kospi]});
  assert.deepEqual(r.items.map(x=>[x.ok,x.source]),[[true,'gas'],[true,'direct']]);assert.equal(r.items[0].text,'<rss>gas</rss>');
});
test('batch: total size cap fails only the item that would exceed it',async()=>{
  const big='x'.repeat(1900*1024);
  const h=await harness({upstream:()=>({status:200,body:big}),delay:url=>[U.kospi,U.kosdaq,U.world].indexOf(url)*20});
  const r=await h.send({action:'publicFetchBatch',urls:[U.kospi,U.kosdaq,U.world]});
  assert.deepEqual(r.items.map(x=>x.ok?'ok':x.code),['ok','ok','RELAY_RESPONSE_TOO_LARGE']);
});
test('batch: the deadline returns finished items and fails only unfinished ones',async()=>{
  const src=fs.readFileSync(MOD,'utf8');assert.match(src,/PUBLIC_BATCH_DEADLINE = 22e3/);
  // Shorten the deadline in a copy of the module for the test.
  const tmp=path.join(DIR,'.deadline-test-'+process.pid+'.mjs');
  fs.writeFileSync(tmp,src.replace('PUBLIC_BATCH_DEADLINE = 22e3','PUBLIC_BATCH_DEADLINE = 150'));
  try{
    const mod=await import(tmp),marks=[];
    const fetcher=async(url,opts)=>{if(url===GAS){const b=JSON.parse(opts.body);return new Response(JSON.stringify(b.action==='appVersion'?{success:true,...expected}:{success:true,mustChangePassword:false}),{status:200,headers:{'Content-Type':'application/json'}})}
      if(url===U.kosdaq)await new Promise(r=>setTimeout(r,600));return new Response('fast',{status:200})};
    const g=mod.createGateway({upstream:GAS,expected},fetcher,{},null,marks);await g.verify();
    const items=await g.publicBatch([U.kospi,U.kosdaq,U.world],'b'.repeat(64));
    assert.deepEqual(items.map(x=>x.ok?'ok':x.code),['ok','RELAY_UPSTREAM_NETWORK','ok']);
  }finally{fs.rmSync(tmp,{force:true})}
});
test('batch: strict request shape and allow-list; any bad URL refuses the whole batch before any read',async()=>{
  const h=await harness();
  const bad=[{urls:[]},{urls:Array(13).fill(0).map((_,i)=>U.kospi+'?x='+i)},{urls:[U.kospi,U.kospi]},{urls:[U.kospi],extra:1},{urls:'x'}];
  for(const b of bad){const r=await h.send({action:'publicFetchBatch',...b});assert.equal(r.success,false,JSON.stringify(b));assert.ok([400,403].includes(r.status))}
  const r=await h.send({action:'publicFetchBatch',urls:[U.kospi,'https://evil.example/api']});assert.equal(r.status,403);assert.equal(r.code,'RELAY_PUBLIC_URL_DENIED');
  assert.equal(h.calls.filter(x=>x.startsWith('public:')).length,0);
});
test('batch: no session, no reads; failed session checks are never reused',async()=>{
  let ok=false;const h=await harness({session:()=>ok});
  const T='d'.repeat(64);const r=await h.send({action:'publicFetchBatch',urls:[U.kospi,U.kosdaq]},T);assert.equal(r.status,401);assert.equal(r.code,'AUTH_REQUIRED');
  assert.equal(h.calls.filter(x=>x.startsWith('public:')).length,0);
  const r2=await h.send({action:'publicFetchBatch',urls:[U.kospi]},null);assert.equal(r2.status,401);
  ok=true;assert.equal((await h.send({action:'publicFetchBatch',urls:[U.kospi]},T)).success,true);
});
test('gate: a batch spends its URL count from the per-minute caps; single reads unchanged',async()=>{
  const h=await harness();
  for(let i=0;i<10;i++)assert.equal((await h.send({action:'publicFetchBatch',urls:[U.kospi,U.kosdaq,U.world,U.bond,U.rpc,U.es,U.nq,U.ym,U.news,U.kospi+'x'].slice(0,9).concat([])})).success,true);
  // 10 batches x 9 units = 90 of the 120 per-IP budget; three more single-unit-equivalent batches of 9 exceed it.
  const statuses=[];for(let i=0;i<4;i++)statuses.push((await h.send({action:'publicFetchBatch',urls:[U.kospi,U.kosdaq,U.world,U.bond,U.rpc,U.es,U.nq,U.ym,U.news]})).status);
  assert.deepEqual(statuses,[200,200,200,429]);
  const actor=new h.mod.RelayGate({storage:{get:async()=>undefined,put:async()=>{},transaction:async fn=>fn({get:async()=>undefined,put:async()=>{}})}},{});
  for(const units of [0,13,1.5,'2'])assert.equal((await actor.fetch(new Request('https://gate/acquire',{method:'POST',body:JSON.stringify({ipHash:'c'.repeat(64),login:false,units})}))).status,400);
  assert.equal((await actor.fetch(new Request('https://gate/acquire',{method:'POST',body:JSON.stringify({ipHash:'c'.repeat(64),login:true,units:2})}))).status,400,'login never batched');
});
test('single publicFetch keeps its exact behavior (same session reuse, marks and errors)',async()=>{
  const h=await harness({upstream:url=>url===U.bond?{status:503,body:'x'}:{status:200,body:'one'}});
  const T='e'.repeat(64);const a=await h.send({action:'publicFetch',url:U.kospi},T);assert.deepEqual([a.status,a.success,a.text],[200,true,'one']);
  const b=await h.send({action:'publicFetch',url:U.bond},T);assert.deepEqual([b.status,b.code,b.upstreamHttp],[502,'RELAY_PUBLIC_FAILED',503]);
  assert.equal(h.calls.filter(x=>x==='sessionInfo').length,1);assert.match(a.timing,/src;dur=\d+/);
  assert.equal(h.gateCalls.every(x=>x.units===undefined),true);
});
test('A01 short NH name passes the relay re-check only when YYMM matches the expiry; A06 unchanged',async()=>{
  const day=new Date(Date.now()+9*36e5);const y=day.getUTCFullYear()+1;const expiry=y+'0311',yymm=String(y).slice(2)+'03',code='A01'+(y%10)+'3000';
  const q=(name,over={})=>({success:true,data:{k3:{p:400,prev:399,basis:1,code,name,t:'09:10:00',expiry,contractVerified:true,observedAt:Date.now()-1000,...over}},errors:{}});
  let reply=q('선물 '+yymm+'월(kp)');const h=await harness({upstream:()=>reply});
  const items=[{k:'k3',t:'fut',c:'A01'}];
  for(const name of ['선물 '+yymm+'월(kp)','선물'+yymm+'월kp','선물 '+yymm+'월[KP]','코스피200 F '+String(y)+'03']){reply=q(name);const r=await h.send({action:'nhQuotes',items});assert.equal(r.data.k3?.name,'코스피200 선물',name);assert.equal(r.data.k3.p,400)}
  const other=String(y).slice(2)+'06';
  for(const name of ['선물 '+other+'월(kp)','선물 '+yymm+'월(kq)','선물 '+yymm+'월(kp','미니선물 '+yymm+'월(kp)','선물 '+yymm+'월']){reply=q(name);const r=await h.send({action:'nhQuotes',items});assert.equal(r.data.k3,undefined,name);assert.equal(r.errors.k3,'NH_CONTRACT_NAME',name)}
  reply=q('선물 '+yymm+'월(kp)',{contractVerified:false});assert.equal((await h.send({action:'nhQuotes',items})).errors.k3,'NH_NO_PRICE','other checks unchanged');
  reply={success:true,data:{},errors:{k3:'NH_CONTRACT_CODE'}};assert.equal((await h.send({action:'nhQuotes',items})).errors.k3,'NH_CONTRACT_CODE');
  // A06 never accepts the kp short form.
  reply={success:true,data:{k4:{p:1100,prev:1101,basis:0,code:'A06'+(y%10)+'3000',name:'선물 '+yymm+'월(kp)',t:'09:10:00',expiry,contractVerified:true,observedAt:Date.now()-1000}},errors:{}};
  const r=await h.send({action:'nhQuotes',items:[{k:'k4',t:'fut',c:'A06'}]});assert.equal(r.data.k4,undefined);assert.equal(r.errors.k4,'NH_CONTRACT_NAME');
});
test('다음 국내 종목 일봉 주소는 limit 5~260·adjusted=true만 허용',async()=>{
  const h=await harness({upstream:url=>({status:200,body:JSON.stringify({data:[{date:'2026-12-11 00:00:00',tradePrice:70000}]})})});
  for(const url of ['https://finance.daum.net/api/charts/A005930/days?limit=130&adjusted=true','https://finance.daum.net/api/charts/A0080G0/days?limit=5&adjusted=true'.replace('A0080G0','A0080G0'.slice(0,7)),'https://finance.daum.net/api/charts/A000660/days?limit=260&adjusted=true']){
    const ok=await h.send({action:'publicFetch',url});assert.equal(ok.status,200,url+' '+JSON.stringify(ok));
  }
  for(const url of ['https://finance.daum.net/api/charts/A005930/days?limit=261&adjusted=true','https://finance.daum.net/api/charts/A005930/days?limit=4&adjusted=true','https://finance.daum.net/api/charts/A005930/days?limit=130','https://finance.daum.net/api/charts/A005930/days?limit=130&adjusted=false','https://finance.daum.net/api/charts/A005930/days?limit=130&adjusted=true&x=1','https://finance.daum.net/api/charts/A005930/minutes?limit=130&adjusted=true','https://finance.daum.net/api/charts/005930/days?limit=130&adjusted=true']){
    const r=await h.send({action:'publicFetch',url});assert.equal(r.status,403,url);assert.equal(r.code,'RELAY_PUBLIC_URL_DENIED');
  }
});
test('다음 국내 종목 현재가 주소만 허용(쿼리·다른 경로 거부)',async()=>{
  const h=await harness({upstream:url=>({status:200,body:JSON.stringify({symbolCode:'A005930',tradePrice:70000,prevClosingPrice:69000})})});
  const ok=await h.send({action:'publicFetch',url:'https://finance.daum.net/api/quotes/A005930'});
  assert.equal(ok.status,200,JSON.stringify(ok));assert.match(ok.text,/A005930/);
  for(const url of ['https://finance.daum.net/api/quotes/A005930?summary=false','https://finance.daum.net/api/quotes/005930','https://finance.daum.net/api/quotes/A00593','https://finance.daum.net/api/trader/ranks']){
    const r=await h.send({action:'publicFetch',url});assert.equal(r.status,403,url);assert.equal(r.code,'RELAY_PUBLIC_URL_DENIED');
  }
});
test('네이버 미국 종목 예비 주소는 현재가·일봉 두 모양만 허용하고 화면이 만드는 주소와 맞는다',async()=>{
  const h=await harness({upstream:url=>({status:200,body:'{}'})}),Q=require('../js/us-quote-v1.js');
  const made=[['AAPL',{exchange:'NASDAQ'}],['BRK-B',{exchange:'NYSE'}],['QQQ',{exchange:'NASDAQ',type:'ETF'}],['ABCD']].flatMap(([s,r])=>Q.naverCodes(s,r)).flatMap(x=>[Q.naverQuoteUrl(x),Q.naverDailyUrl(x)]);
  assert.ok(made.length>=12);for(const url of made)assert.equal((await h.send({action:'publicFetch',url})).status,200,url);
  const B='https://api.stock.naver.com',D=B+'/chart/foreign/item/AAPL.O/day';
  for(const url of [B+'/stock/AAPL.O/basic?x=1',B+'/stock/AAPL.O',B+'/stock/aapl.O/basic',B+'/stock/AAPL.T/basic',B+'/stock/AAPL.O/finance',B+'/index/AAPL.O/basic',B+'/stock/../x/basic',D,D+'?startDateTime=202512220000',D+'?startDateTime=202612220000&endDateTime=202512220000',
    D+'?startDateTime=202512220000&endDateTime=202612230000&x=1',D+'?startDateTime=202512229999&endDateTime=202612230000',B+'/chart/foreign/item/AAPL.O/minute?startDateTime=202512220000&endDateTime=202612230000','http://api.stock.naver.com/stock/AAPL.O/basic','https://api.stock.naver.com.evil.example/stock/AAPL.O/basic']){
    const r=await h.send({action:'publicFetch',url});assert.equal(r.status,403,url);assert.equal(r.code,'RELAY_PUBLIC_URL_DENIED');
  }
});
