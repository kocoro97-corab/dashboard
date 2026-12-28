const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../js/invest-workflow.js'),'utf8');
const tick=()=>new Promise(r=>setImmediate(r));
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}}
class Node{
 constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.style={};this.events={};this.value='';this.textContent=''}
 append(...v){this.children.push(...v)} prepend(...v){this.children.unshift(...v)}
 replaceChildren(...v){this.children=v} setAttribute(){} remove(){}
 addEventListener(name,fn){this.events[name]=fn}
}
function harness(){
 const kr=deferred(),us=deferred(),counts={kr:0,us:0,search:0};let token='first',krLoad=()=>kr.promise,usLoad=()=>us.promise,seq=0;
 const timers=new Map(),store=new Map(),listeners=new Map(),picked=[];
 const sandbox={document:{createElement:t=>new Node(t),createTextNode:t=>t},Event:class{constructor(type){this.type=type}},
 addEventListener(n,f){if(!listeners.has(n))listeners.set(n,new Set());listeners.get(n).add(f)},removeEventListener(n,f){listeners.get(n)?.delete(f)},dispatchEvent(e){for(const f of listeners.get(e.type)||[])f(e)},
 setTimeout(f,ms){assert.equal(ms,150);timers.set(++seq,f);return seq},clearTimeout(id){timers.delete(id)},
 sessionStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
 LS:()=>token,EXT_MASTER:{byCode:new Map([['0012A0',{code:'0012A0',name:'Korean ETF',market:'KOSPI',type:'ETF'}]])},
 loadExternalMaster(){counts.kr++;return krLoad()},
 InstrumentNames:{load(){counts.us++;return usLoad()},lookup(){return null},search(q){counts.search++;return ['AAPL','MSFT'].filter(x=>x.toLowerCase().includes(q.toLowerCase())).map(symbol=>({symbol,nameEn:symbol}))}}};
 sandbox.window=sandbox;vm.runInNewContext(source,sandbox);
 const api=sandbox.InvestWorkflow;
 const view=()=>api.selector({ctx:{},onSelect:x=>picked.push(x)});
 const runTimers=()=>{const work=[...timers.values()];timers.clear();work.forEach(f=>f())};
 const input=(v,s)=>{v.input.value=s;v.input.events.input()};
 const submit=v=>v.element.children[2].children[0].onsubmit({preventDefault(){}});
 return {sandbox,api,kr,us,counts,timers,picked,view,runTimers,input,submit,setToken:t=>{token=t},setUsLoad:f=>{usLoad=f}};
}
test('blank query starts no master load',async()=>{const h=harness();assert.equal((await h.api.search('  ')).length,0);assert.equal(h.counts.kr+h.counts.us,0)});
test('independent public catalogs start in parallel; concurrent queries share the in-flight load',async()=>{
 const h=harness(),a=h.api.search('0012A0'),b=h.api.search('AAPL');await tick();
 assert.equal(h.counts.kr,1);assert.equal(h.counts.us,1);h.kr.resolve();h.us.resolve();
 assert.equal((await a)[0].symbol,'0012A0');assert.equal((await b)[0].symbol,'AAPL');
 await h.api.search('MSFT');assert.equal(h.counts.kr,2);assert.equal(h.counts.us,2);
});
test('rapid typing performs only the last lookup, retaining exact mixed Korean code',async()=>{
 const h=harness(),v=h.view();h.input(v,'0');h.input(v,'0012');h.input(v,'0012A0');
 assert.equal(h.timers.size,1);assert.equal(h.counts.kr,0);h.runTimers();await tick();h.kr.resolve();h.us.resolve();await tick();
 assert.equal(h.counts.search,1);assert.equal(v.results.children.length,1);v.results.children[0].onclick();assert.equal(h.picked[0].symbol,'0012A0');
});
test('submit bypasses debounce and performs one lookup',async()=>{
 const h=harness(),v=h.view();h.input(v,'AAPL');const p=h.submit(v);assert.equal(h.timers.size,0);
 await tick();h.kr.resolve();h.us.resolve();await p;assert.equal(h.counts.search,1);assert.equal(h.picked[0].symbol,'AAPL');
});
test('superseded submit cannot select after input changes and returns to same value',async()=>{
 const h=harness(),v=h.view();h.input(v,'AAPL');const p=h.submit(v);await tick();h.input(v,'MSFT');h.input(v,'AAPL');
 h.kr.resolve();h.us.resolve();await p;assert.equal(h.picked.length,0);h.runTimers();await tick();assert.equal(v.results.children.length,1);assert.equal(h.picked.length,0);
});
test('switch tab, destroy, or auth change prevents late result selection',async()=>{
 for(const action of ['tab','destroy','auth']){
  const h=harness(),v=h.view();h.input(v,'AAPL');const p=h.submit(v);await tick();
  if(action==='tab')v.element.children[1].children[1].onclick();
  if(action==='destroy')v.destroy();
  if(action==='auth')h.setToken('second');
  h.kr.resolve();h.us.resolve();await p;assert.equal(h.picked.length,0,action);
  assert.equal(v.results.children.length,0,action);
 }
});
test('rejected master load is retryable and is not a valid search result',async()=>{
 const h=harness(),v=h.view();h.input(v,'AAPL');const p=h.submit(v);await tick();h.kr.resolve();h.us.reject(Error('unavailable'));await p;
 assert.equal(h.picked.length,0);assert.match(v.results.children[0].textContent,/다시 시도/);
 h.setUsLoad(()=>Promise.resolve());await h.submit(v);assert.equal(h.picked[0].symbol,'AAPL');
});
test('다른 곳을 누르면 검색 결과를 닫고 글자는 남기며, 입력칸을 다시 누르면 다시 찾는다',async()=>{
 const h=harness();let entry=null,off=0;h.sandbox.MYInvestOutsideCloseV1={watch:e=>{entry=e;return ()=>{off++}}};
 const v=h.view();assert.equal(entry.inline,true);assert.equal(entry.isOpen(),false);
 h.input(v,'AAPL');h.runTimers();await tick();h.kr.resolve();h.us.resolve();await tick();assert.equal(v.results.children.length,1);assert.equal(entry.isOpen(),true);
 entry.close();assert.equal(v.results.children.length,0);assert.equal(v.input.value,'AAPL');assert.equal(entry.isOpen(),false);
 v.input.events.click();assert.equal(h.timers.size,1);h.runTimers();await tick();await tick();assert.equal(v.results.children.length,1);
 v.results.children[0].onclick();assert.equal(h.picked[0].symbol,'AAPL');v.input.events.click();assert.equal(h.timers.size,0,'고른 뒤에는 다시 열지 않음');
 h.input(v,'MSFT');assert.equal(entry.isOpen(),true,'곧 열릴 목록도 취소');entry.close();assert.equal(h.timers.size,0);
 v.destroy();assert.equal(off,1);
});
test('테마 종목 목록은 테마마다 등록해 다른 곳을 누르면 접고, 다시 그리거나 없앨 때 등록을 푼다',async()=>{
 const h=harness(),live=new Set();h.sandbox.MYInvestOutsideCloseV1={watch:e=>{live.add(e);return ()=>live.delete(e)}};
 // 화면을 연 시각에 따라 한국·미국 중 하나가 먼저 보이므로 둘 다 넣는다.
 h.sandbox.InstrumentNames.label=(c,n)=>n+' ('+c+')';
 h.api.registerThemes(['KR','US'].flatMap(market=>['가상테마','지어낸테마'].map(name=>({name,market,stocks:[{symbol:'000010',name:'가상전자'},{symbol:'000020',name:'가상화학'}]}))));
 const v=h.view();v.element.children[1].children[0].onclick();{
  const body=v.element.children[2],boxes=()=>body.children.filter(n=>n.tag==='details'),themes=()=>[...live].filter(e=>!Array.isArray(e.inside));
  assert.equal(boxes().length,2);assert.deepEqual(themes().map(e=>e.inside),boxes());assert.ok(themes().every(e=>e.inline===true&&e.isOpen()===false));
  const [a,b]=boxes();a.open=true;b.open=true;let seen=0;b.children[0].scrollIntoView=o=>{assert.equal(o.block,'nearest');seen++};
  const ea=themes()[0];assert.equal(ea.isOpen(),true);ea.close();assert.equal(a.open,false);assert.equal(b.open,true,'방금 연 테마는 그대로');assert.equal(seen,1);
  v.refresh();assert.equal(live.size,3,'옛 등록은 남지 않음');assert.ok(themes().every(e=>boxes().includes(e.inside)));
  v.element.children[1].children[2].onclick();assert.equal(live.size,1,'직접 검색 탭에서는 검색 등록만');
  v.element.children[1].children[0].onclick();assert.equal(live.size,3);v.destroy();assert.equal(live.size,0);
 }
});
// 검색 칸에는 종목명이 보이고 조회는 기억한 종목코드로 한다. 종목과 이름은 지어낸 것이다.
function named(){
 const h=harness(),us={ZZA:'가상회사 A',ZZC:'가상회사'},names=h.sandbox.InstrumentNames;
 h.sandbox.EXT_MASTER.byCode=new Map([['000010','가상전자'],['000020','가상전자우'],['000030','같은이름'],['000040','같은이름']].map(([code,name])=>[code,{code,name,market:'KOSPI',type:'EQUITY'}]));
 names.node=s=>s;names.lookup=s=>us[s]?{symbol:s,nameKo:us[s],nameEn:s+' Inc.'}:null;
 names.search=q=>{h.counts.search++;return Object.keys(us).filter(s=>[s,us[s]].some(x=>x.toLowerCase().includes(q.trim().toLowerCase()))).map(s=>names.lookup(s))};
 h.us_=us;h.kr.resolve();h.us.resolve();return h;
}
test('코드로 찾아 고르면 칸에 이름이 보이고, 그대로 다시 분석하면 검색 없이 같은 종목이다',async()=>{
 for(const [code,name] of [['000010','가상전자'],['ZZC','가상회사']]){
  const h=named(),v=h.view();h.input(v,code.toLowerCase());await h.submit(v);
  assert.equal(h.picked[0].symbol,code);assert.equal(v.input.value,name);assert.equal(v.input.title,code);
  const before=h.counts.search;await h.submit(v);assert.equal(h.picked.length,2);assert.equal(h.picked[1].symbol,code);assert.equal(h.picked[1].name,name);assert.equal(h.counts.search,before);assert.equal(v.input.value,name);
 }
});
test('이름이 똑같은 종목도 고른 쪽을 그대로 쓰고, 이름을 새로 적으면 고르게 한다',async()=>{
 const h=named(),v=h.view();h.input(v,'같은이름');h.runTimers();await tick();assert.equal(v.results.children.length,2);
 v.results.children[1].onclick();assert.equal(h.picked[0].symbol,'000040');assert.equal(v.input.value,'같은이름');
 await h.submit(v);assert.equal(h.picked[1].symbol,'000040');
 h.input(v,'같은이름');assert.equal(v.input.title,'');await h.submit(v);assert.equal(h.picked.length,2,'사용자가 새로 적은 이름은 짐작하지 않음');assert.match(v.results.children[0].textContent,/겹칩니다/);
});
test('이름을 고치면 앞 종목을 잊고 새로 찾는다',async()=>{
 const h=named(),v=h.view();h.input(v,'000010');await h.submit(v);h.input(v,'가상전자우');await h.submit(v);
 assert.equal(h.picked.at(-1).symbol,'000020');assert.equal(v.input.value,'가상전자우');
 h.input(v,'');await h.submit(v);assert.equal(h.picked.length,2);
});
test('이름을 모르면 코드를 보이고, 이름 목록이 늦게 오면 이름으로 바꾸되 고친 글자나 쓰고 있는 칸은 두며, 로그아웃하면 지운다',async()=>{
 const h=named(),v=h.view(),news=()=>h.sandbox.dispatchEvent({type:'myinvest:instrument-names'});
 v.show('QQQZ','QQQZ');assert.equal(v.input.value,'QQQZ');await h.submit(v);assert.equal(h.picked[0].symbol,'QQQZ');
 h.us_.QQQZ='늦은이름';h.sandbox.document.activeElement=v.input;news();assert.equal(v.input.value,'QQQZ');
 h.sandbox.document.activeElement=null;news();assert.equal(v.input.value,'늦은이름');assert.equal(v.input.title,'QQQZ');await h.submit(v);assert.equal(h.picked[1].symbol,'QQQZ');
 let chosen=0;v.input.select=()=>{chosen++};v.input.events.focus();assert.equal(chosen,1);v.input.events.click();assert.equal(chosen,2);v.input.events.click();assert.equal(chosen,2,'두 번째 누름은 글자 사이를 고를 수 있게 둠');
 h.input(v,'늦은');news();assert.equal(v.input.value,'늦은');v.input.events.focus();assert.equal(chosen,2);
 v.show('000010','가상전자');h.setToken('second');h.api.current();assert.equal(v.input.value,'');assert.equal(v.input.title,'');
 v.show('000010','가상전자');v.destroy();h.api.clear();assert.equal(v.input.value,'가상전자','없앤 뒤에는 듣지 않음');
});
