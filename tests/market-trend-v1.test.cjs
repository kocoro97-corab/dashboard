'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const T=require('../js/market-trend-v1.js');
const doc=(sym,n,f)=>{const ts=[],c=[];for(let i=0;i<n;i++){ts.push(1700000000+i*86400);c.push(f(i))}return JSON.stringify({chart:{result:[{meta:{symbol:sym},timestamp:ts,indicators:{quote:[{close:c}]}}]}})};

test('parse validates symbol, time order and enough closes',()=>{
 assert.equal(T.parse(doc('^KS11',30,i=>100+i),'^KS11').length,30);
 assert.equal(T.parse(doc('^KS11',30,i=>100+i),'^KQ11'),null);
 assert.equal(T.parse(doc('^KS11',10,i=>100+i),'^KS11'),null);
 assert.equal(T.parse('{',  '^KS11'),null);
 assert.equal(T.parse(doc('^KS11',30,i=>i===5?null:100+i),'^KS11').length,29);
});

test('model gives 1M/3M change, moving average position and range',()=>{
 const bars=T.parse(doc('^KS11',100,i=>1000+i*10),'^KS11');
 const m=T.model('^KS11','코스피',bars);
 assert.equal(m.status,'ok');assert.equal(m.last,1990);
 assert.ok(Math.abs(m.m1-(1990/1780-1)*100)<1e-9);
 assert.equal(m.above20,true);assert.equal(m.above60,true);assert.equal(m.range,1);
 assert.equal(T.tone(m).cls,'good');
 const r=T.model('^TNX','미 10년물',T.parse(doc('^TNX',40,i=>4+i*0.01),'^TNX'));
 assert.ok(Math.abs(r.m1-0.21)<1e-9);assert.equal(T.tone(r).text,'금리 보합권');
 assert.equal(T.model('X','x',[]).status,'missing');
});

test('VIX and won tones follow the trading rules',()=>{
 assert.equal(T.tone({status:'ok',id:'^VIX',last:31}).cls,'bad');
 assert.equal(T.tone({status:'ok',id:'^VIX',last:22}).cls,'warn');
 assert.equal(T.tone({status:'ok',id:'KRW=X',last:1450,m1:2.5}).cls,'warn');
});

test('regions read the existing 1-year daily chart URL only',()=>{
 assert.equal(T.URL_OF('KRW=X'),'https://query1.finance.yahoo.com/v8/finance/chart/KRW%3DX?interval=1d&range=1y');
 assert.deepEqual(T.SETS.KR.map(x=>x[0]),['^KS11','^KQ11','KRW=X','^SOX','^TNX','^VIX']);
});
