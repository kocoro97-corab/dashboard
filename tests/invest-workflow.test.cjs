const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function setup(){const saved=new Map(),ctx=vm.createContext({window:null,Event,Date,AbortController,sessionStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)},dispatchEvent(){}});ctx.window=ctx;vm.runInContext(fs.readFileSync('js/invest-workflow.js','utf8'),ctx);return {api:ctx.InvestWorkflow,saved}}
function data(extra={}){return {symbol:'AAPL',exchange:'NMS',currency:'USD',bars:Array.from({length:80},()=>({c:100})),observedAt:Date.now()-86400000,receivedAt:Date.now(),metrics:{last:100,ma5:99,ma20:95,ma60:90,rsi:50,volumeRatio:1.4,high20:110,low20:80},...extra}}
test('shared selection restores public metadata only, expires and clears on logout',()=>{const f=setup();f.api.select('AAPL',{theme:'반도체',mode:'day',quantity:500,avgPrice:10,accountNumber:'SYNTHETIC',token:'SECRET'});assert.equal(f.api.current().theme,'반도체');assert.equal(f.api.current().mode,'day');assert.equal(f.saved.size,2);assert.ok(![...f.saved.values()].some(s=>/quantity|avgPrice|accountNumber|SECRET/.test(s)));for(const [k,v] of f.saved)f.saved.set(k,JSON.stringify({...JSON.parse(v),at:Date.now()-3600001}));assert.equal(f.api.current(),null);f.api.select('MSFT');f.api.clear();assert.equal(f.saved.size,0)});
test('conditional targets use observed levels and 1R/2R, never create daily-only intraday signals',()=>{const {api}=setup(),d=data(),selection={symbol:'AAPL',market:'US',mode:'swing',themeReturn:null};const cases=api.scenarios(d,selection);assert.equal(cases.length,2);assert.equal(cases[0].entry,110);assert.equal(cases[0].stop,80);assert.equal(cases[0].target1,140);assert.equal(cases[0].target2,170);assert.equal(api.scenarios(d,{...selection,mode:'day'}).length,0);for(const x of [data({bars:[{}]}),data({observedAt:null}),data({observedAt:Date.now()-5*86400000})])assert.equal(api.scenarios(x,selection).length,0);assert.equal(api.judge(d,{...selection,mode:'day'}).label,'판단 불가');assert.notEqual(api.judge(d,selection).label,'매수 후보')});
test('pending analysis is deduplicated, cached and invalidated by logout epoch',async()=>{const {api}=setup();let calls=0,release;api.registerAnalyzer(()=>{calls++;return new Promise(r=>release=r)});const first=api.ensure({symbol:'AAPL'}),second=api.ensure({symbol:'AAPL'});assert.equal(calls,1);release(data());assert.equal((await first).symbol,(await second).symbol);await api.ensure({symbol:'AAPL'});assert.equal(calls,1);const stale=api.ensure({symbol:'AAPL'},true);api.clear();release(data());await assert.rejects(stale,/SESSION_CHANGED/)});
test('holding comparison keeps per-account cost and rejects incompatible exchange/currency',()=>{const {api}=setup(),rows=[{code:'AAPL',market:'overseas',currency:'USD',instrumentId:'US:XNAS:AAPL',quantity:2,avgPrice:90},{code:'AAPL',market:'overseas',currency:'EUR',instrumentId:'DE:XETR:AAPL',quantity:1,avgPrice:80}],ctx={snapshot:()=>({details:rows,result:{rows:[{identity:true},{identity:true}]}})};assert.equal(api.holdings(ctx,{symbol:'AAPL'},data()).length,1);assert.equal(rows[0].avgPrice,90);assert.equal(api.judge(data(),{symbol:'AAPL',mode:'swing',themeReturn:null},ctx).label,'보유 관리');assert.equal(api.holdings({snapshot:()=>({details:rows,result:{rows:[]}})}).length,0)});

