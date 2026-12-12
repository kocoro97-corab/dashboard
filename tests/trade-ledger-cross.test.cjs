'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
// trade-ledger-v1.js는 브라우저 전역에 붙으므로 globalThis로 읽는다.
require('../js/trade-ledger-v1.js');const L=globalThis.MYInvestTradeLedgerV1;
const at=d=>Date.parse(d+'T00:00:00+09:00');
const row=(id,day,listing,side,qty,gross)=>({id,at:at(day),listingId:listing,currency:/^US/.test(listing)?'USD':'KRW',side,quantity:qty,grossMinor:String(gross)});
test('API로 저장된 거래를 파일로 다시 올리면 묶음 단위로 건너뛴다',()=>{
 const existing=[row('nh:20261210:1','2026-12-10','KR:005930','BUY',7,700000),row('nh:20261210:2','2026-12-10','KR:005930','BUY',3,300500)];
 const incoming=[row('nhf:gen:20261210:a:1','2026-12-10','KR:005930','BUY',10,1000500),row('nhf:gen:20261211:b:1','2026-12-11','KR:005930','SELL',4,420000)];
 const r=L.crossDedupe(incoming,existing);
 assert.equal(r.duplicates,1);assert.deepEqual(r.rows.map(x=>x.id),['nhf:gen:20261211:b:1']);assert.equal(r.conflicts.length,0);
});
test('파일로 저장된 거래를 API로 조회해도 건너뛰고, 수량이 다르면 확인 필요로 남긴다',()=>{
 const existing=[row('nhf:gen:20261012:x:1','2026-10-12','US:SERV','BUY',18,8170)];
 const r=L.crossDedupe([row('nhus:b:20261012:1','2026-10-12','US:SERV','BUY',18,8170),row('nhus:b:20261012:2','2026-10-12','US:SERV','SELL',2,900)],existing);
 assert.equal(r.duplicates,1);assert.equal(r.rows.length,1);
 const c=L.crossDedupe([row('nh:20261012:9','2026-10-12','KR:000660','BUY',5,500000)],[row('nhf:gen:20261012:y:1','2026-10-12','KR:000660','BUY',3,300000)]);
 assert.equal(c.rows.length,0);assert.equal(c.conflicts.length,1);assert.equal(c.conflicts[0].existingQty,3);
 assert.match(L.crossText({crossSkipped:1,conflicts:c.conflicts}),/확인 필요/);
});
test('계좌가 다르거나(ISA 파일 vs 일반 API) 같은 경로끼리는 비교하지 않는다',()=>{
 const existing=[row('nh:20261210:1','2026-12-10','KR:005930','BUY',10,1000000)];
 assert.equal(L.crossDedupe([row('nhf:isa:20261210:a:1','2026-12-10','KR:005930','BUY',10,1000000)],existing).rows.length,1);
 assert.equal(L.crossDedupe([row('nh:20261210:2','2026-12-10','KR:005930','BUY',10,1000000)],existing).rows.length,1);
 assert.equal(L.crossDedupe([row('file-1','2026-12-10','KR:005930','BUY',10,1000000)],existing).rows.length,1);
});
