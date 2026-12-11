'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('js/page-strategy.js','utf8');
const tick=()=>new Promise(r=>setImmediate(r));
class Element {
 constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.listeners={};this.isConnected=true}
 append(...nodes){this.children.push(...nodes)}
 prepend(...nodes){this.children.unshift(...nodes)}
 replaceChildren(...nodes){this.children=nodes}
 setAttribute(){}
 addEventListener(e,fn){this.listeners[e]=fn}
 removeEventListener(e){delete this.listeners[e]}
 querySelectorAll(tag){return this.children.filter(c=>c.tag===tag)}
 remove(){this.isConnected=false}
}
function fixture(withScenarios=false,initial={}){
 let chosen={symbol:'AAPL',market:'US',mode:'swing',period:'5d',at:10,...initial},factory,pick;
 const runs=[],requests=[],pending=[],evaluated=[],end=[],timers=new Map(),events=new Map(),cached=new Map();
 let now=Date.parse('2026-11-28T02:00:00Z'),serial=0,sub, getEvidence;
 class Clock extends Date {static now(){return now}}
 const sample={name:'fixture',entry:100,stop:95,target1:110,target2:120};
 const workflow={
  current:()=>chosen?{...chosen}:null,
  retained:selection=>cached.get(selection.symbol)||null,
  selector:({onSelect})=>{pick=onSelect;return {element:new Element('section'),destroy(){}}},
  ensure(selection,force){requests.push([selection.symbol,Boolean(force)]);return new Promise(resolve=>pending.push(resolve))},
  judge(data,s){evaluated.push([data.symbol,s.mode,s.period]);return {label:'fixture',basis:'fixture',favorable:[],unfavorable:[],changes:[]}},
  holdings:()=>[],opportunity:()=>({label:'fixture',track:'watch',checks:[],warnings:[]}),scenarios:()=>withScenarios?[sample]:[],
  decisionContext(data,selection,ctx){return {judgment:this.judge(data,selection,ctx),owned:this.holdings(ctx,selection,data),path:this.opportunity(selection,data,ctx)}}
 };
 const root={
  location:{hash:'#/strategy'},
  InvestWorkflow:workflow,
  addEventListener:(type,fn)=>events.set(type,fn),removeEventListener:type=>events.delete(type),
  setTimeout:fn=>{timers.set(++serial,fn);return serial},clearTimeout:id=>timers.delete(id),
  MYInvestAnalysisIntegrationPanelV1:{mount:(_view,provider)=>{getEvidence=provider;return {update(){},destroy(){}}}},
  MYInvestWebPerformance:{dataStart:(page,market,mode,{period})=>{runs.push([page,market,mode,period]);return {analysisId:runs.length,complete(){},first(){},finalDom(){},end(status){end.push(status)}}}}
 };
 vm.runInNewContext(source,{window:root,Date:Clock,AbortController,document:{createElement:tag=>new Element(tag)},
  DashboardPages:{register:(_,create)=>{factory=create},legacy:()=>({mount(){},refresh:async()=>{},unmount(){}})}});
 const page=factory(),ctx={subscribe:cb=>{sub=cb;return ()=>sub=null},snapshot:()=>null},view=new Element('main');
 const finish=(symbol,receivedAt=now)=>{const data={symbol,observedAt:now-3600000,receivedAt,metrics:{last:1,change:1,rsi:55,ma20:0.9},currency:'USD',source:'fixture',...(initial.comparisonFixture?{analysisContext:{market:'US',tradingDay:'2026-11-27',method:'fixture-v1'}}:{})};cached.set(symbol,data);pending.shift()(data)};
 return {page,ctx,view,runs,requests,evaluated,end,finish,timers,now:()=>now,advance:ms=>now+=ms,emit:()=>sub?.(),event:type=>events.get(type)?.(),evidence:()=>getEvidence(),clearSelection:()=>chosen=null,pick:change=>{chosen={...chosen,...change};pick(chosen)}};
}
test('shell mount then refresh starts one analysis and waits for it',async()=>{
 const x=fixture();x.page.mount(x.view,x.ctx);
 const mountedStarts=x.runs.length;
 let complete=false;const initial=x.page.refresh(x.ctx).then(()=>complete=true);
 await tick();
 assert.equal(x.runs.length,1);assert.equal(mountedStarts,0);
 assert.equal(x.requests.length,1);assert.equal(complete,false);
 x.finish('AAPL');await initial;
 assert.equal(complete,true);assert.deepEqual(x.evaluated,[['AAPL','swing','5d']]);assert.deepEqual(x.end,['ready']);
});
test('identical pending selection joins; changed observation period or mode invalidates previous paint',async()=>{
 const x=fixture();x.page.mount(x.view,x.ctx);
 const running=x.page.refresh(x.ctx);await tick();
 x.pick({at:20});assert.equal(x.runs.length,1);
 x.pick({period:'20d'});x.pick({mode:'day',period:'1d'});
 assert.deepEqual(x.runs.map(r=>r.slice(2)),[['swing',5],['swing',20],['day',1]]);
 x.finish('AAPL');await running;x.finish('AAPL');x.finish('AAPL');await tick();
 assert.deepEqual(x.evaluated,[['AAPL','day','1d']]);
 assert.deepEqual(x.end,['cancelled','cancelled','ready']);
 const manual=x.page.refresh(x.ctx,true);await tick();
 assert.deepEqual(x.requests.at(-1),['AAPL',true]);
 x.page.unmount();x.finish('AAPL');await manual;
 assert.deepEqual(x.evaluated,[['AAPL','day','1d']]);
});

