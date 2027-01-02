'use strict';
// 긴 연휴 끝 개장 전: 직전 거래일의 일봉이 4일을 넘겨도 그보다 새로운 일봉이 없으면 종목 판단에 쓴다.
// 장이 열린 뒤, 더 오래된 일봉, 장중에 받은 일봉은 예전처럼 막는다. 종목·시세·시각은 모두 지어낸 값이다.
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const DAY=86400000,kst=s=>Date.parse(s+(s.length===16?':00':'')+'+09:00'),KR={symbol:'111110',market:'KR',mode:'swing',name:'가상'},US={symbol:'ZZTOP',market:'US',mode:'swing',name:'가상'};
const SCRIPTS=['public-technical-indicators-v1','calendar-market-holidays','kr-completed-session-calendar-v1','krx-saved-close-panel','data-freshness-policy-v1','us-top-v1','exchange-session-proof','invest-workflow','stock-setup-engine','stock-setup-adapter','market-regime-engine','analysis-integration-panel-v1','strategy-market-link-v1','page-stocks','market-rest-v1'];
class Node{
 constructor(t){this.tagName=t.toUpperCase();this.children=[];this.attrs={};this.dataset={};this.style={};this.listeners={};this.textContent='';this.className='';this.classList={add(){},remove(){},toggle(){}};this.value=''}
 append(...c){for(const x of c)if(x instanceof Node){x.parent=this;this.children.push(x)}else if(x!=null){const t=new Node('t');t.textContent=String(x);this.append(t)}}
 prepend(...c){const old=this.children;this.children=[];this.append(...c);this.children.push(...old)}replaceChildren(...c){this.children=[];this.append(...c)}
 setAttribute(k,v){this.attrs[k]=String(v)}getAttribute(k){return this.attrs[k]??null}removeAttribute(k){delete this.attrs[k]}
 addEventListener(k,f){this.listeners[k]=f}removeEventListener(){}remove(){}querySelector(){return null}querySelectorAll(){return []}closest(){return null}getBoundingClientRect(){return {top:0}}
 get firstElementChild(){return this.children[0]||null}get isConnected(){return true}
 get words(){return this.textContent+' '+this.children.map(c=>c.words).join(' ')}
}
// 한 번 연 화면. 일봉은 last까지의 거래일 90개이고, 봉의 시각은 그날 개장 시각이다(Yahoo 일봉과 같은 모양).
function screen(at,{last='2026-12-30',rest=true}={}){
 const c={t:kst(at)},saved=new Map(),pages={},storage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,String(v)),removeItem:k=>saved.delete(k)};
 class Clock extends Date{constructor(...a){super(...(a.length?a:[c.t]))}static now(){return c.t}}
 const calls=[],ctx=vm.createContext({console,Intl,URL,Date:Clock,AbortController,Event:class{constructor(t){this.type=t}},CustomEvent:class{constructor(t){this.type=t}},sessionStorage:storage,localStorage:storage,location:{hash:'#/stocks'},
  setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,clearInterval(){},addEventListener(){},removeEventListener(){},dispatchEvent(){},Q:{},SRC:{},QT:{},showQ(){},
  document:{getElementById:()=>null,querySelector:()=>null,addEventListener(){},createElement:t=>new Node(t),createElementNS:(n,t)=>new Node(t),createTextNode:t=>{const x=new Node('t');x.textContent=t;return x}},
  EXT_MASTER:{byCode:new Map([['111110',{code:'111110',market:'KOSPI',name:'가상'}]])},EXT_MASTER_SOURCE_AT:c.t,EXT_MASTER_ERROR:'',loadExternalMaster:async()=>{},
  DashboardPages:{register:(id,f)=>{pages[id]=f},legacy:()=>({mount(){},unmount(){},refresh(){}})},
  InstrumentNames:{lookup:()=>null,node:s=>{const x=new Node('span');x.textContent=s;return x},label:s=>s,ingest:()=>true,load:async()=>{},search:()=>[]},
  getTxt:async u=>{calls.push(u);return yahoo(decodeURIComponent(/chart\/([^?]+)/.exec(u)[1]))}});
 ctx.window=ctx;for(const f of SCRIPTS)if(rest||f!=='market-rest-v1')vm.runInContext(fs.readFileSync('js/'+f+'.js','utf8'),ctx,{filename:f+'.js'});
 const closed=(m,d)=>new Date(d+'T00:00:00Z').getUTCDay()%6===0||(m==='KR'?ctx.MyInvestKrxSavedClosePanel.dayStatus(d)==='closed':ctx.MYInvestUsTopV1.closing(d)?.close===0);
 const opens=(m,d)=>{if(m==='KR')return kst(d+'T09:00');const t=Date.parse(d+'T14:30:00Z');return new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',hourCycle:'h23'}).format(t)==='09'?t:t-3600000};
 function yahoo(provider){const m=/\.K[SQ]$/.test(provider)?'KR':'US',t=[];for(let d=Date.parse(last+'T00:00:00Z');t.length<90;d-=DAY){const day=new Date(d).toISOString().slice(0,10);if(!closed(m,day))t.unshift(opens(m,day)/1000)}
  const W=i=>1000+i+(i%2?9:0),q={open:t.map((_,i)=>W(i)),high:t.map((_,i)=>W(i)+30),low:t.map((_,i)=>W(i)-20),close:t.map((_,i)=>W(i)+10),volume:t.map(()=>1000)};
  return JSON.stringify({chart:{result:[{timestamp:t,meta:{symbol:provider,currency:m==='KR'?'KRW':'USD',exchangeName:m==='KR'?'KSC':'NMS',exchangeTimezoneName:m==='KR'?'Asia/Seoul':'America/New_York'},indicators:{quote:[q]}}]}})}
 const flow=ctx.InvestWorkflow,s={c,ctx,flow,calls,api:ctx.MYInvestMarketRestV1,
  read:(sel=KR)=>flow.ensure({symbol:sel.symbol,mode:sel.mode}),
  // 네 곳이 같은 일봉으로 내는 답
  all(analysis,sel=KR){const now=c.t,cases=flow.scenarios(analysis,sel),info=ctx.MYInvestAnalysisIntegrationPanelV1.evaluate({selection:sel,analysis,now});
   return {judge:flow.judge(analysis,sel).label,cases:cases.length,link:(r=>r.status==='ready'?'ready':r.code)(ctx.MYInvestStrategyMarketLinkV1.project(analysis,sel,{now,scenarios:cases})),
    ohlcv:info.checks.find(x=>x.key==='ohlcv').state,session:info.checks.find(x=>x.key==='session').state}},
  async page(sel=KR){flow.select(sel.symbol,{name:sel.name});const p=pages.stocks(),box=new Node('main');p.mount(box,{snapshot:()=>({details:[]}),subscribe:()=>()=>{},publicConnected:()=>false,development:()=>true,chart:async()=>{},sectors:async()=>{}});
   for(let i=0;i<400;i++)await Promise.resolve();return box.words},
  index(seen,got=at,region='KR'){const quotes={},sources={},received={};for(const id of region==='KR'?['^KS11','^KQ11']:['^GSPC','^IXIC']){quotes[id]={p:101,prev:100,observedAt:kst(seen)};sources[id]='Y';received[id]=kst(got)}
   const E=ctx.MYInvestMarketRegime,r=E.assess({region,observations:E.adaptQuotes(quotes,sources,received,c.t),now:c.t});
   const panel=ctx.MYInvestAnalysisIntegrationPanelV1.evaluate({selection:region==='KR'?KR:US,quotes,quoteSources:sources,received,now:c.t});
   assert.equal(panel.checks.find(x=>x.key==='market').state==='usable',r.status==='descriptive','투자전략의 근거 표도 같은 답');return r.status}};
 return s;
}
const GOOD={judge:'관찰',cases:2,link:'ready',ohlcv:'received',session:'usable'},STOP={judge:'판단 불가',cases:0,link:'STALE_OR_MISSING_TIME',ohlcv:'missing',session:'missing'};
const OLD=/오래된 데이터 가능|오래된 자료|오래된 관측/;

