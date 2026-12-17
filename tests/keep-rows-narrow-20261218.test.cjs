'use strict';
// 접힌 폰(폭 600 미만)에서 표를 카드로 바꾸는 공통 규칙이 keep-rows 표는 건드리지 않는지 확인한다.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../js/dashboard-presentation.js'),'utf8');
const accounts=fs.readFileSync(path.join(__dirname,'../js/page-accounts.js'),'utf8');
test('카드 전환 대상에서 keep-rows 표를 뺀다',()=>{
 assert.match(src,/querySelectorAll\('table:not\(\.account-row-table\):not\(\.keep-rows\)'\)/);
});
test('한눈에 세부 표는 이번 범위 밖이라 기존 카드 전환을 그대로 쓴다',()=>{
 assert.doesNotMatch(accounts,/keep-rows/);
});
