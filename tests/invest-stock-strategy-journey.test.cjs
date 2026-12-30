'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..','js',name),'utf8');
const indicators=require('../js/public-technical-indicators-v1.js');
const sources={workflow:read('invest-workflow.js'),stocks:read('page-stocks.js'),strategy:read('page-strategy.js'),sectors:read('page-sectors.js')};

class Node {
 constructor(tag='div'){this.tagName=tag.toUpperCase();this.children=[];this.parent=null;this.attrs={};this.dataset={};this.listeners={};this.style={};this.className='';this.classList={add(){} };this._value='';Object.defineProperty(this,'value',{get(){return this._value},set(v){this._value=String(v)}});this.textContent='';this.type='';this.hidden=false}
 append(...items){for(const c of items){if(c instanceof Node)c.parent=this;this.children.push(c)}}
 prepend(...items){for(const c of items){if(c instanceof Node)c.parent=this}this.children.unshift(...items)}
 replaceChildren(...items){this.children=[];this.append(...items)}
 setAttribute(k,v){this.attrs[k]=String(v)}
 addEventListener(k,fn){this.listeners[k]=fn}
 removeEventListener(k){delete this.listeners[k]}
 click(){this.listeners.click?.({preventDefault(){}});this.onclick?.({preventDefault(){}})}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this)}
 querySelectorAll(q){const all=desc(this);if(q==='button')return all.filter(n=>n.tagName==='BUTTON');if(q==='.sva-tabs button')return all.filter(n=>n.tagName==='BUTTON'&&n.parent?.className.includes('sva-tabs'));return []}
 querySelector(){return null}
}
function desc(n){return [n,...n.children.flatMap(c=>c instanceof Node?desc(c):[])]}
function texts(n){return desc(n).map(x=>x.textContent||'').join(' ')}
function byButton(n,value){return desc(n).find(x=>x.tagName==='BUTTON'&&x.textContent===value)}
async function flush(){for(let i=0;i<25;i++)await Promise.resolve()}
function environment({at=Date.now()}={}){
 const clock=class extends Date{static now(){return at}};
 const themeRequests=[],chartRequests=[],chartRefreshes=[],chartLeaves=[],scenarioRefreshes=[];
 const local=new Map(),session=new Map(),listeners=new Map(),pages={};
 const storage=m=>({getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)});
 const localStorage=storage(local),sessionStorage=storage(session);
 const chartNode=new Node('section');chartNode.dispatchEvent=e=>chartLeaves.push(e.type);
 const document={getElementById:id=>id==='chartsec'?chartNode:null,createElement:t=>new Node(t),createElementNS:(ns,t)=>{assert.equal(ns,'http://www.w3.org/2000/svg');return new Node(t)},createTextNode:t=>{const n=new Node('text');n.textContent=t;return n}};
 const searchTimers=new Map();let searchTimerId=0;
 const root={location:{hash:''},setTimeout:(fn,ms)=>{const id=++searchTimerId;if(ms===150)searchTimers.set(id,fn);return id},clearTimeout:id=>searchTimers.delete(id),MYInvestPublicTechnicalIndicatorsV1:indicators.create(),InstrumentNames:{
  lookup:s=>s==='SERV'?{symbol:s,nameEn:'Serve Robotics'}:s==='AAPL'?{symbol:s,nameEn:'Apple Inc.'}:null,
  node:(s,n)=>{const t=new Node('span');t.textContent=n+' ('+s+')';return t},
  label:(s,n)=>n+' ('+s+')',ingest:()=>true,load:async()=>{},
  search:q=>['SERV','Serve Robotics'].some(x=>x.toLowerCase().includes(q.toLowerCase()))?[{symbol:'SERV',nameEn:'Serve Robotics',market:'US',exchange:'NASDAQ',type:'EQUITY'}]:q.toLowerCase().includes('apple')?[{symbol:'AAPL',nameEn:'Apple Inc.',market:'US',exchange:'NASDAQ',type:'EQUITY'}]:[]
 }};
 root.addEventListener=(type,fn)=>{const arr=listeners.get(type)||[];arr.push(fn);listeners.set(type,arr)};
 root.removeEventListener=(type,fn)=>listeners.set(type,(listeners.get(type)||[]).filter(x=>x!==fn));
 root.dispatchEvent=event=>{for(const cb of listeners.get(event.type)||[])cb(event)};
 const Event=class{constructor(type){this.type=type}};
 const DashboardPages={register:(id,create)=>{pages[id]=create},legacy:options=>({mount(container){if(options.ids.includes('chartsec')){const legacy=new Node('div');legacy.append(chartNode);container.append(legacy);container.firstElementChild=legacy}},unmount(){},refresh:async(ctx,force)=>{if(options.ids.includes('chartsec'))chartRefreshes.push(force);if(options.ids.includes('strategySection'))scenarioRefreshes.push(force)}})};
 const getJSON=async url=>{
  const symbol=decodeURIComponent(url.split('/chart/')[1].split('?')[0]);
  const kr=/^000660\.(KS|KQ)$/.test(symbol),base=kr?200000:symbol==='AAPL'?200:10,now=Math.floor(clock.now()/1000),timestamp=[],open=[],high=[],low=[],close=[],volume=[];
  for(let i=0;i<85;i++){const c=base+i*.11,t=now-(86-i)*86400;timestamp.push(t);open.push(c-.05);high.push(c+.8);low.push(c-.8);close.push(c);volume.push(100000+i*400)}
  return{chart:{result:[{timestamp,meta:{symbol,currency:kr?'KRW':'USD',exchangeName:kr?'KSC':'NMS',instrumentType:'EQUITY',longName:kr?'SK hynix':symbol==='AAPL'?'Apple Inc.':'Serve Robotics'},indicators:{quote:[{open,high,low,close,volume}]}}]}};
 };
 const THM=[{name:'국내 테마',sc:85,rate:1.2,rows:[{code:'000660',name:'SK하이닉스',rate:2.3,val:1000000}]}];
 const EXT_MASTER={byCode:new Map([['000660',{code:'000660',market:'KOSPI',name:'SK하이닉스'}]])};
 const loadExternalMaster=async()=>{};
 for(const src of [sources.workflow,sources.stocks,sources.strategy,sources.sectors]){
  new Function('window','document','sessionStorage','localStorage','Event','DashboardPages','getJSON','showQ','THM','fetch','EXT_MASTER','loadExternalMaster','setTimeout','clearTimeout','Date',src)(
    root,document,sessionStorage,localStorage,Event,DashboardPages,getJSON,(symbol)=>chartRequests.push(symbol),THM,
    async url=>{themeRequests.push(url);return {ok:true,json:async()=>({schemaVersion:1,themes:[{name:'미국 로봇',instruments:[{symbol:'SERV',name:'Serve Robotics'}]}]})}},EXT_MASTER,loadExternalMaster,()=>1,()=>{},clock
  );
 }
 const subscribers=new Set();const ctx={
  snapshot:()=>({details:[{code:'SERV',name:'Serve Robotics',market:'overseas',currency:'USD',instrumentId:'NH:XNAS:SERV',draft:false,quantity:172,avgPrice:7.5,broker:'NH',accountLabel:'일반계좌'},{code:'000660',name:'SK하이닉스',market:'domestic',currency:'KRW',draft:false,quantity:12,avgPrice:180000,broker:'NH',accountLabel:'국내계좌'}],result:{rows:[{identity:true,issues:[],returnPct:12.4},{identity:true,issues:[],returnPct:4.2}]}}),
  subscribe:fn=>{subscribers.add(fn);return ()=>subscribers.delete(fn)},chart:async()=>{},sectors:async()=>{},publicConnected:()=>false,development:()=>true
 };
 function mount(page){const container=new Node('main'),instance=pages[page]();instance.mount(container,ctx);return{container,instance,entry:page==='strategy'?instance.refresh(ctx,false):Promise.resolve()}}
 return{root,ctx,mount,themeRequests,chartRequests,chartRefreshes,chartLeaves,scenarioRefreshes,notify(){for(const fn of [...subscribers])fn()},flushSearchTimers(){const work=[...searchTimers.values()];searchTimers.clear();work.forEach(fn=>fn())}};
}

