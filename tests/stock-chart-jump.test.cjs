'use strict';
// 종목 분석: 사용자가 종목을 누르면 차트로 화면이 옮겨 간다. 자동 새로고침과 화면 진입에서는 움직이지 않는다. 종목·시세는 지어낸 값이다.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=n=>fs.readFileSync(path.join(__dirname,'../js',n),'utf8'),src=[read('invest-workflow.js'),read('page-stocks.js')];
const indicators=require('../js/public-technical-indicators-v1.js'),TABS=40;
class Node{
 constructor(t){this.tagName=t.toUpperCase();this.children=[];this.attrs={};this.dataset={};this.style={};this.listeners={};this.textContent='';this.className='';this.classList={add(){},remove(){},toggle(){}};this.value='';this.scrollTop=0}
 adopt(x){if(x instanceof Node)x.parent=this;return x}
 append(...c){for(const x of c)this.children.push(this.adopt(x))}prepend(...c){this.children.unshift(...c.map(x=>this.adopt(x)))}
 replaceChildren(...c){for(const x of this.children)if(x instanceof Node)x.parent=null;this.children=[];this.append(...c)}
 setAttribute(k,v){this.attrs[k]=String(v)}getAttribute(k){return this.attrs[k]??null}removeAttribute(k){delete this.attrs[k]}
 addEventListener(k,f){this.listeners[k]=f}removeEventListener(){}remove(){}querySelector(){return null}querySelectorAll(){return []}
 get firstElementChild(){return this.children[0]||null}get offsetHeight(){return this.className==='sva-tabs'?TABS:0}
 top(){let n=this;while(n.parent)n=n.parent;return n}get isConnected(){return this.top().id==='pageViewport'}
 closest(s){let n=this;while(n&&'#'+n.id!==s)n=n.parent;return n||null}
 // 지어낸 배치: 문서 순서대로 한 요소에 100px씩. 화면 영역은 창의 200px 아래에서 시작한다.
 getBoundingClientRect(){const p=this.top();return {top:this===p?200:200+walk(p).indexOf(this)*100-p.scrollTop}}
}
const walk=n=>[n,...n.children.flatMap(c=>c instanceof Node?walk(c):[])];
const NOW=Date.parse('2026-12-28T10:00:00+09:00'),flush=async()=>{for(let i=0;i<120;i++)await Promise.resolve()};
function yahoo(symbol){const n=90,t=[];for(let d=Date.parse('2026-12-24T00:00:00Z');t.length<n;d-=86400000){const w=new Date(d).getUTCDay();if(w&&w<6)t.unshift(d/1000)}
 const q={open:t.map((_,i)=>1000+i),high:t.map((_,i)=>1030+i),low:t.map((_,i)=>980+i),close:t.map((_,i)=>1010+i),volume:t.map(()=>1000)};
 return JSON.stringify({chart:{result:[{timestamp:t,meta:{symbol,currency:'KRW',exchangeName:'KSC'},indicators:{quote:[q]}}]}})}
