'use strict';
// Run: node tests/calendar-korean-holidays.test.js
const assert=require('node:assert/strict');
const calendar=require('../js/calendar-korean-holidays.js');
const all=calendar.list(2026);
const publicDays=all.filter(x=>x.category==='holidayKR');
const closures=all.filter(x=>x.category==='closeKRX');
const find=(day,category)=>all.find(x=>x.date===day&&x.category===category);
assert.equal(publicDays.length,22);
assert.equal(closures.length,17);
assert.ok(find('2026-05-01','holidayKR'));
assert.ok(find('2026-05-01','closeKRX'));
assert.ok(find('2026-06-03','closeKRX'));
assert.ok(find('2026-07-17','closeKRX'));
assert.ok(find('2026-12-31','closeKRX'));
assert.equal(find('2026-12-31','holidayKR'),undefined);
// 2027: 공휴일은 확인된 날, 거래소 휴장일은 규정으로 뽑은 날(공지 확인 전)로 따로 표시한다.
const y27=calendar.list(2027),pub27=y27.filter(x=>x.category==='holidayKR'),krx27=y27.filter(x=>x.category==='closeKRX');
assert.equal(pub27.length,24);assert.ok(pub27.every(x=>x.verified));
assert.deepEqual(krx27.map(x=>x.date.slice(5)),['01-01','02-08','02-09','03-01','05-03','05-05','05-13','07-19','08-16','09-14','09-15','09-16','10-04','10-11','12-27','12-31']);
assert.ok(krx27.every(x=>x.verified===false&&x.basis==='krx-rule'&&x.title.includes('거래소 공지 확인 전')));
assert.equal(calendar.list(2028).length,0);assert.deepEqual([...calendar.coverage],[2026,2027]);
assert.equal(new Set(all.map(x=>x.id)).size,all.length,'No duplicate event IDs');
assert.ok(all.every(x=>x.verified&&x.sourceUrl.startsWith('https://')));
console.log('Korean calendar tests PASS (11 checks)');
