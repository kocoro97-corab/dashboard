// 토스 집 PC 연결: 서명 호환·원장 행 변환. 합성 데이터만.
const test=require('node:test');const assert=require('node:assert/strict');
const T=require('../js/toss-local-v1.js');
test('브라우저 서명이 중계 서버 서명과 같다',async()=>{
 const {sign}=await import('../relay/toss-readonly/server.mjs');
 const key='a'.repeat(64),body='{"op":"accounts","args":{}}';
 assert.equal(await T.sign(key,1765540000000,body),sign(key,1765540000000,body));
});
test('결제일에서 매매일 추정(주말 건너뜀)',()=>{
 assert.equal(T.tradeDay('2026-12-14','KR'),'2026-12-10');
 assert.equal(T.tradeDay('2026-12-14','US'),'2026-12-11');
 assert.equal(T.tradeDay('2026-12-11','KR'),'2026-12-09');
});
test('결제 완료 매수·매도만 원장 행으로, 같은 내용은 순번으로 구분',()=>{
 const base={type:'BUY',symbol:'005930',market:'KR',currency:'KRW',quantity:10,price:70000,amount:700000,commission:105,tax:0,settlementDate:'2026-12-14',settled:true,at:'2026-12-14T08:00:00+09:00'};
 const {rows,skipped}=T.toLedgerRows([base,{...base},{...base,settled:false},{...base,type:'DIVIDEND'},{...base,quantity:0.5},
  {...base,market:'US',currency:'USD',symbol:'AAPL',price:190.25,amount:1902.5,commission:0.1,quantity:10,settlementDate:'2026-12-12'}],Date.parse('2026-12-14T12:00:00+09:00'));
 assert.equal(skipped,3);assert.equal(rows.length,3);
 assert.ok(rows[0].id.startsWith('toss:20261214:')&&rows[0].id.endsWith(':1'));assert.ok(rows[1].id.endsWith(':2'));
 assert.deepEqual([rows[0].listingId,rows[0].grossMinor,rows[0].priceMinor,rows[0].feeMinor,rows[0].date],['KR:005930','700000','70000','105','20261210']);
 assert.equal(rows[0].at,Date.UTC(2026,11,10,6,30));
 assert.deepEqual([rows[2].listingId,rows[2].grossMinor,rows[2].priceMinor,rows[2].feeMinor],['US:AAPL','190250','19025','10']);
 assert.ok(rows.every(r=>/^[A-Za-z0-9._:-]{1,128}$/.test(r.id)));
 assert.deepEqual(T.toLedgerRows([base]).rows[0].id,rows[0].id,'다시 조회해도 같은 키');
});
test('연결 설정 검사',()=>{
 assert.throws(()=>T.setConfig({url:'http://example.com',key:'k'.repeat(40)}),/주소/);
 assert.throws(()=>T.setConfig({url:'http://127.0.0.1:8787',key:'short'}),/32자/);
});
