import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bindNhPrivateSavedDisplay} from '../relay/worker/nh-saved-display-bridge.mjs';
const d=Date.parse('2026-12-07T15:30:00+09:00'),day='2026-12-07';
const scope={symbol:'005930',market:'KR',venue:'KRX',currency:'KRW'};
const receipt={status:'historical-reference',source:'NH',market:'KR',venue:'KRX',basis:'REGULAR_DAILY_BAR',tradingDay:day,
 observedAt:null,receivedAt:d+100,storedAt:d+200,revision:1,liveQuote:false,officialMarketClose:false,allowedPurpose:'dated-display-only',bar:{symbol:'005930',close:100}};
function fixture({reply=receipt,auth=()=>true}={}){
 const calls=[];
 const run=bindNhPrivateSavedDisplay({now:()=>d+3000,authorizeViewer:async()=>auth(),lastCompletedKrSession:async()=>({verified:true,market:'KR',venue:'KRX',tradingDay:day,closeAt:d}),
  existingPilot:{async readHistoricalReference(viewer,q){calls.push(q);return reply;}}});
 return {calls,run};
}
test('the existing NH sealed daily reader supplies a private dated display only',async()=>{
 const f=fixture();const r=await f.run({},scope);
 assert.equal(r.close,100);assert.equal(r.fresh,false);assert.equal(r.observedAt,null);assert.equal(r.officialMarketClose,false);
 assert.deepEqual(f.calls,[{tradingDay:day,purpose:'display'}]);
});
test('unknown symbol, wrong currency, stale entitlement and mismatched receipt never display',async()=>{
 const f=fixture();assert.equal((await f.run({},{...scope,currency:'USD'})).status,'unavailable');assert.equal(f.calls.length,0);
 let checks=0;
 for(const rig of [fixture({auth:()=>++checks===1}),fixture({reply:{...receipt,tradingDay:'2026-12-04'}}),fixture({reply:{...receipt,liveQuote:true}})])
   assert.equal((await rig.run({},scope)).status,'unavailable');
});
