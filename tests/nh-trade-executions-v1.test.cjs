'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {range,MAX_DAYS}=require('../js/nh-trade-executions-v1.js');
test('browser range check matches the server limit',()=>{
 const now=Date.UTC(2026,11,12,3);
 assert.equal(MAX_DAYS,31);
 assert.equal(range('2026-12-06','2026-12-12',now),null);
 assert.match(range('2026-12-13','2026-12-13',now),/오늘/);
 assert.match(range('2026-11-01','2026-12-12',now),/31일/);
 assert.match(range('2026-12-10','2026-12-09',now),/늦습니다/);
 assert.match(range('','2026-12-09',now),/고르세요/);
});
