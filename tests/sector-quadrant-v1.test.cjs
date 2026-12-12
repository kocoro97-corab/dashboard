'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {zone,points,mean,summary}=require('../js/sector-quadrant-v1.js');
test('zones follow trend (x, 20d) and momentum (y, 5d) signs',()=>{
 assert.equal(zone(2,1),'lead');assert.equal(zone(2,-1),'weak');assert.equal(zone(-2,1),'improve');assert.equal(zone(-2,-1),'lag');assert.equal(zone(0,0),'lead');
});
test('points drop entries without both verified windows',()=>{
 const p=points([{id:'a',name:'A',x:1,y:2},{id:'b',name:'B',x:null,y:1},{name:'C',x:-1,y:NaN},{name:'D',x:-3,y:-1}]);
 assert.deepEqual(p.map(x=>[x.name,x.zone]),[['A','lead'],['D','lag']]);
});
test('member mean requires every member value',()=>{assert.equal(mean([1,2,3]),2);assert.equal(mean([1,null]),null);assert.equal(mean([]),null)});
test('summary groups by zone, strongest first',()=>{
 const s=summary(points([{name:'A',x:1,y:1},{name:'B',x:5,y:5},{name:'C',x:-1,y:2}]));
 assert.deepEqual(s.lead.map(p=>p.name),['B','A']);assert.deepEqual(s.improve.map(p=>p.name),['C']);assert.equal(s.weak.length,0);
});