test('P3 sector-to-stock context persists public-only relative strength without account fields',()=>{
 const {api,saved}=setup(),asOf=Date.now()-86400000;
 const selection=api.select('TSLA',{name:'Tesla',theme:'로보틱스',source:'theme',mode:'swing',period:'20d',dataScope:'us_theme_sample',benchmark:'SPY',coveragePct:80,stockReturn:4.1,stockRelativeStrength:3.2,relativeStrength:2.0,observedAt:asOf,themeReceivedAt:Date.now(),avgPrice:999,quantity:5,token:'SECRET',accountNumber:'123'});
 assert.equal(selection.dataScope,'us_theme_sample');assert.equal(selection.benchmark,'SPY');assert.equal(selection.coveragePct,80);
 assert.equal(selection.stockRelativeStrength,3.2);assert.equal(api.current().observedAt,asOf);
 assert.ok(![...saved.values()].some(s=>/avgPrice|quantity|token|SECRET|accountNumber/.test(s)));
 const chart=data({symbol:'TSLA'}),result=api.opportunity(api.current(),chart,null);
 assert.equal(result.status,'qualified_watch');
 assert.equal(result.track,'candidate_unconfirmed');
 assert.match(result.label,/스윙 상대강세/);
 assert.ok(result.checks.some(s=>s.includes('80.0%')));
 assert.ok(result.warnings.some(s=>s.includes('미보유로 단정하지 않습니다')));
});
test('P3 never upgrades stale, incomplete or ETF proxy observations to qualified stock leadership',()=>{
 const {api}=setup(),asOf=Date.now()-86400000;
 const common={name:'Tesla',theme:'혁신',mode:'swing',source:'theme',dataScope:'us_theme_sample',benchmark:'SPY',coveragePct:80,relativeStrength:3,stockRelativeStrength:4,observedAt:asOf};
 const chart=data({symbol:'TSLA'});
 const below=api.opportunity(api.select('TSLA',{...common,coveragePct:40}),chart);
 assert.equal(below.status,'insufficient');assert.ok(below.warnings.some(s=>s.includes('60% 미만')));
 const stale=api.opportunity(api.select('TSLA',{...common,observedAt:Date.now()-6*86400000}),chart);
 assert.equal(stale.status,'insufficient');assert.ok(stale.warnings.some(s=>s.includes('관측일')));
 const unknown=api.opportunity(api.select('TSLA',{...common,relativeStrength:null}),chart);
 assert.equal(unknown.status,'insufficient');assert.ok(unknown.warnings.some(s=>s.includes('상대강도')));
 const etf=api.opportunity(api.select('XLK',{...common,industry:'정보기술',theme:'',dataScope:'us_sector_etf'}),data({symbol:'XLK'}));
 assert.equal(etf.status,'insufficient');assert.ok(etf.warnings.some(s=>s.includes('ETF 가격')));
 const intraday=api.opportunity(api.select('TSLA',{...common,mode:'day'}),chart);
 assert.equal(intraday.status,'intraday_unverified');assert.ok(intraday.warnings.some(s=>s.includes('분봉')));
});
test('P3 verified holdings are explicitly management track; unknown accounts are never called empty',()=>{
 const {api}=setup(),asOf=Date.now()-86400000;
 const selected=api.select('TSLA',{name:'Tesla',theme:'로보틱스',mode:'swing',source:'theme',dataScope:'us_theme_sample',benchmark:'SPY',coveragePct:90,relativeStrength:3,stockRelativeStrength:4,observedAt:asOf});
 const chart=data({symbol:'TSLA'});
 const ctx={snapshot:()=>({details:[{code:'TSLA',market:'overseas',currency:'USD',instrumentId:'US:XNAS:TSLA',quantity:3,avgPrice:120}],result:{rows:[{identity:true}]}})};
 const own=api.opportunity(selected,chart,ctx);assert.equal(own.track,'holding');assert.equal(own.status,'holding');assert.match(own.label,/보유종목 관리/);
 const unknown=api.opportunity(selected,chart,{snapshot:()=>null});assert.equal(unknown.track,'candidate_unconfirmed');assert.match(unknown.warnings.join(' '),/미보유로 단정/);
});

