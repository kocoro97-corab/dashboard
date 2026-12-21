const {test}=require('node:test'),assert=require('node:assert/strict');
const {build}=require('../js/account-overview.js'),{analyze}=require('../js/work-portfolio.js');
const account={accountKey:'a'.repeat(64),domestic:{holdings:[{code:'123456',name:'Synthetic domestic',currency:'KRW',quantity:2,avgPrice:100,currentPrice:110,evalAmount:220,profit:20}]},overseas:{holdings:[{code:'TEST',name:'Synthetic overseas',currency:'USD',quantity:1,avgPrice:4,currentPrice:5,evalAmount:6000,profit:-1000,instrumentId:'US:XNAS:TEST'}]},errors:[]};
const base={accounts:[account],external:[],nhLoaded:true,externalLoaded:true,analyze};
test('NH original KRW values are not converted twice and input is preserved',()=>{
  const before=JSON.stringify(account),out=build(base);assert.equal(out.knownSubtotal,6220);assert.equal(out.result.summary.profitKrw,-980);assert.equal(out.complete,true);assert.equal(JSON.stringify(account),before);assert.equal(out.details[1].currency,'USD');
});
test('missing account side and an unqueried external store force partial scope',()=>{
  for(const change of [{externalLoaded:false},{externalPartial:true},{nhLoaded:false},{nhPartial:true},{accounts:[{...account,overseas:null}]}]){const out=build({...base,...change});assert.equal(out.complete,false);assert.equal(out.result.accounts[0].weight,null)}
});
test('a missing price keeps an explicit known subtotal and never becomes zero',()=>{
  const out=build({...base,external:[{accountType:'ISA',code:'123456',name:'Synthetic external',quantity:1,avgPrice:10,match:{status:'matched'}}]});
  assert.equal(out.complete,false);assert.equal(out.knownSubtotal,6220);assert.equal(out.result.summary.valueKrw,null);
});
test('unverified identity cannot consume a quote by an unverified code',()=>{
  const out=build({...base,external:[{accountType:'IRP',code:'123456',quantity:1,avgPrice:10,match:{status:'proposal'}}],prices:{'123456':{price:100}}});
  assert.equal(out.details.at(-1).currentPrice,null);assert.equal(out.details.at(-1).code,null);
});
test('same instrument retains account detail and aggregate exposure',()=>{
  const out=build({...base,external:[{accountType:'ISA',code:'123456',quantity:1,avgPrice:100,match:{status:'matched'}}],prices:{'123456':{price:110}},draft:true});
  assert.equal(out.details.length,3);assert.equal(out.result.exposures.find(x=>x.key==='KR:123456').valueKrw,330);assert.equal(out.complete,false);
});
test('confirmed same identity yields native quantity-weighted cost and KRW valuation',()=>{
  const out=build({...base,external:[{accountType:'ISA',code:'123456',name:'Synthetic external',quantity:3,avgPrice:200,match:{status:'matched'}}],prices:{'123456':{price:210}}});
  const row=out.combined.find(x=>x.identity==='KR:123456');assert.equal(row.quantity,5);assert.equal(row.avgPrice,160);assert.equal(row.accountCount,2);assert.equal(row.valueKrw,850);assert.equal(row.profitKrw,50);assert.equal(row.currentPrice,null);
});
test('same ticker without a verified foreign identity never merges across accounts',()=>{
  const foreign={...account.overseas.holdings[0],instrumentId:null,country:'미국'};
  const out=build({...base,accounts:[{...account,domestic:{holdings:[]},overseas:{holdings:[foreign]}},{...account,domestic:{holdings:[]},overseas:{holdings:[foreign]}}]});
  assert.equal(out.combined.length,2);assert.ok(out.combined.every(x=>x.verified===false));assert.equal(out.byMarket.find(x=>x.key==='해외').valueKrw,12000);
  assert.ok(out.combined.every(x=>x.country==='미국'),'증권사가 준 거래 국가를 합산 행에 남김(미리보기 판정용)');
});
test('same verified identifier with different currencies remains separate',()=>{
  const foreign=account.overseas.holdings[0];const out=build({...base,accounts:[{...account,domestic:{holdings:[]},overseas:{holdings:[foreign,{...foreign,currency:'EUR'}]}}]});
  assert.equal(out.combined.length,2);assert.deepEqual(out.combined.map(x=>x.currency),['USD','EUR']);
});
test('unqueried data is unknown; only a confirmed empty read is zero',()=>{
  const unknown=build({analyze});assert.equal(unknown.knownSubtotal,null);assert.equal(unknown.result.summary.costKrw,null);assert.equal(unknown.result.summary.profitKrw,null);assert.equal(unknown.complete,false);assert.ok(unknown.byMarket.every(x=>x.valueKrw===null));
  const empty=build({nhLoaded:true,externalLoaded:true,analyze});assert.equal(empty.knownSubtotal,0);assert.equal(empty.result.summary.costKrw,0);assert.equal(empty.status,'empty');assert.equal(empty.complete,true);
});
test('receipt timestamps cannot be presented as latest observed market prices',()=>{
  const row={accountType:'IRP',code:'123456',quantity:1,avgPrice:10,match:{status:'matched'}};
  const receipt=build({...base,accounts:[],external:[row],prices:{'123456':{price:20,updatedAt:'2026-11-15T01:00:00Z'}}});assert.equal(receipt.details[0].receivedAt,'2026-11-15T01:00:00.000Z');assert.equal(receipt.combined[0].observedAt,null);assert.equal(receipt.combined[0].currentPrice,20);assert.equal(receipt.combined[0].priceBasis,'received');assert.equal(receipt.combined[0].priceAt,'2026-11-15T01:00:00.000Z');
  const observed=build({...base,accounts:[],external:[row],prices:{'123456':{price:20,observedAt:'2026-11-15T01:00:00Z'}}});assert.equal(observed.combined[0].currentPrice,20);
  assert.doesNotThrow(()=>build({...base,nhReceivedAt:1e50}));
  const future=build({...base,accounts:[],external:[row],prices:{'123456':{price:20,observedAt:Date.now()+86400000}}});assert.equal(future.combined[0].currentPrice,null);
});
test('a missing quote preserves known KRW acquisition cost and unknown P/L',()=>{
  const out=build({...base,external:[{accountType:'PENSION',code:'123456',quantity:1,avgPrice:10,match:{status:'matched'}}]});
  assert.equal(out.result.summary.costKrw,7210);assert.equal(out.result.summary.profitKrw,null);assert.equal(out.complete,false);
});
test('synthetic store-validation rows never enter real account totals or quantities',()=>{
  const out=build({...base,external:require('../data/account-test-holdings.json')});assert.equal(out.knownSubtotal,6220);assert.equal(out.details.length,2);assert.equal(out.testRows.length,3);assert.equal(out.combined.length,2);
});

