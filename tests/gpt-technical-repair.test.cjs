const {test}=require('node:test'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const codec=require('../js/public-daily-technical-record-v1.js');
const {sameTechnicalRecord}=require('../js/final-public-series-idb-v1.js');
function record(){const data={symbol:'AAPL',provider:'AAPL',startedAt:1,receivedAt:2,observedAt:1,analysisVersion:'old'};const body=JSON.stringify(data);return {key:codec.route('AAPL','AAPL'),startedAt:1,receivedAt:2,observedAt:1,wire:JSON.stringify({body,checksum:createHash('sha256').update(body).digest('hex')})}}
test('intact old version or expired record is not corruption',async()=>assert.equal(await codec.repairIntegrity(record()),true));
test('damaged checksum or malformed wire can be repaired',async()=>{const a=record();assert.equal(await codec.repairIntegrity({...a,wire:a.wire.replace('AAPL','MSFT')}),false);assert.equal(await codec.repairIntegrity({...a,wire:'{'}),false)});
test('outer watermark mismatch detected',async()=>{for(const k of ['startedAt','receivedAt','observedAt'])assert.equal(await codec.repairIntegrity({...record(),[k]:999}),false)});
test('different symbol key cannot certify integrity',async()=>assert.equal(await codec.repairIntegrity({...record(),key:codec.route('MSFT','MSFT')}),false));
test('CAS compares wire and every watermark',()=>{const a=record();assert.equal(sameTechnicalRecord(a,{...a}),true);for(const k of ['key','wire','startedAt','receivedAt','observedAt'])assert.equal(sameTechnicalRecord(a,{...a,[k]:999}),false)});
