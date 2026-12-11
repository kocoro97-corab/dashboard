'use strict';
// Synthetic GAS: phase 2 per-request session scope. Counts Users-sheet reads, spreadsheet opens,
// session-property reads/writes for the same requests before and after, for two variants:
//   repo:     base c4f3196 gas/Security.gs        -> candidate gas/Security.gs
//   test-gas: TEST GAS v14 Security (as deployed) -> tests/staging/Security.test-gas-v14-phase2.gs
// Baselines are pinned fixtures (CI checks out one commit, so git history is not available);
// their sha256 and git blob ids are verified below. No Google, NH or network access.
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto');
const FIX='tests/fixtures/session-phase2/';
const PINNED={
  'base-c4f3196-Security.gs.txt':{sha256:'47f37bb55263e3b1554047290b0c58e1c49969aace79f607ad5e5cfb20cc8dd1',blob:'ae069753acc149d6d8d661c65cd9468894c78fbd'},
  'base-c4f3196-StagingBridge.gs.txt':{sha256:'1cb242342f0b4c616e6052a9b241df87386c093ef3789e0cca2d1b9dfd7cd01e',blob:'33d423f6b2293f01f239ba68044bf7940dd84f3c'},
  'test-gas-v14-Security.gs.txt':{sha256:'a9ab5c96d66b702aa6a2a39dd933cd9d30f68871bee3d8392eef7274033931f9'},
  'test-gas-v17-Security.gs.txt':{sha256:'089c4899763fbd382b3c17495ebb6796c13a50a066db1e47eacde186075d2e2c'},
};
const SCRIPT='synthetic-staging-script-id-0123456789abcdef',SHEET='synthetic-staging-sheet-id';
const read=path=>fs.readFileSync(path,'utf8');
const SOURCES={
  base:{security:FIX+'base-c4f3196-Security.gs.txt',bridge:FIX+'base-c4f3196-StagingBridge.gs.txt'},
  repo:{security:'gas/Security.gs',bridge:'tests/staging/StagingBridge.gs'},
  v14:{security:FIX+'test-gas-v14-Security.gs.txt',bridge:FIX+'base-c4f3196-StagingBridge.gs.txt'},
  testgas:{security:'tests/staging/Security.test-gas-v14-phase2.gs',bridge:'tests/staging/StagingBridge.gs'},
  v17:{security:FIX+'test-gas-v17-Security.gs.txt',bridge:'tests/staging/StagingBridge.gs'},
};
const hex=b=>[...b].map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');
const TOKEN=n=>crypto.createHash('sha256').update('t'+n).digest('hex');

function env(rev='repo',shared){
  const count={open:0,usersRead:0,sheetWrite:0,propGetS:0,propSetS:0,propDelS:0,propGetX:0,propSetX:0,getAll:0,cachePerf:0};
  const props=shared?shared.props:new Map([['APP_ENV','nh-staging'],['STAGING_SHEET_ID',SHEET],['NH_V2_FRESH_TEST','false'],['MYINVEST_PRIVATE_BRIEFING_OWNER_USER','owner']]);
  const rows=shared?shared.rows:[['userId','password','status','isAdmin','createdAt'],['owner','x','approved','true',''],['viewer','x','approved','false','']];
  const hooks={beforeSetS:null,failSetX:false,failX:null,failCol:null,quota:0,onOp:null};const lock={wait:0,held:0,maxHeld:0};
  const store={get:k=>{if(k.startsWith('S_'))count.propGetS++;if(k.startsWith('X_'))count.propGetX++;return props.has(k)?props.get(k):null},
    setProperty:(k,v)=>{if(k.startsWith('X_')&&(hooks.failSetX||(hooks.failX&&hooks.failX(k))))throw new Error('Exceeded maximum properties storage');
      if(hooks.quota){let n=0;for(const [a,b] of props)if(a!==k)n+=a.length+b.length;if(n+k.length+String(v).length>hooks.quota)throw new Error('Exceeded maximum properties storage')}
      if(hooks.onOp)hooks.onOp('set',k);if(k.startsWith('X_'))count.propSetX++;if(k.startsWith('S_')){count.propSetS++;if(hooks.beforeSetS){const h=hooks.beforeSetS;hooks.beforeSetS=null;h(k)}}props.set(k,String(v))},
    deleteProperty:k=>{if(k.startsWith('S_'))count.propDelS++;props.delete(k);if(hooks.onOp)hooks.onOp('del',k)},getProperties:()=>{count.getAll++;return Object.fromEntries(props)}};
  const usersSheet={getDataRange:()=>({getValues:()=>{count.usersRead++;return rows.map(r=>r.slice())}}),
    getRange:(r,c)=>({getValue:()=>rows[r-1][c-1],setValue:v=>{if(hooks.failCol&&hooks.failCol(c))throw new Error('Service error: Spreadsheets');count.sheetWrite++;if(hooks.onOp)hooks.onOp('sheet',c);rows[r-1][c-1]=v}}),appendRow:r=>rows.push(r)};
  const cache=new Map();
  const ctx=vm.createContext({Date,JSON,Math,Number,Object,String,Array,Error,RegExp,Uint8Array,
    ScriptApp:{getScriptId:()=>SCRIPT},
    PropertiesService:{getScriptProperties:()=>({getProperty:store.get,setProperty:store.setProperty,deleteProperty:store.deleteProperty,getProperties:store.getProperties})},
    SpreadsheetApp:{openById:id=>{count.open++;return {getName:()=> 'NH-STAGING synthetic',getId:()=>id,getSheetByName:n=>n==='Users'?usersSheet:null,insertSheet:()=>usersSheet}}},
    Utilities:{DigestAlgorithm:{SHA_256:'sha256'},computeDigest:(_,v)=>[...crypto.createHash('sha256').update(String(v)).digest()].map(n=>n>127?n-256:n),
      getUuid:()=>crypto.randomUUID(),newBlob:t=>({getBytes:()=>[...Buffer.from(String(t))]})},
    CacheService:{getScriptCache:()=>({get:k=>{if(k.startsWith('perf_'))count.cachePerf++;return cache.get(k)??null},put:(k,v)=>{if(k.startsWith('perf_'))count.cachePerf++;cache.set(k,v)},remove:k=>cache.delete(k),_keys:()=>cache.keys()})},
    LockService:{getScriptLock:()=>({waitLock(){lock.wait++;lock.held++;lock.maxHeld=Math.max(lock.maxHeld,lock.held)},tryLock(){lock.wait++;lock.held++;lock.maxHeld=Math.max(lock.maxHeld,lock.held);return true},releaseLock(){lock.held=Math.max(0,lock.held-1)}})},
    ContentService:{MimeType:{JSON:'json'},createTextOutput:t=>({setMimeType:()=>({text:t})})},
    Logger:{log(){}},NH_SNAPSHOT_OLD_SCRIPT:'old-script',NH_SNAPSHOT_OLD_SHEET:'old-sheet'});
  const bridge=read(SOURCES[rev].bridge).replace('__SCRIPT_ID__',SCRIPT).replace('__REVISION__','0'.repeat(40)).replace('__SOURCE_DIGEST__','0'.repeat(64));
  vm.runInContext(read(SOURCES[rev].security),ctx,{filename:'Security.gs'});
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
  return {ctx,count,props,rows,mint,post,reset,hooks,lock};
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
    out[name]={ok:r.success===true,code:r.code||null,sessionChecks:e.count.propGetS,usersReads:e.count.usersRead,sheetOpens:e.count.open,sessionWrites:e.count.propSetS,revokeChecks:e.count.propGetX}}
  return out;
}
const PAIRS={repo:['base','repo'],testgas:['v14','testgas']};
const RESULTS={};for(const [k,[b,a]] of Object.entries(PAIRS))RESULTS[k]={before:measure(b),after:measure(a)};

