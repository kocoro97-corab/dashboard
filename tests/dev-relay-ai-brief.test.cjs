'use strict';
// 개발 중계 후보: aiMarketBrief는 공개 시세 허용·KRX 표시 허용이 켜졌을 때만, generate:true 말고 다른 키는 거부, 키 값은 응답에 없다. 가짜 상대만 쓴다.
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const MOD=path.join(__dirname,'../relay/worker/dev-relay-candidate/active-worker-1fd5de3a.mjs');
const GAS='https://script.google.com/macros/s/SYNTHETIC_TEST_DEPLOYMENT/exec',HOST='relay-test.synthetic.workers.dev',KEY='SYNTHETIC-GEMINI-KEY-0123456789';
const expected={freshTestEnvironment:true,testEnvironment:'nh-staging',gatewayVersion:2,storeEngine:'account-store-v2',scriptHash:'1'.repeat(64),sheetHash:'2'.repeat(64),sourceDigest:'3'.repeat(64)};
async function harness(extra={}){
  const mod=await import(MOD);
  const rows=new Map(),storage={get:async k=>structuredClone(rows.get(k)),put:async(k,v)=>rows.set(k,structuredClone(v)),delete:async k=>rows.delete(k),transaction:async fn=>fn(storage)};
  const actor=new mod.RelayGate({storage},{}),gate={fetch:async(u,o)=>actor.fetch(new Request(u,o))};
  const fetcher=async(url,opts)=>{const b=JSON.parse(opts.body);const v=b.action==='appVersion'?{success:true,...expected}:{success:true,mustChangePassword:false};return new Response(JSON.stringify(v),{status:200,headers:{'Content-Type':'application/json'}})};
  const handler=mod.createHandler({fetcher});
  const env={MYINVEST_ENABLED:'true',MYINVEST_EXPECTED_METADATA:JSON.stringify(expected),MYINVEST_GAS_URL:GAS,MYINVEST_PUBLIC_HOST:HOST,MYINVEST_PUBLIC_MARKET:'true',MYINVEST_PUBLIC_FUTURES:'true',MYINVEST_ACCOUNT_READS:'false',MYINVEST_EXTERNAL_STORE:'false',MYINVEST_KRX_DISPLAY_ENABLED:'true',GATE:{idFromName:()=>1,get:()=>gate},...extra};
  return async body=>{const r=await handler(new Request('https://'+HOST+'/api',{method:'POST',headers:{Origin:'https://kocoro97-corab.github.io','X-MyInvest-Dev-Client':'dashboard-v2-dev','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1',Authorization:'Bearer '+'c'.repeat(64)},body:JSON.stringify(body)}),env);return {...(await r.clone().json()),http:r.status,text:await r.text()}};
}
test('키가 없으면 저장본 읽기·생성 모두 꺼짐으로 알린다',async()=>{
  const send=await harness();
  const a=await send({action:'aiMarketBrief'});assert.equal(a.http,200,a.text);assert.equal(a.ai,false);assert.equal(a.brief,null);
  const b=await send({action:'aiMarketBrief',generate:true});assert.equal(b.status,'off');assert.equal(b.reason,'KEY_MISSING');
});
test('키가 있으면 만들고 저장본으로 다시 준다(키 값은 응답에 없음)',async()=>{
  const orig=globalThis.fetch;
  globalThis.fetch=async(url,o)=>String(url).startsWith('https://news.google.com/')?new Response('<rss><item><title>증시 소식</title></item></rss>',{status:200})
    :new Response(JSON.stringify({candidates:[{content:{parts:[{text:'지금 장 한 줄\n- 합성 요약'}]}}]}),{status:200});
  try{
    const send=await harness({GEMINI_API_KEY:KEY});
    const g=await send({action:'aiMarketBrief',generate:true});assert.equal(g.status,'ok',g.text);assert.equal(g.brief.text,'지금 장 한 줄\n- 합성 요약');assert.ok(!g.text.includes(KEY));
    const r=await send({action:'aiMarketBrief'});assert.equal(r.ai,true);assert.equal(r.brief.text,'지금 장 한 줄\n- 합성 요약');
  }finally{globalThis.fetch=orig}
});
test('다른 키·잘못된 값·허용 꺼짐은 막는다',async()=>{
  const send=await harness();
  for(const body of [{action:'aiMarketBrief',generate:false},{action:'aiMarketBrief',generate:'1'},{action:'aiMarketBrief',prompt:'x'}]){const r=await send(body);assert.ok(r.http>=400,JSON.stringify(body))}
  const off=await harness({MYINVEST_KRX_DISPLAY_ENABLED:'false'});const r=await off({action:'aiMarketBrief'});assert.equal(r.http,403);assert.equal(r.code,'RELAY_SCOPE_BLOCKED');
});