test('sector stock selection carries the same US symbol through analysis and strategy',async()=>{
 const x=environment();
 assert.equal(x.root.MYInvestStockSelection.open('SERV',{name:'Serve Robotics',theme:'미국 로봇',mode:'swing',period:'20d',source:'theme',themeReturn:3}),true);
 assert.equal(x.root.location.hash,'#/stocks');
 const stock=x.mount('stocks');await flush();
 assert.equal(stock.instance.getStatus().symbol,'SERV');
 assert.match(texts(stock.container),/종합 판단/);
 assert.match(texts(stock.container),/테마 미국 로봇/);
 assert.match(texts(stock.container),/스윙 · 선택기간 20일/);
 assert.equal(x.root.MYInvestPublicTechnicalIndicatorsV1.stats().calls,9,'display must not rerun the analyzer');
 byButton(stock.container,'이 종목 투자전략').click();assert.equal(x.root.location.hash,'#/strategy');
 const selection=x.root.InvestWorkflow.current();
 assert.equal(selection.symbol,'SERV');assert.equal(selection.theme,'미국 로봇');assert.equal(selection.period,'20d');
 stock.instance.unmount();
 const strategy=x.mount('strategy');await strategy.entry;await flush();
 assert.match(texts(strategy.container),/선택 종목: Serve Robotics \(SERV\)/);
 assert.match(texts(strategy.container),/스윙 20일 관찰/);
 assert.match(texts(strategy.container),/기존 보유종목 관리/);
 assert.equal(x.root.MYInvestPublicTechnicalIndicatorsV1.stats().calls,9,'strategy consumes the same inputs without recalculation');
 assert.match(texts(strategy.container),/평균매입가 7.5 USD/);
 byButton(strategy.container,'종목분석 보기').click();assert.equal(x.root.location.hash,'#/stocks');
 strategy.instance.unmount();
});
test('strategy symbol switch removes old company and requests the new analysis',async()=>{
 const x=environment();x.root.InvestWorkflow.select('SERV',{name:'Serve Robotics',mode:'swing',source:'holding'});
 const strategy=x.mount('strategy');await strategy.entry;await flush();
 const search=desc(strategy.container).find(x=>x.tagName==='INPUT'&&x.attrs['aria-label']==='국내 6자리 코드 또는 미국 티커');
 assert.ok(search);search.value='Apple';
 search.listeners.input?.({});x.flushSearchTimers();await flush();
 const choice=desc(strategy.container).find(n=>n.tagName==='BUTTON'&&texts(n).includes('Apple Inc. (AAPL)'));
 assert.ok(choice,'verified company search result');
 choice.click();await flush();
 assert.equal(x.root.InvestWorkflow.current().symbol,'AAPL');
 assert.match(texts(strategy.container),/선택 종목: Apple Inc. \(AAPL\)/);
 assert.match(texts(strategy.container),/신규 투자 후보 관찰/);
 assert.ok(!texts(strategy.container).includes('선택 종목: Serve Robotics'));
 strategy.instance.unmount();
});
test('theme selector keeps both market journeys reachable, one selected market at a time',async()=>{
 const x=environment({at:Date.parse('2026-12-10T10:30:00+09:00')});
 x.root.InvestWorkflow.registerThemes([{name:'기존 한국 테마',market:'KR',stocks:[{symbol:'000660',name:'SK하이닉스'}]}]);
 assert.equal(x.root.MYInvestStockSelection.open('000660',{name:'SK하이닉스',mode:'swing',period:'20d'}),true);
 const stock=x.mount('stocks');await flush();
 async function openThemes(){byButton(stock.container,'테마 종목').click();await flush();}
 async function chooseMarket(market){const b=byButton(stock.container,market);assert.ok(b);b.click();await flush();
  assert.equal(byButton(stock.container,market).attrs['aria-pressed'],'true');}
 function only(visible,hidden){assert.match(texts(stock.container),visible);assert.doesNotMatch(texts(stock.container),hidden);}
 await openThemes();
 assert.equal(byButton(stock.container,'한국 테마').attrs['aria-pressed'],'true');
 only(/기존 한국 테마/,/미국 로봇/);
 assert.deepEqual(x.themeRequests,[],'Korean default does not fetch US groups');
 byButton(stock.container,'SK하이닉스 (000660)').click();await flush();
 assert.equal(x.root.InvestWorkflow.current().theme,'기존 한국 테마');
 assert.equal(stock.instance.getStatus().symbol,'000660');
 await chooseMarket('미국 테마');only(/미국 · 테마 · 미국 로봇/,/한국 · 테마 · 기존 한국 테마/);
 const button=byButton(stock.container,'Serve Robotics (SERV)');assert.ok(button);button.click();await flush();
 assert.equal(stock.instance.getStatus().symbol,'SERV');
 assert.equal(x.root.InvestWorkflow.current().theme,'미국 로봇');
 assert.equal(x.root.InvestWorkflow.current().market,'US');
 assert.equal(x.root.InvestWorkflow.current().source,'theme');
 await chooseMarket('한국 테마');only(/기존 한국 테마/,/미국 · 테마 · 미국 로봇/);
 await chooseMarket('미국 테마');
 assert.deepEqual(x.themeRequests,['data/us-theme-instruments.json'],'returning to US reuses loaded theme groups');
 const calls=x.root.MYInvestPublicTechnicalIndicatorsV1.stats().calls;
 byButton(stock.container,'이 종목 투자전략').click();assert.equal(x.root.location.hash,'#/strategy');
 stock.instance.unmount();
 const strategy=x.mount('strategy');await strategy.entry;await flush();
 assert.match(texts(strategy.container),/선택 종목: Serve Robotics \(SERV\)/);
 assert.equal(x.root.InvestWorkflow.current().theme,'미국 로봇');
 assert.equal(x.root.MYInvestPublicTechnicalIndicatorsV1.stats().calls,calls,'strategy reuses the selected stock analysis');
 strategy.instance.unmount();
});

