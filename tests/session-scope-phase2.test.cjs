'use strict';
// Synthetic GAS: phase 2 per-request session scope. Counts Users-sheet reads, spreadsheet opens,
// session-property reads/writes for the same requests on the approved base (c4f3196) and on this
// branch. No Google, NH or network access.
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto'),cp=require('node:child_process');
const BASE='c4f3196830b7800c30ce9439d509e146b3c0589a';
const SCRIPT='synthetic-staging-script-id-0123456789abcdef',SHEET='synthetic-staging-sheet-id';
const src=(rev,path)=>rev?cp.execFileSync('git',['show',rev+':'+path],{encoding:'utf8'}):fs.readFileSync(path,'utf8');
const hex=b=>[...b].map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');
const TOKEN=n=>crypto.createHash('sha256').update('t'+n).digest('hex');

function env(rev){
  const count={open:0,usersRead:0,propGetS:0,propSetS:0,propDelS:0,cachePerf:0};
  const props=new Map([['APP_ENV','nh-staging'],['STAGING_SHEET_ID',SHEET],['NH_V2_FRESH_TEST','false'],['MYINVEST_PRIVATE_BRIEFING_OWNER_USER','owner']]);
  const rows=[['userId','password','status','isAdmin','createdAt'],['owner','x','approved','true',''],['viewer','x','approved','false','']];
  const store={get:k=>{if(k.startsWith('S_'))count.propGetS++;return props.has(k)?props.get(k):null},
    setProperty:(k,v)=>{if(k.startsWith('S_'))count.propSetS++;props.set(k,String(v))},
    deleteProperty:k=>{if(k.startsWith('S_'))count.propDelS++;props.delete(k)},getProperties:()=>Object.fromEntries(props)};
  const usersSheet={getDataRange:()=>({getValues:()=>{count.usersRead++;return rows.map(r=>r.slice())}}),
    getRange:(r,c)=>({getValue:()=>rows[r-1][c-1],setValue:v=>{rows[r-1][c-1]=v}}),appendRow:r=>rows.push(r)};
  const cache=new Map();
  const ctx=vm.createContext({Date,JSON,Math,Number,Object,String,Array,Error,RegExp,Uint8Array,
    ScriptApp:{getScriptId:()=>SCRIPT},
    PropertiesService:{getScriptProperties:()=>({getProperty:store.get,setProperty:store.setProperty,deleteProperty:store.deleteProperty,getProperties:store.getProperties})},
    SpreadsheetApp:{openById:id=>{count.open++;return {getName:()=> 'NH-STAGING synthetic',getId:()=>id,getSheetByName:n=>n==='Users'?usersSheet:null,insertSheet:()=>usersSheet}}},
    Utilities:{DigestAlgorithm:{SHA_256:'sha256'},computeDigest:(_,v)=>[...crypto.createHash('sha256').update(String(v)).digest()].map(n=>n>127?n-256:n),
      getUuid:()=>crypto.randomUUID(),newBlob:t=>({getBytes:()=>[...Buffer.from(String(t))]})},
    CacheService:{getScriptCache:()=>({get:k=>{if(k.startsWith('perf_'))count.cachePerf++;return cache.get(k)??null},put:(k,v)=>{if(k.startsWith('perf_'))count.cachePerf++;cache.set(k,v)},remove:k=>cache.delete(k)})},
    LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
    ContentService:{MimeType:{JSON:'json'},createTextOutput:t=>({setMimeType:()=>({text:t})})},
    Logger:{log(){}},NH_SNAPSHOT_OLD_SCRIPT:'old-script',NH_SNAPSHOT_OLD_SHEET:'old-sheet'});
  const bridge=src(rev,'tests/staging/StagingBridge.gs').replace('__SCRIPT_ID__',SCRIPT).replace('__REVISION__','0'.repeat(40)).replace('__SOURCE_DIGEST__','0'.repeat(64));
  vm.runInContext(src(rev,'gas/Security.gs'),ctx,{filename:'Security.gs'});
  vm.runInContext(bridge,ctx,{filename:'StagingBridge.gs'});
  // Handlers keep their own session checks exactly as the real ones do.
  vm.runInContext(`
    function handleNhQuotes(token){if(!sessionUser_(token))return jsonResponse({success:false});return jsonResponse({success:true,data:{}})}
    function handleNhAccounts(token){if(!sessionUser_(token))return jsonResponse({success:false});return jsonResponse({success:true,accounts:[]})}
    function handleExternalHoldingsV2(token){const u=sessionUser_(token);if(!u)return jsonResponse({success:false});return jsonResponse({success:true,u:u})}
    function devNewsRssRead_(){return {success:true,body:'<rss></rss>'}}
    function privateMorningBriefingRead_(){return {success:true,briefing:'synthetic'}}
    function handleCalendarIdentityV1_(){return jsonResponse({success:false})}
    function configureCalendarIdentityV1_(){return jsonResponse({success:false})}
    function handleNhExternalQuotes(){return jsonResponse({success:false})}`,ctx);
  // The staging binding is a transport field; production bodies do not carry it. Strip it after the
  // guard has checked it so the briefing route sees the production key set.
  vm.runInContext('(function(){const g=securityEnvironmentGuard_;securityEnvironmentGuard_=function(b){g(b);delete b.stagingBinding}})()',ctx);
  const binding=hex(crypto.createHash('sha256').update(SHEET).digest());
  const mint=(user,extra={})=>{const t=TOKEN(user+Math.random());props.set('S_'+t,JSON.stringify({u:user,t:Date.now(),c:Date.now(),v:2,p:false,...extra}));return t};
  const post=body=>{const out=ctx.doPost({postData:{contents:JSON.stringify({stagingBinding:binding,...body})}});return JSON.parse(out.text)};
  const reset=()=>{for(const k of Object.keys(count))count[k]=0};
  return {ctx,count,props,rows,mint,post,reset};
}

