'use strict';
// 개발 중계 후보: 입출금 장부·형식 패턴 읽기·저장은 계좌 읽기·저장 허용이 켜졌을 때만, 정해진 키만, 저장 확인 필수. 가짜 상대만 쓴다.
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
const ev={id:'xf:SYN:1',at:1,kind:'DIVIDEND',currency:'KRW',amountMinor:'100',listingId:null,label:'합성'};
const pat={id:'u-abcdef',kind:'file',type:'trade',headers:['일자'],map:{date:'일자'},rules:{},updatedAt:1};
test('입출금 장부·형식 패턴은 정해진 키로만 GAS에 간다',async()=>{
  const h=await harness({reads:'true',store:'true'});
  for(const body of [{action:'cashLedgerState'},{action:'cashLedgerAll'},{action:'cashLedgerSave',events:[ev],expectedRevision:'r0',confirmReplace:true},
    {action:'cashLedgerUndo',importId:'cim-12345678',expectedRevision:'r1',confirmReplace:true},{action:'importPatternsRead'},{action:'importPatternsSave',patterns:[pat],expectedRevision:'none',confirmReplace:true}]){
    const r=await h.send(body);assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.echo,body.action);
    assert.deepEqual(Object.keys(h.calls.at(-1)).sort(),[...Object.keys(body),'stagingBinding','token'].sort());
  }
});
test('모양이 틀리거나 저장 확인이 없으면 GAS 전에 막는다',async()=>{
  const h=await harness({reads:'true',store:'true'});
  for(const body of [{action:'cashLedgerSave',events:[ev],expectedRevision:'r0'},{action:'cashLedgerSave',events:[],expectedRevision:'r0',confirmReplace:true},
    {action:'cashLedgerSave',events:Array(201).fill(ev),expectedRevision:'r0',confirmReplace:true},{action:'cashLedgerUndo',importId:'cim-1',confirmReplace:true},
    {action:'cashLedgerState',extra:1},{action:'importPatternsSave',patterns:{},expectedRevision:'none',confirmReplace:true},
    {action:'importPatternsSave',patterns:Array(31).fill(pat),expectedRevision:'none',confirmReplace:true},{action:'importPatternsSave',patterns:[pat],expectedRevision:'none',confirmReplace:false}]){
    const before=h.calls.length;const r=await h.send(body);assert.ok(r.status>=400,JSON.stringify(body));assert.equal(h.calls.length,before);
  }
});
test('허용이 꺼지면 막힌다',async()=>{
  const h=await harness({reads:'false',store:'false'});
  for(const body of [{action:'cashLedgerAll'},{action:'importPatternsRead'},{action:'cashLedgerSave',events:[ev],expectedRevision:'r0',confirmReplace:true}]){const r=await h.send(body);assert.equal(r.status,403);assert.equal(r.code,'RELAY_SCOPE_BLOCKED')}
});
