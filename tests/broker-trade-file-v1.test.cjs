'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const B=require('../js/broker-trade-file-v1.js');
const {review}=require('../js/official-trade-file-v1.js');
// 합성 NH 형식(실제 계좌 아님): 위에 제목·조회조건 줄, 아래 합계 줄
const SAMPLE=[
 ['종합거래내역'],['조회기간','2025.01.02 ~ 2025.01.31'],[],
 ['거래일자','거래종류','종목코드','종목명','거래수량','거래단가','거래금액','수수료','제세금','정산금액'],
 ['2025.01.02','장내매수','A005930','합성전자','10','50,000','500,000','70','0','500,070'],
 ['2025.01.03','장내매도','005930','합성전자','4','52,000','208,000','29','374','207,597'],
 ['2025.01.03','배당금입금','','합성전자','','','1,000','','','1,000'],
 ['2025.01.06','매수취소','A000660','합성하이','1','100,000','100,000','0','0','0'],
 ['2025.01.06','장내매수','KR7000660001','합성하이','2','100,000','200,000','28','0','200,028'],
 ['합계','','','','','','908,000','','','']
];
test('제목 줄을 건너뛰고 NH 열을 찾아 표준 표로 바꾼다',()=>{
 const {table,stats}=B.convert(SAMPLE,{account:'isa',now:Date.UTC(2026,0,1)});
 assert.equal(stats.headerRow,4);assert.deepEqual(stats.missing,[]);
 assert.equal(stats.trades,3);assert.equal(stats.nonTrade,1);assert.equal(stats.cancel,1);
 assert.equal(table.rows[0][2],'KR:005930');assert.equal(table.rows[2][2],'KR:000660');
 assert.ok(table.rows.every(r=>r[0].startsWith('nhf:isa:')));
 assert.equal(table.rows[1][4],'SELL');assert.equal(table.rows[1][9],'374');assert.equal(table.rows[0][7],'500000');
 assert.equal(table.rows[0][1],'2025-01-02T00:00:00+09:00');
 const r=review(table,{mapping:Object.fromEntries(table.headers.map(h=>[h,h])),moneyUnit:'major',buyValue:'BUY',sellValue:'SELL'});
 assert.equal(r.invalid,0,JSON.stringify(r.items.map(x=>x.errors)));
});
test('같은 파일을 다시 올려도 체결 id가 같다(중복 저장 방지), 계좌가 다르면 id가 다르다',()=>{
 const a=B.convert(SAMPLE,{account:'gen'}).table.rows.map(r=>r[0]),b=B.convert(SAMPLE,{account:'gen'}).table.rows.map(r=>r[0]),c=B.convert(SAMPLE,{account:'irp'}).table.rows.map(r=>r[0]);
 assert.deepEqual(a,b);assert.ok(a.every((x,i)=>x!==c[i]));
 assert.equal(B.accountOf(a[0]),'NH 일반');assert.equal(B.accountOf(c[0]),'NH IRP');assert.equal(B.accountOf('nh:x'),'NH 일반');assert.equal(B.accountOf('toss:x'),'토스 일반');assert.equal(B.accountOf('tossf:20261201:ab:1'),'토스 일반');assert.equal(B.accountOf('file-1'),null);
});
test('필수 열이 없으면 무엇이 없는지 알려 준다',()=>{
 const {table,stats}=B.convert([['거래일자','종목명','거래수량','거래금액','매매구분']],{account:'gen'});
 assert.equal(table,null);assert.deepEqual(stats.missing,['code']);
 assert.throws(()=>B.convert([['a','b'],['1','2']],{account:'gen'}),/HEADER_NOT_FOUND/);
 assert.throws(()=>B.convert(SAMPLE,{account:'x'}),/ACCOUNT_REQUIRED/);
});
test('CP949 CSV와 엑셀 날짜 숫자, 97-2003 xls 안내',async()=>{
 assert.equal(B.decodeText(Buffer.from('b0c5b7a1c0cfc0da2cc1beb8f1b8ed0a','hex')).encoding,'CP949');
 assert.match(B.decodeText(Buffer.from('b0c5b7a1c0cfc0da2cc1beb8f1b8ed0a','hex')).text,/거래일자/);
 assert.equal(B.dateOf('45659'),'2025-01-02');assert.equal(B.dateOf('20250102'),'2025-01-02');assert.equal(B.dateOf('2025/1/2'),'2025-01-02');
 await assert.rejects(B.readRows(new Uint8Array([0xD0,0xCF,0x11,0xE0,0,0,0,0]),'a.xls'),/XLS_BINARY/);
 const r=await B.readRows(Buffer.from('제목\n'+SAMPLE.slice(3).map(r=>r.map(x=>/,/.test(x)?'"'+x+'"':x).join(',')).join('\n')),'a.csv');
 assert.equal(B.convert(r.rows,{account:'gen'}).stats.trades,3);
});
test('잔고 파일: 현금·대여 줄을 합치고 해외는 제외한다',()=>{
 const rows=[['종목','구분','평가손익','수익률','잔고수량','평가금액','현재가','매입가','매입금액','국가','통화'],
  ['합성전자','현금','0','0','10','500,000','50,000','48,000','480,000','국내','KRW'],
  ['합성전자','대여','0','0','5','250,000','50,000','52,000','260,000','국내','KRW'],
  ['합성바이오','현금','0','0','3','30,000','10,000','11,000','33,000','국내','KRW'],
  ['SYNTH INC','현금','0','0','2','1','1','100','200','미국','USD']];
 const {holdings,stats}=B.convertHoldings(rows);
 assert.equal(stats.foreign,1);assert.equal(stats.merged,1);assert.equal(holdings.length,2);
 const a=holdings.find(h=>h.name==='합성전자');assert.equal(a.quantity,15);assert.equal(a.avgPrice,49333);
 assert.throws(()=>B.convertHoldings([['a','b']]),/HEADER_NOT_FOUND/);
});
test('미국 주식(ISIN·달러) 거래는 달러 센트로 바꾸고 정산금액 차이를 수수료로 본다',()=>{
 const rows=[['거래일자','종목한글명','종목코드','거래수량','거래단가','거래금액','정산금액','거래발생수수료','세금합계','적요코드한글약명','실거래일자'],
  ['20261013','합성로봇','US0000000001','10','4.6','46','46.07','0','0','외화증권매수','20261012'],
  ['20261013','합성로봇','US0000000001','4','5.1','20.4','20.38','0','0','외화증권매도','20261012'],
  ['20261013','합성유럽','DE0000000001','1','10','10','10','0','0','외화증권매수','20261012'],
  ['20261013','합성전자','005930','1','50000','50000','50000','0','0','장내매수','20261013']];
 const {table,stats}=B.convert(rows,{account:'gen',now:Date.UTC(2027,0,1)});
 assert.equal(stats.us,2);assert.equal(stats.kr,1);assert.equal(stats.foreign,1);
 const u=table.rows[0];assert.equal(u[1],'2026-10-12T00:00:00+09:00');assert.equal(u[2],'US:US0000000001');assert.equal(u[3],'USD');assert.equal(u[7],'46.00');assert.equal(u[8],'0.07');
 assert.equal(table.rows[1][8],'0.02');assert.equal(table.rows[1][4],'SELL');
 const r=review(table,{mapping:Object.fromEntries(table.headers.map(h=>[h,h])),moneyUnit:'major',buyValue:'BUY',sellValue:'SELL'});
 assert.equal(r.invalid,0,JSON.stringify(r.items.map(x=>x.errors)));assert.equal(r.items[0].normalized.grossMinor,'4600');assert.equal(r.items[0].normalized.feeMinor,'7');
});
test('미국 ISIN은 종목표로 NH 체결 조회와 같은 티커로 맞춘다',()=>{
 const m=B.parseUsMap('# 주석\nUS0000000001=SYNT\nKYG000000001=ADRX\nbad=line\n');assert.equal(m.size,2);
 const rows=[['거래일자','종목코드','거래수량','거래금액','적요코드한글약명'],['20261012','US0000000001','1','10','외화증권매수'],['20261012','KYG000000001','2','20','외화증권매수'],['20261012','US0000000009','1','5','외화증권매수']];
 const {table,stats}=B.convert(rows,{account:'gen',usMap:m,now:Date.UTC(2027,0,1)});
 assert.deepEqual(table.rows.map(r=>r[2]),['US:SYNT','US:ADRX','US:US0000000009']);assert.equal(stats.unmapped,1);assert.equal(stats.us,3);
 assert.equal(B.hasForeignCode(rows),true);assert.equal(B.hasForeignCode([['005930']]),false);
});