test('domestic industry stock keeps its 5-day sector context and verified holdings through strategy',async()=>{
 const x=environment();
 assert.equal(x.root.MYInvestStockSelection.open('000660',{name:'SK하이닉스',industry:'반도체',mode:'swing',period:'5d',source:'industry'}),true);
 const stock=x.mount('stocks');await flush();
 assert.equal(stock.instance.getStatus().symbol,'000660');
 assert.match(texts(stock.container),/산업 반도체/);
 assert.match(texts(stock.container),/선택기간 5일/);
 assert.match(texts(stock.container),/종합 판단/);
 byButton(stock.container,'이 종목 투자전략').click();
 assert.equal(x.root.InvestWorkflow.current().symbol,'000660');
 assert.equal(x.root.InvestWorkflow.current().period,'5d');
 stock.instance.unmount();
 const strategy=x.mount('strategy');await strategy.entry;await flush();
 assert.match(texts(strategy.container),/스윙 5일 관찰/);
 assert.match(texts(strategy.container),/선택 종목: SK하이닉스 \(000660\)/);
 assert.match(texts(strategy.container),/기존 보유종목 관리/);
 assert.equal(x.root.MYInvestPublicTechnicalIndicatorsV1.stats().calls,9,'strategy consumes the same inputs without recalculation');
 assert.match(texts(strategy.container),/평균매입가 180,000 KRW/);
 strategy.instance.unmount();
});
test('verified holdings are selectable directly without an extra manual ticker entry',()=>{
 const x=environment(),picked=[];
 const selector=x.root.InvestWorkflow.selector({ctx:x.ctx,onSelect:s=>picked.push(s)});
 byButton(selector.element,'내 보유종목').click();
 assert.match(texts(selector.element),/Serve Robotics/);
 assert.match(texts(selector.element),/SK하이닉스/);
 const choice=desc(selector.element).find(n=>n.tagName==='BUTTON'&&n.textContent.includes('SK하이닉스 (000660)'));
 assert.ok(choice);
 choice.click();
 assert.equal(picked.at(-1).symbol,'000660');
 assert.equal(picked.at(-1).source,'holding');
 selector.destroy();
});

