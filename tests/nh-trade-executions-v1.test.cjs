'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {range,chunks,MAX_DAYS,MAX_TOTAL_DAYS}=require('../js/nh-trade-executions-v1.js');
test('browser range allows long periods up to 3 years, ending today (KST)',()=>{
 const now=Date.UTC(2026,11,12,3);
 assert.equal(MAX_DAYS,31);assert.equal(MAX_TOTAL_DAYS,1096);
 assert.equal(range('2026-12-06','2026-12-12',now),null);
 assert.equal(range('2025-12-13','2026-12-12',now),null);
 assert.match(range('2026-12-13','2026-12-13',now),/오늘/);
 assert.match(range('2023-01-01','2026-12-12',now),/3년/);
 assert.match(range('2026-12-10','2026-12-09',now),/늦습니다/);
 assert.match(range('','2026-12-09',now),/고르세요/);
});
test('long ranges split into contiguous 31-day pieces, oldest first',()=>{
 assert.deepEqual(chunks('2026-12-12','2026-12-12'),[{from:'2026-12-12',to:'2026-12-12'}]);
 const c=chunks('2025-12-13','2026-12-12');
 assert.equal(c.length,12);assert.equal(c[0].from,'2025-12-13');assert.equal(c.at(-1).to,'2026-12-12');
 for(let i=0;i<c.length;i++){const span=(Date.parse(c[i].to)-Date.parse(c[i].from))/864e5+1;assert.ok(span>=1&&span<=31);if(i)assert.equal(Date.parse(c[i].from)-Date.parse(c[i-1].to),864e5)}
 assert.equal(chunks('2024-02-01','2024-03-02').length,1);
});
