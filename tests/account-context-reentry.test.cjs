'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('js/app-context.js','utf8');
function setup({quoteDue=false}={}){
 let finishNH,token='synthetic-owner';
 const calls=[];
 const cfg={devSession:true,persistentRelay:true,accountReads:true};
 const root={window:{MYINVEST_TRANSPORT_CONFIG:cfg},MYINVEST_TRANSPORT_CONFIG:cfg,
  LS:k=>k==='invest_session_token'?token:k==='invest_is_admin'?'true':false,hasRecentNHAccountRead:()=>false,
  externalAssetsCurrent:()=>true,refreshExternalPricesIfNeeded:async current=>{if(quoteDue&&current())calls.push('expired-quotes')},loadExternalMaster:async()=>{calls.push('master')},loadExternalAssets:async()=>{calls.push('external')},
  loadNHAccounts:options=>{calls.push(options.force?'nh-force':'nh');return new Promise(r=>{finishNH=r})}};
 vm.runInNewContext(source,root);
 return {api:root.AppContext.create(),calls,complete:()=>finishNH(true),token:t=>{token=t}};
}
test('warm account reuses valid external records; manual refresh still loads both',async()=>{
 const f=setup();
 const first=f.api.accounts();await Promise.resolve();f.complete();await first;
 assert.deepEqual(f.calls,['nh']);
 const manual=f.api.accounts(true);await Promise.resolve();f.complete();await manual;
 assert.deepEqual(f.calls,['nh','master','nh-force','external']);
});
test('a navigated or logged-out account chain does not start its remaining private read',async()=>{
 for(const cancel of [f=>f.api.cancelPending({keepSharedPublic:true}),f=>f.token('other-session')]){
  const f=setup();
  const read=f.api.accounts(true);await Promise.resolve();cancel(f);f.complete();
  await read;
  assert.deepEqual(f.calls,['master','nh-force']);
 }
});

test('reused external holdings can refresh only expired quotes, never reread holdings',async()=>{
 const f=setup({quoteDue:true});
 const first=f.api.accounts();await Promise.resolve();f.complete();await first;
 assert.deepEqual(f.calls,['nh','expired-quotes']);
 const manual=f.api.accounts(true);await Promise.resolve();f.complete();await manual;
 assert.deepEqual(f.calls,['nh','expired-quotes','master','nh-force','external']);
});
test('cancelled account entry cannot start an expired quote refresh',async()=>{
 const f=setup({quoteDue:true});const read=f.api.accounts();await Promise.resolve();
 f.api.cancelPending({keepSharedPublic:true});f.complete();await read;
 assert.deepEqual(f.calls,['nh']);
});

test('shared portfolio calculation reuses equal inputs but never shares mutable results or expired quotes',()=>{
 const {build}=require('../js/account-overview.js'),{analyze}=require('../js/work-portfolio.js');
 let token='owner',calls=0,expired=false,remaining=3600000;
 const cfg={devSession:true,accountReads:true};
 const root={window:{MYINVEST_TRANSPORT_CONFIG:cfg},MYINVEST_TRANSPORT_CONFIG:cfg,structuredClone,
  LS:k=>k==='invest_session_token'?token:k==='invest_is_admin'?'true':false,sessionLeftMs:()=>remaining,
  NH_ACCOUNT_SESSION:'owner',NH_ACCOUNTS:[],NH_ACCOUNT_FETCHED_AT:1,NH_ACCOUNT_UPDATED:null,
  EXT_ASSETS:[{accountType:'ISA',code:'123456',quantity:2,avgPrice:100,match:{status:'matched'}}],
  EXT_SAVED_ROWS:[],EXT_SAVED_REV:'r1',extRows:rows=>rows,
  extValuationPrices:()=>expired?{}:{'123456':{price:110}},
  document:{getElementById:()=>null},AccountOverview:{build},
  WorkPortfolio:{analyze:input=>{calls++;return analyze(input)}}};
 root.EXT_SAVED_ROWS=structuredClone(root.EXT_ASSETS);
 vm.runInNewContext(source,root);
 const ctx=root.AppContext.create(),first=ctx.snapshot();
 assert.equal(first.knownSubtotal,220);first.result.summary.valueKrw=9999;
 for(let i=0;i<8;i++)assert.equal(ctx.snapshot().result.summary.valueKrw,220);
 assert.equal(calls,1);
 expired=true;assert.equal(ctx.snapshot().knownSubtotal,null);assert.equal(calls,2);
 expired=false;assert.equal(ctx.snapshot().knownSubtotal,220);assert.equal(calls,3);
 root.EXT_ASSETS[0].quantity=3;assert.equal(ctx.snapshot().knownSubtotal,330);assert.equal(calls,4);
 token='other';ctx.snapshot();assert.equal(calls,5);
 cfg.endpoint='changed';ctx.snapshot();assert.equal(calls,6);
 remaining=0;ctx.snapshot();ctx.snapshot();assert.equal(calls,8);
 remaining=3600000;ctx.snapshot();ctx.clear();ctx.snapshot();assert.equal(calls,10);
});