test('clicking a Korean theme constituent in the sectors page opens the selected stock',async()=>{
 const x=environment();
 const sectors=x.mount('sectors');
 // Do not depend on the runner's current Korean/US-market clock window.
 const korea=byButton(sectors.container,'한국');
 assert.ok(korea,'explicit Korean market control must exist');
 korea.click();
 // The theme map is the theme list (rank cards removed 12/12); a tile opens its members.
 const theme=desc(sectors.container).find(n=>n.tagName==='BUTTON'&&n.className==='stv2-map-tile'&&texts(n).includes('국내 테마'));
 assert.ok(theme,'the source sector theme tile must be actionable');
 theme.click();
 const open=desc(sectors.container).find(n=>n.tagName==='BUTTON'&&texts(n).startsWith('구성종목 전체 보기'));
 assert.ok(open,'the selected theme must offer its member table');
 open.click();
 const company=byButton(sectors.container,'SK하이닉스 (000660)');
 assert.ok(company,'constituent company name must be clickable');
 company.click();
 assert.equal(x.root.location.hash,'#/stocks');
 const selected=x.root.InvestWorkflow.current();
 assert.equal(selected.symbol,'000660');
 assert.equal(selected.theme,'국내 테마');
 assert.equal(selected.source,'theme');
 assert.equal(selected.rank,1);
 sectors.instance.unmount();
 const stocks=x.mount('stocks');await flush();
 assert.match(texts(stocks.container),/선택 경로: 테마 국내 테마/);
 assert.match(texts(stocks.container),/종합 판단/);
 stocks.instance.unmount();
});

test('technical position presents existing price references and does not run new indicator calculations',async()=>{
 const x=environment();
 const project=x.root.MYInvestStockTechnicalPositionV1.project;
 const metrics={last:120,ma5:100,ma20:120,ma60:null,high20:110,low20:80};
 const p=project(metrics,'USD');
 assert.ok(Math.abs(p.rows[0].distance-20)<1e-10);
 assert.equal(p.rows[1].distance,0);assert.equal(p.rows[2].distance,null);
 assert.equal(p.rangeStatus,'직전 범위 위');
 assert.equal(project({...metrics,last:70},'USD').rangeStatus,'직전 범위 아래');
 assert.equal(project({...metrics,last:90},'USD').rangeStatus,'직전 범위 안');
 assert.equal(project({...metrics,high20:80},'USD').rangePosition,null);
 assert.equal(project({...metrics,last:0},'KRW'),null);
 assert.equal(project(metrics,'UNKNOWN'),null);
 assert.equal(project({last:120},'USD'),null);
 x.root.MYInvestStockSelection.open('SERV',{name:'Serve Robotics',mode:'swing'});
 const stock=x.mount('stocks');await flush();
 const panel=desc(stock.container).find(n=>n.dataset.module==='stock-technical-position-v1');
 assert.ok(panel);assert.match(texts(panel),/종가의 기술적 위치/);
 assert.match(texts(panel),/직전 20봉 고점/);assert.match(texts(panel),/실시간 진입 신호가 아닙니다/);
 assert.equal(x.root.MYInvestPublicTechnicalIndicatorsV1.stats().calls,9);
 x.root.InvestWorkflow.clear();assert.ok(!desc(stock.container).some(n=>n.dataset.module==='stock-technical-position-v1'));
 stock.instance.unmount();
});