test('baseline fixtures are the exact approved sources (sha256 and git blob id)',()=>{
  for(const [name,pin] of Object.entries(PINNED)){
    const buf=fs.readFileSync(FIX+name);
    assert.equal(crypto.createHash('sha256').update(buf).digest('hex'),pin.sha256,name);
    if(pin.blob)assert.equal(crypto.createHash('sha1').update(Buffer.concat([Buffer.from('blob '+buf.length+'\0'),buf])).digest('hex'),pin.blob,name+' = c4f3196 tree blob');
  }
});
for(const variant of Object.keys(PAIRS)){
  const {before,after}=RESULTS[variant];
  test(variant+': same responses before and after for every routed action',()=>{
    for(const [name] of ACTIONS){assert.equal(after[name].ok,before[name].ok,name);assert.equal(after[name].code,before[name].code,name)}
    for(const [name] of ACTIONS)if(!(variant==='testgas'&&name==='privateMorningBriefing'))assert.ok(after[name].ok,name);
  });
  test(variant+': call counts per request are reduced to one of each',()=>{
    console.log('PHASE2_COUNTS '+variant+' '+JSON.stringify({before,after}));
    for(const [name] of ACTIONS){
      const b=before[name],a=after[name];
      assert.equal(a.sessionChecks,1,name+': exactly one full session check per request');
      assert.equal(a.sessionWrites,1,name+': one session touch per request');
      assert.equal(a.revokeChecks,1,name+': one revocation-marker read after the touch');
      assert.equal(a.usersReads,1,name+': one Users read per request');
      assert.equal(a.sheetOpens,1,name+': one spreadsheet open per request');
      assert.equal(b.revokeChecks,0);
      assert.ok(b.sessionChecks>=a.sessionChecks&&b.usersReads>=a.usersReads&&b.sheetOpens>a.sheetOpens,name);
    }
    assert.ok(before.nhQuotes.sessionChecks>=2&&before.nhAccounts.sessionChecks>=3,'baseline duplicates confirmed');
  });
  test(variant+': no reuse across requests: each request re-reads the session and the Users sheet',()=>{
    const e=env(variant),t=e.mint('viewer');e.reset();
    for(let i=0;i<3;i++)assert.equal(e.post({action:'externalHoldings',token:t}).success,true);
    assert.equal(e.count.propGetS,3);assert.equal(e.count.usersRead,3);assert.equal(e.count.open,3);
    assert.equal(vm.runInContext('SECURITY_REQUEST_',e.ctx),null);
  });
  test(variant+': logout takes effect on the very next request',()=>{
    const e=env(variant),t=e.mint('viewer');
    assert.equal(e.post({action:'nhQuotes',token:t,items:[]}).success,true);
    assert.equal(e.post({action:'logout',token:t}).success,true);
    assert.equal(e.post({action:'nhQuotes',token:t,items:[]}).success,false);
  });
  test(variant+': approval revoked between requests is enforced immediately and the session is dropped',()=>{
    const e=env(variant),t=e.mint('viewer');
    assert.equal(e.post({action:'externalHoldings',token:t}).success,true);
    e.rows[2][2]='pending';
    assert.equal(e.post({action:'externalHoldings',token:t}).success,false);assert.equal(e.props.has('S_'+t),false);
  });
  test(variant+': admin flag changes are enforced on the next request (nhAccounts, sessionInfo)',()=>{
    const e=env(variant),t=e.mint('owner');
    assert.equal(e.post({action:'nhAccounts',token:t}).success,true);
    assert.equal(e.post({action:'sessionInfo',token:t}).isAdmin,true);
    e.rows[1][3]='false';
    assert.equal(e.post({action:'nhAccounts',token:t}).success,false);
    assert.equal(e.post({action:'sessionInfo',token:t}).isAdmin,false);
    e.rows[1][3]='true';assert.equal(e.post({action:'nhAccounts',token:t}).success,true);
    assert.equal(e.post({action:'sessionInfo',token:t}).isAdmin,true);
  });
  test(variant+': password change revokes every old session and clears the request scope',()=>{
    const e=env(variant);
    vm.runInContext('securityVerifyPassword_=(p,s)=>p==="current-password-1";securityNewPassword_=p=>"pbkdf2-sha256$600000$"+"a".repeat(32)+"$"+"b".repeat(64)',e.ctx);
    const t=e.mint('viewer'),other=e.mint('viewer'),owner=e.mint('owner');
    const r=e.post({action:'changePassword',token:t,currentPass:'current-password-1',newPass:'new-password-123'});
    assert.equal(r.success,true);assert.ok(/^[a-f0-9]{64}$/.test(r.token));
    assert.equal(e.post({action:'externalHoldings',token:t}).success,false);
    assert.equal(e.post({action:'externalHoldings',token:other}).success,false);
    assert.equal(e.post({action:'externalHoldings',token:r.token}).success,true);
    assert.equal(e.post({action:'externalHoldings',token:owner}).success,true,'other users keep their sessions');
  });
  test(variant+': expired, malformed and unknown sessions are still refused',()=>{
    const e=env(variant);
    const idle=e.mint('viewer',{t:Date.now()-6*60000});assert.equal(e.post({action:'externalHoldings',token:idle}).success,false);
    const old=e.mint('viewer',{c:Date.now()-9*3600000});assert.equal(e.post({action:'externalHoldings',token:old}).success,false);
    assert.equal(e.post({action:'externalHoldings',token:'zz'}).success,false);
    assert.equal(e.post({action:'externalHoldings',token:TOKEN('missing')}).success,false);
  });
  test(variant+': race: logout landing between a request\'s read and its touch cannot resurrect the session',()=>{
    const e=env(variant),t=e.mint('viewer');
    // Concurrent logout runs after this request read S_ but before it writes the touch.
    e.hooks.beforeSetS=()=>vm.runInContext(`securityRevokeSessions_(['${t}']);deleteSession_('${t}')`,e.ctx);
    assert.equal(e.post({action:'externalHoldings',token:t}).success,false,'the in-flight request is refused');
    assert.equal(e.props.has('S_'+t),false,'session is not written back');
    assert.equal(e.post({action:'externalHoldings',token:t}).success,false);
    // Opposite order: the logout runs after the touch was written.
    const u=e.mint('viewer');assert.equal(e.post({action:'externalHoldings',token:u}).success,true);
    assert.equal(e.post({action:'logout',token:u}).success,true);
    assert.equal(e.props.has('S_'+u),false);assert.equal(e.post({action:'externalHoldings',token:u}).success,false);
  });
  test(variant+': race: password change landing mid-request cannot resurrect an old session',()=>{
    const e=env(variant);
    vm.runInContext('securityVerifyPassword_=(p,s)=>p==="current-password-1";securityNewPassword_=p=>"pbkdf2-sha256$600000$"+"a".repeat(32)+"$"+"b".repeat(64)',e.ctx);
    const old=e.mint('viewer'),changer=e.mint('viewer');let fresh;
    e.hooks.beforeSetS=()=>{fresh=JSON.parse(vm.runInContext(`securityChangePassword_('${changer}','current-password-1','new-password-123').text`,e.ctx)).token};
    assert.equal(e.post({action:'externalHoldings',token:old}).success,false);
    assert.equal(e.props.has('S_'+old),false);
    assert.equal(e.post({action:'externalHoldings',token:fresh}).success,true);
  });
  test(variant+': revocation markers expire after one hour and are pruned on the next revoke',()=>{
    const e=env(variant);
    e.props.set('X_'+TOKEN('old'),String(Date.now()-61*60000));e.props.set('X_'+TOKEN('recent'),String(Date.now()-59*60000));e.props.set('X_'+TOKEN('bad'),'garbage');
    const t=e.mint('viewer');e.post({action:'logout',token:t});
    assert.equal(e.props.has('X_'+TOKEN('old')),false);assert.equal(e.props.has('X_'+TOKEN('bad')),false);
    assert.equal(e.props.has('X_'+TOKEN('recent')),true);assert.equal(e.props.has('X_'+t),true);
    assert.ok([...e.props.keys()].every(k=>!k.startsWith('X_')||/^X_[a-f0-9]{64}$/.test(k)));
    assert.match(e.props.get('X_'+t),/^\d{13}$/,'marker value is the revoke time only');
    // Size: key 66 chars + 13-digit value = 79 bytes per marker.
    assert.equal(('X_'+t).length+e.props.get('X_'+t).length,79);
  });
  test(variant+': logout for an unknown, malformed, already revoked or expired token stores no marker and does no scan',()=>{
    const e=env(variant),t=e.mint('viewer');
    assert.equal(e.post({action:'logout',token:t}).success,true);
    const markers=()=>[...e.props.keys()].filter(k=>k.startsWith('X_')).length;
    assert.equal(markers(),1);e.reset();
    for(const tok of [t,t,TOKEN('never'),'zz','A'.repeat(64)+'x',123,null])e.post({action:'logout',token:tok});
    for(let i=0;i<50;i++)e.post({action:'logout',token:TOKEN('spam'+i)});
    assert.equal(markers(),1,'no new markers');assert.equal(e.count.propSetX,0);assert.equal(e.count.getAll,0,'no pruning scan');
    const idle=e.mint('viewer',{t:Date.now()-6*60000});
    assert.equal(e.post({action:'externalHoldings',token:idle}).success,false);
    e.post({action:'logout',token:idle});assert.equal(markers(),1,'expired session already removed: no marker');
  });
  test(variant+': an exception inside a handler still clears the scope; the next request checks again',()=>{
    const e=env(variant),t=e.mint('viewer');
    vm.runInContext('handleExternalHoldingsV2=function(token){sessionUser_(token);throw new Error("boom")}',e.ctx);
    assert.equal(e.post({action:'externalHoldings',token:t}).success,false);
    assert.equal(vm.runInContext('SECURITY_REQUEST_',e.ctx),null);
    e.reset();e.post({action:'externalHoldings',token:t});assert.equal(e.count.propGetS,1);
  });
  test(variant+': outside doPost (editor, triggers) nothing is memoized',()=>{
    const e=env(variant),t=e.mint('viewer');e.reset();
    vm.runInContext(`sessionUser_('${t}');sessionUser_('${t}');verifyAdmin('${t}')`,e.ctx);
    assert.equal(e.count.propGetS,3);assert.equal(e.count.usersRead,4);
  });
  test(variant+': a scope never carries one token\'s result into a different token',()=>{
    const e=env(variant),a=e.mint('owner'),b=e.mint('viewer');
    vm.runInContext(`securityRequestOpen_();var ra=securitySession_('${a}'),rb=securitySession_('${b}'),rz=securitySession_('${TOKEN('none')}');securityRequestClose_()`,e.ctx);
    assert.equal(vm.runInContext('ra.u',e.ctx),'owner');assert.equal(vm.runInContext('rb.u',e.ctx),'viewer');assert.equal(vm.runInContext('rz',e.ctx),null);
  });
  test(variant+': perf recorder keys only allow-listed action names; arbitrary strings become other',()=>{
    const e=env(variant),t=e.mint('owner');
    e.post({action:'nhAccounts',token:t});
    e.post({action:'nhAccountsX<script>',token:t});e.post({action:'zz'+'a'.repeat(30),token:t});e.post({action:['nhAccounts'],token:t});
    const keys=[...vm.runInContext('CacheService.getScriptCache()',e.ctx)._keys()];
    for(const k of keys)assert.match(k,/^perf_v1_\d{10}_(nhAccounts|other|none)$/);
    assert.ok(keys.some(k=>k.endsWith('_nhAccounts')));assert.ok(keys.some(k=>k.endsWith('_other')));
    const sample=JSON.parse(vm.runInContext('CacheService.getScriptCache()',e.ctx).get(keys.find(k=>k.endsWith('_nhAccounts'))));
    assert.equal(sample.s[0].length,13);assert.ok(sample.s[0].every(x=>typeof x==='number'),'numbers only');
  });
}
test('repo: private briefing stays owner-and-admin only and admin removal is immediate',()=>{
  const e=env('repo'),v=e.mint('viewer'),o=e.mint('owner');
  assert.equal(e.post({action:'privateMorningBriefing',token:v}).code,'PRIVATE_BRIEFING_FORBIDDEN');
  assert.equal(e.post({action:'nhAccounts',token:v}).success,false);
  assert.equal(e.post({action:'sessionInfo',token:v}).canReadPrivateBriefing,false);
  assert.equal(e.post({action:'privateMorningBriefing',token:o}).success,true);
  e.rows[1][3]='false';
  assert.equal(e.post({action:'privateMorningBriefing',token:o}).code,'PRIVATE_BRIEFING_FORBIDDEN');
  assert.equal(e.post({action:'sessionInfo',token:o}).canReadPrivateBriefing,false);
});
test('testgas: briefing action answers exactly as v14 does (the route is absent there)',()=>{
  for(const user of ['owner','viewer']){
    const a=env('v14'),b=env('testgas'),ta=a.mint(user),tb=b.mint(user);
    assert.deepEqual(b.post({action:'privateMorningBriefing',token:tb}),a.post({action:'privateMorningBriefing',token:ta}));
  }
  // The dev preview Worker gates briefing reads on GAS sessionInfo; v14 sends no canReadPrivateBriefing.
  const a=env('v14'),b=env('testgas'),ta=a.mint('owner'),tb=b.mint('owner');
  assert.deepEqual(Object.keys(b.post({action:'sessionInfo',token:tb})).sort(),Object.keys(a.post({action:'sessionInfo',token:ta})).sort());
});
test('TEST-only perf recorder stores counts and timings, never tokens or user names',()=>{
  const e=env('repo'),t=e.mint('owner');e.post({action:'nhAccounts',token:t});
  assert.ok(e.count.cachePerf>=2,'recorder ran once per request');
  const bridge=fs.readFileSync('tests/staging/StagingBridge.gs','utf8');
  const fn=bridge.slice(bridge.indexOf('function securityEnvironmentPerfRecord_'),bridge.indexOf('function stagingPerfStats'));
  assert.ok(!/token|session\.u|userId|getId|STAGING_SHEET_ID/.test(fn));
  for(const file of ['gas/Security.gs','tests/staging/Security.test-gas-v14-phase2.gs']){
    const closeFn=fs.readFileSync(file,'utf8').match(/function securityRequestClose_[\s\S]*?\n\}/)[0];
    assert.ok(/action:r\.action,totalMs:[^,]+,n:r\.n,ms:r\.ms\}/.test(closeFn),'only action, totals and counters leave the scope');
    assert.ok(!fs.readFileSync(file,'utf8').includes('function securityEnvironmentPerfRecord_'),'Security has no recorder');
  }
});
test('editor cost probe measures the recorder cache read and write on a full-size blob',()=>{
  const e=env('repo');const logs=[];vm.runInContext('Logger',e.ctx).log=m=>logs.push(m);
  vm.runInContext('stagingPerfCacheCost()',e.ctx);
  assert.match(logs[0],/^STAGING_PERF_CACHE_COST \/ bytes=\d+ put p50=\d+ p95=\d+ get p50=\d+ p95=\d+$/);
  assert.equal(vm.runInContext('CacheService.getScriptCache()',e.ctx).get('perf_v1_costprobe'),null);
});
test('baseline race confirmed: on c4f3196 and TEST v14 a logout between read and touch is undone',()=>{
  for(const rev of ['base','v14']){
    const e=env(rev),t=e.mint('viewer');
    e.hooks.beforeSetS=()=>vm.runInContext(`deleteSession_('${t}')`,e.ctx);
    assert.equal(e.post({action:'externalHoldings',token:t}).success,true,rev);
    assert.equal(e.props.has('S_'+t),true,rev+': revoked session written back');
    assert.equal(e.post({action:'externalHoldings',token:t}).success,true,rev+': and accepted again');
  }
});

