'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const T=require('../js/trade-image-v1.js');
require('../js/trade-ledger-v1.js');const L=globalThis.MYInvestTradeLedgerV1;
// 합성 종목 마스터(실제 계좌 아님)
const item=(code,name)=>({code,name});
const master={byCode:new Map([['005930',item('005930','합성전자')],['000660',item('000660','합성하이닉스')],['111111',item('111111','합성 바이오')]]),
 byName:new Map([['합성전자',[item('005930','합성전자')]],['합성하이닉스',[item('000660','합성하이닉스')]],['합성바이오',[item('111111','합성 바이오')]]])};
const NOW=Date.UTC(2026,11,12,6);
test('캡처 글자에서 날짜 머리줄·종목명·수량·금액을 찾는다',()=>{
 const text=['체결내역','2026.12.10','합성전자 매수 10주 72,500 725,000','합성하이닉스','매도 3주 180,000 540,000','12.11(목)','합성 바이오 매수 5 12,000 60,000','합성전자 매수취소 1주 72,000 72,000','모르는종목 매수 1주 1,000 1,000'].join('\n');
 const {table,stats}=T.parse(text,{account:'isa',master,now:NOW});
 assert.equal(stats.trades,3);
 assert.deepEqual(table.rows.map(r=>[r[1].slice(0,10),r[2],r[4],r[5],r[7]]),[['2026-12-10','KR:005930','BUY','10','725000'],['2026-12-10','KR:000660','SELL','3','540000'],['2026-12-11','KR:111111','BUY','5','60000']]);
 assert.ok(table.rows.every(r=>r[0].startsWith('nhi:isa:')));
 assert.deepEqual(stats.skipped.map(x=>x.reason).sort(),['종목 확인 불가','취소·정정·미체결']);
});
test('이미지로 저장한 거래도 같은 계좌의 API·파일 거래와 중복 저장되지 않는다',()=>{
 const {table}=T.parse('2026.12.10\n합성전자 매수 10주 72,500 725,000',{account:'gen',master,now:NOW});
 const at=Date.parse('2026-12-10T00:00:00+09:00'),img={id:table.rows[0][0],at,listingId:'KR:005930',currency:'KRW',side:'BUY',quantity:10,grossMinor:'725000'};
 const api={id:'nh:20261210:1',at,listingId:'KR:005930',currency:'KRW',side:'BUY',quantity:10,grossMinor:'725000'};
 assert.equal(L.crossDedupe([img],[api]).rows.length,0);
 assert.equal(L.crossDedupe([api],[img]).rows.length,0);
 assert.equal(L.crossDedupe([{...img,id:'nhf:gen:20261210:z:1'}],[img]).rows.length,0);
 assert.equal(L.bookOf(img.id).kind,'image');
});
test('미래 날짜·날짜 없음은 건너뛴다',()=>{
 const r=T.parse('합성전자 매수 1주 100 100\n2026.12.31\n합성전자 매수 1주 100 100',{account:'gen',master,now:NOW});
 assert.equal(r.stats.trades,0);assert.deepEqual(r.stats.skipped.map(x=>x.reason),['날짜 없음','미래 날짜']);
 assert.throws(()=>T.parse('',{account:'x'}),/ACCOUNT_REQUIRED/);
});
