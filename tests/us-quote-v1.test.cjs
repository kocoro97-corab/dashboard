'use strict';
// 미국 종목 예비 시세 해석기(네이버·NH). 합성 응답만 쓴다. 네이버 실제 응답 형식은 배포 뒤 따로 확인해야 한다.
const {test}=require('node:test'),assert=require('node:assert/strict');
const U=require('../js/us-quote-v1.js');
const NOW=Date.UTC(2026,11,22,15,30);
const nv=(o={})=>({symbolCode:'AAPL',closePrice:'202.00',compareToPreviousClosePrice:'2.00',fluctuationsRatio:'1.00',compareToPreviousPrice:{code:'2',name:'RISING'},
  stockExchangeType:{nationCode:'USA',delayTimeName:'15분 지연'},currencyType:{code:'USD'},localTradedAt:'2026-12-22T10:15:00-05:00',...o});
test('네이버 현재가: 종목·미국·달러·전일 종가가 맞을 때만 쓴다',()=>{
  assert.deepEqual(U.naverQuote(nv(),'AAPL',NOW),{p:202,prev:200,observedAt:Date.parse('2026-12-22T10:15:00-05:00'),note:'예비 조회처 · 15분 지연'});
  assert.equal(U.naverQuote(nv({symbolCode:'BRK.B'}),'BRK-B',NOW).p,202,'주식 종류 구분자는 같은 종목');
  const bad={종목다름:{symbolCode:'MSFT'},나라없음:{stockExchangeType:{}},한국:{stockExchangeType:{nationCode:'KOR'}},통화:{currencyType:{code:'EUR'}},값없음:{closePrice:''},영:{closePrice:'0'},
    대시:{closePrice:'-'},변화없음:{compareToPreviousClosePrice:null},비율없음:{fluctuationsRatio:undefined},비율안맞음:{fluctuationsRatio:'5.00'},시각없음:{localTradedAt:null},시간대없음:{localTradedAt:'2026-12-22T10:15:00'},미래:{localTradedAt:'2026-12-22T13:15:00-05:00'}};
  for(const [k,o] of Object.entries(bad))assert.equal(U.naverQuote(nv(o),'AAPL',NOW),null,k);
  for(const x of [null,[],'x',1,{}])assert.equal(U.naverQuote(x,'AAPL',NOW),null);
});
test('네이버 하락: 부호가 빠져 와도 방향 코드로 전일 종가를 맞춘다',()=>{
  const down=nv({closePrice:'198.00',compareToPreviousPrice:{code:'5',name:'FALLING'}});
  assert.equal(U.naverQuote(down,'AAPL',NOW).prev,200);
  assert.equal(U.naverQuote({...down,compareToPreviousClosePrice:'-2.00',fluctuationsRatio:'-1.00'},'AAPL',NOW).prev,200);
  assert.equal(U.naverQuote(nv({closePrice:'200.00',compareToPreviousClosePrice:'0.00',fluctuationsRatio:'0.00',compareToPreviousPrice:{code:'3',name:'UNCHANGED'}}),'AAPL',NOW).prev,200);
});
test('후보 코드: 나스닥은 .O 하나, 그 밖은 두 개까지, ETF 경로 구분, 미국 형식이 아니면 없음',()=>{
  const c=(s,r)=>U.naverCodes(s,r).map(x=>x.kind+'/'+x.code);
  assert.deepEqual(c('AAPL',{exchange:'NASDAQ'}),['stock/AAPL.O']);
  assert.deepEqual(c('T',{exchange:'NYSE'}),['stock/T','stock/T.K']);
  assert.deepEqual(c('BRK-B',{exchange:'NYSE'}),['stock/BRKb','stock/BRKb.K']);
  assert.deepEqual(c('QQQ',{exchange:'NASDAQ',type:'ETF'}),['etf/QQQ.O']);
  assert.deepEqual(c('ABCD'),['stock/ABCD.O','stock/ABCD.K']);
  for(const s of ['005930','^GSPC','ES=F','aapl','AAPL/../x','',null])assert.deepEqual(U.naverCodes(s),[],String(s));
});
test('한 번 답한 코드를 다음에 먼저 쓴다',()=>{
  const row={exchange:'NYSE'},[a,b]=U.targets('SYNQ',row);U.remember('SYNQ',b);
  assert.deepEqual(U.targets('SYNQ',row).map(x=>x.code),[b.code,a.code]);
});
test('네이버 일봉: 잘못된 봉은 버리고 날짜순·중복 제거, 두 개 미만이면 없음',()=>{
  const r=(d,c,o={})=>({localDate:d,openPrice:c,highPrice:c+2,lowPrice:c-2,closePrice:c+1,accumulatedTradingVolume:100,...o});
  const a=U.naverDaily({priceInfos:[r('20261222',12),r('20261221',11),r('20261221',11),r('bad',1),r('20261218',10,{highPrice:1}),r('20261217',10,{lowPrice:0})]});
  assert.deepEqual(a.map(x=>[new Date(x.t).toISOString(),x.o,x.h,x.l,x.c,x.v]),[['2026-12-21T12:00:00.000Z',11,13,9,12,100],['2026-12-22T12:00:00.000Z',12,14,10,13,100]]);
  assert.equal(U.naverDaily([r('20261222',12)]),null);assert.equal(U.naverDaily({x:1}),null);
});
test('NH 현재가·일봉: 달러와 전일 종가 확인, 시각을 모르면 표시, 종목 오류는 없음',()=>{
  const q=(o,errors={})=>({success:true,prices:{AAPL:{price:202,prev:200,currency:'USD',observedAt:'2026-12-22T15:10:00.000Z',...o}},errors});
  assert.deepEqual(U.nhQuote(q(),'AAPL',NOW),{p:202,prev:200,observedAt:Date.UTC(2026,11,22,15,10),note:'예비 조회처'});
  assert.match(U.nhQuote(q({observedAt:null}),'AAPL',NOW).note,/관측 시각 미확인/);
  for(const x of [q({currency:'KRW'}),q({prev:0}),q({price:null}),q({},{AAPL:'NH_HTTP'}),q({observedAt:'2026-12-23T00:00:00Z'}),{success:false},null])assert.equal(U.nhQuote(x,'AAPL',NOW),null);
  assert.equal(U.nhQuote(q(),'MSFT',NOW),null);
  assert.equal(U.nhDaily({success:true,series:{AAPL:[['2026-12-21',1,3,1,2,null],['2026-12-22',2,3,1,2,5]]},errors:{}},'AAPL').length,2);
  assert.equal(U.nhDaily({success:true,series:{},errors:{AAPL:'NH_NO_ROWS'}},'AAPL'),null);
});
test('주소는 중계가 허용하는 모양이다',async()=>{
  const x=U.naverCodes('AAPL',{exchange:'NASDAQ'})[0];
  assert.equal(U.naverQuoteUrl(x),'https://api.stock.naver.com/stock/AAPL.O/basic');
  assert.equal(U.naverDailyUrl(x,Date.UTC(2026,11,22),365),'https://api.stock.naver.com/chart/foreign/item/AAPL.O/day?startDateTime=202512220000&endDateTime=202612230000');
});