test('rollback to v14: sessions revoked on the candidate stay revoked; leftover markers are inert',()=>{
  for(const [cand,old] of [['testgas','v14'],['repo','base']]){
    const a=env(cand),t=a.mint('viewer'),keep=a.mint('owner');
    vm.runInContext('securityVerifyPassword_=(p,s)=>p==="current-password-1";securityNewPassword_=p=>"pbkdf2-sha256$600000$"+"a".repeat(32)+"$"+"b".repeat(64)',a.ctx);
    const pw=a.mint('viewer');
    assert.equal(a.post({action:'logout',token:t}).success,true);
    const r=a.post({action:'changePassword',token:pw,currentPass:'current-password-1',newPass:'new-password-123'});assert.equal(r.success,true);
    // Same Properties and Users sheet, old code.
    const b=env(old,{props:a.props,rows:a.rows});
    for(const tok of [t,pw])assert.equal(b.post({action:'externalHoldings',token:tok}).success,false,cand+'->'+old+': revoked token refused');
    assert.equal(b.post({action:'externalHoldings',token:r.token}).success,true);
    assert.equal(b.post({action:'externalHoldings',token:keep}).success,true);
    const xs=[...a.props.keys()].filter(k=>k.startsWith('X_'));assert.ok(xs.length>=2);
    b.reset();b.post({action:'externalHoldings',token:keep});assert.equal(b.count.propGetX,0,'old code never reads markers');
    // Rolling forward again: markers still within their hour keep blocking; nothing revoked comes back.
    const c=env(cand,{props:a.props,rows:a.rows});
    for(const tok of [t,pw])assert.equal(c.post({action:'externalHoldings',token:tok}).success,false);
    assert.equal(c.post({action:'externalHoldings',token:keep}).success,true);
  }
});