test('1월 4일 개장 전까지는 12-30 일봉으로 종목 판단·조건·비교·근거 표가 모두 이어지고, 10시에 열리면 모두 멈춘다',async()=>{
 for(const [at,ok] of [['2027-01-03T08:59',true],['2027-01-03T09:01',true],['2027-01-03T23:00',true],['2027-01-04T00:01',true],['2027-01-04T09:30',true],['2027-01-04T09:59',true],['2027-01-04T10:00',false],['2027-01-04T10:30',false],['2027-01-05T08:00',false]]){
  const s=screen(at),a=await s.read();assert.equal(a.observedAt,kst('2026-12-30T09:00'));assert.deepEqual(s.all(a),ok?GOOD:STOP,at);
 }
});
test('종목 화면도 같은 때까지 오래된 자료라고 적지 않는다',async()=>{
 for(const [at,ok] of [['2027-01-03T08:59',true],['2027-01-03T12:00',true],['2027-01-04T09:59',true],['2027-01-04T10:00',false]]){
  const text=await screen(at).page();assert.match(text,/종합 판단/,at);assert.equal(OLD.test(text),!ok,at);assert.equal(/종합 판단 · 판단 불가/.test(text),!ok,at);
 }
});
test('진짜로 오래된 일봉은 개장 전에도 막는다: 그 전 거래일까지인 것, 장중에 받은 것, 받은 시각이 없거나 이상한 것',async()=>{
 const at='2027-01-04T09:30',old=screen(at,{last:'2026-12-29'});assert.deepEqual(old.all(await old.read()),STOP);assert.match(await old.page(),OLD);
 const s=screen(at),a=await s.read();
 for(const got of ['2026-12-30T10:00','2026-12-30T15:29'])assert.equal(s.flow.judge({...a,receivedAt:kst(got)},KR).label,'판단 불가','장중에 받음 '+got);
 assert.equal(s.flow.judge({...a,receivedAt:kst('2026-12-30T15:30')},KR).label,'관찰','마감 뒤에 받음');
 for(const receivedAt of [undefined,null,NaN,0,-1,s.c.t+600000])assert.equal(s.flow.judge({...a,receivedAt},KR).label,'판단 불가',String(receivedAt));
 const bare=screen(at,{rest:false});assert.deepEqual(bare.all(await bare.read()),STOP,'달력을 못 읽으면 4일 제한 그대로');
});
test('연휴 내내 화면을 열어 둬도 개장과 함께 멈추고, 바깥에 더 묻지 않는다',async()=>{
 const s=screen('2027-01-03T12:00'),a=await s.read(),asked=s.calls.length;
 for(const [at,ok] of [['2027-01-03T18:00',true],['2027-01-04T10:00',false]]){s.c.t=kst(at);assert.equal(s.flow.judge(a,KR).label,ok?'관찰':'판단 불가',at);assert.equal(s.calls.length,asked)}
});
test('테마 등락과 상대강도는 예전처럼 4일까지만 쓴다',async()=>{
 const s=screen('2027-01-04T09:30'),a=await s.read(),seen=kst('2026-12-30T15:30');
 const theme={...KR,source:'industry',industry:'가상산업',dataScope:'kr_industry_sample',coveragePct:90,benchmark:'^KS11',themeReturn:3,relativeStrength:2,stockRelativeStrength:1};
 assert.ok(s.flow.judge(a,{...theme,observedAt:seen}).unfavorable.includes('테마 적합성 미확인'),'4일 넘은 테마 등락');
 assert.ok(!s.flow.judge(a,{...theme,observedAt:s.c.t-DAY}).unfavorable.includes('테마 적합성 미확인'));
 const path=s.flow.opportunity({...theme,observedAt:seen},a,null,s.c.t);assert.equal(path.status,'insufficient');assert.ok(path.warnings.some(x=>x.includes('관측일')));
 assert.equal(s.flow.opportunity({...theme,observedAt:s.c.t-DAY},a,null,s.c.t).status,'qualified_watch','테마가 새것이면 일봉 때문에 막히지 않음');
});
test('지수 국면: 개장 전 새로 받은 직전 거래일 마감은 쓰고, 열린 뒤·그 전 거래일·장중에 멈춘 값·오래전에 받은 값은 막는다',()=>{
 for(const [at,seen,got,want] of [['2027-01-03T15:31','2026-12-30T15:30',,'descriptive'],['2027-01-04T09:59','2026-12-30T15:30',,'descriptive'],['2027-01-04T10:00','2026-12-30T15:30',,'insufficient'],
  ['2027-01-04T09:30','2026-12-29T15:30',,'insufficient'],['2027-01-04T09:00','2026-12-30T14:00',,'insufficient'],['2027-01-04T09:30','2026-12-30T15:30','2027-01-04T08:30','insufficient']])
  assert.equal(screen(at).index(seen,got),want,at+' '+seen);
 assert.equal(screen('2027-01-04T09:30').index('2027-01-01T06:00',undefined,'US'),'descriptive');assert.equal(screen('2027-01-20T06:01').index('2027-01-16T06:00',undefined,'US'),'insufficient');
});
test('설 연휴 끝에도 같다',async()=>{
 for(const [at,ok] of [['2027-02-09T09:01',true],['2027-02-10T08:59',true],['2027-02-10T09:00',false]]){const s=screen(at,{last:'2027-02-05'});assert.deepEqual(s.all(await s.read()),ok?GOOD:STOP,at)}
 const old=screen('2027-02-10T08:59',{last:'2027-02-04'});assert.deepEqual(old.all(await old.read()),STOP);
});
test('미국과 평일은 예전과 같다',async()=>{
 // 금요일 일봉에서 월요일 휴장 뒤 화요일 개장까지가 꼭 4일이라 미국은 개장 전에 4일을 넘기지 않는다.
 for(const [at,last,ok] of [['2027-01-19T23:29','2027-01-15',true],['2027-01-19T23:30','2027-01-15',true],['2027-01-19T23:31','2027-01-15',false],['2027-01-20T08:00','2027-01-15',false],['2027-03-16T22:00','2027-03-12',true],['2027-01-04T09:30','2026-12-31',true]]){
  const s=screen(at,{last});assert.deepEqual(s.all(await s.read(US),US),ok?GOOD:STOP,'미국 '+at);
 }
 for(const [at,last,ok] of [['2027-01-12T10:00','2027-01-11',true],['2027-01-15T08:59','2027-01-11',true],['2027-01-15T09:01','2027-01-11',false],['2027-01-18T08:30','2027-01-15',true]]){
  const s=screen(at,{last});assert.equal(s.flow.judge(await s.read(),KR).label,ok?'관찰':'판단 불가','국내 '+at);
 }
});
test('직전 거래일 일봉인지 가리는 규칙',()=>{
 const B=screen('2027-01-04T09:30').api.latestBar,f=(m,bar,got,at)=>B(m,kst(bar),kst(got),kst(at));
 assert.equal(f('KR','2026-12-30T09:00','2026-12-30T15:30','2027-01-04T09:59'),true);assert.equal(f('KR','2026-12-30T00:00','2027-01-01T12:00','2027-01-04T09:59'),true,'0시로 적힌 일봉');
 assert.equal(f('KR','2026-12-30T09:00','2027-01-01T12:00','2027-01-04T10:00'),false);assert.equal(f('KR','2026-12-30T09:00','2026-12-30T15:30','2026-12-30T16:00'),false,'그날 저녁은 4일 제한으로 충분');
 assert.equal(f('US','2026-12-24T23:30','2026-12-25T02:59','2026-12-28T23:00'),false,'조기 폐장 전에 받음');assert.equal(f('US','2026-12-24T23:30','2026-12-25T03:00','2026-12-28T23:29'),true);assert.equal(f('US','2026-12-24T23:30','2026-12-25T03:00','2026-12-28T23:30'),false);
 for(const m of ['JP',undefined,null,'kr'])assert.equal(f(m,'2026-12-30T09:00','2026-12-30T15:30','2027-01-04T09:30'),false);
 for(const bad of [NaN,0,-1,undefined,null,'2026-12-30',kst('2027-01-04T09:31')])assert.equal(B('KR',bad,kst('2027-01-01T12:00'),kst('2027-01-04T09:30')),false);
});
