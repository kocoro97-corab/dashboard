'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {webcrypto}=require('node:crypto');
const codec=require('../js/final-public-series-record-v1.js');
const subtle=webcrypto.subtle;
const closeAt=Date.parse('2026-11-27T18:00:00Z');
const latestSession={market:'US',date:'2026-11-27',kind:'early-close',verified:true,source:'NYSE',closeAt};
const criteria={market:'US',symbol:'SPY',latestSession,expectedDates:['2026-11-25','2026-11-27'],
 sourceRevision:'provider-r1',analysisVersion:'s1'};
const series={market:'US',symbol:'SPY',schedule:latestSession,receivedAt:closeAt+300000,
 meta:{symbol:'SPY',currency:'USD',exchangeName:'PCX',instrumentType:'ETF',exchangeTimezoneName:'America/New_York',
  regularMarketTime:closeAt/1000,currentTradingPeriod:{regular:{start:closeAt/1000-12600,end:closeAt/1000}},
  privateExtra:'secret-token-fixture',regularMarketPrice:999},
 timestamps:criteria.expectedDates.map(d=>Date.parse(d+'T14:30:00Z')/1000),closes:[100,110],
 holdings:['not-public']};
test('round trip returns only readonly public closed prices, not metadata or live quotes',async()=>{
 const encoded=await codec.encodeVerified({series,criteria,subtle});
 assert.ok(encoded.key.startsWith('public-final-series:v1:'));
 const body=JSON.parse(JSON.parse(encoded.wire).body);
 assert.equal(body.meta,undefined);assert.equal(body.holdings,undefined);
 assert.doesNotMatch(JSON.stringify(body),/secret-token|regularMarketPrice/);
 const record=await codec.decodeReusable({...encoded,criteria,subtle});
 assert.deepEqual(record.closes,[100,110]);assert.deepEqual(record.dates,criteria.expectedDates);
 assert.ok(Object.isFrozen(record)&&Object.isFrozen(record.closes)&&Object.isFrozen(record.identity));
});
test('tamper, wrong key, absent verifier, changed revision and force refresh fail closed',async()=>{
 const encoded=await codec.encodeVerified({series,criteria,subtle});
 const check=(overrides)=>codec.decodeReusable({...encoded,criteria,subtle,...overrides});
 const payload=JSON.parse(encoded.wire);
 payload.body=payload.body.replace('[100,110]','[100,120]');
 assert.equal(await check({wire:JSON.stringify(payload)}),null);
 assert.equal(await check({key:encoded.key+'-wrong'}),null);
 assert.equal(await check({subtle:null}),null);
 assert.equal(await check({criteria:{...criteria,sourceRevision:'provider-r2'}}),null);
 assert.equal(await check({criteria:{...criteria,force:true}}),null);
 assert.equal(await check({wire:'x'.repeat(codec.MAX_WIRE_BYTES+1)}),null);
});
test('unconfirmed close and partial coverage cannot enter the persisted format',async()=>{
 assert.equal(await codec.encodeVerified({series:{...series,receivedAt:closeAt},criteria,subtle}),null);
 assert.equal(await codec.encodeVerified({series,criteria:{...criteria,expectedDates:['2026-11-24',...criteria.expectedDates]},subtle}),null);
});
test('manual refresh skips the old cache but may seal the newly verified source',async()=>{
 const forced={...criteria,force:true};
 const encoded=await codec.encodeVerified({series,criteria:forced,subtle});
 assert.ok(encoded);
 assert.equal(await codec.decodeReusable({...encoded,criteria:forced,subtle}),null);
 assert.ok(await codec.decodeReusable({...encoded,criteria,subtle}));
});
