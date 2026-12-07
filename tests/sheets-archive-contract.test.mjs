import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {encodeRow,verifyRow,finalizeReadback,mergeDates,HEADER,parseArchiveTimestamp} from '../relay/private-original/sheets-archive-contract.mjs';
const date='2026-12-03', at=Date.parse('2026-12-02T22:00:00Z'), now=at+1000;
const a='# MY INVEST 예약 저장 시험 — 실제 뉴스 아님\n한글·줄바꿈·특수문자: +1.25%\n';
const b='=문자열 그대로\n<Chart content={{"chartType":"bar","xKey":"label","series":[{"dataKey":"value","label":"시험"}],"data":[{"label":"A","value":1}]}}/>\n';
const long=a.repeat(80)+b.repeat(80);
const verified=async (...args)=>{const r=await encodeRow(...args);return finalizeReadback(r,r,now)};
const sha=s=>createHash('sha256').update(s).digest('hex');
test('exact original 254 bytes',async()=>{const r=await verified(date,a+b,at,now);assert.equal(r[3],'254');assert.equal(r[4],'956ac586e725202519c3273407421f527f462d16ec685583ac2371ba22f8014d');assert.equal((await verifyRow(r,now)).content,a+b)});
test('long 20320 bytes matches known independent hash',async()=>{const r=await verified(date,long,at,now);assert.equal(r[3],'20320');assert.equal(r[4],'58a040d1651f3b5bfca83e7e033d85ae4f4622c4b9d2e610de9b245d95f2344d');assert.equal((await verifyRow(r,now)).content,long)});
test('maximum ASCII 280000 bytes fits 12 parts',async()=>{const x='a'.repeat(280000),r=await verified(date,x,at,now);assert.equal(r.length,HEADER.length);assert.equal(r[5],'12');assert.equal((await verifyRow(r,now)).contentSha256,sha(x))});
test('oversize blocked',async()=>assert.rejects(encodeRow(date,'a'.repeat(280001),at,now),/SIZE_INVALID/));
test('surrogate boundary and BOM/CRLF intact',async()=>{const x='\uFEFF'+'x'.repeat(23998)+'😀\r\n=literal',r=await verified(date,x,at,now);assert.equal(r[6].length,23999);assert.equal((await verifyRow(r,now)).content,x)});
test('trailing empty cells omitted by Sheets accepted',async()=>{const r=await verified(date,long,at,now);assert.equal((await verifyRow(r.slice(0,7),now)).content,long)});
test('corruption same length rejected',async()=>{const r=await verified(date,'abc',at,now);r[6]='abd';await assert.rejects(verifyRow(r,now),/INTEGRITY_INVALID/)});
test('unverified and extra parts rejected',async()=>{const r=await verified(date,'abc',at,now);r[1]='PENDING';await assert.rejects(verifyRow(r,now),/STATUS_INVALID/);r[1]='VERIFIED';r[7]='hidden';await assert.rejects(verifyRow(r,now),/PART_INVALID/)});
test('wrong day and invalid timestamp rejected',async()=>{await assert.rejects(encodeRow('2026-12-02','abc',at,now),/DATE_INVALID/);await assert.rejects(encodeRow(date,'abc',at,at-1),/DATE_INVALID/)});
test('unpaired surrogate rejected',async()=>assert.rejects(encodeRow(date,'\ud800',at,now),/TEXT_INVALID/));
test('TXT Sheets date overlap blocks selection',()=>{assert.deepEqual(mergeDates(['2026-12-01'],[date]),[date,'2026-12-01']);assert.throws(()=>mergeDates([date],[date]),/DUPLICATE_DATE/)});

test('pending readback is never visible before verified status',async()=>{const r=await encodeRow(date,'abc',at,now);await assert.rejects(verifyRow(r,now),/STATUS_INVALID/);const other=await encodeRow(date,'abd',at,now);await assert.rejects(finalizeReadback(r,other,now),/READBACK_MISMATCH/);const v=await finalizeReadback(r,r.slice(0,7),now);assert.equal((await verifyRow(v,now)).content,'abc')});

for(const ts of ['2026-12-02T22:00:00Z','2026-12-02T22:00:00+00:00','2026-12-02T22:00:00.0Z','2026-12-02T22:00:00.000000+00:00','2026-12-02T22:00:00.000999999Z'])test('UTC writer timestamp accepted without changing original: '+ts,async()=>{
 const r=await verified(date,a+b,at,now);r[2]=ts;const before=[...r];const v=await verifyRow(r,now);assert.equal(v.savedAt,at);assert.equal(v.content,a+b);assert.equal(v.contentSha256,r[4]);assert.deepEqual(r,before);
});
for(const ts of ['2026-02-30T22:00:00Z','2026-12-02T24:00:00Z','2026-12-02T22:00:00','2026-12-02',' 2026-12-02T22:00:00Z','2026-12-02T22:00:00-00:00','2026-12-02T22:00:00+09:00','2026-12-02T22:00:00.0000000000Z','2026-12-02T22:00:00Z\n','2026-12-02T22:00:00Z\r\n'])test('invalid or non-UTC timestamp rejected: '+ts,()=>assert.ok(Number.isNaN(parseArchiveTimestamp(ts))));
test('alternate timestamp formats retain future-clock and report-day guards',async()=>{
 const r=await verified(date,a,at,now);r[2]='2026-12-02T22:00:02Z';await assert.rejects(verifyRow(r,now),/DATE_INVALID/);r[2]='2026-12-02T14:59:59Z';await assert.rejects(verifyRow(r,now),/DATE_INVALID/);
});