test('price trend uses the same validated daily bars and preserves stock-to-strategy journey',async()=>{
 const x=environment();x.root.MYInvestStockSelection.open('SERV',{name:'Serve Robotics',mode:'swing'});
 const stock=x.mount('stocks');await flush();
 const nodes=desc(stock.container),trace=nodes.find(n=>n.dataset.module==='stock-price-trace-v1'),position=nodes.find(n=>n.dataset.module==='stock-technical-position-v1');
 assert.ok(trace);assert.ok(position);assert.match(texts(trace),/최근 60봉/);assert.match(texts(trace),/실시간 가격 아님/);
 const points=desc(trace).find(n=>n.tagName==='POLYLINE').attrs.points.split(' ');
 assert.equal(points.length,60);assert.ok(points.every(p=>p.split(',').every(v=>Number.isFinite(Number(v)))));
 assert.ok(nodes.indexOf(trace)<nodes.indexOf(position));
 assert.equal(nodes.filter(n=>n.tagName==='BUTTON'&&n.textContent==='이 종목 투자전략').length,1);
 assert.equal(x.root.MYInvestPublicTechnicalIndicatorsV1.stats().calls,9);
 x.root.InvestWorkflow.clear();assert.ok(!desc(stock.container).some(n=>n.dataset.module==='stock-price-trace-v1'));
 stock.instance.unmount();
});


test('unchanged holdings notification preserves account DOM; changed holdings rebuild and scope clear removes it',async()=>{
 const x=environment();x.root.MYInvestStockSelection.open('SERV',{name:'Serve Robotics',mode:'swing'});
 const stock=x.mount('stocks');await flush();
 const find=()=>desc(stock.container).find(n=>n.tagName==='H4'&&n.textContent.includes('일반계좌'));
 const first=find();assert.ok(first);x.notify();assert.equal(find(),first);
 const before=x.ctx.snapshot();before.details[0].quantity=173;x.ctx.snapshot=()=>before;x.notify();
 assert.notEqual(find(),first);assert.match(texts(stock.container),/173주/);
 x.root.InvestWorkflow.clear();assert.equal(find(),undefined);stock.instance.unmount();
});
test('unchanged notifications preserve comparison DOM and strategy controls precede analysis',async()=>{
 const x=environment();x.root.InvestWorkflow.select('SERV',{name:'Serve Robotics',mode:'swing'});
 const strategy=x.mount('strategy');await strategy.entry;await flush();
 const nodes=desc(strategy.container),panel=nodes.find(n=>n.dataset.module==='strategy-candidate-comparison-v1');
 assert.ok(panel);const first=panel.children[0];x.notify();assert.equal(panel.children[0],first);
 const mode=nodes.find(n=>n.className==='str4-modes'),conditional=nodes.find(n=>n.className.includes('workflow-conditional'));
 assert.ok(mode&&conditional);assert.ok(nodes.indexOf(mode)<nodes.indexOf(conditional));
 strategy.instance.unmount();
});

test('detail chart is opt-in, follows selection only when open, cancels on close and skips closed refresh',async()=>{
 const x=environment();x.root.MYInvestStockSelection.open('SERV',{name:'Serve Robotics',mode:'swing'});
 const stock=x.mount('stocks');await flush();
 const detail=desc(stock.container).find(n=>n.dataset.module==='stock-detailed-chart');
 assert.ok(detail);assert.equal(x.chartRequests.length,0);
 await stock.instance.refresh(x.ctx,false);assert.equal(x.chartRefreshes.length,0);
 detail.open=true;detail.listeners.toggle();assert.deepEqual(x.chartRequests,['SERV']);
 await stock.instance.refresh(x.ctx,false);assert.deepEqual(x.chartRefreshes,[false]);
 stock.instance.selectStock('AAPL',{name:'Apple Inc.'});await flush();assert.deepEqual(x.chartRequests,['SERV','AAPL']);
 detail.open=false;detail.listeners.toggle();assert.deepEqual(x.chartLeaves,['dashboard:pageleave']);
 await stock.instance.refresh(x.ctx,false);assert.deepEqual(x.chartRefreshes,[false]);
 x.root.InvestWorkflow.clear();assert.equal(detail.open,false);
 stock.instance.unmount();
});

