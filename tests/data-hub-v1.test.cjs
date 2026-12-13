'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Hub=require('../js/data-hub-v1.js');
const Idle=require('../js/view-idle-preload.js');
const store=()=>{const m=new Map();return {m,getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)}};
const pages=['home','market','sectors','stocks','strategy','news','accounts'];
test('usage order puts datasets of the most visited menus first',()=>{
 const local=store(),hub=Hub.create({local,pages});
 assert.deepEqual(hub.order('home'),['themes.day','news.feed','calendar.near','flow.kr','krx.leaders','trend.market','krx.top']);
 for(let i=0;i<5;i++)hub.recordVisit('news');
 assert.deepEqual(hub.order('home').slice(0,2),['news.feed','calendar.near']);
 hub.recordVisit('unknown-page');assert.equal(hub.usage()['unknown-page'],undefined);
 assert.ok(![...local.m.values()].some(v=>/token|account/i.test(v)),'usage stores menu names and counts only');
});
test('clear resets counters',()=>{
 const hub=Hub.create({local:store()});hub.count('themes.day','requests');hub.clear();
 assert.equal(hub.status()['themes.day'].requests,0);
});
test('idle rotation appends shared datasets on every page, after market targets',()=>{
 const hub=Hub.create({local:store(),pages});globalThis.MYInvestDataHub=hub;
 try{
  const home=Idle.rotationTargets({page:'home',market:'KR'},false).map(x=>x.kind+':'+(x.id??x.market));
  assert.deepEqual(home.slice(-7),['dataset:themes.day','dataset:news.feed','dataset:calendar.near','dataset:flow.kr','dataset:krx.leaders','dataset:trend.market','dataset:krx.top']);
  assert.ok(home.indexOf('market-inputs:KR')<home.indexOf('dataset:themes.day'));
  assert.deepEqual(Idle.rotationTargets({page:'news',market:'KR'},false).map(x=>x.id),['news.feed','calendar.near','themes.day','flow.kr','krx.top','krx.leaders','trend.market'],'current menu breaks ties');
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
  for(let i=0;i<20;i++){const next=timers.shift();if(!next)break;clock=Math.max(clock,next.at);await next.fn();await new Promise(r=>setImmediate(r))}
  // 첫 한 바퀴(7개)는 사용 순서대로 받는다.
  assert.deepEqual(loads.slice(0,7),['news.feed','calendar.near','themes.day','flow.kr','krx.top','krx.leaders','trend.market']);
  const stats=idle.publicStats();assert.equal(stats.completed,loads.length);
 }finally{delete globalThis.MYInvestDataHub}
});
test('need shares one in-flight read per dataset and counts failures',async()=>{
 const hub=Hub.create({local:store()});let calls=0,release;
 hub.define('themes.day',({count})=>{calls++;count('requests');return new Promise(r=>{release=r})});
 const a=hub.need('themes.day'),b=hub.need('themes.day');await new Promise(r=>setImmediate(r));release(true);
 assert.equal(await a,true);assert.equal(await b,true);assert.equal(calls,1);
 assert.deepEqual([hub.status()['themes.day'].requests,hub.status()['themes.day'].reused],[1,1]);
 hub.define('news.feed',()=>{throw Error('x')});assert.equal(await hub.need('news.feed'),false);assert.equal(hub.status()['news.feed'].failed,1);
 assert.equal(await hub.need('flow.kr'),'skipped','undefined loader');
 hub.define('accounts.private',()=>true);assert.equal(await hub.need('accounts.private'),'skipped','only registered public datasets');
});
test('need reuses a success for the TTL and backs off a failure across menus',async()=>{
 let t=0,calls=0,result=false;const hub=Hub.create({local:store(),now:()=>t});
 hub.define('themes.day',()=>{calls++;return result});
 assert.equal(await hub.need('themes.day'),false);assert.equal(await hub.need('themes.day'),false);assert.equal(calls,1,'failure is not retried at once');
 t+=120000;result=true;assert.equal(await hub.need('themes.day'),true);assert.equal(calls,2,'retried after the back-off');
 t+=599999;assert.equal(await hub.need('themes.day'),true);assert.equal(calls,2,'success reused within the TTL');
 t+=1;await hub.need('themes.day');assert.equal(calls,3,'read again after the TTL');
 await hub.need('themes.day',{force:true});assert.equal(calls,4,'explicit refresh bypasses reuse');
 hub.clear();await hub.need('themes.day');assert.equal(calls,5,'logout clears reuse');
});
