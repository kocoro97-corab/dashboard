'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict');
const vm=require('node:vm'), fs=require('node:fs');
const window={};
vm.runInNewContext(fs.readFileSync('js/page-strategy.js','utf8'),{window,DashboardPages:{register(){}}});
const {plan}=window.MYInvestStrategyMath;

test('independent integer share enumeration matches all deterministic plan cases',()=>{
 let total=0;
 for(const capital of [99,101,999,1024,10001]){
  for(const riskPct of [1,3,10])for(const entry of [10,23,113]){
   for(const width of [1,3,7])for(const allocation of [1,36,100]){
    const stop=entry-width,target=entry+7;
    const r=plan({capital,riskPct,entry,stop,target,allocation});
    assert.equal(r.error,undefined);
    // Enumerate feasible positions; exact fixed-unit integer inequalities
    // avoid a second implementation of the candidate's division/floor method.
    let shares=0;
    while((shares+1)*100*(entry-stop)<=capital*riskPct&&(shares+1)*100*entry<=capital*allocation)shares++;
    assert.equal(r.units,shares);
    assert.equal(r.invested,shares*entry);
    assert.equal(r.loss,shares*(entry-stop));
    assert.equal(r.gain,shares*(target-entry));
    assert.ok(Math.abs(r.rr*(entry-stop)-(target-entry))<1e-10);
    total++;
   }
  }
 }
 assert.equal(total,405);
});

test('invalid inputs and reversed prices are excluded, not coerced into a position',()=>{
 const valid={capital:10000,riskPct:2,entry:80,stop:70,target:100,allocation:30};
 for(const invalid of [{capital:0},{entry:'80'},{stop:80},{target:70},{riskPct:11},{allocation:101},{target:Infinity}]){
  const r=plan({...valid,...invalid});
  assert.equal(typeof r.error,'string');assert.equal(r.units,undefined);
 }
});

test('decimal budget boundary does not round a valid share down or admit a share over budget',()=>{
 const inputs={capital:20,riskPct:1,entry:1.1,stop:0.9,target:1.4,allocation:100};
 assert.equal(plan(inputs).units,1); // exact loss 0.20 = permitted 0.20
 assert.equal(plan({...inputs,capital:19.99}).units,0);
 const second={capital:10,riskPct:10,entry:0.10,stop:0.08,target:0.20,allocation:3};
 assert.equal(plan(second).units,3); // exact deployed capital 0.30
 assert.equal(plan({...second,allocation:2.99}).units,2);
 assert.equal(plan({...inputs,entry:1.1e-7,stop:0.9e-7,target:1.4e-7,capital:2e-6}).units,1);
});

test('unsafe counts and non-finite scenario outputs fail closed',()=>{
 const r=plan({capital:100,riskPct:10,entry:1,stop:0.8,target:1e308,allocation:100});
 assert.equal(typeof r.error,'string');
 assert.equal(r.units,undefined);
});
