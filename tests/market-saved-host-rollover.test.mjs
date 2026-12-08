import test from 'node:test';
import assert from 'node:assert/strict';
import {configuredMarketSavedHost} from '../relay/worker/market-saved-host.mjs';

const at=s=>Date.parse(s);
const first={tradingDay:'2026-12-04',sessionId:'writer-KR-2026-12-04',start:at('2026-12-04T00:00:00Z'),end:at('2026-12-04T06:30:00Z')};
const second={tradingDay:'2026-12-07',sessionId:'writer-KR-2026-12-07',start:at('2026-12-07T00:00:00Z'),end:at('2026-12-07T06:30:00Z')};
const boundary=at('2026-12-08T00:00:00Z');
const schedule={verified:true,version:'fixture-1',observedAt:first.start,validUntil:boundary,windows:[first,second]};
const target={verified:true,kind:'index',market:'KR',venue:'KRX',listing:'KS11',currency:'KRW',session:'regular',basis:'INDEX:KS11'};
const q={dataset:'indices',market:'KR'};
function host(now,windowSchedule=schedule,grant=true){
 return configuredMarketSavedHost({MYINVEST_SAVED_INDEX_SCOPE:JSON.stringify({validUntil:boundary+60000,
  targets:[{...target,windowSchedule}],
  displayGrants:grant?[{displayAllowed:true,market:'KR',listing:'KS11',provider:'fixture',rightsRef:'fixture-1',validUntil:boundary+60000}]:[]})},now);
}
test('reuses the last verified trading session through a weekend and rolls at the next verified open',()=>{
 let now=at('2026-12-06T03:00:00Z');
 const h=host(()=>now);
 assert.equal(h.resolveScope({},q).input.targets[0].sessionId,first.sessionId);
 assert.equal(h.resolveScope({},q).validUntil,second.start);
 now=second.start;
 const target=h.resolveScope({},q).input.targets[0];
 assert.equal(target.sessionId,second.sessionId);
 assert.deepEqual(target.priorSession,{verified:true,...first});
 const old={...target,...first,provider:'fixture'};
 assert.equal(h.authorizeRecord({},q,old),true);
 assert.equal(h.authorizeRecord({},q,{...old,tradingDay:second.tradingDay}),false);
 assert.equal(h.authorizeRecord({},q,{...old,provider:'unapproved'}),false);
 now=boundary;
 assert.equal(h.resolveScope({},q),null);
 assert.equal(h.authorizeRecord({},q,old),false);
});
test('unverified, misordered, duplicate or unauthorized schedule does not open a scope',()=>{
 const now=()=>second.start;
 for(const bad of [{...schedule,verified:false},{...schedule,windows:[second,first]},
   {...schedule,windows:[first,{...second,sessionId:first.sessionId}]}]){
  assert.equal(host(now,bad).resolveScope({},q),null);
 }
 assert.equal(host(now,schedule,false).resolveScope({},q),null);
 assert.equal(host(()=>first.start-1).resolveScope({},q),null);
});
