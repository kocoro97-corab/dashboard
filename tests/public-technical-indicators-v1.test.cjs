'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const vm=require('node:vm'),path=require('node:path');
const api=require('../js/public-technical-indicators-v1.js');
const source={symbol:'TEST',provider:'TEST',exchange:'NMS',currency:'USD',basis:'raw',session:'closed'};
const fixture=(n,k=0)=>Array.from({length:n},(_,i)=>{
 const c=100+(i*k%19)*.3+(i%7)*3;
 return {t:1700000000000+i*86400000,o:c,h:c+3,l:c-4,c,v:i%29===((k%31)+1)?null:(i+1)*200};
});
const legacy=(()=>{
 const s=fs.readFileSync(path.resolve(__dirname,'../js/page-stocks.js'),'utf8');
 const context={};vm.runInNewContext(s.slice(s.indexOf('const average='),s.indexOf('function watchRead'))+';this.calculate=legacyCalculate',context);
 return data=>Object.fromEntries(Object.entries(context.calculate(data)));
})();
test('exact equivalence to legacy stock figures on 1,600 synthetic windows',()=>{
 const cache=api.create();
 for(let k=1;k<=40;k++)for(let j=1;j<=40;j++){
  const data=fixture(j*3,k);
  assert.deepEqual(cache.detail(data,source),legacy(data));
 }
});
test('identical new objects and out-of-window updates skip all 9 formula evaluations',()=>{
 const cache=api.create(),data=fixture(90);
 const a=cache.detail(data,source),b=structuredClone(data); b[0].c+=.125;
 assert.equal(cache.detail(b,source),a);
 assert.deepEqual(cache.stats(),{calls:9,hits:9,entries:1});
});
test('correction fields and lookback limits recalculate only affected values',()=>{
 const cache=api.create(),data=fixture(90);
 cache.detail(data,source);
 data.at(-2).v=7;assert.deepEqual(cache.detail(data,source),legacy(data)); assert.equal(cache.stats().calls,10);
 data.at(-4).h+=30;assert.deepEqual(cache.detail(data,source),legacy(data)); assert.equal(cache.stats().calls,11);
 data.at(-50).c+=2;assert.deepEqual(cache.detail(data,source),legacy(data)); assert.equal(cache.stats().calls,12);
 const gap=data.splice(data.length-24,1);
 assert.deepEqual(cache.detail(data,source),legacy(data)); assert.equal(cache.stats().calls,13);
 data.splice(data.length-23,0,...gap); assert.deepEqual(cache.detail(data,source),legacy(data)); assert.equal(cache.stats().calls,14);
 data.push({...data.at(-1),t:data.at(-1).t+86400000});assert.deepEqual(cache.detail(data,source),legacy(data)); assert.equal(cache.stats().calls,23);
});
test('price basis, venue and session cannot share results; cache is bounded and resettable',()=>{
 const cache=api.create(),data=fixture(71);
 const a=cache.detail(data,source);
 for(const [key,value] of [['basis','adjusted'],['exchange','ABC'],['session','forming']])
  assert.notEqual(cache.detail(data,{...source,[key]:value}),a);
 for(let i=0;i<75;i++)cache.detail(data,{...source,symbol:'S'+i});
 assert.equal(cache.stats().entries,64);
 assert.equal(Object.isFrozen(a),true);
 cache.clear();assert.deepEqual(cache.stats(),{calls:0,hits:0,entries:0});
});
test('sector memo separates benchmark and affected endpoints, retaining exact numerics',()=>{
 const cache=api.create(),data={symbol:'TEST',currency:'USD',basisObservation:'raw'},benchmark={...data,symbol:'SPY'};
 const input=['2026-11-27','2026-11-20',111,100,104,100];
 let calls=0;
 const get=(s,b,n,x)=>cache.alignedClose(s,b,n,x,()=>{calls++;
  const change=(x[2]/x[3]-1)*100;return {change,relative:change-(x[4]/x[5]-1)*100};
 });
 const out=get(data,benchmark,5,input);
 assert.equal(get({...data},{...benchmark},5,[...input]),out);
 const corrected=[...input.slice(0,-1),102];
 assert.notEqual(get(data,benchmark,5,corrected).relative,out.relative);
 assert.equal(get(data,{...benchmark,symbol:'QQQ'},5,input).relative,out.relative);
 assert.equal(get(data,benchmark,20,input).relative,out.relative);
 assert.equal(calls,4);
});
