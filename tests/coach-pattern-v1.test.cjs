'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const P=require('../js/coach-pattern-v1.js');
const s=(dimension,key,n,wins,payoff,ret,currency='KRW')=>({dimension,key,n,wins,winRate:wins/n,payoff,weightedReturn:ret,netMinor:0,currency});
const stats=[s('all','all',40,18,1.1,0.02),s('style','day',20,6,0.6,-0.03),s('style','swing',20,12,1.8,0.06),s('weekday','월',3,0,0.2,-0.2),s('weekday','화',12,6,1.2,0.01),s('theme','로봇',8,5,2,0.09),s('style','day',4,1,1,0,'USD')];

test('groups need two or more keys and use the chosen currency',()=>{
 const m=P.model(stats,'KRW');
 assert.deepEqual(m.groups.map(g=>g.dimension),['style','weekday']);
 assert.equal(m.overall.n,40);
 assert.equal(P.model(stats,'USD').groups.length,0);
});

test('weakest ignores small samples and maps to leader rules',()=>{
 const m=P.model(stats,'KRW');
 assert.equal(m.weakest.key,'day');assert.equal(m.weakest.label,'단타');
 assert.equal(m.best.key,'swing');
 assert.ok(m.rules.some(r=>r.includes('손익비가 1 미만')));
 assert.ok(m.rules.some(r=>r.includes('09:50')));
 assert.ok(m.rules.length<=3);
});

test('no weakness when every sampled group is positive',()=>{
 const m=P.model([s('style','day',10,6,1.5,0.03),s('style','swing',10,7,2,0.05)],'KRW');
 assert.equal(m.weakest,null);assert.match(m.rules[0],/뚜렷한|약점이 아직/);
});