test('individual broker accounts remain separate while verified quantities consolidate',()=>{
  const catalog=[{id:'ext-synthetic-account-a',broker:'Synthetic Broker',accountName:'A'},{id:'ext-synthetic-account-b',broker:'Synthetic Broker',accountName:'B'}];
  const external=catalog.map((x,i)=>({accountId:x.id,accountType:'GENERAL',code:'123456',name:'Synthetic',quantity:i+1,avgPrice:100,source:'OCR',match:{status:'matched'}}));
  const out=build({...base,accounts:[],catalog,external,externalUpdatedAt:'2026-11-15T01:00:00Z',prices:{'123456':{price:110}}});
  assert.equal(out.result.accounts.length,2);assert.equal(out.combined[0].accountCount,2);assert.equal(out.combined[0].quantity,3);assert.equal(out.combined[0].valueKrw,330);
  assert.deepEqual(out.details.map(x=>x.accountLabel),['A','B']);assert.ok(out.details.every(x=>x.broker==='Synthetic Broker'&&x.source==='OCR'&&x.storedAt==='2026-11-15T01:00:00.000Z'));
});

test('catalog index preserves first matching record, receipt times and independent market totals',()=>{
  const catalog=[{id:'legacy-ISA',broker:'First',accountName:'A'},{id:'legacy-ISA',broker:'Second',accountName:'B'}];
  const external=[{accountType:'ISA',code:'123456',quantity:3,avgPrice:100,match:{status:'matched'}}];
  const original=JSON.stringify({catalog,external});
  const out=build({...base,catalog,external,nhReceivedAt:'2026-11-15T01:00:00Z',externalUpdatedAt:'2026-11-15T02:00:00Z',prices:{'123456':{price:110}}});
  assert.equal(out.details[2].accountLabel,'A');assert.equal(out.details[2].broker,'First');
  assert.equal(out.details[0].receivedAt,out.details[1].receivedAt);
  assert.equal(out.details[2].storedAt,'2026-11-15T02:00:00.000Z');
  assert.equal(out.byMarket[0].valueKrw,550);assert.equal(out.byMarket[1].valueKrw,6000);
  assert.equal(JSON.stringify({catalog,external}),original);
});

