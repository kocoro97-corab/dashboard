'use strict';
// Dev relay candidate: tradeLedger* reach GAS only with account reads / store on, exact keys,
// write confirmation required. Synthetic upstream only.
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const MOD=path.join(__dirname,'../relay/worker/dev-relay-candidate/active-worker-1fd5de3a.mjs');
const GAS='https://script.google.com/macros/s/SYNTHETIC_TEST_DEPLOYMENT/exec',HOST='relay-test.synthetic.workers.dev';
const expected={freshTestEnvironment:true,testEnvironment:'nh-staging',gatewayVersion:2,storeEngine:'account-store-v2',scriptHash:'1'.repeat(64),sheetHash:'2'.repeat(64),sourceDigest:'3'.repeat(64)};
async function harness(flags){
  const mod=await import(MOD);
  const rows=new Map(),storage={get:async k=>structuredClone(rows.get(k)),put:async(k,v)=>rows.set(k,structuredClone(v)),transaction:async fn=>fn(storage)};
  const actor=new mod.RelayGate({storage},{}),gate={fetch:async(u,o)=>actor.fetch(new Request(u,o))};
  const calls=[];
  const fetcher=async(url,opts)=>{const b=JSON.parse(opts.body);if(url!==GAS)throw Error('public');calls.push(b);
    const v=b.action==='appVersion'?{success:true,...expected}:b.action==='sessionInfo'?{success:true,mustChangePassword:false}:{success:true,echo:b.action};
    return new Response(JSON.stringify(v),{status:200,headers:{'Content-Type':'application/json'}})};
  const handler=mod.createHandler({fetcher});
  const env={MYINVEST_ENABLED:'true',MYINVEST_EXPECTED_METADATA:JSON.stringify(expected),MYINVEST_GAS_URL:GAS,MYINVEST_PUBLIC_HOST:HOST,MYINVEST_PUBLIC_MARKET:'true',MYINVEST_PUBLIC_FUTURES:'true',MYINVEST_ACCOUNT_READS:flags.reads,MYINVEST_EXTERNAL_STORE:flags.store,GATE:{idFromName:()=>1,get:()=>gate}};
  const send=async body=>{const r=await handler(new Request('https://'+HOST+'/api',{method:'POST',headers:{Origin:'https://kocoro97-corab.github.io','X-MyInvest-Dev-Client':'dashboard-v2-dev','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1',Authorization:'Bearer '+'a'.repeat(64)},body:JSON.stringify(body)}),env);return {status:r.status,...(await r.json())}};
  return {send,calls};
}
const row={id:'SYN-1',at:1,listingId:'KR:MOCK',currency:'KRW',side:'BUY',quantity:1,priceMinor:null,grossMinor:'100',feeMinor:null,taxMinor:null};
test('reads and writes are forwarded with exact keys when enabled',async()=>{
  const h=await harness({reads:'true',store:'true'});
  for(const body of [{action:'tradeLedgerState'},{action:'tradeLedgerAll'},{action:'tradeLedgerRead',offset:0,pageSize:25,filters:{side:'ANY'}},{action:'tradeLedgerRead',offset:25,pageSize:25,filters:{},revision:'r'},
    {action:'tradeLedgerSave',trades:[row],expectedRevision:'r0',confirmReplace:true},{action:'tradeLedgerUndo',importId:'imp-12345678',expectedRevision:'r1',confirmReplace:true}]){
    const r=await h.send(body);assert.equal(r.status,200,body.action+' '+JSON.stringify(r));assert.equal(r.echo,body.action);
    const sent=h.calls.at(-1);assert.equal(sent.action,body.action);assert.equal(sent.token,'a'.repeat(64));
  }
});
test('bad shapes and missing confirmation are rejected before GAS',async()=>{
  const h=await harness({reads:'true',store:'true'});
  const bad=[{action:'tradeLedgerSave',trades:[row],expectedRevision:'r0'},{action:'tradeLedgerSave',trades:[row],expectedRevision:'r0',confirmReplace:false},
    {action:'tradeLedgerSave',trades:Array(201).fill(row),expectedRevision:'r0',confirmReplace:true},{action:'tradeLedgerSave',trades:[],expectedRevision:'r0',confirmReplace:true},
    {action:'tradeLedgerRead',offset:0,pageSize:50,filters:{}},{action:'tradeLedgerRead',offset:-1,pageSize:25,filters:{}},{action:'tradeLedgerState',extra:1},{action:'tradeLedgerUndo',importId:'imp-1',confirmReplace:true}];
  for(const body of bad){const before=h.calls.filter(c=>c.action===body.action).length;const r=await h.send(body);assert.ok(r.status>=400,JSON.stringify(body));assert.equal(h.calls.filter(c=>c.action===body.action).length,before)}
});
test('scope flags off block ledger actions',async()=>{
  const h=await harness({reads:'false',store:'false'});
  for(const body of [{action:'tradeLedgerState'},{action:'tradeLedgerSave',trades:[row],expectedRevision:'r0',confirmReplace:true}]){const r=await h.send(body);assert.equal(r.status,403);assert.equal(r.code,'RELAY_SCOPE_BLOCKED')}
});
test('NH execution inquiry is an account read with exact date keys only',async()=>{
  const h=await harness({reads:'true',store:'false'});
  const ok=await h.send({action:'nhTradeExecutions',from:'2026-12-01',to:'2026-12-11'});assert.equal(ok.status,200);assert.equal(ok.echo,'nhTradeExecutions');
  assert.deepEqual(Object.keys(h.calls.at(-1)).sort(),['action','from','stagingBinding','to','token']);
  for(const body of [{action:'nhTradeExecutions',from:'2026-12-11',to:'2026-12-01'},{action:'nhTradeExecutions',from:'20261201',to:'2026-12-11'},{action:'nhTradeExecutions',from:'2026-12-01',to:'2026-12-11',act_no:'1'},{action:'nhTradeExecutions',from:'2026-12-01'}]){
    const before=h.calls.length;const r=await h.send(body);assert.ok(r.status>=400,JSON.stringify(body));assert.equal(h.calls.length,before);
  }
  const off=await harness({reads:'false',store:'false'});const r=await off.send({action:'nhTradeExecutions',from:'2026-12-01',to:'2026-12-11'});assert.equal(r.status,403);
});
test('NH daily bars are an account read with codes and days only',async()=>{
  const h=await harness({reads:'true',store:'false'});
  const ok=await h.send({action:'nhStockDaily',codes:['005930','000660'],days:130});assert.equal(ok.status,200);assert.equal(ok.echo,'nhStockDaily');
  assert.deepEqual(Object.keys(h.calls.at(-1)).sort(),['action','codes','days','stagingBinding','token']);
  const plain=await h.send({action:'nhStockDaily',codes:['005930']});assert.equal(plain.status,200);
  for(const body of [{action:'nhStockDaily',codes:[]},{action:'nhStockDaily',codes:['5930']},{action:'nhStockDaily',codes:['005930','000660','035720','035420','051910','068270']},{action:'nhStockDaily',codes:['005930'],days:1000},{action:'nhStockDaily',codes:['005930'],days:'130'},{action:'nhStockDaily',codes:['005930'],act_no:'1'}]){
    const before=h.calls.length;const r=await h.send(body);assert.ok(r.status>=400,JSON.stringify(body));assert.equal(h.calls.length,before);
  }
  const off=await harness({reads:'false',store:'false'});const r=await off.send({action:'nhStockDaily',codes:['005930']});assert.equal(r.status,403);
});
test('NH 미국 종목 예비 시세는 계좌 읽기 범위에서 정해진 키·종목 수로만 통과한다',async()=>{
  const h=await harness({reads:'true',store:'false'});
  for(const body of [{action:'nhUsQuotes',codes:['AAPL','BRK-B','T','MSFT','NVDA']},{action:'nhUsDaily',codes:['AAPL']},{action:'nhUsDaily',codes:['AAPL'],days:260}]){
    const ok=await h.send(body);assert.equal(ok.status,200,JSON.stringify(ok));assert.equal(ok.echo,body.action);assert.deepEqual(h.calls.at(-1).codes,body.codes);assert.equal(h.calls.at(-1).days,body.days);
  }
  for(const body of [{action:'nhUsQuotes',codes:[]},{action:'nhUsQuotes'},{action:'nhUsQuotes',codes:'AAPL'},{action:'nhUsQuotes',codes:['A','B','C','D','E','F']},{action:'nhUsQuotes',codes:['AAPL','AAPL']},{action:'nhUsQuotes',codes:['aapl']},{action:'nhUsQuotes',codes:['005930']},{action:'nhUsQuotes',codes:['AAPL/x']},
    {action:'nhUsQuotes',codes:['AAPL'],days:5},{action:'nhUsQuotes',codes:['AAPL'],act_no:'1'},{action:'nhUsDaily',codes:['AAPL','MSFT']},{action:'nhUsDaily',codes:['AAPL'],days:4},{action:'nhUsDaily',codes:['AAPL'],days:261},{action:'nhUsDaily',codes:['AAPL'],days:'130'}]){
    const before=h.calls.length;const r=await h.send(body);assert.ok(r.status>=400,JSON.stringify(body));assert.equal(h.calls.length,before,'GAS로 보내지 않음');
  }
  const off=await harness({reads:'false',store:'false'});for(const action of ['nhUsQuotes','nhUsDaily']){const r=await off.send({action,codes:['AAPL']});assert.equal(r.status,403);assert.equal(r.code,'RELAY_SCOPE_BLOCKED')}
});
test('krxStockDaily: 세션 확인 후 D1·KRX 읽기, 허용 키만, 표시 허용이 꺼지면 차단',async()=>{
  const {fakeD1,fakeKrx}=await import('./krx-stock-daily-read.test.mjs');
  const mod=await import(MOD);
  const rows=new Map(),storage={get:async k=>structuredClone(rows.get(k)),put:async(k,v)=>rows.set(k,structuredClone(v)),delete:async k=>rows.delete(k),transaction:async fn=>fn(storage)};
  const actor=new mod.RelayGate({storage},{}),gate={fetch:async(u,o)=>actor.fetch(new Request(u,o))};
  const calls=[];
  const fetcher=async(url,opts)=>{const b=JSON.parse(opts.body);calls.push(b);const v=b.action==='appVersion'?{success:true,...expected}:{success:true,mustChangePassword:false};return new Response(JSON.stringify(v),{status:200,headers:{'Content-Type':'application/json'}})};
  const handler=mod.createHandler({fetcher}),db=fakeD1(),k=fakeKrx(),orig=globalThis.fetch;globalThis.fetch=k.f;
  try{
    const env=on=>({MYINVEST_ENABLED:'true',MYINVEST_EXPECTED_METADATA:JSON.stringify(expected),MYINVEST_GAS_URL:GAS,MYINVEST_PUBLIC_HOST:HOST,MYINVEST_PUBLIC_MARKET:'true',MYINVEST_PUBLIC_FUTURES:'true',MYINVEST_ACCOUNT_READS:'false',MYINVEST_EXTERNAL_STORE:'false',MYINVEST_KRX_DISPLAY_ENABLED:on,KRX_API_KEY:'SYNTHETIC',MARKET_D1:db,GATE:{idFromName:()=>1,get:()=>gate}});
    const send=async(body,on='true')=>{const r=await handler(new Request('https://'+HOST+'/api',{method:'POST',headers:{Origin:'https://kocoro97-corab.github.io','X-MyInvest-Dev-Client':'dashboard-v2-dev','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1',Authorization:'Bearer '+'b'.repeat(64)},body:JSON.stringify(body)}),env(on));return {status:r.status,...(await r.json())}};
    const ok=await send({action:'krxStockDaily',top:3});
    assert.equal(ok.status,200,JSON.stringify(ok));assert.equal(ok.success,true);assert.equal(ok.source,'KRX');assert.equal(ok.rows.length,3);assert.equal(ok.fields[10],'value');
    assert.ok(calls.some(c=>c.action==='sessionInfo'),'세션 확인');assert.ok(calls.every(c=>c.action!=='krxStockDaily'),'GAS로 보내지 않음');
    const n=k.calls.length;const again=await send({action:'krxStockDaily',codes:['100001']});assert.equal(again.rows.length,1);assert.equal(k.calls.length,n);
    for(const body of [{action:'krxStockDaily',top:3,extra:1},{action:'krxStockDaily',top:999},{action:'krxStockDaily',sort:'x'}]){const r=await send(body);assert.ok(r.status>=400,JSON.stringify(body))}
    globalThis.fetch=async()=>new Response('{}',{status:403,headers:{'content-type':'application/json'}});
    const denied=await send({action:'krxStockDaily',tradingDay:'2026-12-09'});
    assert.equal(denied.status,200);assert.equal(denied.success,false);assert.equal(denied.code,'KRX_KEY_DENIED');assert.equal(denied.layer,'krx');
    const off=await send({action:'krxStockDaily'},'false');assert.equal(off.status,403);assert.equal(off.code,'RELAY_SCOPE_BLOCKED');
  }finally{globalThis.fetch=orig}
});
