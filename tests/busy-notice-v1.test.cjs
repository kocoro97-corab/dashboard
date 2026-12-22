'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const N=require('../js/busy-notice-v1.js');
function doc(){const body={items:[],append(x){this.items.push(x)}};return {body,createElement:()=>({style:{},dataset:{},hidden:false,textContent:'',attrs:{},setAttribute(k,v){this.attrs[k]=v},addEventListener(k,f){this['on'+k]=f}})}}
function setup(){const timers=new Map();let id=0;const d=doc(),n=N.create({doc:d,setTimer:(f,ms)=>{timers.set(++id,{f,ms});return id},clearTimer:t=>timers.delete(t)});return {d,n,timers,fire(){const [[k,t]]=timers;timers.delete(k);t.f()}}}
test('다시 보내는 동안 알리고, 모두 끝나면 사라진다',()=>{
 const x=setup();x.n.on({phase:'retry',attempt:1});x.n.on({phase:'retry',attempt:1});x.n.on({phase:'retry',attempt:2});
 assert.deepEqual(x.n.state(),{pending:2,visible:true,text:'서버 혼잡, 다시 시도 중'});assert.equal(x.d.body.items.length,1);assert.equal(x.d.body.items[0].attrs.role,'status');
 x.n.on({phase:'recovered',attempt:1});assert.equal(x.n.state().text,'서버 혼잡, 다시 시도 중','다른 요청이 남아 있다');
 x.n.on({phase:'recovered',attempt:2});assert.equal(x.n.state().text,'다시 연결됐습니다');x.fire();assert.equal(x.n.state().visible,false);
});
test('끝내 실패하면 이유를 남기고, 취소는 조용히 닫는다',()=>{
 const x=setup();x.n.on({phase:'retry',attempt:1});x.n.on({phase:'failed',attempt:2});assert.match(x.n.state().text,/다시 눌러 주세요/);x.d.body.items[0].onclick();assert.equal(x.n.state().visible,false);
 x.n.on({phase:'retry',attempt:1});x.n.on({phase:'end',attempt:1});assert.equal(x.n.state().visible,false);assert.equal(x.timers.size,0);
 x.n.on({phase:'other'});x.n.on(null);assert.equal(x.n.state().visible,false);
});