test('strategy scenario price table replaces duplicate summary prices while preserving calculation controls',async()=>{
 const x=environment();x.root.InvestWorkflow.select('SERV',{name:'Serve Robotics',mode:'swing'});
 const strategy=x.mount('strategy');await strategy.entry;await flush();
 const nodes=desc(strategy.container),bands=nodes.filter(n=>n.dataset.module==='strategy-price-band-v1');
 assert.ok(bands.length>0,'validated scenarios have price bands');
 for(const band of bands){assert.match(texts(band),/조건 진입/);assert.match(texts(band),/손절/);assert.match(texts(band),/2차 목표/);}
 assert.ok(!nodes.some(n=>n.tagName==='P'&&n.textContent.startsWith('조건 진입 ')&&n.textContent.includes('2차 목표')));
 assert.ok(byButton(strategy.container,'이 조건값으로 위험한도 계산'));
 strategy.instance.unmount();
});

test('basic risk plan reuses identical numeric inputs and recalculates only changed inputs',async()=>{
 const x=environment();x.root.InvestWorkflow.select('SERV',{name:'Serve Robotics',mode:'swing'});
 const strategy=x.mount('strategy');await strategy.entry;await flush();
 const nodes=desc(strategy.container),out=nodes.find(n=>n.dataset.module==='strategy-basic-risk-plan');
 assert.ok(out);assert.ok(out.children.length);
 const capital=nodes.find(n=>n.tagName==='LABEL'&&n.children[0]?.textContent==='계획 자본금').children[1];
 const prior=out.children[0];capital.value=String(Number(capital.value));capital.listeners.input();
 assert.equal(out.children[0],prior,'unchanged numeric inputs reuse output');
 capital.value=String(Number(capital.value)*2);capital.listeners.input();
 assert.notEqual(out.children[0],prior,'changed input recalculates');
 const changed=out.children[0];capital.listeners.input();assert.equal(out.children[0],changed);
 strategy.instance.unmount();
});

test('legacy market scenario remains optional and does not refresh with default strategy entry',async()=>{
 const x=environment();x.root.InvestWorkflow.select('SERV',{name:'Serve Robotics',mode:'swing'});
 const strategy=x.mount('strategy');await strategy.entry;await flush();
 const details=desc(strategy.container).find(n=>n.dataset.module==='strategy-legacy-market-reference');
 assert.ok(details);assert.equal(x.scenarioRefreshes.length,0);
 details.open=true;details.listeners.toggle();await flush();assert.deepEqual(x.scenarioRefreshes,[false]);
 details.open=false;details.listeners.toggle();await strategy.instance.refresh(x.ctx,false);
 assert.deepEqual(x.scenarioRefreshes,[false]);strategy.instance.unmount();
});

test('strategy conditional DOM reuses unchanged account notifications and updates on holding eligibility change',async()=>{
 const x=environment();x.root.InvestWorkflow.select('SERV',{name:'Serve Robotics',mode:'swing'});
 const strategy=x.mount('strategy');await strategy.entry;await flush();
 const panel=desc(strategy.container).find(n=>n.className.includes('workflow-conditional'));
 assert.ok(panel);assert.match(texts(panel),/현재 판단:/);assert.match(texts(panel),/기존 보유종목 관리/);
 const original=panel.children.slice(),before=texts(panel),calls=x.root.MYInvestPublicTechnicalIndicatorsV1.stats().calls;
 for(let i=0;i<8;i++)x.notify();
 assert.equal(panel.children.length,original.length);
 original.forEach((node,i)=>assert.equal(panel.children[i],node));
 assert.equal(texts(panel),before);
 assert.equal(x.root.MYInvestPublicTechnicalIndicatorsV1.stats().calls,calls);
 const snapshot=x.ctx.snapshot();snapshot.details=[];snapshot.result.rows=[];x.ctx.snapshot=()=>snapshot;
 x.notify();assert.notEqual(panel.children[0],original[0]);assert.match(texts(panel),/신규 투자 후보 관찰/);
 assert.equal(x.root.MYInvestPublicTechnicalIndicatorsV1.stats().calls,calls);
 const updated=panel.children.slice();x.notify();updated.forEach((node,i)=>assert.equal(panel.children[i],node));
 strategy.instance.unmount();
});

