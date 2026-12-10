const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const asset=file=>fs.readFileSync(path.join(root,file),'utf8');
const at='2026-11-27T17:00:00Z';
const rec=(id,overrides={})=>({id,strategy:'정상 모의',tradeDate:'2026-11-27',
 symbol:id,industry:'반도체',market:'KR',scope:'new',style:'day',status:'closed',signalAt:'2026-11-27T01:00:00Z',
 entryAt:'2026-11-27T01:01:00Z',exitAt:'2026-11-27T01:10:00Z',
 netReturn:.01,capitalReturn:.002,capitalBasisId:'fixture-capital',capitalBasisVerified:true,...overrides});
const envelope=(records,overrides={})=>({schemaVersion:1,status:'ready',source:'backtest',
 asOf:'2026-11-27T16:00:00Z',expiresAt:'2026-11-27T18:00:00Z',records,...overrides});
class Node{
 constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.dataset={};this.handlers={};this.value='';this.disabled=false;this._text='';}
 get lastElementChild(){return this.children.at(-1)}
 get textContent(){return this._text+this.children.map(ch=>ch.textContent).join(' ')}
 set textContent(t){this._text=String(t);this.replaceChildren()}
 setAttribute(k,v){this.attrs[k]=String(v)}
 append(...items){for(const item of items){item.parent=this;this.children.push(item)}}
 replaceChildren(...items){for(const item of this.children)item.parent=null;this.children=[];this.append(...items)}
 remove(){if(!this.parent)return;const p=this.parent;this.parent=null;p.children=p.children.filter(c=>c!==this)}
 contains(c){return c===this||this.children.some(ch=>ch.contains(c))}
 querySelector(tag){return this.all(n=>n.tag===tag)[0]??null}
 all(test){return this.children.flatMap(c=>[...(test(c)?[c]:[]),...c.all(test)])}
 addEventListener(n,fn){(this.handlers[n]??=[]).push(fn)}
 fire(n){for(const f of this.handlers[n]??[])f()}
 focus(){this.focused=true}
 set innerHTML(_){throw Error('untrusted HTML not allowed in report')}
}
function harness(initial){
 let value=initial,auth=true,now=Date.parse(at),seq=0,sourceReads=0;
 const rootEvents=new Map(),docEvents=new Map(),updates=new Set();
 const target=events=>({addEventListener(k,f){if(!events.has(k))events.set(k,new Set());events.get(k).add(f)},removeEventListener(k,f){events.get(k)?.delete(f)}});
 const dispatch=(events,k,e={})=>{for(const f of [...events.get(k)??[]])f(e)};
 const timers=new Map();const host=new Node('div');
 class Fixed extends Date{static now(){return now}}
 const window=vm.createContext({
  structuredClone,...target(rootEvents),
  document:{...target(docEvents),hidden:false,createElement:t=>new Node(t)},Date:Fixed,
  fetch(){throw Error('no network')},
  get sessionStorage(){throw Error('no session storage')},
  get localStorage(){throw Error('no local storage')},
  setTimeout(fn,ms){timers.set(++seq,{fn,at:now+ms});return seq},
  clearTimeout:id=>timers.delete(id)
 });
 for(const file of ['app-router.js','page-adapter.js','strategy-performance-v1.js','page-strategy-performance-v1.js'])
  vm.runInContext(asset('js/'+file),window,{filename:file});
 const route=window.AppRouter.parse('#/performance');
 assert.equal(route.page,'performance');
 const view=window.DashboardPages.create(route.page);
 view.mount(host,{authenticated:()=>auth});
 function provider(){window.MYInvestStrategyPerformanceSourceV1={getSnapshot(){sourceReads++;if(value instanceof Error)throw value;return value},subscribe(f){updates.add(f);return ()=>updates.delete(f)}}}
 return {view,host,window,provider,timers,updates,rootEvents,docEvents,
  dispatch:(k,e)=>dispatch(rootEvents,k,e),hidden(on){window.document.hidden=on;dispatch(docEvents,'visibilitychange')},
  sourceReads:()=>sourceReads,set(next){value=next},logout(){auth=false;view.unmount()},
  advance(ms){now+=ms;for(const [id,t] of timers){if(t.at<=now){timers.delete(id);t.fn()}}},
  control(name){return host.all(n=>n.name===name)[0]},
  get output(){return host.textContent},
  setControl(k,v){const n=this.control(k);n.value=v;n.fire('change')},
  inspect(){return host.all(n=>n.className==='spv1-row').map(n=>n.textContent)}};
}
test('route and deployment include pinned assets without adding a root navigation item',()=>{
 const html=asset('index.html');
 assert.match(html,/css\/strategy-performance-v1\.css\?v=1/);
 assert.match(html,/js\/strategy-performance-v1\.js\?v=3-review-revision"><\/script>\s*<script defer src="js\/page-strategy-performance-v1\.js\?v=6-report-timing"/);
 assert.match(asset('js/page-strategy.js'),/performanceLink\.href='#\/performance'/);
 assert.match(asset('js/app-shell.js'),/if\(privateReport\(key\)\)continue/);
 assert.match(asset('js/app-shell.js'),/if\(!privateReport\(route\.page\)\)idlePrefetch\?\.armAccount/);
});
test('missing source shows honest no-data status, never starts a timer or shows a number',()=>{
 const h=harness(null);h.view.refresh();
 assert.match(h.output,/아직 연결되지 않았습니다/);
 assert.equal(h.sourceReads(),0);assert.equal(h.timers.size,0);
 assert.doesNotMatch(h.output,/평균 순수익률|최대낙폭/);
 assert.equal(h.view.getStatus().status,'unavailable');
});
test('groups and date filters keep new and holding separate; invalid ranges suppress prior metrics',()=>{
 const h=harness(envelope([
  rec('MOCK01'),
  rec('MOCK02',{tradeDate:'2026-11-26',style:'swing',market:'US',industry:'소프트웨어',netReturn:-.02,failureReason:'조건 무효'}),
  rec('OTHER_SCOPE',{scope:'holding',netReturn:.03}),
  rec('LATEST',{signalAt:'2026-11-27T18:00:00Z',entryAt:'2026-11-27T18:01:00Z',exitAt:'2026-11-27T18:10:00Z'})
 ]));h.provider();h.view.refresh();
 assert.match(h.output,/백테스트.*1건 제외/);
 assert.match(h.output,/단타·스윙 비교.*시장별 성과.*산업별 성과/);
 assert.match(h.output,/조건 무효/);
 assert.doesNotMatch(h.output,/OTHER_SCOPE|LATEST/);
 assert.equal(h.sourceReads(),1);
 h.setControl('from','2026-11-27');assert.doesNotMatch(h.output,/MOCK02/);
 h.setControl('scope','holding');assert.match(h.output,/OTHER_SCOPE/);assert.doesNotMatch(h.output,/MOCK01/);
 h.setControl('to','2026-11-26');assert.match(h.output,/시작일이 종료일보다 늦지 않도록/);assert.doesNotMatch(h.output,/평균 순수익률|OTHER_SCOPE/);
 assert.equal(h.sourceReads(),4);
});
test('refresh clears expired, malformed, loading and throwing feed without stale metrics',()=>{
 const h=harness(envelope([rec('FRESH')]));h.provider();h.view.refresh();
 assert.match(h.output,/FRESH/);
 h.advance(60*60*1000);assert.match(h.output,/유효기간이 지났습니다/);assert.doesNotMatch(h.output,/FRESH/);
 for(const [data,phase] of [[envelope([],{asOf:'2026-11-27T19:01:00Z',expiresAt:'2026-11-27T20:00:00Z'}),'error'],
  [envelope([],{source:'__proto__',expiresAt:'2026-11-27T20:00:00Z'}),'error'],
  [new Error('private URL'), 'error'],[{schemaVersion:1,status:'loading'},'loading'],[null,'unavailable']]){
  h.set(data);h.view.refresh();assert.equal(h.view.getStatus().status,phase);
  assert.doesNotMatch(h.output,/private URL|FRESH/);assert.equal(h.timers.size,0);
 }
});
test('record snapshot is copied, untrusted labels are plain text, and logout releases timeout and DOM',()=>{
 const row=rec('UNCHANGED',{strategy:'<svg>literal</svg>',netReturn:.02});
 const h=harness(envelope([row]));h.provider();h.view.refresh();
 assert.match(h.output,/<svg>literal<\/svg>/);assert.equal(h.host.all(n=>n.tag==='svg').length,0);
 row.symbol='MUTATED';
 h.setControl('style','day');assert.match(h.output,/UNCHANGED/);assert.doesNotMatch(h.output,/MUTATED/);
 assert.equal(h.timers.size,1);
 h.logout();assert.equal(h.timers.size,0);assert.equal(h.host.children.length,0);
 h.view.refresh();assert.equal(h.sourceReads(),2);
});
test('large history limits rendered rows and supports keyboard-focus-preserving pagination',()=>{
 const h=harness(envelope(Array.from({length:55},(_,i)=>rec('T'+String(i).padStart(2,'0')))));h.provider();h.view.refresh();
 const history=h.host.all(n=>n.tag==='details'&&n.children[0].textContent==='날짜별 전략 기록')[0];
 assert.equal(history.all(n=>n.tag==='li').length,24);
 history.all(n=>n.tag==='button'&&n.textContent==='다음')[0].fire('click');
 assert.equal(history.all(n=>n.tag==='li').length,24);assert.match(history.textContent,/T24/);
 history.all(n=>n.tag==='button'&&n.textContent==='다음')[0].fire('click');
 assert.equal(history.all(n=>n.tag==='li').length,7);assert.equal(history.children[0].focused,true);
});
test('a future local trading date cannot enter historical statistics even with old timestamps',()=>{
 const h=harness(envelope([rec('GOOD'),rec('FUTURE_DATE',{tradeDate:'2026-11-28',market:'US'})]));
 h.provider();h.view.refresh();assert.match(h.output,/GOOD/);
 assert.match(h.output,/1건 제외/);assert.doesNotMatch(h.output,/FUTURE_DATE/);
});
test('integrated modeled results label assumptions and suppress small groups or filtered samples',()=>{
 const policy={schemaVersion:1,model:'simulated-ohlcv',manifestDigest:'a'.repeat(64),minClosed:2,minDays:2,minSymbols:2};
 const fields={comparisonKey:'b'.repeat(64),regime:'risk-on',theme:'chips',role:'leader',capitalBasisVerified:false,capitalBasisId:null,capitalReturn:null};
 const h=harness(envelope([rec('SYNTH01',fields),rec('SYNTH02',{...fields,tradeDate:'2026-11-26',signalAt:'2026-11-26T01:00:00Z',entryAt:'2026-11-26T01:01:00Z',exitAt:'2026-11-26T01:10:00Z'})],{reviewPolicy:policy,resultRevision:'d'.repeat(64)}));
 h.provider();h.view.refresh();assert.match(h.output,/OHLCV 모의체결/);assert.match(h.output,/시장 국면별 성과.*테마별 성과.*대장주·후발주 성과/);assert.doesNotMatch(h.output,/표본 부족 또는 비교 조건 불일치/);
 h.setControl('from','2026-11-27');assert.match(h.output,/표본 부족 또는 비교 조건 불일치/);
 h.set(null);h.setControl('from','');assert.doesNotMatch(h.output,/SYNTH01|평균 순수익률/);assert.equal(h.view.getStatus().status,'unavailable');
});
test('integrated envelope rejects entire snapshot rather than drop future/malformed result',()=>{
 const policy={schemaVersion:1,model:'simulated-ohlcv',manifestDigest:'a'.repeat(64),minClosed:1,minDays:1,minSymbols:1};
 const fields={comparisonKey:'b'.repeat(64),regime:'risk-on',theme:'chips',role:'leader'};
 const h=harness(envelope([rec('VALID',fields),rec('FUTURE',{...fields,signalAt:'2026-11-28T01:00:00Z',entryAt:'2026-11-28T02:00:00Z',exitAt:'2026-11-28T03:00:00Z'})],{reviewPolicy:policy,resultRevision:'d'.repeat(64)}));
 h.provider();h.view.refresh();assert.equal(h.view.getStatus().status,'error');assert.doesNotMatch(h.output,/VALID|평균 순수익률/);
});

test('published tags without policy or an exact result revision are not displayed',()=>{
 const fields={comparisonKey:'b'.repeat(64),regime:'risk-on',theme:'chips',role:'leader'};
 const policy={schemaVersion:1,model:'simulated-ohlcv',manifestDigest:'a'.repeat(64),minClosed:1,minDays:1,minSymbols:1};
 const h=harness(envelope([rec('UNTAGGED')]));
 h.provider();h.view.refresh();assert.match(h.output,/UNTAGGED/);
 for(const override of [{},{reviewPolicy:policy},{reviewPolicy:policy,resultRevision:'not-a-revision'}]){
  h.set(envelope([rec('TAGGED',fields)],override));h.view.refresh();
  assert.equal(h.view.getStatus().status,'error');assert.doesNotMatch(h.output,/TAGGED|평균 순수익률/);
 }
});
test('same-cutoff published replacement, adapter withdrawal, and unsubscription are immediate',()=>{
 const fields={comparisonKey:'b'.repeat(64),regime:'risk-on',theme:'chips',role:'leader'};
 const policy={schemaVersion:1,model:'simulated-ohlcv',manifestDigest:'a'.repeat(64),minClosed:1,minDays:1,minSymbols:1};
 const h=harness(null),source=h.window.StrategyPerformanceV1.createSessionSource({currentSession:()=> 'fixture',now:()=>Date.parse(at)});
 let subscriptions=0;
 h.window.MYInvestStrategyPerformanceSourceV1={
  getSnapshot:source.getSnapshot,
  subscribe(fn){subscriptions++;const remove=source.subscribe(fn);return ()=>{subscriptions--;remove()}}
 };
 h.view.refresh();assert.equal(subscriptions,1);
 const publish=(id,digest)=>source.accept(source.begin(),envelope([rec(id,fields)],{reviewPolicy:policy,resultRevision:digest.repeat(64)}));
 assert.equal(publish('FIRST','c'),true);assert.match(h.output,/FIRST/);
 assert.equal(publish('SECOND','d'),true);assert.match(h.output,/SECOND/);assert.doesNotMatch(h.output,/FIRST/);
 source.clear();assert.doesNotMatch(h.output,/SECOND/);assert.equal(h.view.getStatus().status,'unavailable');
 h.logout();assert.equal(subscriptions,0);
});
test('generic replacement or withdrawal is respected on filter without form reset',()=>{
 const h=harness(envelope([rec('FIRST')]));
 h.provider();h.view.refresh();
 h.set(envelope([rec('SECOND')]));
 h.setControl('style','day');assert.match(h.output,/SECOND/);assert.doesNotMatch(h.output,/FIRST/);assert.equal(h.control('style').value,'day');
 h.set(null);h.setControl('style','');
 assert.equal(h.view.getStatus().status,'unavailable');assert.doesNotMatch(h.output,/SECOND/);
});
test('replacement without an event still compares exact revision rather than timestamp metadata',()=>{
 const fields={comparisonKey:'b'.repeat(64),regime:'risk-on',theme:'chips',role:'leader'};
 const policy={schemaVersion:1,model:'simulated-ohlcv',manifestDigest:'a'.repeat(64),minClosed:1,minDays:1,minSymbols:1};
 const h=harness(envelope([rec('FIRST',fields)],{reviewPolicy:policy,resultRevision:'c'.repeat(64)}));
 h.provider();h.view.refresh();
 h.set(envelope([rec('SECOND',fields)],{reviewPolicy:policy,resultRevision:'d'.repeat(64)}));
 h.setControl('style','day');assert.match(h.output,/SECOND/);assert.doesNotMatch(h.output,/FIRST/);
});

test('hidden tabs and BFCache remove report data without querying the source; return requires a fresh authorized read',()=>{
 const h=harness(envelope([rec('REPORT_BEFORE_HIDE')]));h.provider();h.view.refresh();
 assert.match(h.output,/REPORT_BEFORE_HIDE/);assert.equal(h.updates.size,1);
 h.hidden(true);assert.doesNotMatch(h.output,/REPORT_BEFORE_HIDE/);assert.equal(h.timers.size,0);assert.equal(h.updates.size,0);
 h.set(envelope([rec('REPORT_AFTER_HIDE')]));h.view.refresh();assert.equal(h.sourceReads(),1);
 h.hidden(false);assert.match(h.output,/REPORT_AFTER_HIDE/);assert.equal(h.sourceReads(),2);
 h.dispatch('pagehide');assert.doesNotMatch(h.output,/REPORT_AFTER_HIDE/);assert.equal(h.updates.size,0);
 h.set(null);h.dispatch('pageshow',{persisted:true});assert.match(h.output,/아직 연결되지 않았습니다/);
 h.logout();assert.equal(h.timers.size,0);assert.equal(h.updates.size,0);
 assert.equal([...h.rootEvents.values(),...h.docEvents.values()].reduce((n,s)=>n+s.size,0),0);
});

test('outcome distribution uses selected normalized records, keeps unfilled separate and hides expired figures',()=>{
 const h=harness(envelope([rec('GAIN'),rec('LOSS',{netReturn:-.02}),rec('FLAT',{netReturn:0}),
  rec('UNFILLED',{status:'unfilled',entryAt:null,exitAt:null,netReturn:null,capitalReturn:null}),rec('HOLD',{scope:'holding'})]));
 h.provider();h.view.refresh();
 const panel=()=>h.host.all(n=>n.dataset.module==='strategy-outcomes-v1')[0];
 assert.ok(panel());assert.match(panel().textContent,/종료 3건 · 75\.00%/);assert.match(panel().textContent,/미체결 1건 · 25\.00%/);
 assert.match(panel().textContent,/이익 1건 · 33\.33%/);assert.match(panel().textContent,/손실 1건 · 33\.33%/);assert.match(panel().textContent,/보합 1건 · 33\.33%/);
 h.setControl('scope','holding');assert.match(panel().textContent,/이익 1건 · 100\.00%/);
 h.advance(3600000);assert.equal(panel(),undefined);
});
test('incomparable modeled samples show status counts without profit distribution',()=>{
 const policy={schemaVersion:1,model:'simulated-ohlcv',manifestDigest:'a'.repeat(64),minClosed:2,minDays:2,minSymbols:2};
 const h=harness(envelope([rec('SMALL',{comparisonKey:'b'.repeat(64),regime:'risk-on',theme:'chips',role:'leader'})],{reviewPolicy:policy,resultRevision:'d'.repeat(64)}));
 h.provider();h.view.refresh();
 const panel=h.host.all(n=>n.dataset.module==='strategy-outcomes-v1')[0];
 assert.ok(panel);assert.match(panel.textContent,/전체 검증 기록의 상태/);assert.match(panel.textContent,/성과 분포는 표시하지 않습니다/);assert.doesNotMatch(panel.textContent,/이익 1건/);
});
