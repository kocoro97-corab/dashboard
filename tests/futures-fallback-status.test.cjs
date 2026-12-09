'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','js','market.js'),'utf8');
const begin=source.indexOf('async function fillFutures(');
const end=source.indexOf('\nconst isKR=',begin);
assert.ok(begin>=0&&end>begin,'future fallback function exists');
const startTrace=source.indexOf('function traceFuture('),endTrace=source.indexOf('async function fillNH(',startTrace);
const functionCode=source.slice(startTrace,endTrace)+source.slice(begin,end);
function harness(fetcher,current=()=>true){
 const seen={errors:new Map([['future:k3','NH_NO_PRICE']]),calls:[],diagnostic:[]};
 const Q={},SRC={},QT={},FQ={},FST={};
 const rootFutureStatus=(id,error)=>{seen.calls.push({id,error});if(error===null)seen.errors.delete('future:'+id);else seen.errors.set('future:'+id,error)};
 const nnum=v=>v==null||v===''?null:Number.isFinite(Number(v))?Number(v):null;
 const fn=new Function('getJSON','FUT','nnum','hms','FQ','FST','Q','SRC','QT','rootFutureStatus','publicReadScope','window',functionCode+';return fillFutures')(
  fetcher,{k3:'KR4A016C0004'},nnum,()=>'18:05:00',FQ,FST,Q,SRC,QT,rootFutureStatus,()=>current,{MYINVEST_TRANSPORT_CONFIG:{devSession:true},location:{hash:'#/market'},MYInvestWebPerformance:{futureValidation:(...items)=>seen.diagnostic.push(items)}});
 return{fn,seen,Q,SRC,QT,FQ,FST};
}
test('successful Daum fallback clears prior NH_NO_PRICE without claiming NH source',async()=>{
 const h=harness(async()=>({tradePrice:786.15,prevClosingPrice:770.22,kospi200:{tradePrice:786.1}}));
 const result=await h.fn(new Set());
 assert.equal(result.ok,1);assert.equal(result.fail,0);
 assert.equal(h.Q.k3.p,786.15);assert.equal(h.SRC.k3,'D');
 assert.ok(!h.seen.errors.has('future:k3'));
 assert.deepEqual(h.seen.calls,[{id:'k3',error:null}]);
 assert.equal(h.Q.k3.contractVerified,undefined);
 assert.deepEqual(h.seen.diagnostic,[['market','daum','k3','display_only']]);
 assert.ok(Number.isFinite(h.QT.k3));
});
test('failed Daum fallback does not clear unresolved NH failure',async()=>{
 const h=harness(async()=>({tradePrice:null,prevClosingPrice:null}));
 const result=await h.fn(new Set());
 assert.equal(result.ok,0);assert.equal(result.fail,1);
 assert.equal(h.seen.errors.get('future:k3'),'NH_NO_PRICE');
 assert.equal(h.SRC.k3,undefined);
 assert.equal(h.seen.calls.length,0);
});
test('skipped Daum fallback does not accidentally clear existing diagnostics',async()=>{
 const h=harness(async()=>{throw Error('must not call')});
 const result=await h.fn(new Set(['k3']));
 assert.equal(result.ok,0);
 assert.equal(h.seen.errors.get('future:k3'),'NH_NO_PRICE');
});

test('fallback response from a departed route cannot update quotes or clear its error',async()=>{
 let current=true,finish;const h=harness(()=>new Promise(r=>finish=r),()=>current),pending=h.fn(new Set());current=false;finish({tradePrice:786,prevClosingPrice:770});await pending;assert.equal(h.Q.k3,undefined);assert.equal(h.seen.calls.length,0);
});

const readStart=source.indexOf('async function getTxt('),readEnd=source.indexOf('\nfunction openDg(',readStart);
const quoteStart=source.indexOf('async function quote('),quoteEnd=source.indexOf('\nconst KY=',quoteStart);
function fullReadFixture(oneRead){
 let calls=0;
 const rel={isRelay:()=>true,publicRead:async()=>{calls++;return oneRead();}};
 const net={ok:0,fail:0,log:[]};
 const get=new Function('DashboardTransport','MYP','NET',
  source.slice(startTrace,endTrace)+source.slice(readStart,readEnd)+source.slice(quoteStart,quoteEnd)+';return quote;')(rel,()=>'',net);
 const h=harness(new Function('DashboardTransport','MYP','NET',
  source.slice(startTrace,endTrace)+source.slice(readStart,readEnd)+';return getJSON;')(rel,()=>'',net));
 return {get,h,reads:()=>calls};
}
for(const [name,raw,expected] of [
 ['cooldown',()=>{throw Object.assign(Error('PRIVATE_TEST_CANARY'),{code:'READ_COOLDOWN'});},'relay_deferred'],
 ['relay HTTP',()=>new Response('',{status:502}),'relay_http_error'],
 ['malformed JSON',()=>new Response('INVALID PRIVATE_TEST_CANARY',{status:200}),'malformed_response'],
 ['transport',()=>{throw new TypeError('PRIVATE_TEST_CANARY');},'transport_error'],
 ['authentication',()=>new Response('',{status:401}),'auth_denied']
])test('both futures display paths distinguish '+name+' with no extra request or raw material',async()=>{
 const f=fullReadFixture(raw),st=[];
 assert.equal(await f.get('YM=F',undefined,r=>st.push(r)),null);
 const domestic=await f.h.fn(new Set());
 assert.deepEqual(st,[expected]);assert.equal(domestic.fail,1);
 assert.deepEqual(f.h.seen.diagnostic,[['market','daum','k3',expected]]);
 assert.equal(f.reads(),2);
 assert.equal(f.h.Q.k3,undefined);
 assert.doesNotMatch(JSON.stringify([st,f.h.seen.diagnostic]),/PRIVATE_TEST_CANARY/);
});
