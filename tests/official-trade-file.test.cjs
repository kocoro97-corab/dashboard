'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {csv,review}=require('../js/official-trade-file-v1.js');
const text='id,at,listingId,currency,side,quantity,priceMinor,grossMinor,feeMinor,taxMinor,correctionId\r\nx,2026-01-01T00:00:00Z,US:XNAS:MOCK,USD,BUY,2,7.50,15.00,,0,\r\n';
const table=()=>csv(text),profile={mapping:Object.fromEntries(table().headers.map(h=>[h,h])),moneyUnit:'major'};
test('official-file review remains unverified, nonpersistent and excluded from analysis',()=>{const r=review(table(),profile);a.equal(r.status,'REVIEW_REQUIRED');a.equal(r.invalid,0);a.equal(r.storageAllowed,false);a.equal(r.analysisAllowed,false);a.equal(r.items[0].normalized.grossMinor,'1500');a.equal(r.items[0].normalized.priceMinor,'750');a.equal(r.items[0].normalized.feeMinor,null);a.equal(r.items[0].normalized.taxMinor,'0');});
test('CSV preserves quoted delimiters, newlines and escaped quotes',()=>{const t=csv('a,b\n"x,y","line1\nline2"\n"a""b",z');a.deepEqual(t.rows,[['x,y','line1\nline2'],['a"b','z']]);});
test('Excel clipboard TSV preserves exact text identifiers',()=>{a.equal(csv('a\tb\n00123\tx','\t').rows[0][0],'00123');});
test('malformed quoting and duplicate/empty headers are rejected',()=>{for(const text of ['a,b\n"x,y','a,a\nx,y',',b\nx,y','a,b\n"x"z,y'])a.throws(()=>csv(text));});
test('mapping and monetary units are explicit and cannot reuse the same column',()=>{a.throws(()=>review(table(),{...profile,moneyUnit:undefined}));a.throws(()=>review(table(),{...profile,mapping:{...profile.mapping,side:'currency'}}));});
test('duplicate identifiers and formula-like content are invalid',()=>{const t=table();t.rows.push([...t.rows[0]]);a.ok(review(t,profile).items[1].errors.includes('ID_DUPLICATE_OR_INVALID'));t.rows[0][0]='=SUM(A1)';a.ok(review(t,profile).items[0].errors.includes('FORMULA_INPUT'));});
test('unknown side/currency, fractional quantities, timestamps without timezone and rollover dates fail',()=>{for(const [field,value,error] of [['side','매수','SIDE'],['currency','EUR','CURRENCY'],['quantity','0.5','QUANTITY'],['at','2026-01-01 10:00:00','TIME_ZONE_OR_FORMAT'],['at','2026-02-31T00:00:00Z','TIME_ZONE_OR_FORMAT']]){const t=table();t.rows[0][t.headers.indexOf(field)]=value;a.ok(review(t,profile).items[0].errors.includes(error));}});
test('precision is never rounded; absent costs never become zero',()=>{const t=table();t.rows[0][6]='1.001';const r=review(t,profile);a.ok(r.items[0].errors.includes('PRICEMINOR_PRECISION'));a.equal(r.items[0].normalized.priceMinor,null);a.equal(r.items[0].normalized.feeMinor,null);});
test('corrections require separate review and do not overwrite the input',()=>{const t=table();t.rows[0][10]='original-fill';const before=JSON.stringify(t);const r=review(t,profile);a.ok(r.items[0].warnings.includes('CORRECTION_REVIEW_REQUIRED'));a.equal(JSON.stringify(t),before);});
test('limits and row widths fail closed',()=>{a.throws(()=>csv('a\nx,y'));a.throws(()=>csv('a\n'+'x\n'.repeat(10001)));a.throws(()=>csv('a\n'+'x'.repeat(2001)));});
test('price/gross and qualified listing/currency contradictions are flagged, never repaired',()=>{const t=table();t.rows[0][6]='8.00';t.rows[0][2]='KR:KRX:123456';t.rows[0][10]='x';const r=review(t,profile);for(const e of ['PRICE_GROSS_MISMATCH','LISTING_CURRENCY_CONFLICT','CORRECTION_SELF_REFERENCE'])a.ok(r.items[0].errors.includes(e));a.equal(r.storageAllowed,false);});

test('rectangular padded grid respects the 300000 cell budget',()=>{
 const header=Array.from({length:100},(_,i)=>'column'+i).join(',');
 a.equal(csv(header+'\n'+'x\n'.repeat(2999)).rows.length,2999);
 a.throws(()=>csv(header+'\n'+'x\n'.repeat(3000)),/CELL_LIMIT/);
});
test('24-hour rollover and invalid clock components are not normalized silently',()=>{
 for(const value of ['2026-01-01T24:00:00Z','2026-01-01T12:60:00Z','2026-01-01T12:00:60Z']){
  const t=table();t.rows[0][1]=value;
  a.ok(review(t,profile).items[0].errors.includes('TIME_ZONE_OR_FORMAT'));
 }
});
