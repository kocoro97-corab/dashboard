'use strict';
const { test }=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const root={};
vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'../js/page-sectors.js'),'utf8'),{window:root,DashboardPages:{register(){}}});
const {prepare,rank}=root.MYInvestSectorMoversV1;
const observedAt=Date.parse('2026-12-10T01:00:00Z'),now=observedAt+150;
function row(symbol,type='stock',venue='KOSPI',props={}){
 return {symbol,type,venue,identityVerified:true,currency:'KRW',name:'테스트 '+symbol,price:102,change:2,turnover:900,volume:9,relativeVolume:1.5,...props};
}
function source(rows=[row('005930'),row('0130D0','inverse','KOSDAQ',{change:3,turnover:3000,relativeVolume:2})]){
 return {proof:{market:'KR',displayAuthorized:true,displayUntil:now+1000,state:'regular',activeTradingDay:'2026-12-10'},
  snapshot:{market:'KR',source:'NH',tradingDay:'2026-12-10',observedAt,receivedAt:now-10,
   session:'regular',coverage:{kind:'census',venues:['KOSPI','KOSDAQ'],universeSize:rows.length},rvolBasis:'same-slot-vs-20d',rows}};
}
const symbols=r=>Array.from(r.rows,x=>x.symbol);
test('no source, no permission, expired permission and unknown market fail closed',()=>{
 const s=source();
 assert.equal(prepare(null,'KR',now),null);
 assert.equal(prepare(s,'KR',now+1000),null);
 assert.equal(prepare(s,'US',now),null);
 assert.equal(prepare(s,'toString',now),null);
 s.proof.displayAuthorized=false;
 assert.equal(prepare(s,'KR',now),null);
});
test('exact known universe and fields expose comparable full rankings and alphanumeric IDs',()=>{
 const m=prepare(source(),'KR',now);
 assert.equal(rank(m).full,true);
 for(const metric of ['combined','change','turnover','relativeVolume'])
  assert.deepEqual(symbols(rank(m,metric)),['0130D0','005930']);
 assert.deepEqual(symbols(rank(m,'change','inverse')),['0130D0']);
 assert.deepEqual(symbols(rank(m,'change','etf')),[]);
});
test('partial, ranked-prefix, single exchange and malformed identity are never called full market',()=>{
 for(const kind of ['partial','ranked-prefix']){
  const s=source();s.snapshot.coverage.kind=kind;
  assert.equal(rank(prepare(s,'KR',now),'turnover').full,false);
 }
 const partial=source([row('005930')]);partial.snapshot.coverage.venues=['KOSPI'];
 assert.equal(rank(prepare(partial,'KR',now),'change').full,false);
 const invalid=source([row('005930','stock','KOSPI',{currency:'USD'}),row('0130D0','etf','KOSDAQ')]);
 const m=prepare(invalid,'KR',now);assert.equal(rank(m,'change').full,false);
 assert.deepEqual(symbols(rank(m,'change')),['0130D0']);
});
test('conflicting duplicate removed without choosing an arbitrary quote',()=>{
 const m=prepare(source([row('005930'),row('005930','stock','KOSDAQ',{price:150}),row('000660')]),'KR',now);
 assert.deepEqual(symbols(rank(m,'change')),['000660']);
 assert.equal(rank(m,'change').full,false);
});
test('missing amount, RVOL basis mismatch and unknown type do not fabricate rankings',()=>{
 const s=source([row('005930','not-a-type','KOSPI',{turnover:null}),row('0130D0','etf','KOSDAQ')]);
 let m=prepare(s,'KR',now);
 assert.equal(m.rows[0].type,'unknown');
 assert.equal(m.rows[0].turnover,null);
 assert.equal(rank(m,'change','etf').full,false);
 assert.equal(rank(m).full,false);
 assert.deepEqual(symbols(rank(m,'turnover')),['0130D0']);
 s.snapshot.rvolBasis='daily-average-misused-intraday';
 m=prepare(s,'KR',now);
 assert.deepEqual(symbols(rank(m,'combined')),[]);
 assert.deepEqual(symbols(rank(m,'relativeVolume')),[]);
});
test('twenty rows max and deterministic order; no non-risers or non-spikes in their tabs',()=>{
 const rows=Array.from({length:30},(_,i)=>row('1234'+String(i).padStart(2,'0'),'stock',i%2?'KOSPI':'KOSDAQ',{change:i?2:0,relativeVolume:i?1.1:1}));
 const m=prepare(source(rows),'KR',now),v=rank(m,'change');
 assert.equal(v.rows.length,20);assert.equal(v.available,29);
 assert.equal(v.rows[0].symbol,'123401');
 assert.equal(rank(m,'relativeVolume').available,29);
});
test('after-hours and closed reference use their own trading day and phase',()=>{
 const s=source();
 s.proof.state='afterhours';
 assert.equal(prepare(s,'KR',now),null);
 s.snapshot.session='afterhours';
 assert.equal(prepare(s,'KR',now).session,'시간외');
 s.snapshot.saved=true;
 assert.equal(prepare(s,'KR',now),null);
 s.snapshot.final=true;s.snapshot.session='regular';s.snapshot.rvolBasis='closed-vs-20d';
 s.proof.state='holiday';s.proof.latestCompletedDay=s.snapshot.tradingDay;
 const m=prepare(s,'KR',now);
 assert.equal(m.state,'휴장');assert.equal(m.saved,true);assert.equal(m.final,true);
 s.proof.latestCompletedDay='2026-12-11';
 assert.equal(prepare(s,'KR',now),null);
});
test('US trading day belongs to New York even when it is tomorrow in Korea',()=>{
 const t=Date.parse('2026-12-10T21:00:00Z');
 const s=source();
 s.proof={market:'US',state:'afterhours',activeTradingDay:'2026-12-10',displayUntil:t+60000,displayAuthorized:true};
 s.snapshot={...s.snapshot,market:'US',coverage:{kind:'partial',venues:['NASDAQ']},observedAt:t,receivedAt:t,session:'afterhours',
  rows:[row('AAPL','stock','NASDAQ',{currency:'USD'}),row('005930','stock','NASDAQ',{currency:'USD'})]};
 assert.deepEqual(symbols(rank(prepare(s,'US',t),'change')),['AAPL']);
 s.snapshot.tradingDay='2026-12-11';s.proof.activeTradingDay='2026-12-11';
 assert.equal(prepare(s,'US',t),null);
});
