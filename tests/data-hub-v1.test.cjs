'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Hub=require('../js/data-hub-v1.js');
const Idle=require('../js/view-idle-preload.js');
const store=()=>{const m=new Map();return {m,getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)}};
const pages=['home','market','sectors','stocks','strategy','news','accounts'];
test('usage order puts datasets of the most visited menus first',()=>{
 const local=store(),hub=Hub.create({local,pages});
 assert.deepEqual(hub.order('home'),['themes.day','news.feed']);
 for(let i=0;i<5;i++)hub.recordVisit('news');
 assert.deepEqual(hub.order('home'),['news.feed','themes.day']);
 hub.recordVisit('unknown-page');assert.equal(hub.usage()['unknown-page'],undefined);
 assert.ok(![...local.m.values()].some(v=>/token|account/i.test(v)),'usage stores menu names and counts only');
});
test('public snapshot restores only for the same session within the TTL',()=>{
 let t=1_000_000,token='tok-A';const session=store();
 const hub=Hub.create({session,now:()=>t,scope:()=>token});
 assert.equal(hub.save('themes.day',{rows:[1]},t),true);
 assert.ok(![...session.m.values()].some(v=>v.includes('tok-A')),'token is not stored');
 assert.deepEqual(hub.restore('themes.day').value,{rows:[1]});
 token='tok-B';assert.equal(hub.restore('themes.day'),null,'other login session cannot restore');
 token='tok-A';hub.save('themes.day',{rows:[2]},t);t+=600000;assert.equal(hub.restore('themes.day'),null,'expired snapshot is dropped');
 assert.equal(session.m.size,0);
 assert.equal(hub.save('news.feed',{x:1},t),false,'non-persisted dataset is not saved');
 token=null;assert.equal(hub.save('themes.day',{rows:[3]},t),false,'no session, no snapshot');
});
test('clear removes snapshots and counters',()=>{
 const session=store(),hub=Hub.create({session,now:()=>5,scope:()=>'s'});
 hub.save('themes.day',{rows:[1]},5);hub.count('themes.day','requests');hub.clear();
 assert.equal(session.m.size,0);assert.equal(hub.status()['themes.day'].requests,0);
});
test('idle rotation appends shared datasets on every page, after market targets',()=>{
 const hub=Hub.create({local:store(),pages});globalThis.MYInvestDataHub=hub;
 try{
  const home=Idle.rotationTargets({page:'home',market:'KR'},false).map(x=>x.kind+':'+(x.id??x.market));
  assert.deepEqual(home.slice(-2),['dataset:themes.day','dataset:news.feed']);
  assert.ok(home.indexOf('market-inputs:KR')<home.indexOf('dataset:themes.day'));
  assert.deepEqual(Idle.rotationTargets({page:'news',market:'KR'},false).map(x=>x.id),['news.feed','themes.day'],'current menu breaks ties');
  assert.deepEqual(Idle.rotationTargets({page:'home',market:'KR'},true).filter(x=>x.kind==='dataset'),[],'partial foreground keeps the existing minimum');
 }finally{delete globalThis.MYInvestDataHub}
});
test('idle queue warms datasets in usage order and reuses within the TTL',async()=>{
 const hub=Hub.create({local:store(),pages});for(let i=0;i<3;i++)hub.recordVisit('news');globalThis.MYInvestDataHub=hub;
 try{
  let clock=0;const timers=[],loads=[];
  const s={enabled:true,authenticated:true,publicConnected:true,scope:'x',visible:true,page:'news',market:'KR',revision:1};
  const idle=Idle.create({state:()=>s,readState:()=>({active:0,queued:0,limit:2,backpressureMs:0}),load:async item=>{loads.push(item.id);return true},
   later:(fn,ms)=>{timers.push({fn,at:clock+ms});return timers.length},clearLater:()=>{},now:()=>clock});
  idle.schedule('news');
  for(let i=0;i<6;i++){const next=timers.shift();if(!next)break;clock=Math.max(clock,next.at);await next.fn();await new Promise(r=>setImmediate(r))}
  assert.deepEqual(loads,['news.feed','themes.day']);
  const stats=idle.publicStats();assert.equal(stats.completed,2);
 }finally{delete globalThis.MYInvestDataHub}
});