// ---- Additional verification requested before production approval (2026-12-11) ----
for(const variant of ['repo','testgas']){
  test(variant+': expiry race: a touch from a request read before expiry keeps the original lifetime and re-reads rights',()=>{
    const e=env(variant),start=Date.now()-60000;
    const t=e.mint('owner',{t:Date.now()-5*60000+3000,c:start});
    // Another request sees the session expired and deletes it while this one is between read and touch.
    e.hooks.beforeSetS=()=>{const raw=JSON.parse(e.props.get('S_'+t));raw.t=Date.now()-6*60000;e.props.set('S_'+t,JSON.stringify(raw));
      assert.equal(e.post({action:'sessionInfo',token:t}).success,false,'the later request is refused');
      assert.equal(e.props.has('S_'+t),false,'and removes the expired session');
      e.rows[1][3]='false';};
    e.post({action:'sessionInfo',token:t});
    const rec=JSON.parse(e.props.get('S_'+t)||'null');
    // The touch was earned by a request read inside the idle window (bounded by one request's run time).
    assert.ok(rec,'touch from the earlier request is kept (linearizes as that request first)');
    assert.equal(rec.c,start,'absolute lifetime is never reset by a touch');
    assert.equal(rec.u,'owner');assert.equal(rec.p,false);
    const info=e.post({action:'sessionInfo',token:t});assert.equal(info.isAdmin,false,'rights come from the Users sheet on every request, never from the session');
    e.rows[1][2]='pending';assert.equal(e.post({action:'sessionInfo',token:t}).success,false);assert.equal(e.props.has('S_'+t),false);
  });
  test(variant+': a touched session past its absolute lifetime is still refused and removed',()=>{
    const e=env(variant),t=e.mint('viewer',{c:Date.now()-12*3600000});
    assert.equal(e.post({action:'externalHoldings',token:t}).success,false);assert.equal(e.props.has('S_'+t),false);
    e.post({action:'logout',token:t});assert.equal([...e.props.keys()].some(k=>k.startsWith('X_')),false);
  });
  test(variant+': pruning keeps every marker an in-flight request could still need',()=>{
    // A resurrecting touch must have read S_ before the revoke deleted it, and reads X_ in the same run.
    // A GAS web-app run is capped at 6 minutes, so 60 minutes leaves at least a 10x margin.
    for(const ageMin of [0,6,30,59]){
      const e=env(variant),t=e.mint('viewer');
      e.hooks.beforeSetS=()=>{vm.runInContext(`securityRevokeSessions_(['${t}']);deleteSession_('${t}')`,e.ctx);e.props.set('X_'+t,String(Date.now()-ageMin*60000));
        const other=e.mint('owner');vm.runInContext(`securityRevokeSessions_(['${other}'])`,e.ctx);};
      assert.equal(e.post({action:'externalHoldings',token:t}).success,false,'marker aged '+ageMin+' min survives a prune and blocks');
      assert.equal(e.props.has('S_'+t),false);
    }
    // Only X_ keys are pruned; sessions and settings are never touched by the prune.
    const e=env(variant),live=e.mint('owner'),gone=e.mint('viewer');e.props.set('X_'+TOKEN('stale'),String(Date.now()-2*3600000));
    const before=[...e.props.keys()].filter(k=>!k.startsWith('X_')&&k!=='S_'+gone).sort();
    e.post({action:'logout',token:gone});
    assert.deepEqual([...e.props.keys()].filter(k=>!k.startsWith('X_')).sort(),before);assert.equal(e.props.has('S_'+live),true);
  });
  test(variant+': revocation never grows storage: each marker replaces a larger session entry',()=>{
    const e=env(variant),bytes=()=>[...e.props].filter(([k])=>/^[SX]_/.test(k)).reduce((n,[k,v])=>n+k.length+v.length,0);
    const toks=[];for(let i=0;i<20;i++){const r=vm.runInContext(`JSON.stringify(securitySessionRecord_('viewer',false))`,e.ctx);const t=TOKEN('s'+i);e.props.set('S_'+t,r);toks.push(t)}
    const peak=bytes();for(const t of toks)assert.equal(e.post({action:'logout',token:t}).success,true);
    assert.equal([...e.props.keys()].filter(k=>k.startsWith('X_')).length,20);
    assert.ok(bytes()<peak,'after '+toks.length+' logouts: '+bytes()+' < '+peak+' bytes');
  });
}
// ---- Revocation hardening (2026-12-11): marker write failures, storage pressure, locks ----
const PW_STUB='securityVerifyPassword_=(p,s)=>p==="current-password-1";securityNewPassword_=p=>"pbkdf2-sha256$600000$"+"a".repeat(32)+"$"+"b".repeat(64)';
const xCount=e=>[...e.props.keys()].filter(k=>k.startsWith('X_')).length;
const used=e=>[...e.props].reduce((n,[k,v])=>n+k.length+String(v).length,0);
// An in-flight touch is: write S_ (its copy, read before the revoke), then read X_, then delete S_ if marked.
function touchSteps(e,t){const rec=e.props.get('S_'+t);return [()=>e.props.set('S_'+t,rec),()=>{if(e.props.has('X_'+t))e.props.delete('S_'+t)}]}
for(const variant of ['repo','testgas']){
  test(variant+': marker write failure: logout still deletes the session and retries the marker after freeing space',()=>{
    const e=env(variant),t=e.mint('viewer');let tries=0;e.hooks.failX=k=>k==='X_'+t&&++tries===1;
    assert.equal(e.post({action:'logout',token:t}).success,true);
    assert.equal(e.props.has('S_'+t),false);assert.equal(e.props.has('X_'+t),true,'marker written on the retry');
    assert.equal(e.post({action:'externalHoldings',token:t}).success,false);
    // Both attempts fail: the session is still deleted (only the pre-marker race window remains).
    const f=env(variant),u=f.mint('viewer');f.hooks.failSetX=true;
    assert.equal(f.post({action:'logout',token:u}).success,true);assert.equal(f.props.has('S_'+u),false);assert.equal(f.post({action:'externalHoldings',token:u}).success,false);
  });
  test(variant+': every interleaving of an in-flight touch with a revoke whose first marker write fails ends revoked',()=>{
    // Revoker ops on the failure path: set X_ (fails) -> del S_ -> set X_ -> del S_ (+ prune). Place the
    // touch's write and marker read at every pair of positions (write before read).
    let cases=0;
    for(let w=0;w<=6;w++)for(let r=w;r<=6;r++){
      const e=env(variant),t=e.mint('viewer'),[write,check]=touchSteps(e,t);let first=true,op=0;
      e.hooks.failX=k=>{if(k==='X_'+t&&first){first=false;return true}return false};
      const at=()=>{if(op===w)write();if(op===r)check();op++};
      e.hooks.onOp=(kind,k)=>{if(k==='S_'+t||k==='X_'+t)at()};
      at();vm.runInContext(`securityRevokeSessions_(['${t}'],true)`,e.ctx);e.hooks.onOp=null;while(op<=6)at();
      assert.equal(e.props.has('S_'+t),false,'w='+w+' r='+r);
      assert.equal(e.post({action:'externalHoldings',token:t}).success,false);cases++;
    }
    assert.ok(cases>=20);
  });
  test(variant+': password change with several sessions where some marker writes fail revokes every old session',()=>{
    const e=env(variant);vm.runInContext(PW_STUB,e.ctx);
    const olds=Array.from({length:6},()=>e.mint('viewer')),changer=olds[0],other=e.mint('owner');const seen=new Set();
    e.hooks.failX=k=>{if([olds[1],olds[3],olds[4]].some(t=>k==='X_'+t)&&!seen.has(k)){seen.add(k);return true}return false};
    const r=e.post({action:'changePassword',token:changer,currentPass:'current-password-1',newPass:'new-password-123'});assert.equal(r.success,true);
    for(const t of olds){assert.equal(e.props.has('S_'+t),false);assert.equal(e.props.has('X_'+t),true);assert.equal(e.post({action:'externalHoldings',token:t}).success,false)}
    assert.equal(e.post({action:'externalHoldings',token:r.token}).success,true);assert.equal(e.post({action:'externalHoldings',token:other}).success,true,'other users untouched');
  });
  test(variant+': storage full: early-expired markers are pruned, the logout completes and storage recovers',()=>{
    const e=env(variant),t=e.mint('viewer'),keep=e.mint('owner');
    for(let i=0;i<40;i++)e.props.set('X_'+TOKEN('old'+i),String(Date.now()-20*60000));
    for(let i=0;i<5;i++)e.props.set('X_'+TOKEN('young'+i),String(Date.now()-2*60000));
    e.hooks.quota=used(e);
    assert.equal(e.post({action:'logout',token:t}).success,true);
    assert.equal(e.props.has('S_'+t),false);assert.equal(e.props.has('X_'+t),true);
    for(let i=0;i<5;i++)assert.equal(e.props.has('X_'+TOKEN('young'+i)),true,'markers younger than 10 min are kept');
    assert.equal([...e.props.keys()].filter(k=>k.includes(TOKEN('old0'))).length,0,'20-minute-old markers pruned under pressure');
    assert.ok(used(e)<e.hooks.quota,'space recovered');
    assert.equal(e.post({action:'externalHoldings',token:keep}).success,true,'live sessions keep working (touch fits)');
  });
  test(variant+': repeated login/logout: markers stay bounded and the soft cap never drops a marker under 10 minutes',()=>{
    const e=env(variant);
    for(let i=0;i<300;i++){const t=e.mint('viewer');e.post({action:'logout',token:t})}
    assert.equal(xCount(e),300);assert.ok(used(e)<=300*79+2000,'300 cycles: '+used(e)+' bytes');
    // Past the soft cap, only markers older than 10 minutes are pruned.
    for(let i=0;i<2100;i++)e.props.set('X_'+TOKEN('aged'+i),String(Date.now()-15*60000));
    const t=e.mint('viewer');e.post({action:'logout',token:t});
    assert.equal(xCount(e),301,'all aged markers pruned, every marker under 10 minutes kept');
    for(let i=0;i<2100;i++)e.props.set('X_'+TOKEN('young'+i),String(Date.now()-60000));
    const u=e.mint('viewer');e.post({action:'logout',token:u});assert.equal(xCount(e),2402,'young markers are never dropped');
  });
  test(variant+': locks: normal requests and logout take none; password change takes exactly one, never nested',()=>{
    const e=env(variant);vm.runInContext(PW_STUB,e.ctx);const t=e.mint('viewer'),o=e.mint('owner');
    for(const body of [{action:'externalHoldings'},{action:'sessionInfo'},{action:'nhQuotes',items:[{k:'k4',t:'fut',c:'A06'}]}]){e.lock.wait=0;e.post({...body,token:o});assert.equal(e.lock.wait,0,body.action)}
    e.lock.wait=0;e.post({action:'logout',token:t});assert.equal(e.lock.wait,0,'logout');
    const p=e.mint('viewer');e.lock.wait=0;e.lock.maxHeld=0;let fails=0;e.hooks.failX=k=>k.startsWith('X_')&&fails++<1;
    assert.equal(e.post({action:'changePassword',token:p,currentPass:'current-password-1',newPass:'new-password-123'}).success,true);
    assert.equal(e.lock.maxHeld,1,'no nested lock even on the failure path');assert.equal(e.lock.held,0,'released');
  });
  test(variant+': the normal path costs what phase 2 cost: one marker read per request, one scan per logout',()=>{
    const e=env(variant),t=e.mint('viewer');e.reset();e.post({action:'externalHoldings',token:t});
    assert.deepEqual([e.count.propGetX,e.count.getAll,e.count.propSetX],[1,0,0]);
    e.reset();e.post({action:'logout',token:t});assert.deepEqual([e.count.propSetX,e.count.getAll],[1,1]);
  });
}