test('day to swing reuses the same daily source; clock and revision changes invalidate it',async()=>{
 const f=setup();let at=Date.parse('2026-12-07T14:29:00Z'),calls=0;
 const ctx=vm.createContext({Date:class extends Date{static now(){return at}},Event,Intl,dispatchEvent(){},
  MYInvestDataFreshnessPolicyV1:require('../js/data-freshness-policy-v1.js')});
 ctx.window=ctx;
 vm.runInContext(fs.readFileSync('js/invest-workflow.js','utf8'),ctx);
 const api=ctx.InvestWorkflow;
 api.registerAnalyzer(async(s,{sourceRevision})=>{calls++;return data({symbol:s,receivedAt:at,sourceRevision});});
 const initial=await api.ensure({symbol:'AAPL',mode:'day',sourceRevision:'r1'});
 const swing=await api.ensure({symbol:'AAPL',mode:'swing',sourceRevision:'r1'});
 assert.equal(initial,swing);assert.equal(calls,1);
 at+=120000;await api.ensure({symbol:'AAPL',sourceRevision:'r1'});assert.equal(calls,2);
 await api.ensure({symbol:'AAPL',sourceRevision:'r2'});assert.equal(calls,3);
});
test('only verified final and explicitly current revision bypass TTL',async()=>{
 const hash='a'.repeat(64),day='2026-12-04',method='tech-v1';
 let at=Date.parse('2026-12-04T22:00:00Z'),calls=0;
 const ctx=vm.createContext({Date:class extends Date{static now(){return at}},Intl,Event,dispatchEvent(){},
  MYInvestDataFreshnessPolicyV1:require('../js/data-freshness-policy-v1.js'),
  MYInvestSectorClosedPreviewV1:require('../js/sector-closed-preview-v1.js')});
 ctx.window=ctx;
 vm.runInContext(fs.readFileSync('js/invest-workflow.js','utf8'),ctx);
 const api=ctx.InvestWorkflow;
 api.registerAnalyzer(async(s,{sourceRevision})=>{calls++;return data({symbol:s,receivedAt:at,sourceRevision,sourceContentHash:hash,analysisVersion:method,
  sessionProof:{status:'ready',dates:['2026-12-04'],openDates:[]},
  finalEvidence:{verified:true,market:'US',tradingDay:day,sourceRevision,sourceContentHash:hash}});});
 await api.ensure({symbol:'AAPL',sourceRevision:'r1',tradingDay:day,sourceContentHash:hash,analysisVersion:method});
 at+=7*3600000;
 const kept=await api.ensure({symbol:'AAPL',sourceRevision:'r1',tradingDay:day,sourceContentHash:hash,analysisVersion:method});
 assert.equal(kept.analysisContext.final,true);assert.equal(calls,1);
 await api.ensure({symbol:'AAPL',sourceRevision:'r2',tradingDay:day,sourceContentHash:hash,analysisVersion:method});assert.equal(calls,2);
 await assert.rejects(api.ensure({symbol:'AAPL',sourceRevision:'!unknown'}),/ANALYSIS_SOURCE_REVISION_INVALID/);
});

test('one cancelled analysis consumer leaves the other attached to the single physical job',async()=>{
 const {api}=setup(),a=new AbortController(),b=new AbortController();
 let finish,signal,calls=0;
 api.registerAnalyzer((symbol,opts)=>{calls++;signal=opts.signal;return new Promise(r=>finish=r)});
 const home=api.ensure({symbol:'AAPL',mode:'day'},false,{signal:a.signal});
 const strategy=api.ensure({symbol:'AAPL',mode:'swing'},false,{signal:b.signal});
 assert.equal(calls,1);
 a.abort();await assert.rejects(home,/READ_CANCELLED/);assert.equal(signal.aborted,false);
 finish(data());assert.equal((await strategy).symbol,'AAPL');
});
test('last cancelled consumer cancels the analyzer; a late result cannot replace an unrelated new job',async()=>{
 const {api}=setup(),a=new AbortController(),calls=[];
 api.registerAnalyzer((symbol,{signal})=>new Promise(finish=>calls.push({signal,finish})));
 const old=api.ensure({symbol:'AAPL'},false,{signal:a.signal});
 a.abort();await assert.rejects(old,/READ_CANCELLED/);assert.equal(calls[0].signal.aborted,true);
 const next=api.ensure({symbol:'AAPL'});
 calls[0].finish(data({metrics:{last:50}}));calls[1].finish(data());
 assert.equal((await next).metrics.last,100);assert.equal(api.retained({symbol:'AAPL'}).metrics.last,100);
});
test('a rejected exact-input update does not discard the same-symbol valid display',async()=>{
 const {api}=setup(),hash='a'.repeat(64);let forceCount=0;
 api.registerAnalyzer(async(symbol,{force})=>{
  if(force){forceCount++;throw Error('fixture failure');}
  return data({symbol,sourceRevision:'r1',sourceContentHash:hash,analysisVersion:'v1',
   sessionProof:{status:'ready',dates:['2026-12-04'],openDates:[]}});
 });
 const selection={symbol:'AAPL',tradingDay:'2026-12-04',sourceRevision:'r1',sourceContentHash:hash,analysisVersion:'v1'};
 const initial=await api.ensure(selection);
 assert.equal(api.identityOf(initial).sourceContentHash,hash);
 assert.equal(api.identityOf(initial).finalRevision,null);
 await assert.rejects(api.ensure(selection,true),/fixture failure/);
 assert.equal(forceCount,1);assert.equal(api.retained(selection),initial);
 assert.equal(api.retained({...selection,sourceContentHash:'b'.repeat(64)}),null);
 assert.equal(api.retained({symbol:'MSFT'}),null);
 api.clear();assert.equal(api.retained(selection),null);
});
test('expired analysis is not a strategy proposal even if the closing bars remain suitable for historic display',()=>{
 const {api}=setup(),selection={symbol:'AAPL',mode:'swing'};
 assert.equal(api.scenarios(data({receivedAt:Date.now()-300001}),selection).length,0);
 assert.equal(api.scenarios(data({receivedAt:Date.now()+300000}),selection).length,0);
 assert.equal(api.scenarios(data(),selection).length,2);
});

