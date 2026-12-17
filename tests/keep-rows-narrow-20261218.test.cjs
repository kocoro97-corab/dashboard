'use strict';
// 접힌 폰(폭 600 미만)에서 표를 카드로 바꾸는 공통 규칙이 keep-rows 표는 건드리지 않는지 확인한다.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../js/dashboard-presentation.js'),'utf8');
const accounts=fs.readFileSync(path.join(__dirname,'../js/page-accounts.js'),'utf8');
test('카드 전환 대상에서 keep-rows 표를 뺀다',()=>{
 assert.match(src,/querySelectorAll\('table:not\(\.account-row-table\):not\(\.keep-rows\)'\)/);
});
test('계좌관리의 넓은 표도 한 줄씩 두고 가로 스크롤 틀 안에 둔다',()=>{
 assert.equal((accounts.match(/node\('table',null,'keep-rows'\)/g)||[]).length,2,'요약·세부 표');
 const trades=fs.readFileSync(path.join(__dirname,'../js/account-trade-history-v1.js'),'utf8');
 assert.equal((trades.match(/table\.className='keep-rows'/g)||[]).length,2,'거래내역·파일 검토 표');
 assert.equal((trades.match(/scrollBox\(table\)/g)||[]).length,2);assert.match(trades,/w\.className='tw account-table-scroll'/);
 const reg=fs.readFileSync(path.join(__dirname,'../js/account-register-v1.js'),'utf8');
 assert.match(reg,/el\('table',null,'reg-table keep-rows'\),thead=el\('thead'\)/);
 const css=fs.readFileSync(path.join(__dirname,'../css/dashboard-dense.css'),'utf8');
 assert.match(css,/#pageViewport table\.keep-rows\{width:max-content;min-width:100%;max-width:none\}/,'공통 max-width:100%를 풀어야 옆으로 밀림');
});
test('공용 현재가가 늦게 들어오면 계좌 한눈에를 다시 계산한다(조회 없이, 보일 때만)',()=>{
 assert.match(accounts,/addEventListener\?\.\('myinvest:quote-hub'/);
 assert.match(accounts,/setTimeout\?\.\(\(\)=>\{hubTimer=0;recompute\(\)\},1500\)/);
 assert.match(accounts,/setInterval\(recompute,60000\)/);
 assert.match(accounts,/const liveTab=\(\)=>!!activeContext&&!\['register','trades','settings','ocr','nh'\]\.includes\(tab\)&&globalThis\.document\?\.hidden!==true/);
});
test('시세만 다시 계산할 때는 장부를 다시 받지 않고, 입력 중이면 미루고, 세부 표 펼침을 지킨다',()=>{
 assert.match(accounts,/if\(!quiet\)try\{CL\?\.ensure\?\./);
 assert.match(accounts,/quiet=true;try\{activeContext\.emit\?\.\(\)\}catch\{\}finally\{quiet=false\}/);
 assert.match(accounts,/if\(typing\(\)\)\{/);
 assert.match(accounts,/wasOpen=portfolioTab&&lastPortfolioTab===tab\?/);
});
