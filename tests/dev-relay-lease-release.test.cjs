'use strict';
// 폰이 응답 전에 연결을 끊어도 중계가 마저 실행돼 자리(lease)를 돌려주는지 확인한다. 가짜 상대만 쓴다.
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const FILE=path.join(__dirname,'../relay/worker/dev-relay-candidate/active-worker-1fd5de3a.mjs');
const HOST='relay-test.synthetic.workers.dev',expected={freshTestEnvironment:true,testEnvironment:'nh-staging',gatewayVersion:2,storeEngine:'account-store-v2',scriptHash:'1'.repeat(64),sheetHash:'2'.repeat(64),sourceDigest:'3'.repeat(64)};
async function harness(fetcher){
 const mod=await import(FILE),rows=new Map(),storage={get:async k=>structuredClone(rows.get(k)),put:async(k,v)=>rows.set(k,structuredClone(v)),delete:async k=>rows.delete(k),transaction:async fn=>fn(storage)};
 const actor=new mod.RelayGate({storage},{}),gate={fetch:async(u,o)=>actor.fetch(new Request(u,o))};
 const env={MYINVEST_ENABLED:'true',MYINVEST_EXPECTED_METADATA:JSON.stringify(expected),MYINVEST_GAS_URL:'https://script.google.com/macros/s/SYNTHETIC_TEST_DEPLOYMENT/exec',MYINVEST_PUBLIC_HOST:HOST,MYINVEST_PUBLIC_MARKET:'true',MYINVEST_PUBLIC_FUTURES:'true',MYINVEST_ACCOUNT_READS:'false',MYINVEST_EXTERNAL_STORE:'false',GATE:{idFromName:()=>1,get:()=>gate}};
 const request=()=>new Request('https://'+HOST+'/api',{method:'POST',headers:{Origin:'https://kocoro97-corab.github.io','X-MyInvest-Dev-Client':'dashboard-v2-dev','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1'},body:JSON.stringify({action:'appVersion'})});
 return {handler:mod.createHandler({fetcher}),env,request,leases:()=>Object.keys(rows.get('quota')?.leases||{}).length};
}
test('응답을 기다리지 않아도 실행 전체가 waitUntil에 걸려 자리를 돌려준다',async()=>{
 let open;const wait=new Promise(r=>open=r),h=await harness(async()=>{await wait;return new Response(JSON.stringify({...expected,success:true}),{headers:{'Content-Type':'application/json'}})});
 const held=[];void h.handler(h.request(),h.env,{waitUntil:p=>held.push(p)});
 for(let i=0;i<200&&!h.leases();i++)await new Promise(r=>setTimeout(r,2));
 assert.equal(h.leases(),1);assert.equal(held.length,1);open();await Promise.all(held);assert.equal(h.leases(),0);
});
test('상위 조회가 실패해도 waitUntil 약속은 거절되지 않고 자리도 비운다',async()=>{
 const h=await harness(async()=>{throw Error('SYNTHETIC')}),held=[];const r=await h.handler(h.request(),h.env,{waitUntil:p=>held.push(p)});
 assert.ok(r.status>=500);await Promise.all(held);assert.equal(h.leases(),0);
 assert.ok((await h.handler(h.request(),h.env)).status>=500,'ctx가 없어도 그대로 동작');
});
test('묶음 중계 파일에 전송 전에 거절되는 redirect 설정이 남아 있지 않다',()=>{
 assert.doesNotMatch(fs.readFileSync(FILE,'utf8'),/redirect:\s*["']error["']/);
});
