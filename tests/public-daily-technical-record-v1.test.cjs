'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const codec=require('../js/public-daily-technical-record-v1.js'), indicators=require('../js/public-technical-indicators-v1.js');
const now=Date.parse('2026-11-17T03:10:00Z');
const stock=()=>{
 const bars=Array.from({length:85},(_,i)=>({t:now-(86-i)*86400000,o:10,h:22+i,l:9,c:10+i,v:100+i}));
 const a={symbol:'AAPL',provider:'AAPL',currency:'USD',exchange:'NMS',basis:'unspecified',sessionProof:{status:'unavailable'},
  startedAt:now-500,receivedAt:now,observedAt:bars.at(-1).t,bars,analysisVersion:indicators.VERSION};
 return {...a,metrics:indicators.create().detail(bars,{...a,session:'unverified'})};
};
test('exact stock source/version, public projection and ordinary freshness are enforced',async()=>{
 const record=await codec.encode({...stock(),account:'must-not-persist',held:true},now);
 assert.ok(record);assert.doesNotMatch(record.wire,/must-not-persist|"held"/);
 assert.ok((await codec.decode(record.wire,'AAPL','AAPL',now+100)).fresh);
 assert.equal((await codec.decode(record.wire,'AAPL','AAPL',now+300000)).fresh,false);
 assert.equal(await codec.decode(record.wire,'MSFT','MSFT',now),null);
 assert.equal(await codec.decode(record.wire,'AAPL','AAPL',now-100),null);
 assert.equal(await codec.decode(record.wire,'AAPL','AAPL',now+86400000),null);
 assert.equal(await codec.decode(record.wire.replace('NMS','NYQ'),'AAPL','AAPL',now),null);
 assert.equal(await codec.encode({...stock(),analysisVersion:'OTHER'},now),null);
});
test('restored source seeds memo, remaining calculations depend only on changed fields',async()=>{
 const a=stock(),wire=(await codec.encode(a,now)).wire;
 const {data}=await codec.decode(wire,'AAPL','AAPL',now),c=indicators.create(),key={...data,session:'unverified'};
 c.seed(data.bars,key,data.metrics);
 assert.deepEqual(c.detail(a.bars,key),a.metrics);
 assert.equal(c.stats().calls,0);
 const revised=structuredClone(a.bars);revised.at(-1).v+=50;
 const actual=c.detail(revised,key);
 assert.equal(c.stats().calls,1);
 assert.deepEqual(actual,indicators.create().detail(revised,key));
});
test('malformed bars, unsupported adjustment or cross-session boundary never certify freshness',async()=>{
 const a=stock();const boundary=Date.parse('2026-11-17T14:30:00Z');
 const record=await codec.encode({...a,startedAt:boundary-2000,receivedAt:boundary-1000},boundary);
 assert.equal((await codec.decode(record.wire,'AAPL','AAPL',boundary+1000)).fresh,false);
 assert.equal(await codec.encode({...a,basis:'invented'},now),null);
 a.bars.at(-1).h=1;assert.equal(await codec.encode(a,now),null);
});

test('prior method yields valid raw bars but not a reusable prior calculation',async()=>{
 const a=await codec.encode(stock(),now),{body}=JSON.parse(a.wire);
 const previous=JSON.stringify({...JSON.parse(body),analysisVersion:'prior-method'});
 const checksum=require('node:crypto').createHash('sha256').update(previous).digest('hex');
 const read=await codec.decode(JSON.stringify({body:previous,checksum}),'AAPL','AAPL',now+100);
 assert.equal(read.currentMethod,false);assert.equal(read.fresh,false);assert.equal(read.rawFresh,true);
 assert.equal(read.data.bars.length,85);
});

test('normalized input hash ignores receipt and method, but changes if any input bar changes',async()=>{
 const a=stock();
 const hash=await codec.contentHash(a);
 assert.match(hash,/^[a-f0-9]{64}$/);
 assert.equal(await codec.contentHash({...a,receivedAt:a.receivedAt+1000,analysisVersion:'another'}),hash);
 const b={...a,bars:a.bars.map((v,i)=>i===1?{...v,v:v.v+1}:v)};
 assert.notEqual(await codec.contentHash(b),hash);
});