// ---- Double marker failure (2026-12-11 follow-up): Users column F "not before" fallback ----
const col=(e,user)=>e.rows.find(r=>r[0]===user)[5];
for(const variant of ['repo','testgas']){
  test(variant+': double marker failure: every touch interleaving ends revoked on the next request',()=>{
    // Revoker ops: set X_ (fail) -> del S_ -> set X_ (fail) -> del S_ -> Users F write. The touch's
    // write and marker read go at every pair of positions; the following request must refuse.
    let cases=0;
    for(let w=0;w<=5;w++)for(let r=w;r<=5;r++){
      const e=env(variant),t=e.mint('viewer'),[write,check]=touchSteps(e,t);let op=0;e.hooks.failSetX=true;
      const at=()=>{if(op===w)write();if(op===r)check();op++};
      e.hooks.onOp=(kind,k)=>{if(k==='S_'+t||k==='X_'+t||kind==='sheet')at()};
      at();vm.runInContext(`securityRevokeSessions_(['${t}'])`,e.ctx);e.hooks.onOp=null;while(op<=5)at();
      assert.ok(col(e,'viewer')>0,'fallback written');
      assert.equal(e.post({action:'externalHoldings',token:t}).success,false,'w='+w+' r='+r);
      assert.equal(e.props.has('S_'+t),false,'refused session removed w='+w+' r='+r);cases++;
    }
    assert.equal(cases,21);
  });
  test(variant+': double marker failure via logout: fail-closed for that user only, new login works',()=>{
    const e=env(variant),t=e.mint('viewer'),sibling=e.mint('viewer'),other=e.mint('owner');e.hooks.failSetX=true;
    // A late touch from a request that read the session before the logout writes it back afterwards.
    const rec=e.props.get('S_'+t);
    assert.equal(e.post({action:'logout',token:t}).success,true);e.props.set('S_'+t,rec);
    assert.equal(e.post({action:'externalHoldings',token:t}).success,false,'resurrected session refused');
    assert.equal(e.post({action:'externalHoldings',token:sibling}).success,false,'fail-closed: other sessions of the same user end too');
    assert.equal(e.post({action:'externalHoldings',token:other}).success,true,'other users untouched');
    e.hooks.failSetX=false;const fresh=e.mint('viewer',{c:Date.now()+5,t:Date.now()+5});
    assert.equal(e.post({action:'externalHoldings',token:fresh}).success,true,'a session created afterwards works');
  });
  test(variant+': triple failure (markers and Users row): logout reports failure, session still deleted',()=>{
    const e=env(variant),t=e.mint('viewer');e.hooks.failSetX=true;e.hooks.failCol=c=>c===6;
    const r=e.post({action:'logout',token:t});
    assert.equal(r.success,false,'never claims a guaranteed revoke');
    assert.equal(e.props.has('S_'+t),false);assert.equal(e.post({action:'externalHoldings',token:t}).success,false);
  });
  test(variant+': single marker failure or success never writes the Users row (no extra cost)',()=>{
    const e=env(variant),t=e.mint('viewer'),u=e.mint('viewer');let n=0;e.hooks.failX=k=>k==='X_'+u&&n++<1;e.reset();
    e.post({action:'logout',token:t});e.post({action:'logout',token:u});
    assert.equal(e.count.sheetWrite,0);assert.equal(col(e,'viewer'),undefined);
    e.reset();const v=e.mint('owner');e.post({action:'externalHoldings',token:v});
    assert.deepEqual([e.count.usersRead,e.count.sheetWrite,e.count.propGetX],[1,0,1],'normal request unchanged');
  });
  test(variant+': password change writes column F before the hash and needs no marker at all',()=>{
    const e=env(variant);vm.runInContext(PW_STUB,e.ctx);e.hooks.failSetX=true;
    const olds=Array.from({length:4},()=>e.mint('viewer')),other=e.mint('owner'),order=[];
    const recs=olds.map(t=>e.props.get('S_'+t));
    e.hooks.onOp=(kind,k)=>{if(kind==='sheet')order.push(k)};
    const r=e.post({action:'changePassword',token:olds[0],currentPass:'current-password-1',newPass:'new-password-123'});e.hooks.onOp=null;
    assert.equal(r.success,true);assert.deepEqual(order,[6,2],'column F first, then the hash');
    olds.forEach((t,i)=>e.props.set('S_'+t,recs[i]));  // every old session written back by late touches
    for(const t of olds)assert.equal(e.post({action:'externalHoldings',token:t}).success,false);
    assert.equal(e.post({action:'externalHoldings',token:r.token}).success,true,'new token valid');
    assert.equal(e.post({action:'externalHoldings',token:other}).success,true);
  });
  test(variant+': password change: column F write failure changes nothing',()=>{
    const e=env(variant);vm.runInContext(PW_STUB,e.ctx);const t=e.mint('viewer'),hash=e.rows[2][1];e.hooks.failCol=c=>c===6;
    const r=e.post({action:'changePassword',token:t,currentPass:'current-password-1',newPass:'new-password-123'});
    assert.equal(r.success,false);assert.equal(e.rows[2][1],hash,'hash unchanged');assert.equal(e.lock.held,0,'lock released');
    e.hooks.failCol=null;assert.equal(e.post({action:'externalHoldings',token:t}).success,true,'session intact');
  });
  test(variant+': password change racing a fallback logout keeps the later cut-off and revokes both',()=>{
    const e=env(variant);vm.runInContext(PW_STUB,e.ctx);const a=e.mint('viewer'),b=e.mint('viewer');e.hooks.failSetX=true;
    let fresh;e.hooks.beforeSetS=()=>{fresh=JSON.parse(vm.runInContext(`securityChangePassword_('${b}','current-password-1','new-password-123').text`,e.ctx)).token};
    // With every marker write failing, the in-flight request (its Users row was read before the
    // change) may finish; the session it wrote back must not serve any later request.
    e.post({action:'externalHoldings',token:a});
    const cut=col(e,'viewer');assert.ok(cut>0);assert.equal(e.post({action:'logout',token:fresh}).success,true);
    assert.ok(col(e,'viewer')>=cut,'column F never moves backwards');
    for(const t of [a,b,fresh])assert.equal(e.post({action:'externalHoldings',token:t}).success,false);
  });
  test(variant+': locks: fallback logout takes exactly one, password change one, never nested',()=>{
    const e=env(variant);vm.runInContext(PW_STUB,e.ctx);e.hooks.failSetX=true;const t=e.mint('viewer'),p=e.mint('owner');
    e.lock.wait=0;e.lock.maxHeld=0;e.post({action:'logout',token:t});assert.equal(e.lock.wait,1);assert.equal(e.lock.maxHeld,1);assert.equal(e.lock.held,0);
    e.lock.maxHeld=0;assert.equal(e.post({action:'changePassword',token:p,currentPass:'current-password-1',newPass:'new-password-123'}).success,true);
    assert.equal(e.lock.maxHeld,1);assert.equal(e.lock.held,0);
  });
  test(variant+': storage full with no prunable markers: logout falls back and later requests refuse',()=>{
    const e=env(variant),t=e.mint('viewer');const rec=e.props.get('S_'+t);
    for(let i=0;i<5;i++)e.props.set('X_'+TOKEN('young'+i),String(Date.now()-60000));
    // Quota so tight that even after deleting the session no marker fits.
    e.hooks.quota=used(e)-e.props.get('S_'+t).length-('S_'+t).length;
    assert.equal(e.post({action:'logout',token:t}).success,true);e.hooks.quota=0;
    assert.equal(e.props.has('X_'+t),false,'no marker could be stored');e.props.set('S_'+t,rec);
    assert.equal(e.post({action:'externalHoldings',token:t}).success,false);
  });
}
test('rollback to v14 ignores column F; candidate sessions created after a cut-off still work',()=>{
  const e=env('testgas');e.hooks.failSetX=true;const t=e.mint('viewer');e.post({action:'logout',token:t});
  const shared={props:e.props,rows:e.rows},old=env('v14',shared),s=old.mint('viewer',{c:Date.now()+5,t:Date.now()+5});
  assert.equal(old.post({action:'externalHoldings',token:s}).success,true,'v14 reads only columns A-E');
  const back=env('testgas',shared);assert.equal(back.post({action:'externalHoldings',token:s}).success,true,'created after the cut-off');
});

