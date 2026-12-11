'use strict';
// Dev relay candidate: logout through the relay revokes the 60s public-read session reuse at once,
// in every isolate and across gate eviction. Private/account reads never used the reuse.
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),crypto=require('node:crypto');
const MOD=path.join(__dirname,'../relay/worker/dev-relay-candidate/active-worker-1fd5de3a.mjs');
const GAS='https://script.google.com/macros/s/SYNTHETIC_TEST_DEPLOYMENT/exec',HOST='relay-test.synthetic.workers.dev';
const expected={freshTestEnvironment:true,testEnvironment:'nh-staging',gatewayVersion:2,storeEngine:'account-store-v2',scriptHash:'1'.repeat(64),sheetHash:'2'.repeat(64),sourceDigest:'3'.repeat(64)};
const URL1='https://polling.finance.naver.com/api/realtime/domestic/index/KOSPI',URL2='https://polling.finance.naver.com/api/realtime/domestic/index/KOSDAQ';
const tok=()=>crypto.randomBytes(32).toString('hex');
let clock=null;const realNow=Date.now;Date.now=()=>clock??realNow();
async function harness({rows=new Map(),gateDown=false,gateFail=null,hook=null,upstreamDelay=null}={}){
  const mod=await import(MOD);
  const storage={get:async k=>structuredClone(rows.get(k)),put:async(k,v)=>rows.set(k,structuredClone(v)),transaction:async fn=>fn(storage)};
  const actor=new mod.RelayGate({storage},{});
  const gate={fetch:async(u,o)=>{if((gateDown||gateFail&&gateFail())&&/memo/.test(String(u)))throw new Error('gate down');
    if(globalThis.__revokeFail&&/memo-put/.test(String(u))&&JSON.parse(o.body).revoke===true&&globalThis.__revokeFail())throw new Error('transient');
    return actor.fetch(new Request(u,o))}};
  const live=new Set(),calls=[];
  const fetcher=async(url,opts)=>{
    if(url===GAS){const b=JSON.parse(opts.body);calls.push(b.action);if(hook)await hook(b);
      const v=b.action==='appVersion'?{success:true,...expected}:b.action==='sessionInfo'?{success:live.has(b.token),mustChangePassword:false}:b.action==='logout'?(live.delete(b.token),{success:true}):{success:false};
      return new Response(JSON.stringify(v),{status:200,headers:{'Content-Type':'application/json'}})}
    calls.push('public');if(upstreamDelay)await upstreamDelay(url);return new Response('{"ok":1}',{status:200});
  };
  const handler=mod.createHandler({fetcher});
  const env={MYINVEST_ENABLED:'true',MYINVEST_EXPECTED_METADATA:JSON.stringify(expected),MYINVEST_GAS_URL:GAS,MYINVEST_PUBLIC_HOST:HOST,MYINVEST_PUBLIC_MARKET:'true',MYINVEST_PUBLIC_FUTURES:'true',MYINVEST_ACCOUNT_READS:'false',MYINVEST_EXTERNAL_STORE:'false',GATE:{idFromName:()=>1,get:()=>gate}};
  let ip=0;
  const send=async(body,token)=>{
    const r=await handler(new Request('https://'+HOST+'/api',{method:'POST',headers:{Origin:'https://kocoro97-corab.github.io','X-MyInvest-Dev-Client':'dashboard-v2-dev','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.'+(++ip%200+2),Authorization:'Bearer '+token},body:JSON.stringify(body)}),env);
    return {status:r.status,timing:r.headers.get('Server-Timing')||'',...(await r.json())};
  };
  const sessions=()=>calls.filter(c=>c==='sessionInfo').length;
  return {send,live,calls,sessions,rows,actor};
}
const pub=url=>({action:'publicFetch',url});

