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