function world(){
 const w={hold:null,on:new Map(),timers:[],select:{}},session=new Map(),pages={},clock=class extends Date{constructor(...a){super(...(a.length?a:[NOW]))}static now(){return NOW}};
 const storage={getItem:k=>session.get(k)||null,setItem:(k,v)=>session.set(k,String(v)),removeItem:k=>session.delete(k)};
 const document={getElementById:()=>null,createElement:t=>new Node(t),createElementNS:(n,t)=>new Node(t),createTextNode:t=>{const x=new Node('t');x.textContent=t;return x}};
 const root=w.root={location:{hash:'#/stocks'},addEventListener(k,f){if(!w.on.has(k))w.on.set(k,new Set());w.on.get(k).add(f)},removeEventListener(k,f){w.on.get(k)?.delete(f)},dispatchEvent(e){for(const f of [...(w.on.get(e.type)||[])])f(e)},
  MYInvestPublicTechnicalIndicatorsV1:indicators.create(),InstrumentNames:{lookup:()=>null,node:s=>{const x=new Node('span');x.textContent=s;return x},label:s=>s,ingest:()=>true,load:async()=>{},search:()=>[]},
  MYInvestLeaderRadarV1:{renderRadar:(el,o)=>{w.radar=o.onPick;w.shown=o;w.draws=(w.draws||0)+1},plan:()=>null,renderPlan:()=>null}};
 const master={byCode:new Map(['111110','111120','111130'].map(c=>[c,{code:c,market:'KOSPI',name:'가상'}]))};
 const set=(f,ms)=>{w.timers.push({f,ms});return w.timers.length},clear=i=>{if(w.timers[i-1])w.timers[i-1].f=null};
 const getTxt=async(u,o)=>{if(w.hold)await w.hold;if(w.fail){o.onReadError?.({code:'RELAY_UPSTREAM_NETWORK'});return null}return yahoo(/chart\/(\d{6})/.exec(u)?.[1]+'.KS')};
 const run=s=>new Function('window','document','sessionStorage','localStorage','Event','DashboardPages','getTxt','showQ','EXT_MASTER','EXT_MASTER_SOURCE_AT','EXT_MASTER_ERROR','loadExternalMaster','setTimeout','clearTimeout','Date',s)(root,document,storage,storage,class{constructor(t){this.type=t}},{register:(id,f)=>{pages[id]=f},legacy:()=>({mount(){},unmount(){},refresh(){}})},getTxt,()=>{},master,NOW,'',async()=>{},set,clear,clock);
 run(src[0]);
 const flow=root.InvestWorkflow,wrap=(k,name)=>{const f=flow[name];return {...flow,[name]:o=>{w.select[k]=o.onSelect;return f(o)}}};
 root.InvestWorkflow={...wrap('search','selector'),candidates:o=>{w.select.cands=o.onSelect;return {element:new Node('details'),destroy(){}}}};
 run(src[1]);
 const ctx={snapshot:()=>({details:[]}),subscribe:()=>()=>{},publicConnected:()=>false,development:()=>true,chart:async()=>{},sectors:async()=>{}};
 w.ctx=ctx;w.mount=()=>{w.port=new Node('div');w.port.id='pageViewport';const c=new Node('main');w.port.append(c);w.page=pages.stocks();w.page.mount(c,ctx)};
 w.mark=m=>walk(w.port).find(n=>n.dataset?.module===m);w.gap=n=>n.getBoundingClientRect().top-200;w.text=re=>walk(w.port).find(n=>re.test(n.textContent||''));
 w.tick=ms=>{for(const t of w.timers)if(t.f&&t.ms===ms){const f=t.f;t.f=null;f()}};
 return w;
}
const CHART='stock-price-trace-v1',pick=(w,c)=>w.radar({code:c,name:'가상'},'테마');
test('레이더에서 종목을 누르면 먼저 조회 안내 줄로, 차트가 늦게 그려지면 차트가 붙어 있는 단타·스윙 줄 바로 아래에 오게 옮긴다',async()=>{
 const w=world();w.mount();assert.equal(w.port.scrollTop,0);let go;w.hold=new Promise(r=>{go=r});pick(w,'111110');
 assert.equal(w.mark(CHART),undefined);assert.equal(w.gap(w.text(/데이터 조회 중/)),TABS+6);go();await flush();
 assert.equal(w.gap(w.mark(CHART)),TABS+6);
 // 위쪽 칸이 늦게 늘어나도 잠시 뒤 한 번 더 맞추고, 그 뒤로는 움직이지 않는다.
 w.port.children[0].prepend(new Node('p'),new Node('p'));w.tick(500);assert.equal(w.gap(w.mark(CHART)),TABS+6);
 for(const k of ['wheel','touchstart','pointerdown','keydown'])assert.equal(w.on.get(k).size,0,'듣고 있던 입력을 모두 풀어 줌');
 const at=w.port.scrollTop;w.port.children[0].prepend(new Node('p'));w.tick(500);assert.equal(w.port.scrollTop,at);
});
test('후보 목록·검색 결과·열려 있는 화면의 미리보기 창에서 골라도 같다',async()=>{
 for(const how of ['cands','search','event']){const w=world();w.mount();if(how==='event')w.root.MYInvestStockSelection.open('111120',{peek:false,name:'가상'});else w.select[how]({symbol:'111120',name:'가상',market:'KR'});await flush();assert.equal(w.gap(w.mark(CHART)),TABS+6,how)}
});
test('화면에 들어올 때, 자동 새로고침, 단타·스윙 전환에서는 화면을 옮기지 않는다',async()=>{
 const w=world();w.root.InvestWorkflow.select('111110',{name:'가상'});w.mount();await flush();assert.ok(w.mark(CHART));assert.equal(w.port.scrollTop,0);
 w.port.scrollTop=1234;await w.page.refresh(w.ctx,true);await flush();assert.equal(w.port.scrollTop,1234);
 walk(w.port).find(n=>n.textContent==='단타').onclick?.();walk(w.port).find(n=>n.textContent==='단타').listeners.click?.();await flush();assert.equal(w.port.scrollTop,1234);
 pick(w,'111120');await flush();w.tick(500);w.port.scrollTop=77;await w.page.refresh(w.ctx,true);await flush();w.tick(500);assert.equal(w.port.scrollTop,77,'한 번 옮긴 뒤의 새로고침');
});
test('차트를 기다리는 동안 사용자가 직접 밀거나, 다른 종목을 누르거나, 화면을 떠나면 앞의 이동은 그만둔다',async()=>{
 const w=world();w.mount();let go;w.hold=new Promise(r=>{go=r});pick(w,'111110');w.root.dispatchEvent({type:'touchstart'});w.port.scrollTop=5;go();await flush();w.tick(500);assert.equal(w.port.scrollTop,5);
 w.hold=new Promise(r=>{go=r});pick(w,'111110');pick(w,'111130');w.hold=null;go();await flush();assert.equal(w.gap(w.mark(CHART)),TABS+6);assert.ok(w.text(/111130/));
 const x=world();x.mount();x.hold=new Promise(r=>{go=r});pick(x,'111110');x.page.unmount();x.port.scrollTop=9;go();await flush();x.tick(500);assert.equal(x.port.scrollTop,9);for(const k of ['wheel','touchstart','pointerdown','keydown'])assert.equal(x.on.get(k).size,0,k);
});
test('차트를 못 받으면 안내 글이 보이는 곳으로 옮긴다',async()=>{
 const w=world();w.fail=true;w.mount();pick(w,'111110');await flush();assert.equal(w.mark(CHART),undefined);
 const note=walk(w.port).find(n=>n.className==='sva-alert'&&n.textContent&&w.gap(n)>0);assert.ok(note);assert.equal(w.gap(note.parent),TABS+6);
});
test('레이더·후보·다른 화면·다시 들어옴 어디서 와도 검색 칸에는 이름이 보이고 조회 종목은 코드 그대로다',async()=>{
 const box=w=>walk(w.port).find(n=>n.id==='stockSearch');
 for(const how of ['radar','cands','event','mount']){
  const w=world();if(how==='mount')w.root.InvestWorkflow.select('111120',{name:'가상'});w.mount();
  if(how==='radar')pick(w,'111120');if(how==='cands')w.select.cands({symbol:'111120',name:'가상',market:'KR'});if(how==='event')w.root.MYInvestStockSelection.open('111120',{peek:false});
  await flush();assert.equal(box(w).value,'가상',how);assert.equal(box(w).title,'111120',how);assert.equal(w.root.InvestWorkflow.current().symbol,'111120',how);
  await w.page.refresh(w.ctx,true);await flush();assert.equal(box(w).value,'가상');assert.ok(w.text(/111120/),how);
 }
});

