'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const x=require('../js/public-sector-evidence-v1.js'),p=require('../js/data-freshness-policy-v1.js');
const now=Date.parse('2026-11-17T15:00:00Z'), market='US',session=p.observationScope(market,now);
const value={status:'ready',market,group:'theme',period:'20d',formula:'sector-relative-close-v2',session,benchmark:'SPY',inputVersions:{SPY:0,TSLA:0},
 observedAt:now-2000,inputsReceivedAt:now-1000,analysisAt:now,
 rows:[{name:'Public theme',change:3,relative:1,members:['TSLA'],account:'synthetic-account'}]};
test('context is ordinary, immutable, limited by exact market, period, members and raw age',()=>{
 x.clear();assert.equal(x.publish(value,now),true);
 const read=(args={},at=now)=>x.read({market,period:'20d',symbol:'TSLA',...args},at);
 const [r]=read();assert.equal(r.kind,'ordinary-app-validated');
 assert.equal(r.inputsReceivedAt,now-1000);assert.deepEqual(r.rows[0].members,['TSLA']);
 assert.ok(Object.isFrozen(r.rows[0].members));assert.doesNotMatch(JSON.stringify(r),/synthetic-account/);
 assert.deepEqual(read({period:'5d'}),[]);assert.deepEqual(read({market:'KR'}),[]);
 assert.deepEqual(read({symbol:'SPY'}),[]);assert.deepEqual(read({},now+599000),[]);
 assert.deepEqual(read({},now-1),[]);
});
test('does not publish partial results, fake close, mismatched markets, or older input',()=>{
 x.clear();
 for(const v of [{status:'partial'},{formula:'verified-close'},{session:'KR:2026-11-17:1'},
  {rows:[{...value.rows[0],members:['TSLA','TSLA']}]}])assert.equal(x.publish({...value,...v},now),false);
 assert.equal(x.publish(value,now),true);
 assert.equal(x.publish({...value,inputsReceivedAt:now-5000},now),false);
 x.clear();assert.deepEqual(x.read({market,period:'20d'},now),[]);
});
test('source changes and failed reruns invalidate exactly their dependency, never repaint stale values as current',()=>{
 x.clear();assert.ok(x.publish(value,now));
 const other={...value,period:'5d',group:'industry',inputVersions:{SPY:0,XLK:0},rows:[{...value.rows[0],members:['XLK']}]};
 assert.ok(x.publish(other,now));
 x.advance('TSLA');
 assert.deepEqual(x.read({market,period:'20d'},now),[]);
 const [old]=x.read({market,period:'20d',includeStale:true},now);
 assert.deepEqual([old.state,old.rows.length],['source-changed',0]);
 assert.equal(x.read({market,period:'5d'},now)[0].state,'ready');
 assert.equal(x.publish(value,now),false);
 assert.ok(x.publish({...value,inputVersions:{SPY:0,TSLA:1}},now));
 x.fail({market,group:'industry',period:'5d'});
 assert.equal(x.read({market,period:'5d',includeStale:true},now)[0].state,'analysis-failed');
 assert.equal(x.read({market,period:'20d'},now)[0].state,'ready');
});
