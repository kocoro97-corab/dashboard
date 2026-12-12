// 토스 조회 전용 어댑터: 합성 응답만 사용.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createTossReader} from '../relay/toss-readonly/toss-readonly.mjs';
const NOW=Date.parse('2026-12-11T10:00:00+09:00');
function fake(over={}){
 const calls=[];
 const f=async(url,opts)=>{const u=new URL(url);calls.push({path:u.pathname,method:opts.method,q:Object.fromEntries(u.searchParams),h:opts.headers});
  const j=b=>new Response(JSON.stringify(b),{status:200,headers:{'content-type':'application/json'}});
  if(over[u.pathname])return over[u.pathname](u,opts);
  if(u.pathname==='/oauth2/token')return j({access_token:'SYN',token_type:'Bearer',expires_in:86400});
  if(u.pathname==='/api/v1/prices')return j({result:u.searchParams.get('symbols').split(',').map(s=>({symbol:s,timestamp:'2026-12-11T09:59:58+09:00',lastPrice:'70100',currency:'KRW'}))});
  if(u.pathname==='/api/v1/candles'||u.pathname.endsWith('/candles'))return j({result:{candles:[{timestamp:'2026-12-11T00:00:00+09:00',closePrice:'70100'},{timestamp:'2026-12-10T00:00:00+09:00',closePrice:'69000'}],nextBefore:null}});
  if(u.pathname==='/api/v1/market-indicators/prices')return j({result:[{symbol:'KOSPI',timestamp:'2026-12-11T09:59:00+09:00',lastPrice:'2650.12'}]});
  if(u.pathname==='/api/v1/rankings')return j({result:{rankedAt:'2026-12-11T09:59:00+09:00',rankings:[{rank:1,symbol:'005930',currency:'KRW',price:{lastPrice:'70100',basePrice:'69000',changeRate:'0.0159'},tradingVolume:'100',tradingAmount:'1200000000000'},{rank:2,symbol:'AAPL',price:{}}]}});
  if(u.pathname==='/api/v1/accounts')return j({result:[{accountNo:'12345678901',accountSeq:7,accountType:'BROKERAGE'}]});
  return new Response('{}',{status:404});
 };
 return {f,calls};
}
const make=(k,o={})=>createTossReader({clientId:'id',clientSecret:'secret',fetchImpl:k.f,now:()=>NOW,sleep:async()=>{},...o});

test('현재가와 전일 종가, 전일 종가는 하루 동안 기억',async()=>{
 const k=fake(),t=make(k);
 const q=await t.quotes(['005930','000660','bad!']);
 assert.deepEqual(q.map(x=>[x.symbol,x.p,x.prev]),[['005930',70100,69000],['000660',70100,69000]]);
 const n=k.calls.length;await t.quotes(['005930']);assert.equal(k.calls.length,n+1,'현재가만 다시');
 assert.equal(k.calls.filter(c=>c.path==='/oauth2/token').length,1,'토큰 재사용');
 assert.ok(k.calls.filter(c=>c.path!=='/oauth2/token').every(c=>c.method==='GET'&&c.h.Authorization==='Bearer SYN'));
});
test('지수·랭킹 정리',async()=>{
 const t=make(fake());
 assert.deepEqual(await t.indices(),[{symbol:'KOSPI',p:2650.12,prev:69000,observedAt:Date.parse('2026-12-11T09:59:00+09:00')}]);
 const r=await t.rankings();assert.equal(r.rows.length,1);assert.equal(r.rows[0].value,1.2e12);assert.ok(Math.abs(r.rows[0].rate-1.59)<1e-9);
 await assert.rejects(t.rankings({type:'TOSS_SECURITIES_X'}),{code:'TOSS_BAD_REQUEST'});
});
test('주문 경로는 부를 수 없고, 계좌 조회는 계좌 키가 필요',async()=>{
 const k=fake(),t=make(k);
 for(const p of ['/api/v1/orders','/api/v1/orders/1/cancel','/api/v1/conditional-orders','/api/v1/buying-power'])await assert.rejects(t._get(p),{code:'TOSS_PATH_DENIED'});
 await assert.rejects(t._get('/api/v1/holdings'),{code:'TOSS_ACCOUNT_REQUIRED'});
 assert.ok(k.calls.every(c=>!c.path.includes('order')));
 assert.deepEqual(await t.accounts(),[{accountSeq:7,tail:'8901',type:'BROKERAGE'}]);
});
test('허용 IP 밖이면 TOSS_IP_NOT_ALLOWED',async()=>{
 const t=make(fake({'/oauth2/token':()=>new Response(JSON.stringify({error:'access_denied',error_description:'IP address not allowed'}),{status:403})}));
 await assert.rejects(t.quotes(['005930']),{code:'TOSS_IP_NOT_ALLOWED'});
});