test('reuse still saves the GAS check between public reads of a live session',async()=>{
  const h=await harness(),t=tok();h.live.add(t);
  assert.equal((await h.send(pub(URL1),t)).status,200);assert.equal((await h.send(pub(URL2),t)).status,200);
  assert.equal(h.sessions(),1,'second read reuses the shared positive check');
});
test('logout through the relay refuses the next public read and batch at once, without a GAS check',async()=>{
  const h=await harness(),t=tok();h.live.add(t);
  await h.send(pub(URL1),t);
  const out=await h.send({action:'logout'},t);assert.equal(out.success,true);assert.match(out.timing,/revoke;desc=ok/);
  const before=h.sessions();
  const r=await h.send(pub(URL1),t);assert.equal(r.status,401);assert.equal(r.code,'AUTH_REQUIRED');assert.match(r.timing,/sess;desc=revoked/);
  const b=await h.send({action:'publicFetchBatch',urls:[URL1,URL2]},t);assert.equal(b.status,401);
  assert.equal(h.sessions(),before,'refused from the revoke key alone');
});
test('every isolate is covered: a second handler sharing the gate refuses too',async()=>{
  const rows=new Map(),a=await harness({rows}),t=tok();a.live.add(t);
  await a.send(pub(URL1),t);
  const b=await harness({rows});b.live.add(t);
  assert.equal((await b.send(pub(URL1),t)).status,200);
  await a.send({action:'logout'},t);
  // b's gate is a fresh actor over the same durable storage (another isolate / after eviction).
  const c=await harness({rows});c.live.add(t);
  assert.equal((await c.send(pub(URL1),t)).status,401,'revocation survives gate eviction');
  assert.equal(c.sessions(),0);
});
test('a session check already in flight when logout lands cannot re-arm the reuse',async()=>{
  let release,logoutNow;const gateOpen=new Promise(r=>release=r);
  const h=await harness({hook:async b=>{if(b.action==='sessionInfo'&&logoutNow){logoutNow=false;await gateOpen}}}),t=tok();h.live.add(t);
  logoutNow=true;
  const inflight=h.send(pub(URL1),t);            // GAS still says yes for this request
  await new Promise(r=>setTimeout(r,20));
  const pendingLogout=h.send({action:'logout'},t);await new Promise(r=>setTimeout(r,20));
  h.live.add(t);                                  // worst case: GAS answers the in-flight check positively
  release();const late=await inflight;
  assert.equal(late.status,401,'decided after the revoke: refused even though GAS answered yes');assert.match(late.timing,/sess;desc=revoked-late/);
  await pendingLogout;
  assert.equal((await h.send(pub(URL2),t)).status,401,'its positive entry was refused by the gate');
});
test('revoke key outlives any positive entry, then GAS decides again',async()=>{
  const h=await harness(),t=tok();h.live.add(t);
  await h.send(pub(URL1),t);clock=realNow();await h.send({action:'logout'},t);
  try{
    clock+=119e3;assert.equal((await h.send(pub(URL1),t)).status,401);assert.equal(h.sessions(),1);
    clock+=2e3;const r=await h.send(pub(URL1),t);assert.equal(r.status,401);assert.match(r.timing,/sess;desc=gas/,'after 120s GAS is asked and refuses');
  }finally{clock=null}
});
test('other tokens keep their reuse after one logout',async()=>{
  const h=await harness(),t=tok(),u=tok();h.live.add(t);h.live.add(u);
  await h.send(pub(URL1),t);await h.send(pub(URL1),u);await h.send({action:'logout'},t);const n=h.sessions();
  assert.equal((await h.send(pub(URL2),u)).status,200);assert.equal(h.sessions(),n);
});
test('gate memo unreachable: every public read asks GAS (no isolate-local reuse)',async()=>{
  const h=await harness({gateDown:true}),t=tok();h.live.add(t);
  await h.send(pub(URL1),t);await h.send(pub(URL2),t);assert.equal(h.sessions(),2);
  h.live.delete(t);assert.equal((await h.send(pub(URL1),t)).status,401);
});
test('gate memo-put validation: unlessRevoked must be a key',async()=>{
  const h=await harness();const put=b=>h.actor.fetch(new Request('https://gate/memo-put',{method:'POST',body:JSON.stringify(b)}));
  assert.equal((await put({key:'a'.repeat(64),ttl:1000,value:true,unlessRevoked:'x'})).status,400);
});
test('revoke cap reached: reuse stops for everyone for the revoke window, reads still work via GAS',async()=>{
  const rows=new Map(),rev={};for(let i=0;i<4096;i++)rev[crypto.createHash('sha256').update('k'+i).digest('hex')]=realNow()+6e4;rows.set('public-revoked-v1',rev);
  const h=await harness({rows}),t=tok(),u=tok();h.live.add(t);h.live.add(u);
  await h.send(pub(URL1),u);const n0=h.sessions();
  const out=await h.send({action:'logout'},t);assert.match(out.timing,/revoke;desc=ok/);
  assert.equal(rows.get('public-reuse-off-v1')>realNow(),true,'durable reuse-off window');
  assert.equal((await h.send(pub(URL1),t)).status,401,'revoked token refused by GAS');
  assert.equal((await h.send(pub(URL2),u)).status,200,'live tokens keep working');
  assert.equal((await h.send(pub(URL1),u)).status,200);
  assert.equal(h.sessions(),n0+3,'no reuse while the window lasts: every read asks GAS');
});
test('both the revoke record and the cache delete fail: this isolate refuses, others cannot reuse without the gate',async()=>{
  let down=false;const h=await harness({gateFail:()=>down}),t=tok();h.live.add(t);
  await h.send(pub(URL1),t);
  down=true;const out=await h.send({action:'logout'},t);assert.match(out.timing,/revoke;desc=fail/);
  h.live.add(t);   // worst case: GAS still answers yes
  assert.equal((await h.send(pub(URL1),t)).status,401,'isolate-local revoke');
  // (Same module = same isolate here, so the no-gate rule is shown with another live token.)
  const other=await harness({rows:h.rows,gateFail:()=>true}),v=tok();other.live.add(v);
  await other.send(pub(URL1),v);await other.send(pub(URL2),v);
  assert.equal(other.sessions(),2,'without the gate there is no reuse at all: GAS decides each read');
});
test('a request authorised before the revoke completes; a new one after it is refused',async()=>{
  let release;const slow=new Promise(r=>release=r);
  let armed=false;const h=await harness({upstreamDelay:()=>armed?slow:null}),t=tok();h.live.add(t);
  await h.send(pub(URL2),t);armed=true;             // positive entry exists
  const running=h.send({action:'publicFetchBatch',urls:[URL1,URL2]},t);await new Promise(r=>setTimeout(r,20));
  await h.send({action:'logout'},t);
  assert.equal((await h.send(pub(URL1),t)).status,401,'new request refused');
  release();const done=await running;assert.equal(done.status,200,'already authorised batch finishes');
});
test('a positive entry arriving late (after 100s) is refused, so it cannot outlive the revoke key',async()=>{
  const h=await harness(),k='c'.repeat(64),r='d'.repeat(64);
  const call=(p,b)=>h.actor.fetch(new Request('https://gate/'+p,{method:'POST',body:JSON.stringify(b)})).then(x=>x.json());
  clock=realNow();
  try{
    await call('memo-put',{key:r,ttl:12e4,value:true,revoke:true});
    clock+=100e3;assert.equal((await call('memo-put',{key:k,ttl:6e4,value:true,unlessRevoked:r})).refused,true);
    clock+=25e3;assert.equal((await call('memo-get',{keys:[k,r]})).values[k],undefined,'no positive left after the revoke key expired');
  }finally{clock=null}
});
test('one failed revoke write is retried: the durable record still covers every isolate',async()=>{
  let fails=1;const rows=new Map();
  const h=await harness({rows,gateFail:()=>false}),t=tok();h.live.add(t);
  await h.send(pub(URL1),t);
  // Fail exactly the first revoke put through h's gate.
  const orig=globalThis.__revokeFail;globalThis.__revokeFail=()=>fails-->0;
  try{const out=await h.send({action:'logout'},t);assert.match(out.timing,/revoke;desc=ok/);}finally{globalThis.__revokeFail=orig}
  const c=await harness({rows});c.live.add(t);
  assert.equal((await c.send(pub(URL1),t)).status,401);assert.equal(c.sessions(),0,'refused from the durable record');
});