test('analysis credential rotation rejects a late result and drops public retained context',async()=>{
 let token='one',finish;
 const ctx=vm.createContext({Event,Date,AbortController,LS:()=>token,dispatchEvent(){}});ctx.window=ctx;
 vm.runInContext(fs.readFileSync('js/invest-workflow.js','utf8'),ctx);
 const api=ctx.InvestWorkflow;api.registerAnalyzer(()=>new Promise(r=>finish=r));
 const old=api.ensure({symbol:'AAPL'});token='two';finish(data());
 await assert.rejects(old,/SESSION_CHANGED/);
 assert.equal(api.retained({symbol:'AAPL'}),null);
});
test('market and sector origin carry only public evidence, never authorize stock cache use',()=>{
 const {api}=setup(),hash='a'.repeat(64);
 const origin={kind:'sector-analysis',tradingDay:'2026-12-04',sourceContentHash:hash,analysisVersion:'sector-v2',finalRevision:'r99',token:'secret'};
 api.select('AAPL',{contextOrigin:origin});
 const got=api.current();
 assert.equal(got.contextOrigin.sourceContentHash,hash);
 assert.equal(got.contextOrigin.finalRevision,null);
 assert.equal(got.contextOrigin.token,undefined);
 assert.equal(got.sourceContentHash,undefined);
 assert.equal(api.publicOrigin({...origin,tradingDay:'2026-02-30'}),null);
});

test('first authenticated selection establishes scope before starting the page consumer',async()=>{
 let token=null,calls=0,screen;
 const saved=new Map(),rootEvents=new EventTarget();
 const ctx=vm.createContext({Event,Date,AbortController,LS:()=>token,
  addEventListener:rootEvents.addEventListener.bind(rootEvents),dispatchEvent:rootEvents.dispatchEvent.bind(rootEvents),
  sessionStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)}});
 ctx.window=ctx;
 vm.runInContext(fs.readFileSync('js/invest-workflow.js','utf8'),ctx);
 const api=ctx.InvestWorkflow;
 rootEvents.addEventListener('myinvest:analysis-scope-cleared',()=>screen?.abort());
 api.select('MSFT');token='fixture-authenticated';
 api.registerAnalyzer(async(symbol,{signal})=>{calls++;assert.equal(signal.aborted,false);return data({symbol});});
 api.select('035720');screen=new AbortController();
 const result=await api.ensure(api.current(),false,{signal:screen.signal});
 assert.equal(result.symbol,'035720');assert.equal(api.current().symbol,'035720');assert.equal(calls,1);
});

test('a verified source identity conflict discards the previously retained analysis for that symbol',async()=>{
 const {api}=setup();
 api.registerAnalyzer(async(symbol,{force})=>{if(force)throw Error('INVALID_CHART_IDENTITY');return data({symbol});});
 await api.ensure({symbol:'AAPL'});assert.ok(api.retained({symbol:'AAPL'}));
 await assert.rejects(api.ensure({symbol:'AAPL'},true),/INVALID_CHART_IDENTITY/);
 assert.equal(api.retained({symbol:'AAPL'}),null);
});

