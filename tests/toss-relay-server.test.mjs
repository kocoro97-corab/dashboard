// 토스 조회 중계 서버: 서명 검사·조회 항목 제한. 가짜 어댑터만 사용.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createRelayHandler,sign,TOSS_RELAY_OPS} from '../relay/toss-readonly/server.mjs';
const KEY='k'.repeat(40);
let clock=Date.parse('2026-12-12T22:00:00+09:00');
function fakeReader(calls){
 const rec=(n,v)=>async(...a)=>{calls.push([n,...a]);if(v instanceof Error)throw v;return v};
 return {quotes:rec('quotes',[{symbol:'005930',p:70100,prev:69000}]),indices:rec('indices',[]),rankings:rec('rankings',{rows:[]}),
  accounts:rec('accounts',[{accountSeq:7,tail:'8901',type:'BROKERAGE'}]),holdings:rec('holdings',Object.assign(new Error('x'),{code:'TOSS_IP_NOT_ALLOWED'})),
  transactions:rec('transactions',Object.assign(new Error('secret detail'),{code:'WEIRD'}))};
}
async function withServer(fn){
 const calls=[],h=createRelayHandler({reader:fakeReader(calls),sharedKey:KEY,now:()=>clock});
 const s=http.createServer(h);await new Promise(r=>s.listen(0,'127.0.0.1',r));
 const base=`http://127.0.0.1:${s.address().port}`;
 const call=async(obj,{ts=clock,key=KEY,sig,path='/v1/read',method='POST',raw}={})=>{
  const body=raw??JSON.stringify(obj);
  const r=await fetch(base+path,{method,headers:{'content-type':'application/json','x-myinvest-ts':String(ts),'x-myinvest-sig':sig??sign(key,ts,body)},body:method==='POST'?body:undefined});
  return {status:r.status,j:await r.json()};
 };
 try{await fn(call,calls,base)}finally{s.close()}
}
test('조회 항목은 여섯 가지뿐',()=>{assert.deepEqual(TOSS_RELAY_OPS,['quotes','indices','rankings','accounts','holdings','transactions'])});
test('서명된 조회는 통과',async()=>withServer(async(call,calls)=>{
 const r=await call({op:'quotes',args:{symbols:['005930']}});
 assert.equal(r.status,200);assert.deepEqual(r.j,{ok:true,data:[{symbol:'005930',p:70100,prev:69000}]});
 assert.deepEqual(calls[0],['quotes',['005930']]);
 assert.equal((await call({op:'accounts'})).j.data[0].tail,'8901');
}));
test('서명 오류·시각 초과·재사용은 거부',async()=>withServer(async(call,calls)=>{
 assert.equal((await call({op:'accounts'},{key:'x'.repeat(40)})).j.code,'RELAY_AUTH');
 assert.equal((await call({op:'accounts'},{ts:clock-120000})).j.code,'RELAY_STALE');
 assert.equal((await call({op:'accounts'},{sig:'zz'})).j.code,'RELAY_AUTH');
 const body=JSON.stringify({op:'accounts',n:1}),sig=sign(KEY,clock,body);
 assert.equal((await call(null,{raw:body,sig})).status,200);
 const again=await call(null,{raw:body,sig});assert.equal(again.status,401);assert.equal(again.j.code,'RELAY_REPLAY');
 assert.equal(calls.length,1);
}));
test('주문 등 다른 경로·항목은 없음',async()=>withServer(async(call,calls,base)=>{
 for(const op of ['orders','placeOrder','_get','constructor','__proto__'])assert.equal((await call({op})).j.code,'RELAY_BAD_REQUEST');
 assert.equal((await call({op:'accounts'},{path:'/api/v1/orders'})).status,404);
 assert.equal((await fetch(base+'/v1/read')).status,404);
 assert.equal((await (await fetch(base+'/healthz')).json()).service,'toss-readonly');
 assert.equal((await call({op:'quotes',args:{symbols:['AAPL']}})).j.code,'RELAY_BAD_REQUEST');
 assert.equal((await call({op:'holdings',args:{account:'7'}})).j.code,'RELAY_BAD_REQUEST');
 assert.equal(calls.length,0);
}));
test('토스 오류는 정해진 코드만 전달',async()=>withServer(async call=>{
 const a=await call({op:'holdings',args:{account:7}});assert.equal(a.status,502);assert.equal(a.j.code,'TOSS_IP_NOT_ALLOWED');
 const b=await call({op:'transactions',args:{account:7}});assert.deepEqual(b.j,{ok:false,code:'TOSS_UPSTREAM'});
}));
test('허용한 화면 주소만 브라우저 호출 가능',async()=>withServer(async(call,calls,base)=>{
 const pre=await fetch(base+'/v1/read',{method:'OPTIONS',headers:{origin:'https://kocoro97-corab.github.io','access-control-request-private-network':'true'}});
 assert.equal(pre.status,204);assert.equal(pre.headers.get('access-control-allow-private-network'),'true');
 assert.equal(pre.headers.get('access-control-allow-origin'),'https://kocoro97-corab.github.io');
 const evil=await fetch(base+'/healthz',{headers:{origin:'https://evil.example'}});assert.equal(evil.status,403);assert.equal(evil.headers.get('access-control-allow-origin'),null);
 const ok=await fetch(base+'/healthz',{headers:{origin:'https://kocoro97-corab.github.io'}});assert.equal(ok.headers.get('access-control-allow-origin'),'https://kocoro97-corab.github.io');
}));
test('공유 키가 짧으면 시작하지 않음',()=>{assert.throws(()=>createRelayHandler({reader:{},sharedKey:'short'}),/RELAY_CONFIG/)});
