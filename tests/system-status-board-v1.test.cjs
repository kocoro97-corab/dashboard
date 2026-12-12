'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {model,age}=require('../js/system-status-board-v1.js');
const now=1_800_000_000_000;
const report=(over={})=>({authenticated:true,version:'abcdef012345',generatedAt:now,
 publicQuotes:[{id:'^KS11',status:'RECEIPT_VALID',source:'네이버',receiptAgeMs:12000},{id:'^VIX',status:'RECEIPT_EXPIRED',source:'Yahoo',receiptAgeMs:400000}],
 groups:[{id:'market',label:'시장데이터',status:'OBSERVED_PARTIAL',activeIssueIndexes:[],recoveredRecords:1}],
 performance:{lanes:[{kind:'public_read',count:4,httpError:1,transportError:0,cancelled:0,maxQueueMs:300,maxPhysicalMs:900}]},...over});

test('verdict: unauthenticated is not judged',()=>{
 const m=model({report:report({authenticated:false}),now});
 assert.equal(m.verdict.level,'none');assert.equal(m.verdict.text,'로그인 후 판정');
 assert.equal(m.groups[0].text,'로그인 필요');
});

test('verdict: delayed quote warns, active issue or failed quote is an error',()=>{
 assert.equal(model({report:report(),now}).verdict.level,'warn');
 assert.equal(model({report:report(),snapshot:{issues:[{active:true}]},now}).verdict.level,'bad');
 assert.equal(model({report:report({publicQuotes:[{id:'^KS11',status:'REFRESH_FAILED'}]}),now}).verdict.level,'bad');
 assert.equal(model({report:report({publicQuotes:[{id:'^KS11',status:'RECEIPT_VALID',receiptAgeMs:1000}]}),now}).verdict.level,'ok');
});

test('quotes keep fixed labels and ignore unknown ids',()=>{
 const m=model({report:report({publicQuotes:[{id:'^KS11',status:'RECEIPT_VALID'},{id:'ACCOUNT',status:'RECEIPT_VALID'}]}),now});
 assert.deepEqual(m.quotes.map(q=>q.label),['코스피']);assert.equal(m.counts.quoteTotal,1);
});

test('datasets: hit rate, remaining ttl and failure level',()=>{
 const hubStatus={'themes.day':{requests:1,reused:3,failed:0,ttl:600000,settledAt:now-60000,ok:true},
  'news.feed':{requests:2,reused:0,failed:2,ttl:180000,settledAt:now-1000,ok:false},
  'flow.kr':{requests:1,reused:0,failed:0,ttl:60000,settledAt:now-120000,ok:true},
  'calendar.near':{requests:0,reused:0,failed:0,ttl:900000,settledAt:null,ok:null},
  'unknown.set':{requests:9}};
 const m=model({report:report({publicQuotes:[]}),hubStatus,now}),by=Object.fromEntries(m.datasets.map(d=>[d.id,d]));
 assert.equal(m.datasets.length,4);
 assert.equal(by['themes.day'].hitRate,0.75);assert.equal(by['themes.day'].remainingMs,540000);assert.equal(by['themes.day'].level,'ok');
 assert.equal(by['news.feed'].level,'bad');assert.equal(by['flow.kr'].text,'유효시간 지남');assert.equal(by['calendar.near'].level,'none');
 assert.equal(m.verdict.level,'warn');
});

test('route timings use known menus only',()=>{
 const m=model({report:report(),routeSummary:{home:{count:3,medianMs:120,maxMs:400},secret:{count:1,medianMs:1}},now});
 assert.deepEqual(m.routes.map(r=>r.label),['홈']);
});

test('age formatting',()=>{assert.equal(age(5000),'5초');assert.equal(age(125000),'2분');assert.equal(age(7300000),'2시간');assert.equal(age(null),'미확인')});

test('조회처 관리자 스냅숏을 표시용 행으로 정리한다',()=>{
 const SM=require('../js/source-manager-v1.js');let t=Date.UTC(2026,11,11,1,0);
 const m=SM.create({now:()=>t,persist:false});
 for(let i=0;i<3;i++){m.record('worldIndex','N',{ok:false,ms:9000,reason:'timeout'});t+=1000}
 m.record('worldIndex','Y',{ok:true,ms:420});
 const board=require('../js/system-status-board-v1.js');
 const out=board.model({sources:m.snapshot(),now:t});
 const kr=out.sources.find(x=>x.kind==='worldIndex');
 assert.equal(kr.label,'해외 지수');
 const n=kr.providers.find(p=>p.provider==='N'),y=kr.providers.find(p=>p.provider==='Y');
 assert.equal(n.state,'쉬는 중');assert.equal(n.level,'bad');assert.equal(n.lastReason,'시간 초과');assert.equal(n.successRate,0);
 assert.equal(y.state,'사용 중');assert.equal(y.medianMs,420);
 assert.deepEqual(board.model({sources:[{kind:1},'x',null]}).sources,[]);
});