test('strategy judges the existing benchmark against authenticated same-day KRX official revision without mixing deltas',()=>{
 const at=Date.parse('2026-12-07T23:15:00Z'),day='2026-12-07',closeAt=Date.parse('2026-12-07T06:30:00Z');
 const quote={observedAt:closeAt,p:105,prev:100};let proof,row,state='closed';
 const c=vm.createContext({window:null,Date:class extends Date{static now(){return at}},Event,dispatchEvent(){},
  Q:{'^KS11':quote},
  MYInvestDataFreshnessPolicyV1:require('../js/data-freshness-policy-v1.js'),
  MyInvestKrxSavedClosePanel:{sessionState:()=>state,finalReuseProof:()=>proof,latestCloseForDisplay:()=>row}});
 c.window=c;vm.runInContext(fs.readFileSync('js/invest-workflow.js','utf8'),c);
 const selection={symbol:'005930',market:'KR',mode:'swing',observedAt:at,themeReturn:1};
 const d=data({symbol:selection.symbol,observedAt:closeAt,receivedAt:at,currency:'KRW',exchange:'KRX'});
 function evaluate(){return c.InvestWorkflow.judge(d,selection,null)}
 function official(revision,p,hash){
  proof={integrity:true,scopeMatches:true,displayAuthorized:true,expectedTradingDay:day,tradingDay:day,
    revision,expectedRevision:revision,closeAt,verifiedAt:at-1000,until:at+1000,sourceContentHash:hash};
  row={price:p,tradingDay:day,revision,closeAt,provenance:{tradingDay:day,sourceContentHash:hash,finalRevision:String(revision),analysisVersion:'krx-close-reference-v1'}};
 }
 official(1,105,'a'.repeat(64));
 const initial=evaluate();assert.equal(initial.benchmarkInput.verification,'official-close-agrees');
 assert.ok(Math.abs(initial.marketRate-5)<1e-9);assert.equal(initial.benchmarkInput.origin.finalRevision,'1');
 official(2,98,'b'.repeat(64));
 const corrected=evaluate();assert.equal(corrected.benchmarkInput.verification,'official-close-differs');
 assert.equal(corrected.marketRate,null);assert.equal(corrected.benchmarkInput.origin.finalRevision,'2');
 assert.match(corrected.unfavorable.join(' '),/KRX 공식 마감값과 기존 관측값 불일치/);
 assert.notEqual(corrected.label,'스윙 기술적 관찰후보');
 quote.observedAt-=1;
 assert.equal(evaluate().benchmarkInput.verification,'official-close-only');
 assert.equal(evaluate().marketRate,null);
 state='regular';assert.equal(evaluate().benchmarkInput.verification,'ordinary-observation');
 state='closed';proof.until=at;assert.equal(evaluate().benchmarkInput.origin,null);
 proof.until=at+1000;proof.scopeMatches=false;assert.equal(evaluate().benchmarkInput.origin,null);
 proof.scopeMatches=true;row.provenance.sourceContentHash='c'.repeat(64);
 assert.equal(evaluate().benchmarkInput.origin,null);
 assert.equal(quote.p,105,'ordinary quote is never overwritten by saved correction');
});

test('shared decision context reads one account snapshot and keeps stock and path judgments aligned',()=>{
 const {api}=setup(),d=data(),s={symbol:'AAPL',market:'US',mode:'swing'};
 let reads=0,owned=true;
 const ctx={snapshot(){reads++;return {details:owned?[{code:'AAPL',market:'overseas',currency:'USD',instrumentId:'US:XNAS:AAPL',quantity:2,avgPrice:90}]:[],result:{rows:owned?[{identity:true}]:[]}}}};
 const first=api.decisionContext(d,s,ctx);
 assert.equal(reads,1);assert.equal(first.owned.length,1);assert.equal(first.judgment.holdingCount,1);assert.equal(first.path.track,'holding');
 owned=false;
 const second=api.decisionContext(d,s,ctx);
 assert.equal(reads,2);assert.equal(second.owned.length,0);assert.equal(second.judgment.holdingCount,0);assert.equal(second.path.track,'candidate_unconfirmed');
 const third=api.decisionContext(d,{...s,mode:'day'},ctx);
 assert.equal(reads,3);assert.equal(third.judgment.label,'판단 불가');
});
test('shared decision context never reuses another account session or a failed snapshot',()=>{
 const {api}=setup(),d=data(),s={symbol:'AAPL',market:'US',mode:'swing'};
 let calls=0;
 const ctx={snapshot(){calls++;throw Error('unavailable')}};
 const result=api.decisionContext(d,s,ctx);
 assert.equal(calls,1);assert.equal(result.owned.length,0);assert.equal(result.judgment.holdingCount,0);assert.equal(result.path.track,'candidate_unconfirmed');
 assert.equal(api.decisionContext(d,s,ctx).owned.length,0);assert.equal(calls,2);
});