test('strategy cached refresh removes status notice and preserves existing controls',async()=>{
 const x=environment();x.root.InvestWorkflow.select('SERV',{name:'Serve Robotics',mode:'swing'});
 const strategy=x.mount('strategy');await strategy.entry;await flush();
 const panel=desc(strategy.container).find(n=>n.className.includes('workflow-conditional')),original=panel.children.slice();
 assert.match(texts(panel),/현재 판단:/);
 for(let i=0;i<3;i++){await strategy.instance.refresh(x.ctx,false);assert.equal(panel.children.length,original.length);original.forEach((node,i)=>assert.equal(panel.children[i],node));}
 assert.doesNotMatch(texts(panel),/최신 자료 확인 중/);
 strategy.instance.unmount();
});
test('strategy refresh failure notice is bounded; successful cached recovery clears it',async()=>{
 const x=environment();x.root.InvestWorkflow.select('SERV',{name:'Serve Robotics',mode:'swing'});
 const strategy=x.mount('strategy');await strategy.entry;await flush();
 const panel=desc(strategy.container).find(n=>n.className.includes('workflow-conditional')),original=panel.children.slice();
 const workflow=x.root.InvestWorkflow;
 x.root.InvestWorkflow={...workflow,ensure:async()=>{throw Error('synthetic unavailable')}};
 for(let i=0;i<3;i++){await strategy.instance.refresh(x.ctx,true);assert.equal(panel.children.length,original.length+1);assert.match(texts(panel),/갱신 실패 · 이전 유효 분석 유지/);}
 x.root.InvestWorkflow=workflow;await strategy.instance.refresh(x.ctx,false);
 assert.equal(panel.children.length,original.length);original.forEach((node,i)=>assert.equal(panel.children[i],node));
 assert.doesNotMatch(texts(panel),/갱신 실패|최신 자료 확인 중/);
 strategy.instance.unmount();
});
test('equivalent new analysis object renews action bindings, old controls cannot apply prices',async()=>{
 const x=environment();x.root.InvestWorkflow.select('SERV',{name:'Serve Robotics',mode:'swing'});
 const strategy=x.mount('strategy');await strategy.entry;await flush();
 const old=byButton(strategy.container,'이 조건값으로 위험한도 계산');assert.ok(old);
 const workflow=x.root.InvestWorkflow,selection=workflow.current(),data=await workflow.ensure(selection,false);
 x.root.InvestWorkflow={...workflow,ensure:async()=>({...data})};
 await strategy.instance.refresh(x.ctx,true);
 const current=byButton(strategy.container,'이 조건값으로 위험한도 계산');assert.ok(current);assert.notEqual(old,current);
 const field=desc(strategy.container).find(n=>n.tagName==='LABEL'&&n.children[0]?.textContent==='가정 진입가').children[1];
 field.value='999999';old.click();assert.equal(field.value,'999999');
 current.click();assert.notEqual(field.value,'999999');
 strategy.instance.unmount();
});