// 주도주 레이더: 종목 분석 화면이 테마 수신 상태를 레이더에 넘기는 부분. 테마·종목은 지어낸 값이다.
async function radarLab(run){
 const names=['THM','THM_AT','THM_MSG','THM_STATUS','THM_PARTIAL'],set=o=>{for(const n of names)delete globalThis[n];Object.assign(globalThis,{THM:[],THM_AT:0,THM_MSG:'',THM_STATUS:null,THM_PARTIAL:null},o)};
 const w=world(),emit=[];w.on1=true;w.asks=[];w.ctx.publicConnected=()=>w.on1;w.ctx.subscribe=f=>{emit.push(f);return ()=>{}};w.emit=()=>emit.forEach(f=>f());w.root.MYInvestDataHub={need:id=>{w.asks.push(id);return w.answer()}};w.answer=async()=>true;w.set=set;set({});
 try{await run(w)}finally{for(const n of names)delete globalThis[n]}
}
const theme=n=>({no:String(n),name:'가상테마'+n,rate:5-n,rows:[{code:'11111'+n,name:'가상'+n,rate:3}]});
test('레이더: 일부 테마만 받아도 받은 만큼 보이고 몇 개만 받았는지 넘긴다',()=>radarLab(async w=>{
 w.answer=async()=>{w.set({THM_STATUS:{kind:'partial',rows:[]},THM_MSG:'테마 구성종목 일부 수신 실패 · 순위 미확정',THM_PARTIAL:{at:NOW,total:12,rows:[theme(1),theme(2)]}});return 'partial'};
 w.mount();await flush();assert.deepEqual(w.shown.themes.map(t=>t.name),['가상테마1','가상테마2']);assert.equal(w.shown.partial,'2/12');assert.equal(w.shown.at,NOW);assert.equal(typeof w.shown.onRetry,'function');
 // 온전한 목록이 들어오면 그것으로 바뀐다.
 w.set({THM:[theme(1),theme(2),theme(3)],THM_AT:NOW+1,THM_STATUS:{kind:'ready'}});w.emit();assert.equal(w.shown.themes.length,3);assert.equal(w.shown.partial,'');assert.equal(w.shown.reason,'');
}));
test('레이더: 받지 못하면 까닭과 다시 받기를 보이고, 다시 받는 동안에는 단추를 숨긴다',()=>radarLab(async w=>{
 w.answer=async()=>{w.set({THM_STATUS:{kind:'failed',rows:[]},THM_MSG:'테마 데이터 수신 실패'});return false};
 w.mount();await flush();assert.equal(w.shown.themes.length,0);assert.match(w.shown.reason,/테마 데이터 수신 실패/);
 let go;const forced=[];w.ctx.sectors=f=>{forced.push(f);return new Promise(r=>{go=r})};w.shown.onRetry();await flush();
 assert.deepEqual(forced,[true]);assert.match(w.shown.reason,/받는 중/);assert.equal(w.shown.onRetry,null);
 w.set({THM:[theme(1)],THM_AT:NOW,THM_STATUS:{kind:'ready'}});go();await flush();assert.equal(w.shown.themes.length,1);
 w.ctx.sectors=async()=>{throw Error('끊김')};w.shown.onRetry();await flush();assert.equal(typeof w.shown.onRetry,'function','실패해도 다시 누를 수 있음');
 for(const [o,re] of [[{THM_STATUS:{kind:'ready'},THM_MSG:'현재 상승 중인 테마가 없습니다.'},/상승 중인 테마가 없습니다\.$/],[{THM_STATUS:{kind:'partial'}},/구성종목을 받지 못했어요/],[{},/아직 받지 않았어요/]]){w.set(o);w.emit();assert.match(w.shown.reason,re)}
}));
test('레이더: 연결 전에 화면이 열리면 연결된 뒤 한 번만 묻고, 상태가 같으면 다시 그리지 않는다',()=>radarLab(async w=>{
 w.on1=false;w.mount();await flush();assert.equal(w.asks.length,0);assert.match(w.shown.reason,/로그인/);assert.equal(w.shown.onRetry,null);
 w.on1=true;w.answer=async()=>'skipped';w.emit();await flush();assert.equal(w.asks.length,1);
 w.answer=async()=>{w.set({THM:[theme(1)],THM_AT:NOW,THM_STATUS:{kind:'ready'}});return true};w.emit();await flush();assert.equal(w.asks.length,2,'건너뛴 것은 물은 것으로 치지 않음');assert.equal(w.shown.themes.length,1);
 const n=w.draws;w.emit();w.emit();await flush();assert.equal(w.asks.length,2);assert.equal(w.draws,n);
}));
// 미국 레이더: 시각에 따라 바뀌는 시장, 받기 횟수, 누르기.
const usLab=run=>radarLab(async w=>{
 const store=new Map();w.now='US';w.loads=0;w.usAnswer=async()=>({ok:true,at:1,rows:[{code:'AAA',name:'가상미국'}]});w.ticks=[];w.cleared=[];
 Object.assign(w.root,{localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},HomeMarketPolicy:{regionAt:()=>w.now},setInterval:(f,ms)=>{w.ticks.push({f,ms});return 77},clearInterval:i=>w.cleared.push(i),
  MYInvestUsTopV1:{shared:{peek:()=>null,load:async()=>{w.loads++;return w.usAnswer()}}}});
 Object.assign(w.root.MYInvestLeaderRadarV1,{renderUsRadar:(el,o)=>{w.us=o;w.shown=null;w.usDraws=(w.usDraws||0)+1},marketButtons:(el,o)=>{w.bar=o}});
 w.store=store;await run(w);
});
test('레이더: 자동이면 밤에는 미국 목록이 나오고 테마를 묻지 않으며, 누르면 미국 종목으로 연다',()=>usLab(async w=>{
 w.mount();await flush();assert.equal(w.bar.market,'US');assert.equal(w.bar.setting,'AUTO');assert.equal(w.us.value.rows[0].code,'AAA');assert.equal(w.us.loading,false);assert.equal(w.loads,1);assert.equal(w.asks.length,0,'미국일 때 한국 테마를 묻지 않음');
 const opened=[],real=w.root.InvestWorkflow.select;w.root.InvestWorkflow.select=(c,o)=>{opened.push([c,o?.market]);return real(c,o)};w.us.onPick({code:'AAA',name:'가상미국'});await flush();assert.deepEqual(opened[0],['AAA','US']);
 // 아침이 되면 1분 시계가 한국으로 바꾼다.
 w.now='KR';w.answer=async()=>{w.set({THM:[theme(1)],THM_AT:NOW,THM_STATUS:{kind:'ready'}});return true};w.ticks[0].f();await flush();assert.equal(w.ticks[0].ms,60000);assert.equal(w.bar.market,'KR');assert.equal(w.asks.length,1);assert.equal(w.shown.themes.length,1);
 w.page.unmount();assert.deepEqual(w.cleared,[77]);
}));
test('레이더: 단추로 고른 시장은 기억되고 자동으로 되돌릴 수 있다',()=>usLab(async w=>{
 w.now='KR';w.mount();await flush();assert.equal(w.bar.market,'KR');assert.equal(w.loads,0);
 w.bar.onChoose('US');await flush();assert.equal(w.bar.market,'US');assert.equal(w.store.get('myinvest_radar_market_v1'),'US');assert.equal(w.loads,1);
 w.bar.onChoose('KR');w.bar.onChoose('US');await flush();assert.equal(w.loads,1,'5분 안에는 다시 받지 않음');
 w.bar.onChoose('AUTO');await flush();assert.equal(w.bar.market,'KR');assert.equal(w.store.get('myinvest_radar_market_v1'),'AUTO');
 const x=world();Object.assign(x.root,{localStorage:w.root.localStorage});x.mount();assert.equal(typeof x.shown.onPick,'function','미국 모듈이 없으면 한국 레이더 그대로');
}));
test('레이더: 미국 목록을 못 받아도 되풀이해 묻지 않고, 다시 받기를 누를 때만 묻는다',()=>usLab(async w=>{
 w.usAnswer=async()=>({ok:false,message:'가상 실패',rows:[]});w.mount();await flush();assert.equal(w.loads,1);assert.equal(w.us.value.ok,false);assert.equal(typeof w.us.onRetry,'function');
 for(let i=0;i<5;i++)w.emit();w.ticks[0].f();await flush();assert.equal(w.loads,1);
 w.usAnswer=async()=>{throw Error('가상 끊김')};w.us.onRetry();await flush();assert.equal(w.loads,2);assert.equal(w.us.loading,false);
 w.usAnswer=async()=>({ok:true,at:2,rows:[{code:'BBB',name:'가상'}]});w.us.onRetry();await flush();assert.equal(w.us.value.ok,true);assert.equal(w.us.onRetry,null);
}));
test('레이더: 연결 전이면 미국 목록을 묻지 않고, 연결되면 한 번 묻는다',()=>usLab(async w=>{
 w.on1=false;w.mount();await flush();assert.equal(w.loads,0);assert.match(w.us.note,/로그인/);assert.equal(w.us.onRetry,null);w.on1=true;w.emit();await flush();assert.equal(w.loads,1);assert.equal(w.us.value.ok,true);w.emit();await flush();assert.equal(w.loads,1);
}));