test('prior closed reference shares one read but never publishes current analysis or leaks private fields',async()=>{
 const {api}=setup();let notify,finish,calls=0;
 api.registerAnalyzer((symbol,{onPrior})=>{calls++;notify=onPrior;return new Promise(r=>finish=r)});
 const a=[],b=[],controller=new AbortController(),s={symbol:'AAPL'};
 const first=api.ensure(s,false,{onPrior:v=>a.push(v)});
 const value={kind:'saved-closed-reference',symbol:'AAPL',day:'2026-12-04',currency:'USD',last:100,receivedAt:Date.now()-1000,account:'PRIVATE'};
 notify(value);assert.equal(a.length,1);assert.equal(a[0].account,undefined);
 assert.equal(api.retained(s),null);
 const second=api.ensure(s,false,{signal:controller.signal,onPrior:v=>b.push(v)});
 assert.equal(calls,1);assert.equal(b.length,1);
 controller.abort();await assert.rejects(second,/READ_CANCELLED/);
 notify({...value,last:101});assert.equal(a.length,2);assert.equal(b.length,1);
 finish(data());await first;assert.equal(api.retained(s).metrics.last,100);
 notify(value);assert.equal(a.length,2);
});
test('prior reference is withheld on exact revision requests, wrong identity and logout',async()=>{
 const {api}=setup();let notify,finish;
 api.registerAnalyzer((symbol,{onPrior})=>{notify=onPrior;return new Promise(r=>finish=r)});
 const shown=[],s={symbol:'AAPL'};
 const value={kind:'saved-closed-reference',symbol:'AAPL',day:'2026-12-04',currency:'USD',last:100,receivedAt:Date.now()-1000};
 const first=api.ensure({...s,sourceRevision:'r1'},false,{onPrior:v=>shown.push(v)});
 notify(value);assert.equal(shown.length,0);finish(data({sourceRevision:'r1'}));await first;
 api.clear();
 const next=api.ensure(s,false,{onPrior:v=>shown.push(v)});
 notify({...value,symbol:'MSFT'});notify({...value,currency:'KRW'});notify({...value,receivedAt:Date.now()-86400000});
 assert.equal(shown.length,0);api.clear();notify(value);assert.equal(shown.length,0);finish(data());await assert.rejects(next,/SESSION_CHANGED/);
});

test('common holding eligibility rejects wrong market and currency, draft, and unverified identity',()=>{
 const {api}=setup(),base={code:'AAPL',market:'overseas',currency:'USD',instrumentId:'US:XNAS:AAPL',quantity:2,avgPrice:90};
 const details=[base,{...base,market:'domestic'},{...base,currency:'KRW'},{...base,draft:true},{...base,quantity:0},{...base,avgPrice:0},{...base,currency:'EUR',instrumentId:'DE:XETR:AAPL'},base,{...base,code:'MSFT'}];
 const rows=details.map((h,i)=>({identity:true,issues:i===7?['IDENTITY_UNKNOWN']:[]}));
 let reads=0;const ctx={snapshot(){reads++;return {details,result:{rows}}}};
 const found=api.holdingRows(ctx,{symbol:'AAPL'});
 assert.equal(reads,1);assert.equal(found.ready,true);assert.equal(found.rows.length,2);assert.equal(found.excluded,6);
 assert.equal(api.holdings(ctx,{symbol:'AAPL'},data()).length,1);
 assert.equal(api.holdingRows({snapshot:()=>null},{symbol:'AAPL'}).ready,false);
});
