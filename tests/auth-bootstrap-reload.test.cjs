'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');

const authSource=fs.readFileSync('js/auth.js','utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));

function fixture(readyState,trackLogout=false){
  const listeners=new Map(),requests=[],nodes=new Map(),storage=new Map([
    ['invest_session_token',JSON.stringify('synthetic-session')],
    ['invest_last_active',String(Date.now())]
  ]);
  const localStorage={
    getItem:key=>storage.get(key)??null,
    setItem:(key,value)=>storage.set(key,String(value)),
    removeItem:key=>storage.delete(key)
  };
  function node(id){
    if(!nodes.has(id))nodes.set(id,{
      id,dataset:{},style:{display:''},value:'',
      addEventListener(){},remove(){},classList:{add(){},remove(){}},replaceChildren(){}
    });
    return nodes.get(id);
  }
  const document={
    readyState,getElementById:node,
    addEventListener:(name,fn)=>listeners.set(name,fn)
  };
  const sessionEvents=new Map(),timers=new Set();let serial=0;
  const window={addEventListener(k,fn,options){sessionEvents.set(k,{fn,capture:options?.capture===true})},
    removeEventListener(k,fn,capture){const v=sessionEvents.get(k);if(v?.fn===fn&&v.capture===(capture===true))sessionEvents.delete(k)}};
  const sessionResources=()=>({listeners:[...sessionEvents.keys()].filter(k=>['wheel','touchstart','touchmove','pointerdown','click','keydown','input','visibilitychange','pageshow','focus'].includes(k)).length,timers:timers.size});
  const fetch=(url,opts)=>{
    const request=JSON.parse(opts.body);
    requests.push(request.action);
    assert.ok(request.action==='sessionInfo'||trackLogout&&request.action==='logout');
    return Promise.resolve({json:async()=>({
      success:true,isAdmin:true,mustChangePassword:false
    })});
  };
  const sandbox={document,window,localStorage,sessionStorage:localStorage,
    fetch,setInterval:()=>{timers.add(++serial);return serial},clearInterval:id=>timers.delete(id),setTimeout:()=>1,
    clearTimeout:()=>{},console};
  vm.runInNewContext(authSource,sandbox,{filename:'auth.js'});
  return {listeners,requests,nodes,storage,node,sandbox,sessionResources};
}

test('deferred interactive script waits for complete initialization before session restore',async()=>{
  const f=fixture('interactive');
  assert.equal(f.requests.length,0);
  assert.equal(typeof f.listeners.get('DOMContentLoaded'),'function');
  f.listeners.get('DOMContentLoaded')();
  await tick();
  assert.deepEqual(f.requests,['sessionInfo']);
  assert.equal(f.node('appContainer').style.display,'block');
  assert.equal(f.node('authGuard').style.display,'none');
  assert.equal(f.storage.has('invest_session_token'),true);
});
test('late-loaded auth script restores on a microtask after declarations initialize',async()=>{
  const f=fixture('complete');
  assert.equal(f.requests.length,0);
  await tick();
  assert.deepEqual(f.requests,['sessionInfo']);
  assert.equal(f.node('appContainer').style.display,'block');
});

test('auth listeners and timer do not survive logout or an already expired restore',async()=>{
 const f=fixture('complete',true);await tick();
 assert.deepEqual(f.sessionResources(),{listeners:10,timers:1});
 for(let cycle=0;cycle<40;cycle++){
  f.sandbox.logout();assert.deepEqual(f.sessionResources(),{listeners:0,timers:0});
  f.storage.set('invest_session_token',JSON.stringify('synthetic-session'));
  f.storage.set('invest_last_active',String(Date.now()));
  f.sandbox.startSessionTimer(false);f.sandbox.startSessionTimer(false);
  assert.deepEqual(f.sessionResources(),{listeners:10,timers:1});
  f.node('appContainer').style.display='block';
 }
 f.storage.set('invest_last_active','1');
 f.sandbox.startSessionTimer(false);
 assert.deepEqual(f.sessionResources(),{listeners:0,timers:0});
 assert.equal(f.node('appContainer').style.display,'none');
});