function walk(el){return [el,...el.children.flatMap(walk)]}
test('expired receipt is never evaluated and cannot seed strategy or preview',async()=>{
 const x=fixture(true);x.page.mount(x.view,x.ctx);
 const initial=x.page.refresh(x.ctx);await tick();
 x.finish('AAPL',x.now()-300000);assert.equal((await initial)?.dataState,'degraded');
 assert.equal(x.evaluated.length,0);
 assert.equal(x.evidence().analysis,null);
 assert.equal(x.timers.size,0);
});
test('expiry revokes old generated conditions and preserves manually edited fields',async()=>{
 const x=fixture(true);x.page.mount(x.view,x.ctx);
 const initial=x.page.refresh(x.ctx);await tick();x.finish('AAPL');await initial;
 const nodes=walk(x.view),input=nodes.filter(el=>el.tag==='input');
 const [entry,stop,target]=input.slice(-3);
 const use=nodes.find(el=>el.textContent==='이 조건값으로 위험한도 계산');
 assert.equal(entry.value,'100');assert.equal(stop.value,'95');assert.equal(target.value,'120');
 stop.value='94';stop.listeners.input();
 assert.ok(x.evidence().analysis);
 x.advance(300000);
 assert.equal(x.evidence().analysis,null,'evidence is stale even if hidden-tab timer has not fired');
 use.listeners.click();
 assert.deepEqual([entry.value,stop.value,target.value],['','94','']);
 assert.equal(x.timers.size,0);
 assert.ok(walk(x.view).some(el=>el.textContent?.startsWith('분석 자료 만료')));
 const resumed=x.page.resume();await tick();assert.equal(x.requests.length,2);
 x.finish('AAPL');await resumed;assert.equal(x.timers.size,1);
 const late=[...x.timers.values()][0];x.page.unmount();x.advance(300000);late();assert.equal(x.timers.size,0);
});

test('cleared selection cannot leave the old conditional strategy visible',async()=>{
 const x=fixture(true);x.page.mount(x.view,x.ctx);
 const initial=x.page.refresh(x.ctx);await tick();x.finish('AAPL');await initial;
 assert.ok(walk(x.view).some(el=>el.textContent==='이 조건값으로 위험한도 계산'));
 x.clearSelection();await x.page.refresh(x.ctx,true);
 assert.equal(x.evidence().analysis,null);
 assert.equal(x.timers.size,0);
 assert.ok(walk(x.view).some(el=>el.textContent?.startsWith('분석할 종목을 선택하세요')));
 assert.ok(!walk(x.view).some(el=>el.textContent==='이 조건값으로 위험한도 계산'));
});