// ---- v19 candidate: column F concurrency, clock skew, rollback (2026-12-11 GPT follow-up) ----
for(const variant of ['repo','testgas']){
  test(variant+': every column F write happens under the script lock and never moves it backwards',()=>{
    const e=env(variant);vm.runInContext(PW_STUB,e.ctx);e.hooks.failSetX=true;const held=[];
    e.hooks.onOp=(kind,c)=>{if(kind==='sheet'&&c===6)held.push(e.lock.held)};
    const a=e.mint('viewer');e.post({action:'logout',token:a});
    const p=e.mint('viewer',{c:Date.now()+5,t:Date.now()+5});e.post({action:'changePassword',token:p,currentPass:'current-password-1',newPass:'new-password-123'});
    e.hooks.onOp=null;assert.ok(held.length>=2&&held.every(h=>h===1),JSON.stringify(held));
    // A slower writer arriving with an older time (stale clock) cannot lower the cut-off.
    const far=Date.now()+60000;e.rows[2][5]=far;const b=e.mint('viewer',{c:far+1,t:Date.now()});e.post({action:'logout',token:b});
    assert.ok(e.rows[2][5]>=far+1,'cut-off kept and raised to the revoked session');
  });
  test(variant+': clock skew: a session stamped ahead by another server is still revoked',()=>{
    const e=env(variant);e.hooks.failSetX=true;const ahead=Date.now()+4000;
    const t=e.mint('viewer',{c:ahead,t:Date.now()}),rec=e.props.get('S_'+t);
    assert.equal(e.post({action:'logout',token:t}).success,true);e.props.set('S_'+t,rec);
    assert.ok(col(e,'viewer')>=ahead);assert.equal(e.post({action:'externalHoldings',token:t}).success,false);
    const f=env(variant);vm.runInContext(PW_STUB,f.ctx);f.hooks.failSetX=true;
    const old=f.mint('viewer',{c:ahead,t:Date.now()}),orec=f.props.get('S_'+old),ch=f.mint('viewer');
    const r=f.post({action:'changePassword',token:ch,currentPass:'current-password-1',newPass:'new-password-123'});assert.equal(r.success,true);
    f.props.set('S_'+old,orec);assert.equal(f.post({action:'externalHoldings',token:old}).success,false,'skewed old session refused');
    assert.equal(f.post({action:'externalHoldings',token:r.token}).success,true,'new token issued after the cut-off');
  });
  test(variant+': fallback purges the user\'s invalid sessions and retries markers in the freed space',()=>{
    const e=env(variant),t=e.mint('viewer'),s2=e.mint('viewer'),o=e.mint('owner');
    let failing=true;e.hooks.failX=k=>failing&&k==='X_'+t;
    e.hooks.onOp=(kind)=>{if(kind==='sheet')failing=false};   // storage recovers once the purge starts
    assert.equal(e.post({action:'logout',token:t}).success,true);e.hooks.onOp=null;
    assert.equal(e.props.has('S_'+s2),false,'sibling session removed at once');assert.equal(e.props.has('S_'+o),true);
    assert.equal(e.props.has('X_'+t),true,'marker stored after the purge');
  });
}
test('rollback after v19 revocations: which versions still refuse a revoked token',()=>{
  // Scenario A: markers stored (normal, or retried after the purge) -> v17 and v14 refuse; the
  // late-touch race is closed on v17 (marker) but open on v14 (no markers, the pre-phase-2 race).
  // Scenario B: every marker write failed and a late touch wrote the session back -> only code
  // with the column F check refuses it. Rollback below v19 must not be used in that state.
  const results={};
  for(const scenario of ['A','B']){
    const e=env('testgas'),t=e.mint('viewer'),rec=e.props.get('S_'+t);
    if(scenario==='B')e.hooks.failSetX=true;
    e.post({action:'logout',token:t});e.hooks.failSetX=false;e.props.set('S_'+t,rec);   // late touch
    for(const rev of ['v17','v14','testgas']){
      const shared={props:new Map(e.props),rows:e.rows.map(r=>r.slice())};
      results[scenario+':'+rev]=env(rev,shared).post({action:'externalHoldings',token:t}).success;
    }
  }
  console.log('ROLLBACK_MATRIX '+JSON.stringify(results));
  assert.deepEqual(results,{'A:v17':false,'A:v14':true,'A:testgas':false,'B:v17':true,'B:v14':true,'B:testgas':false});
});

