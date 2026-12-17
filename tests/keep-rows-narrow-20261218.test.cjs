'use strict';
// 접힌 폰(폭 600 미만)에서 표를 카드로 바꾸는 공통 규칙이 keep-rows 표는 건드리지 않는지 확인한다.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../js/dashboard-presentation.js'),'utf8');
const accounts=fs.readFileSync(path.join(__dirname,'../js/page-accounts.js'),'utf8');
test('카드 전환 대상에서 keep-rows 표를 뺀다',()=>{
 assert.match(src,/querySelectorAll\('table:not\(\.account-row-table\):not\(\.keep-rows\)'\)/);
});
test('한눈에 세부 표(요약·계좌·종목별 집중도)는 keep-rows로 한 줄 목록을 유지한다',()=>{
 assert.match(accounts,/summaryTable=node\('table',null,'keep-rows'\)/);
 assert.match(accounts,/table=node\('table',null,'keep-rows'\),thead=node\('thead'\)/);
});