test('KRX close event updates only the Korean strategy benchmark context without requesting stock analysis',async()=>{
 const x=fixture(false,{symbol:'005930',market:'KR'});x.page.mount(x.view,x.ctx);
 const initial=x.page.refresh(x.ctx);await tick();x.finish('005930');await initial;
 assert.equal(x.requests.length,1);assert.equal(x.evaluated.length,1);
 x.event('myinvest:krx-close-reference');
 assert.equal(x.requests.length,1);assert.equal(x.evaluated.length,2);
 x.page.unmount();x.event('myinvest:krx-close-reference');
 assert.equal(x.evaluated.length,2);
});

test('price band uses existing scenario only; price spans, returns and risk multiples agree',()=>{
 const window={};vm.runInNewContext(source,{window,DashboardPages:{register(){}}});
 const project=window.MYInvestStrategyMath.priceBand;
 const result=project({stop:45000,entry:50000,target1:55000,target2:60000},'KRW');
 assert.deepEqual(JSON.parse(JSON.stringify(result.rows.map(r=>[r.price,r.pct,r.r]))),[[45000,-10,-1],[50000,0,0],[55000,10,1],[60000,20,2]]);
 assert.ok(result.widths.every(n=>Math.abs(n-100/3)<1e-10));
 const asymmetric=project({stop:90,entry:100,target1:105,target2:130},'USD');
 assert.deepEqual(JSON.parse(JSON.stringify(asymmetric.widths)),[25,12.5,62.5]);
 for(const scenario of [{stop:100,entry:100,target1:110,target2:120},{stop:90,entry:100,target1:120,target2:110},{stop:90,entry:100,target1:NaN,target2:120},{stop:0,entry:100,target1:110,target2:120}])assert.equal(project(scenario,'KRW'),null);
 assert.equal(project({stop:90,entry:100,target1:110,target2:120},'UNKNOWN'),null);
});
test('price band follows existing scenario lifecycle without another analysis request',async()=>{
 const x=fixture(true);x.page.mount(x.view,x.ctx);
 const run=x.page.refresh(x.ctx);await tick();x.finish('AAPL');await run;
 const bands=()=>walk(x.view).filter(el=>el.dataset.module==='strategy-price-band-v1');
 assert.equal(bands().length,1);assert.equal(x.requests.length,1);assert.equal(x.evaluated.length,1);
 assert.ok(walk(bands()[0]).some(el=>el.textContent==='+4.00R'));
 x.emit();assert.equal(bands().length,1);assert.equal(x.requests.length,1);
 x.advance(300000);[...x.timers.values()][0]();assert.equal(bands().length,0);assert.equal(x.requests.length,1);
 x.page.unmount();
});

test('explicit candidate pins compare already analyzed observations only and clear on scope change',async()=>{
 const x=fixture(true,{comparisonFixture:true});x.page.mount(x.view,x.ctx);
 const initial=x.page.refresh(x.ctx);await tick();x.finish('AAPL');await initial;
 const panel=()=>walk(x.view).find(el=>el.dataset.module==='strategy-candidate-comparison-v1');
 const pin=()=>walk(x.view).find(el=>el.textContent==='비교에 담기 (최대 5개)').listeners.click();
 pin();assert.equal(x.requests.length,1);assert.equal(x.evaluated.length,1);
 assert.ok(walk(panel()).some(el=>el.textContent==='AAPL · 5d'));
 x.pick({symbol:'MSFT'});await tick();x.finish('MSFT');await tick();pin();
 assert.equal(x.requests.length,2);assert.equal(x.evaluated.length,2);
 assert.ok(walk(panel()).some(el=>el.textContent==='AAPL · 5d'));assert.ok(walk(panel()).some(el=>el.textContent==='MSFT · 5d'));
 x.advance(300000);for(const [id,fn] of [...x.timers]){if(x.timers.delete(id))fn()}assert.ok(walk(panel()).some(el=>el.textContent==='만료·변경된 자료'));
 assert.ok(!walk(panel()).some(el=>el.textContent?.startsWith('관측 종가 ')));
 x.event('myinvest:analysis-scope-cleared');assert.ok(!walk(panel()).some(el=>el.textContent==='AAPL · 5d'));
 x.page.unmount();assert.equal(x.timers.size,0);
});