const ACTIONS=[
  ['nhQuotes',{action:'nhQuotes',items:[{k:'k4',t:'fut',c:'A06'}]},'viewer'],
  ['devNewsRss',{action:'devNewsRss',q:'x'},'viewer'],
  ['sessionInfo',{action:'sessionInfo'},'owner'],
  ['nhAccounts',{action:'nhAccounts'},'owner'],
  ['externalHoldings',{action:'externalHoldings'},'viewer'],
  ['privateMorningBriefing',{action:'privateMorningBriefing'},'owner'],
];
function measure(rev){
  const out={};
  for(const [name,body,user] of ACTIONS){const e=env(rev),t=e.mint(user);e.reset();const r=e.post({...body,token:t});
    out[name]={ok:r.success===true,sessionChecks:e.count.propGetS,usersReads:e.count.usersRead,sheetOpens:e.count.open,sessionWrites:e.count.propSetS}}
  return out;
}
const before=measure(BASE),after=measure(null);

test('same responses before and after for every routed action',()=>{
  for(const [name] of ACTIONS)assert.equal(after[name].ok,before[name].ok,name);
  assert.ok(Object.values(after).every(x=>x.ok));
});
test('call counts per request: session checks, Users reads and sheet opens are reduced',()=>{
  // Printed for the GPT report.
  console.log('PHASE2_COUNTS '+JSON.stringify({before,after}));
  for(const [name] of ACTIONS){
    const b=before[name],a=after[name];
    assert.equal(a.sessionChecks,1,name+': exactly one full session check per request');
    assert.equal(a.sessionWrites,1,name+': one session touch per request');
    assert.equal(a.usersReads,1,name+': one Users read per request');
    assert.equal(a.sheetOpens,1,name+': one spreadsheet open per request');
    assert.ok(b.sessionChecks>=a.sessionChecks&&b.usersReads>=a.usersReads&&b.sheetOpens>a.sheetOpens,name);
  }
  assert.ok(before.nhQuotes.sessionChecks>=2&&before.nhAccounts.sessionChecks>=3,'baseline duplicates confirmed');
});
test('no reuse across requests: each request re-reads the session and the Users sheet',()=>{
  const e=env(null),t=e.mint('viewer');e.reset();
  for(let i=0;i<3;i++)assert.equal(e.post({action:'externalHoldings',token:t}).success,true);
  assert.equal(e.count.propGetS,3);assert.equal(e.count.usersRead,3);assert.equal(e.count.open,3);
  assert.equal(vm.runInContext('SECURITY_REQUEST_',e.ctx),null);
});
test('logout takes effect on the very next request',()=>{
  const e=env(null),t=e.mint('viewer');
  assert.equal(e.post({action:'nhQuotes',token:t,items:[]}).success,true);
  assert.equal(e.post({action:'logout',token:t}).success,true);
  assert.equal(e.post({action:'nhQuotes',token:t,items:[]}).success,false);
});
test('approval revoked between requests is enforced immediately and the session is dropped',()=>{
  const e=env(null),t=e.mint('viewer');
  assert.equal(e.post({action:'externalHoldings',token:t}).success,true);
  e.rows[2][2]='pending';
  assert.equal(e.post({action:'externalHoldings',token:t}).success,false);assert.equal(e.props.has('S_'+t),false);
});
test('admin flag changes are enforced on the next request (nhAccounts, briefing, sessionInfo)',()=>{
  const e=env(null),t=e.mint('owner');
  assert.equal(e.post({action:'nhAccounts',token:t}).success,true);
  assert.equal(e.post({action:'sessionInfo',token:t}).isAdmin,true);
  e.rows[1][3]='false';
  assert.equal(e.post({action:'nhAccounts',token:t}).success,false);
  assert.equal(e.post({action:'privateMorningBriefing',token:t}).code,'PRIVATE_BRIEFING_FORBIDDEN');
  const info=e.post({action:'sessionInfo',token:t});assert.equal(info.isAdmin,false);assert.equal(info.canReadPrivateBriefing,false);
  e.rows[1][3]='true';assert.equal(e.post({action:'nhAccounts',token:t}).success,true);
});
test('private briefing stays owner-and-admin only; account reads stay admin only',()=>{
  const e=env(null),v=e.mint('viewer');
  assert.equal(e.post({action:'privateMorningBriefing',token:v}).code,'PRIVATE_BRIEFING_FORBIDDEN');
  assert.equal(e.post({action:'nhAccounts',token:v}).success,false);
  assert.equal(e.post({action:'sessionInfo',token:v}).canReadPrivateBriefing,false);
});
test('password change revokes every old session and clears the request scope',()=>{
  const e=env(null);
  vm.runInContext('securityVerifyPassword_=(p,s)=>p==="current-password-1";securityNewPassword_=p=>"pbkdf2-sha256$600000$"+"a".repeat(32)+"$"+"b".repeat(64)',e.ctx);
  const t=e.mint('viewer'),other=e.mint('viewer');
  const r=e.post({action:'changePassword',token:t,currentPass:'current-password-1',newPass:'new-password-123'});
  assert.equal(r.success,true);assert.ok(/^[a-f0-9]{64}$/.test(r.token));
  assert.equal(e.post({action:'externalHoldings',token:t}).success,false);
  assert.equal(e.post({action:'externalHoldings',token:other}).success,false);
  assert.equal(e.post({action:'externalHoldings',token:r.token}).success,true);
});
test('expired, malformed and unknown sessions are still refused',()=>{
  const e=env(null);
  const idle=e.mint('viewer',{t:Date.now()-6*60000});assert.equal(e.post({action:'externalHoldings',token:idle}).success,false);
  const old=e.mint('viewer',{c:Date.now()-9*3600000});assert.equal(e.post({action:'externalHoldings',token:old}).success,false);
  assert.equal(e.post({action:'externalHoldings',token:'zz'}).success,false);
  assert.equal(e.post({action:'externalHoldings',token:TOKEN('missing')}).success,false);
});
test('an exception inside a handler still clears the scope; the next request checks again',()=>{
  const e=env(null),t=e.mint('viewer');
  vm.runInContext('handleExternalHoldingsV2=function(token){sessionUser_(token);throw new Error("boom")}',e.ctx);
  assert.equal(e.post({action:'externalHoldings',token:t}).success,false);
  assert.equal(vm.runInContext('SECURITY_REQUEST_',e.ctx),null);
  e.reset();e.post({action:'externalHoldings',token:t});assert.equal(e.count.propGetS,1);
});
test('outside doPost (editor, triggers) nothing is memoized',()=>{
  const e=env(null),t=e.mint('viewer');e.reset();
  vm.runInContext(`sessionUser_('${t}');sessionUser_('${t}');verifyAdmin('${t}')`,e.ctx);
  assert.equal(e.count.propGetS,3);assert.equal(e.count.usersRead,4);
});
test('a scope never carries one request\'s token result into a different token',()=>{
  const e=env(null),a=e.mint('owner'),b=e.mint('viewer');
  vm.runInContext(`securityRequestOpen_();var ra=securitySession_('${a}'),rb=securitySession_('${b}'),rz=securitySession_('${TOKEN('none')}');securityRequestClose_()`,e.ctx);
  assert.equal(vm.runInContext('ra.u',e.ctx),'owner');assert.equal(vm.runInContext('rb.u',e.ctx),'viewer');assert.equal(vm.runInContext('rz',e.ctx),null);
});
test('TEST-only perf recorder stores counts and timings, never tokens or user names',()=>{
  const e=env(null),t=e.mint('owner');e.post({action:'nhAccounts',token:t});
  assert.ok(e.count.cachePerf>=2,'recorder ran once per request');
  const bridge=fs.readFileSync('tests/staging/StagingBridge.gs','utf8');
  const fn=bridge.slice(bridge.indexOf('function securityEnvironmentPerfRecord_'),bridge.indexOf('function stagingPerfStats'));
  assert.ok(!/token|session\.u|userId|getId|STAGING_SHEET_ID/.test(fn));
  const closeFn=fs.readFileSync('gas/Security.gs','utf8').match(/function securityRequestClose_[\s\S]*?\n\}/)[0];
  assert.ok(/action:r\.action,totalMs:[^,]+,n:r\.n,ms:r\.ms\}/.test(closeFn),'only action, totals and counters leave the scope');
  assert.ok(!fs.readFileSync('gas/Security.gs','utf8').includes('function securityEnvironmentPerfRecord_'),'production bundle has no recorder');
});