test('NH 보유 행은 조회 시각을 수신 기준으로 현재가를 쓰고, 관측 시각으로 적지 않는다',()=>{
  const out=build({...base,nhReceivedAt:'2026-12-16 22:06:01'});
  const row=out.combined.find(x=>x.identity==='KR:123456');
  assert.equal(row.currentPrice,110);assert.equal(row.priceBasis,'received');assert.equal(row.observedAt,null);assert.equal(row.priceAt,'2026-12-16T13:06:01.000Z');
  assert.equal(out.details[0].observedAt,null);assert.equal(out.details[0].currentPrice,110);
});
test('NH 조회 시각 문구가 없으면 기기 수신 시각을 쓰고, 둘 다 없으면 시세 미확인',()=>{
  assert.equal(build({...base,nhFetchedAt:Date.parse('2026-12-17T13:00:00Z')}).combined[0].priceAt,'2026-12-17T13:00:00.000Z');
  assert.equal(build(base).combined[0].currentPrice,null);
  assert.equal(build({...base,nhReceivedAt:'잘못된 값'}).combined[0].currentPrice,null);
});
test('공용 시세가 NH 조회보다 새로우면 합친 현재가만 그 값을 쓰고 계좌 원본 행은 그대로',()=>{
  const newer=build({...base,nhReceivedAt:'2026-12-17 10:00:00',prices:{'123456':{price:120,observedAt:'2026-12-17T10:05:00+09:00',source:'서버 5분 10:05'}}});
  const row=newer.combined.find(x=>x.identity==='KR:123456');
  assert.equal(row.currentPrice,120);assert.equal(row.priceBasis,'observed');assert.equal(row.observedAt,'2026-12-17T01:05:00.000Z');assert.equal(row.priceSource,'서버 5분 10:05');
  assert.equal(newer.details[0].currentPrice,110);assert.equal(newer.result.rows[0].valueKrw,220);
  const older=build({...base,nhReceivedAt:'2026-12-17 10:00:00',prices:{'123456':{price:120,observedAt:'2026-12-17T09:55:00+09:00'}}});
  assert.equal(older.combined.find(x=>x.identity==='KR:123456').currentPrice,110);
  const timeless=build({...base,nhReceivedAt:'2026-12-17 10:00:00',prices:{'123456':{price:120}}});
  assert.equal(timeless.combined.find(x=>x.identity==='KR:123456').currentPrice,110);
});
test('미래 수신 시각이나 시각 없는 시세는 현재가로 쓰지 않는다',()=>{
  const row={accountType:'IRP',code:'123456',quantity:1,avgPrice:10,match:{status:'matched'}};
  assert.equal(build({...base,accounts:[],external:[row],prices:{'123456':{price:20,receivedMs:Date.now()+86400000}}}).combined[0].currentPrice,null);
  assert.equal(build({...base,accounts:[],external:[row],prices:{'123456':{price:20}}}).combined[0].currentPrice,null);
  const ms=Date.parse('2026-12-17T01:00:00Z');assert.equal(build({...base,accounts:[],external:[row],prices:{'123456':{price:20,receivedMs:ms}}}).combined[0].priceAt,'2026-12-17T01:00:00.000Z');
});
test('이전 조회값을 유지한(stale) NH 시장 행에는 새 조회 시각을 붙이지 않는다',()=>{
  const stale={...account,domestic:{...account.domestic,stale:true}};
  const out=build({...base,accounts:[stale],nhReceivedAt:'2026-12-16 10:00:00'});
  const row=out.combined.find(x=>x.identity==='KR:123456');assert.equal(row.currentPrice,null);assert.equal(row.priceAt,null);
  const shared=build({...base,accounts:[stale],nhReceivedAt:'2026-12-16 10:00:00',prices:{'123456':{price:120,observedAt:'2026-12-16T10:05:00+09:00'}}});
  assert.equal(shared.combined.find(x=>x.identity==='KR:123456').currentPrice,120);
});
test('수신 기준 현재가는 호출 쪽 신선도 기준을 넘으면 쓰지 않고, 관측 시각 값은 영향 없음',()=>{
  const old=Date.parse('2026-12-16T01:00:00Z'),seen=[];
  const receivedFresh=ms=>{seen.push(ms);return ms!==old};
  assert.equal(build({...base,nhReceivedAt:'2026-12-16 10:00:00',receivedFresh}).combined[0].currentPrice,null);assert.ok(seen.includes(old));
  assert.equal(build({...base,nhReceivedAt:'2026-12-16 10:01:00',receivedFresh}).combined[0].currentPrice,110);
  const row={accountType:'IRP',code:'123456',quantity:1,avgPrice:10,match:{status:'matched'}};
  assert.equal(build({...base,accounts:[],external:[row],receivedFresh,prices:{'123456':{price:20,receivedMs:old}}}).combined[0].currentPrice,null);
  assert.equal(build({...base,accounts:[],external:[row],receivedFresh:()=>false,prices:{'123456':{price:20,observedAt:'2026-12-16T01:00:00Z'}}}).combined[0].currentPrice,20);
});

test('수신 기준 신선도 판정에 시장(국내·해외)을 함께 넘긴다: 해외 행은 해외 기준으로 판정',()=>{
  const calls=[];const receivedFresh=(ms,market)=>{calls.push(market);return market==='overseas'};
  const out=build({...base,nhReceivedAt:'2026-12-16 10:00:00',receivedFresh});
  assert.ok(calls.includes('domestic')&&calls.includes('overseas'));
  assert.equal(out.combined.find(x=>x.code==='TEST').currentPrice,5,'해외 기준으로 아직 보이는 값은 유지');
  assert.equal(out.combined.find(x=>x.code==='123456').currentPrice,null,'국내 기준을 넘은 값은 빠짐');
  const row={accountType:'IRP',code:'123456',quantity:1,avgPrice:10,match:{status:'matched'}};calls.length=0;
  build({...base,accounts:[],external:[row],receivedFresh,prices:{'123456':{price:20,receivedMs:Date.parse('2026-12-16T01:00:00Z')}}});
  assert.deepEqual([...new Set(calls)],['domestic'],'업로드 계좌(국내) 행은 국내 기준');
});