// ---- Login vs password change (GPT follow-up 2026-12-11): verification and session issue ----
const PBK='pbkdf2-sha256$600000$'+'c'.repeat(32)+'$'+'d'.repeat(64);
function loginRace(variant,where){
  // where: 'verify' (change lands while the old password is being verified),
  //        'issue'  (change lands right after the session was written), 'after' (login completed first)
  const e=env(variant);e.rows[2][1]=PBK;
  // Real time passes between steps (PBKDF2 alone takes seconds): every Date.now() advances 1 ms.
  let tick=Date.now();e.ctx.Date=class extends Date{static now(){return ++tick}};
  vm.runInContext(`securityNewPassword_=p=>"pbkdf2-sha256$600000$"+"a".repeat(32)+"$"+"b".repeat(64)`,e.ctx);
  const other=e.mint('viewer');let fired=false;
  const change=()=>{if(fired)return;fired=true;const r=JSON.parse(vm.runInContext(`securityChangePassword_('${other}','old-password-123','new-password-123').text`,e.ctx));assert.equal(r.success,true,'change succeeded')};
  vm.runInContext('securityVerifyPassword_=(p,s)=>{const ok=p==="old-password-123"&&s===__PBK;if(__where==="verify")__change();return ok}',Object.assign(e.ctx,{__PBK:PBK,__where:where,__change:change}));
  if(where==='issue')e.hooks.beforeSetS=k=>{if(!fired)setImmediate?0:0};
  let login;
  if(where==='issue'){
    const orig=e.ctx.securityCreateSession_;
    e.ctx.securityCreateSession_=function(u,m){const t=orig(u,m);change();return t};
  }
  login=e.post({action:'login',user:'viewer',pass:'old-password-123'});
  if(where==='after')change();
  const usable=login.success===true&&e.post({action:'externalHoldings',token:login.token}).success===true;
  return {login:login.success===true,usable};
}
for(const variant of ['repo','testgas']){
  test(variant+': login with the old password never yields a usable session once a password change lands',()=>{
    for(const where of ['verify','issue','after']){
      const r=loginRace(variant,where);
      assert.equal(r.usable,false,where+': '+JSON.stringify(r));
    }
  });
  test(variant+': normal login still works and costs one extra Users read',()=>{
    const e=env(variant);e.rows[2][1]=PBK;vm.runInContext('securityVerifyPassword_=(p,s)=>p==="old-password-123"',e.ctx);e.reset();
    const r=e.post({action:'login',user:'viewer',pass:'old-password-123'});assert.equal(r.success,true);
    assert.equal(e.count.usersRead,2,'verify read + post-issue recheck');
    assert.equal(e.post({action:'externalHoldings',token:r.token}).success,true);
  });
}