test('mixed domestic ticker roundtrips existing public technical cache with exact provider',async()=>{
 const a={...stock(),symbol:'0130D0',provider:'0130D0.KS',currency:'KRW',exchange:'KSC'};
 const record=await codec.encode(a,now);
 assert.ok(record);
 assert.equal(record.key,codec.FAMILY+'0130D0.KS');
 const restored=await codec.decode(record.wire,a.symbol,a.provider,now+100);
 assert.equal(restored.fresh,true);
 assert.equal(restored.currentMethod,true);
 assert.deepEqual(restored.data.metrics,a.metrics);
 assert.equal(restored.sourceContentHash,await codec.contentHash(a));
 assert.equal(await codec.decode(record.wire,a.symbol,'0130D0.KQ',now+100),null);
 assert.equal(await codec.decode(record.wire,'005930','005930.KS',now+100),null);
 assert.equal(await codec.encode({...a,currency:'USD'},now),null);
 assert.equal(await codec.encode({...a,provider:'0130D0.KQ'},now),null);
 assert.equal(await codec.encode({...a,exchange:'NMS'},now),null);
 assert.equal(await codec.encode({...a,symbol:'0130d0'},now),null);
 assert.equal(await codec.decode(record.wire,a.symbol,a.provider,now+86400000),null);
});
test('mixed KOSDAQ and ordinary numeric KR remain disjoint from US cache routes',async()=>{
 for(const [symbol,provider,exchange] of [['0130D0','0130D0.KQ','KOE'],['005930','005930.KS','KSC']]){
  const a={...stock(),symbol,provider,currency:'KRW',exchange};
  const record=await codec.encode(a,now);
  assert.ok(record);
  assert.equal((await codec.decode(record.wire,symbol,provider,now+100)).fresh,true);
  assert.equal(codec.route(symbol,symbol),null);
 }
 assert.equal(codec.route('AAPL','AAPL.KS'),null);
 assert.equal(codec.route('0130D0','0130D0'),null);
});

function rewriteTechnical(record,changes){
 const {body}=JSON.parse(record.wire);
 const rewritten=JSON.stringify({...JSON.parse(body),...changes});
 const checksum=require('node:crypto').createHash('sha256').update(rewritten).digest('hex');
 return {...record,wire:JSON.stringify({body:rewritten,checksum})};
}
test('method upgrade requires the identical fresh receipt and increases only a known method version',async()=>{
 const a=stock(),next=await codec.encode(a,now);
 const prior=rewriteTechnical(next,{analysisVersion:'daily-technical-v0'});
 assert.equal(await codec.canUpgradeMethod(prior,next,a.symbol,a.provider,now+100),true);
 assert.equal(await codec.canUpgradeMethod(next,next,a.symbol,a.provider,now+100),false);
 assert.equal(await codec.canUpgradeMethod(rewriteTechnical(next,{analysisVersion:'daily-technical-v2'}),next,a.symbol,a.provider,now+100),false);
 assert.equal(await codec.canUpgradeMethod(rewriteTechnical(next,{analysisVersion:'unknown-method'}),next,a.symbol,a.provider,now+100),false);
 assert.equal(await codec.canUpgradeMethod(prior,next,a.symbol,a.provider,now+300000),false);
 assert.equal(await codec.canUpgradeMethod({...prior,startedAt:prior.startedAt-1},next,a.symbol,a.provider,now+100),false);
 assert.equal(await codec.canUpgradeMethod(prior,next,'MSFT','MSFT',now+100),false);
 const altered=await codec.encode({...a,bars:a.bars.map((bar,i)=>i===1?{...bar,v:bar.v+1}:bar)},now);
 assert.equal(await codec.canUpgradeMethod(prior,altered,a.symbol,a.provider,now+100),false);
 assert.equal(await codec.canUpgradeMethod(rewriteTechnical(prior,{legacyCompatible:true}),next,a.symbol,a.provider,now+100),false);
 assert.equal(await codec.canUpgradeMethod({...prior,wire:prior.wire.replace('NMS','NYQ')},next,a.symbol,a.provider,now+100),false);
});