test('position calculator has no risk default, offers 1%/2% picks and checks leader rules',async()=>{
 const x=environment();x.root.InvestWorkflow.select('SERV',{name:'Serve Robotics',mode:'swing'});
 const strategy=x.mount('strategy');await strategy.entry;await flush();
 const nodes=desc(strategy.container),out=nodes.find(n=>n.dataset.module==='strategy-basic-risk-plan');
 const input=label=>nodes.find(n=>n.tagName==='LABEL'&&n.children[0]?.textContent===label).children[1];
 assert.equal(input('1회 허용 손실 (%)').value,'');
 input('계획 자본금').value='10000000';input('가정 진입가').value='10000';input('가정 손절가').value='9500';input('가정 목표가').value='11500';
 input('가정 진입가').listeners.input();
 assert.match(texts(out),/1회 허용 손실을 고르세요/);
 const two=byButton(strategy.container,'계좌 2%');two.click();
 assert.equal(input('1회 허용 손실 (%)').value,'2');assert.equal(two.attrs['aria-pressed'],'true');
 const t=texts(out);
 // risk 200,000 / 500 per share = 400 shares, allocation 30% = 300 shares -> 300 shares, 3,000,000 = 30%
 assert.match(t,/계획 수량 300주/);assert.match(t,/계좌 대비 비중 30\.0%/);assert.match(t,/손절폭 5\.0%/);
 assert.match(t,/주도주 원칙 점검/);assert.match(t,/✓ 손익비 3\.00:1 · 3:1 이상/);assert.match(t,/✓ 종목당 비중/);
 input('가정 손절가').value='8500';input('가정 손절가').listeners.input();
 assert.match(texts(out),/! 손절폭 15\.0% · 10% 초과/);assert.match(texts(out),/! 손익비 1\.00:1/);
 strategy.instance.unmount();
});
test('홈에서 고른 까닭이 종목 분석을 거쳐 투자 전략까지 남고, 두 화면의 매매 제안이 같다',async()=>{
 const idea=require('../js/trade-idea-v1.js'),x=environment();
 const pick={rank:2,leader:true,top:'국내 테마',conds:'yyyy',day:'2026-12-10',t:'1530'};let shown=pick;
 x.root.MYInvestTradeIdeaV1={...idea,pickOf:()=>shown};
 x.root.MYInvestStockSelection.open('000660',{name:'SK하이닉스',theme:'국내 테마',source:'home',mode:'swing',period:'20d'});
 const stock=x.mount('stocks');await flush();
 const card=n=>desc(n).filter(e=>e.dataset?.module==='trade-idea-v1');
 assert.equal(card(stock.container).length,1);const first=texts(card(stock.container)[0]);assert.match(first,/손절/);assert.match(first,/규칙으로 계산한 제안이며 수익이 검증된 것은 아니에요/);
 assert.doesNotMatch(first,/지금 값/);
 shown=null;byButton(stock.container,'이 종목 투자전략').click();
 const s=x.root.InvestWorkflow.current();assert.equal(s.from,'home');assert.deepEqual(s.pick,pick);
 stock.instance.unmount();
 const strategy=x.mount('strategy');await strategy.entry;await flush();
 assert.match(texts(strategy.container),/홈에서 고름 · 주도주 2번째 · 국내 테마 대장주 · 조건 4개 중 4개 충족/);
 assert.equal(card(strategy.container).length,1);
 const price=t=>[...t.matchAll(/(?:1차|손절) ([\d,]+)원/g)].map(m=>m[1]);assert.ok(price(first).length);
 assert.deepEqual(price(texts(card(strategy.container)[0])),price(first));
 // 제안이 오늘의 후보·종목 선택보다 먼저 나오고, 예전 관찰 조건은 접혀 있다.
 const all=desc(strategy.container),at=f=>all.findIndex(f);
 assert.ok(at(e=>e.dataset?.module==='trade-idea-v1')<at(e=>e.className==='wf-cands'));assert.ok(at(e=>e.className==='wf-cands')<at(e=>String(e.className).includes('workflow-conditional')));
 const older=all.find(e=>e.className==='str4-older');assert.equal(older.tagName,'DETAILS');assert.notEqual(older.open,true);assert.match(texts(older),/돌파 관찰/);
 byButton(strategy.container,'단타').click();await flush();
 assert.equal(card(strategy.container).length,1);assert.match(texts(strategy.container),/홈에서 고름/);
 strategy.instance.unmount();
});
test('선택 정보에는 정해 둔 화면 이름과 판정 칸만 남긴다',()=>{
 const x=environment(),S=x.root.InvestWorkflow;
 S.select('SERV',{source:'<b>',from:'evil',pick:{conds:'yyyy<',rank:1}});let s=S.current();assert.equal(s.from,'search');assert.equal(s.pick,null);
 S.select('SERV',{source:'top20',pick:{conds:'yyn?',rank:-3,leader:'yes',top:'',day:'x',t:'99',extra:1}});s=S.current();
 assert.equal(s.from,'top20');assert.deepEqual(s.pick,{rank:null,leader:false,top:'',conds:'yyn?',day:null,t:null});
 S.select('SERV',{...s,source:'analysis'});assert.equal(S.current().from,'top20');
});
test("투자 전략의 '오늘의 후보'는 홈·TOP20과 같은 결과를 보여 주고, 단추를 누를 때만 한 번 확인한다",async()=>{
 const P=require('../js/leader-pick-v1.js');let asked=0;
 const shared=P.create({post:async()=>{asked++;return {day:'2026-12-30',fields:['code','name','price','rate','value','v20','h19','hi','t'],rows:[['000660','SK하이닉스',11150,3.5,3e11,1e11,10800,11200,'1000'],['000030','다라화학',9500,2.5,2e11,1e11,10800,10500,'1000']]}}});
 const x=environment();x.root.MYInvestLeaderPickV1={...P,shared};
 const picked=[],c=x.root.InvestWorkflow.candidates({ctx:x.ctx,onSelect:s=>picked.push(s)});
 assert.equal(asked,0);assert.match(texts(c.element),/받은 주도주가 아직 없어요/);
 const ask=byButton(c.element,'한국 확인');ask.click();ask.click();await flush();assert.equal(asked,1);
 const rows=desc(c.element).filter(n=>n.className==='wf-cand');assert.equal(rows.length,1);assert.match(texts(rows[0]),/1\. SK하이닉스/);
 rows[0].click();assert.deepEqual([picked[0].symbol,picked[0].source,picked[0].from],['000660','candidate','candidate']);
 desc(c.element).find(n=>n.dataset?.sort==='rate').click();assert.match(texts(c.element),/주도주 · 국내 테마/);assert.equal(asked,1);
 c.destroy();
});
