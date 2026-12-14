'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const P=require('../js/stock-peek-v1.js');
const rows=n=>Array.from({length:n},(_,i)=>['2026-10-'+String(i+1).padStart(2,'0'),0,100+i+1,100+i-1,100+i,1]);
test('저장 일봉 요약: 등락·5·20일 수익률·20일 고저·20일선 위치',()=>{
 const s=P.summarize(rows(25));
 assert.equal(s.last.c,124);assert.equal(s.bars.length,25);
 assert.ok(Math.abs(s.rate-(124/123-1)*100)<1e-9);assert.ok(Math.abs(s.r5-(124/119-1)*100)<1e-9);
 assert.equal(s.hi20,125);assert.equal(s.lo20,104);assert.equal(s.aboveMa,true);
});
test('잘못된 행은 버리고, 날짜순으로 정렬하며, 없으면 null',()=>{
 assert.equal(P.summarize(null),null);assert.equal(P.summarize([['x'],[1,2,3,4,5]]),null);
 const s=P.summarize([['2026-10-02',0,null,null,110],['2026-10-01',0,null,null,100],['2026-10-03',0,0,0,-1]]);
 assert.deepEqual(s.closes,[100,110]);assert.equal(s.r20,null);assert.equal(s.aboveMa,null);
});
test('차트 경로: 점 2개 미만이면 null, 20일 평균선은 20번째부터',()=>{
 assert.equal(P.chartPath([1]),null);
 const c=P.chartPath(rows(30).map(r=>r[4]));assert.match(c.close,/^M/);assert.equal((c.ma.match(/M/g)||[]).length,1);assert.equal(c.lo,100);
});
