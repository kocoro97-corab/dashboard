'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const T=require('../js/top20-period-v1.js');
const F=['code','name','venue','close','rate','value','mcap','ret','mret','pr','ma5','ma20','ma60','ma120','h20p','h60p','h250','l250','v20','v5','v5p','upv20','dnv20','n'];
const r=o=>F.map(k=>o[k]??null);
test('기간 후보: 선정 이유를 짧게',()=>{
 const d={fields:F,rows:[r({code:'005930',name:'삼성전자',close:110,ma5:100,ret:0.12,v5:30,v5p:10,h20p:105,value:5e11,rate:2})]};
 const [x]=T.periodRows(d,'5d');assert.deepEqual(x.why,['5일 +12.0%','5일선 위','거래대금 직전 5일의 3.0배','20일 고점 돌파']);
 const [y]=T.periodRows({fields:F,rows:[r({code:'000660',close:850,h250:1000,l250:500,ret:0.5,pr:0.95})]},'60d');
 assert.deepEqual(y.why,['60일 +50.0% · 상위 6%','20·60·120일선 정배열','52주 고점의 85%','저점 대비 +70.0%']);
 assert.equal(T.periodRows({fields:F,rows:[r({code:'bad'})]},'5d').length,0);
 const high=days=>T.periodRows({days,fields:F,rows:[r({code:'000660',close:850,h250:1000,ret:0.5,pr:0.95})]},'60d')[0].why.join('|');
 assert.match(high(236),/236일 고점의 85%/);assert.doesNotMatch(high(236),/52주/);assert.match(high(245),/52주 고점의 85%/);
});
test('단타 후보: 거래대금 배수(시간 환산)·상승률·고가 근처·테마 대장, 우선주·스팩 제외',()=>{
 const DF=['code','name','venue','price','rate','value','hi','t','v20','h20p','mcap','prevClose','ma5','ma20'];
 const row=o=>DF.map(k=>o[k]??null);
 const d={fields:DF,rows:[
  row({code:'000010',name:'급등',price:1000,rate:8,value:4e10,hi:1010,v20:2e10,mcap:5e11}),   // 반나절 4e10 / (2e10*0.5)=4배
  row({code:'000020',name:'약함',price:1000,rate:3,value:9e10,hi:1000,v20:2e10,mcap:5e11}),
  row({code:'000030',name:'고가에서밀림',price:900,rate:6,value:9e10,hi:1000,v20:2e10,mcap:5e11}),
  row({code:'000035',name:'급등우',price:1000,rate:9,value:9e10,hi:1000,v20:2e10,mcap:5e11}),
  row({code:'000040',name:'테마종목',v20:1e10,mcap:5e11})]};
 const themes=[{name:'로봇',rows:[{code:'000040',name:'테마종목',price:500,rate:12,val:3e10},{code:'000010',price:1000,rate:8,val:1e10}]}];
 const out=T.dayRows(d,themes,T.DEFAULTS,{elapsed:0.5,amountWon:r=>r?.val??null});
 assert.deepEqual(out.map(x=>x.code),['000040','000010']);
 assert.match(out[0].why.join('|'),/테마 대장: 로봇/);assert.match(out[0].why.join('|'),/고가 확인 불가/);
 assert.match(out[1].why[0],/4\.0배/);
});
test('기준 숫자: 범위 밖 값은 기본값',()=>{
 const st={getItem:()=>JSON.stringify({tab:'etf',period:'20d',criteria:{near:99,dayMult:4}})};
 const p=T.loadPrefs(st);assert.equal(p.tab,'etf');assert.equal(p.period,'20d');assert.equal(p.criteria.near,3);assert.equal(p.criteria.dayMult,4);
});
test('ETF 행: 레버리지·인버스 표시, 수익률·지수 대비·순자산·괴리율 이유',()=>{
 const T=require('../js/top20-period-v1.js');
 const rows=T.etfRows({rows:[{code:'122630',name:'KODEX 레버리지',kind:'lev',close:21000,rate:2.1,value:9e11,net:2e12,gap:0.12,ret:6.5,excess:3.2,netGrowth:1.5},{code:'bad',name:'x'}]},'5d');
 assert.equal(rows.length,1);assert.deepEqual(rows[0].why,['레버리지','5일 +6.5%','KODEX 200 대비 +3.2%','순자산 +1.5%','순자산 2.00조','괴리율 +0.12%']);
 assert.equal(T.loadPrefs({getItem:()=>JSON.stringify({tab:'etf',sort:'excess',criteria:{maxGap:50}})}).criteria.maxGap,1,'범위 밖 기준은 기본값');
});
test('잠깐 실패는 오래 붙들지 않고 두 번까지 스스로 다시 조회, 고정 사유는 다시 조회하지 않음',async()=>{
 const real={document:globalThis.document,setTimeout:globalThis.setTimeout,clearTimeout:globalThis.clearTimeout},timers=[];
 const mk=()=>({dataset:{},style:{},childNodes:[],append(...x){this.childNodes.push(...x)},prepend(...x){this.childNodes.unshift(...x)},replaceChildren(...x){this.childNodes=[...x]},remove(){},setAttribute(){},addEventListener(k,f){this['on'+k]=f},querySelector:()=>null,querySelectorAll:()=>[]});
 const settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve()};
 const text=n=>String(n.textContent||'')+(n.childNodes||[]).map(text).join('|');
 try{
  globalThis.document={hidden:false,createElement:mk,querySelector:()=>null,getElementById:()=>null,head:mk()};
  globalThis.setTimeout=(f,ms)=>{timers.push({f,ms});return timers.length};globalThis.clearTimeout=()=>{};
  let n=0,code='RELAY_BUSY';const p=T.create({},{now:()=>1e12,storage:()=>null,post:async a=>{if(a==='krxPeriodTop'||a==='krxDayTop'){n++;throw Object.assign(Error('x'),{diagnostic:{code}})}return {success:false}}});
  const root=mk(),host=p.mount(root);await settle();
  assert.equal(n,1);assert.match(text(host),/서버가 붐벼 불러오지 못했습니다 · 30초 뒤/);assert.equal(timers.length,1);assert.equal(timers[0].ms,30000);
  timers[0].f();await settle();assert.equal(n,2);timers[1].f();await settle();assert.equal(n,3);assert.equal(timers.length,2,'자동 재조회는 두 번까지');
  assert.match(text(host),/아래 버튼으로/);assert.match(text(host),/다시 조회/);
  code='KRX_EMPTY';await p.refresh(true);await settle();assert.equal(timers.length,2);p.unmount();
 }finally{Object.assign(globalThis,real);if(real.document===undefined)delete globalThis.document}
});
test('ETF 순자산이 그날 값이 아니면 며칠 값인지 알리고, 예전 중계 응답에는 아무 말도 붙이지 않는다',()=>{
 const n=T.etfNetNote,d={day:'2026-12-24',base:'2026-12-17'};
 assert.equal(n(d,'ret'),'');assert.equal(n({...d,netDay:d.day,netBase:d.base},'netGrowth'),'');
 assert.equal(n({...d,netDay:'2026-12-23',netBase:d.base},'ret'),' · 12/24 KRX 순자산이 비어 12/23 값을 썼습니다');
 assert.match(n({...d,netDay:d.day,netBase:'2026-12-16'},'netGrowth'),/^ · 순자산 증가는 12\/16 대비$/);
 assert.match(n({...d,netDay:'2026-12-17',netBase:null},'netGrowth'),/계산하지 못했습니다/);assert.match(n({...d,netDay:null,netBase:null},'ret'),/받지 못했습니다/);
 assert.ok(T.etfRows({rows:[{code:'122630',name:'가상ETF',ret:1,net:null,gap:0}]},'5d')[0].why.includes('순자산 확인 못 함'));
});

// ---- 미국 단타·5일 (종목·시세는 지어낸 값) ----
const US_NOW=Date.parse('2026-12-29T15:30:00Z');// 뉴욕 10:30, 정규장 중
const usItem=(code,o={})=>({code,name:'가상'+code,price:100,rate:6,volume:4e6,usd:4e8,mcap:5e9,ratio:2,etf:false,exchange:'',at:US_NOW,...o});
// 앞 평일 n개의 일봉. up이면 꾸준히 올라 5일 조건에 맞는다.
function usChart(symbol,{n=30,up=true,last='2026-12-28',meta={},today=false}={}){
 const days=[];for(let d=Date.parse(last+'T14:30:00Z');days.length<n;d-=86400000){const w=new Date(d).getUTCDay();if(w&&w<6)days.unshift(d/1000)}
 if(today)days.push(Date.parse('2026-12-29T14:30:00Z')/1000);
 const c=days.map((_,i)=>today&&i===days.length-1?999:up?80+i:200-i),v=days.map((_,i)=>1e6+i*1e5);
 return JSON.stringify({chart:{result:[{meta:{symbol,currency:'USD',exchangeTimezoneName:'America/New_York',regularMarketPrice:100,regularMarketDayHigh:101,regularMarketTime:US_NOW/1000,...meta},timestamp:days,indicators:{quote:[{close:c,high:c.map(x=>x+1),volume:v}]}}]}});
}
test('미국 일봉: 끝난 정규장까지만 쓰고, 종목·통화·시간대가 다르면 쓰지 않는다',()=>{
 for(const [at,day] of [['2026-12-29T15:30:00Z','2026-12-28'],['2026-12-29T21:20:00Z','2026-12-29'],['2026-12-29T21:10:00Z','2026-12-28'],['2026-12-28T12:00:00Z','2026-12-25'],['2026-12-27T12:00:00Z','2026-12-25'],['2026-07-06T20:20:00Z','2026-07-06']])assert.equal(T.usDoneDay(Date.parse(at)),day,at);
 assert.equal(T.usChartUrl('BRK.B'),'https://query1.finance.yahoo.com/v8/finance/chart/BRK-B?interval=1d&range=3mo');
 const e=T.usParse(usChart('AAA',{today:true}),'AAA',US_NOW);assert.equal(e.want,'2026-12-28');assert.equal(e.stat.day,'2026-12-28');assert.equal(e.stat.n,30,'진행 중인 오늘 봉은 뺌');assert.equal(e.stat.close,109);assert.equal(e.stat.c5,104);assert.equal(e.stat.ma5,107);assert.equal(e.stat.h20p,109);assert.equal(e.hi,101);assert.equal(e.hiDay,'2026-12-29');
 for(const [code,meta] of [['BBB',{}],['AAA',{currency:'KRW'}],['AAA',{exchangeTimezoneName:'Asia/Seoul'}]])assert.equal(T.usParse(usChart('AAA',{meta}),code,US_NOW),null);
 for(const x of ['','{}','<html>','{"chart":{"result":null}}'])assert.equal(T.usParse(x,'AAA',US_NOW),null);
});
test('미국 5일 후보: 한국과 같은 조건, 시총·평균 거래대금 하한, ETF·일봉이 묵은 종목 제외',()=>{
 const pool=T.usPool([usItem('AAA'),usItem('BBB'),usItem('ETF',{etf:true}),usItem('TINY',{mcap:1e9}),usItem('THIN',{ratio:20}),usItem('NEWS',{mcap:null,ratio:null}),usItem('OLD')]);
 assert.deepEqual(pool.map(x=>x.code).sort(),['AAA','BBB','NEWS','OLD']);
 const bars=new Map([['AAA',usChart('AAA')],['BBB',usChart('BBB',{up:false})],['NEWS',usChart('NEWS',{n:9})],['OLD',usChart('OLD',{last:'2026-12-23'})]].map(([k,v])=>[k,T.usParse(v,k,US_NOW)]));
 const r=T.usSwingRows(pool,bars);assert.equal(r.day,'2026-12-28');assert.equal(r.read,4);assert.deepEqual(r.rows.map(x=>x.code),['AAA']);
 assert.match(r.rows[0].why.join('|'),/^5일 \+4\.8%\|5일선 위\|거래대금 직전 5일의 1\.\d배\|20일 고점 /);
 assert.equal(T.usSwingRows(pool,bars,{...T.US_DEFAULTS,minValue:1e5}).rows.length,0);
});
test('미국 단타 후보: 거래량 배수를 지난 시간으로 환산하고, 당일 고가에서 밀린 종목은 뺀다',()=>{
 const rows=[usItem('AAA'),usItem('LOW',{rate:3}),usItem('DROP'),usItem('SLOW',{ratio:.3}),usItem('NOHI')],base=T.usBase({at:US_NOW,rows});
 assert.equal(base.live,true);assert.equal(base.day,'2026-12-29');assert.ok(Math.abs(base.elapsed-60/390)<1e-9);
 const pool=T.usDayPool(rows,base);assert.deepEqual(pool.map(x=>x.code),['AAA','DROP','NOHI']);
 const bars=new Map([['AAA',{hi:100,hiDay:base.day,px:100,stat:{}}],['DROP',{hi:120,hiDay:base.day,px:100,stat:{}}],['NOHI',{hi:90,hiDay:'2026-12-28',px:100,stat:{}}]]);
 const out=T.usDayRows(pool,bars,base);assert.deepEqual(out.map(x=>x.code),['AAA','NOHI']);assert.deepEqual(out[0].why,['거래량 3개월 평균의 13.0배(시간 환산)','+6.0%','당일 고가']);assert.match(out[1].why.join('|'),/고가 확인 못 함/);
 // 장 전에는 지난 정규장 하루치로 보고 시간 환산을 하지 않는다.
 const pre=T.usBase({at:Date.parse('2026-12-29T12:00:00Z'),rows:[usItem('AAA',{at:Date.parse('2026-12-28T21:00:00Z')})]});assert.deepEqual(pre,{day:'2026-12-28',part:false,live:false,elapsed:1});
 // 휴일(뉴욕 1월 1일 낮)에도 목록의 거래일을 따른다.
 const off=T.usBase({at:Date.parse('2027-01-01T16:00:00Z'),rows:[usItem('AAA',{at:Date.parse('2026-12-31T21:00:00Z')})]});assert.equal(off.live,false);assert.equal(off.day,'2026-12-31');
});
test('미국 단타 기준: 마감 직전에 받은 목록은 장이 끝나면 진행 중이 아니고, 조기 폐장일은 13시, 주말은 여는 날이 아니다',t=>{
 globalThis.MYInvestMarketHolidays=require('../js/calendar-market-holidays.js');t.after(()=>{delete globalThis.MYInvestMarketHolidays});
 const z=x=>Date.parse(x),late={at:z('2026-12-29T20:57:00Z'),rows:[usItem('AAA',{at:z('2026-12-29T20:57:00Z')})]};
 assert.deepEqual([T.usBase(late,z('2026-12-29T20:58:00Z')).live,T.usBase(late,z('2026-12-29T21:30:00Z')).live,T.usBase(late,z('2026-12-30T15:30:00Z')).live],[true,false,false],'하루 지난 목록도 진행 중이 아님');
 const after=T.usBase(late,z('2026-12-29T21:30:00Z'));assert.equal(after.part,true);assert.ok(Math.abs(after.elapsed-387/390)<1e-9,'거래량은 받은 때까지의 값');
 const short=x=>({at:z(x),rows:[usItem('AAA',{at:z(x)})]}),a=T.usBase(short('2026-12-24T17:30:00Z'));assert.equal(a.live,true);assert.ok(Math.abs(a.elapsed-180/210)<1e-9);
 assert.deepEqual(T.usBase(short('2026-12-24T18:30:00Z')),{day:'2026-12-24',part:false,live:false,elapsed:1});
 assert.equal(T.usBase({at:z('2026-12-26T16:00:00Z'),rows:[usItem('AAA',{at:null})]}).live,false,'시각 없는 예비 목록, 토요일 낮');
});
// 20일 조건을 서버 SQL(krx-stock-history.mjs)과 같은 방식으로 따로 계산해 견준다.
function rule20(bars,near){
 const b=[...bars].reverse(),avg=(k,f)=>b.slice(0,k).reduce((s,x)=>s+f(x),0)/k,val=x=>x.c*x.v;if(b.length<61)return null;
 const hi=Math.max(...b.slice(1,61).map(x=>x.h)),up=b.slice(0,20).filter((x,i)=>x.c>b[i+1].c).reduce((s,x)=>s+val(x),0),dn=b.slice(0,20).filter((x,i)=>x.c<b[i+1].c).reduce((s,x)=>s+val(x),0);
 return avg(20,x=>x.c)>avg(60,x=>x.c)&&b[0].c>=hi*(1-near/100)&&up>dn?(b[0].c/b[20].c-1)*100:null;
}
const from20=(code,bars)=>{const j=JSON.parse(usChart(code,{n:bars.length})),q=j.chart.result[0].indicators.quote[0];q.close=bars.map(x=>x.c);q.high=bars.map(x=>x.h);q.volume=bars.map(x=>x.v);return T.usParse(JSON.stringify(j),code,US_NOW)};
test('미국 20일 후보: 한국 20일 조건과 같은 결과(합성 일봉 400벌), 61일이 안 되면 빼고, 이유에 실제 값을 적는다',()=>{
 let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647,pool=[],bars=new Map(),want=new Map();
 for(let k=0;k<400;k++){
  const code=abc(k),n=k%10===0?60:61+Math.floor(rnd()*30),drift=(rnd()-.35)*.01,list=[];let c=50+rnd()*100;
  for(let i=0;i<n;i++){if(rnd()>.05)c*=1+drift+(rnd()-.5)*.03;list.push({c,h:c*(1+rnd()*.01),v:1e6+rnd()*2e6})}
  pool.push(usItem(code));bars.set(code,from20(code,list));const r=rule20(list,3);if(r!==null)want.set(code,r);
 }
 const out=T.usSwingRows(pool,bars,{...T.US_DEFAULTS,minValue:0},'20d').rows,best=[...want].sort((a,b)=>b[1]-a[1]).slice(0,20);
 assert.ok(want.size>20&&want.size<300,'조건을 넘은 수 '+want.size);assert.deepEqual(out.map(x=>x.code),best.map(x=>x[0]));out.forEach((x,i)=>assert.ok(Math.abs(x.ret-best[i][1])<1e-9));
 assert.match(out[0].why.join('|'),/^20일 \+[\d.]+%\|20일선>60일선\|60일 고점 .*\|상승일 거래대금 /);
 const flat=T.usParse(usChart('AAA',{n:60}),'AAA',US_NOW);assert.equal(flat.stat.ma60,null);assert.equal(T.usSwingRows([usItem('AAA')],new Map([['AAA',flat]]),T.US_DEFAULTS,'20d').rows.length,0);
 assert.equal(T.usSwingRows([usItem('AAA')],new Map([['AAA',flat]])).rows.length,1,'5일 조건은 그대로');
});
function usScreen({list,read,saved=null,post,pick}){
 const mk=tag=>({tagName:tag,dataset:{},style:{},attrs:{},childNodes:[],append(...x){this.childNodes.push(...x)},prepend(...x){this.childNodes.unshift(...x)},replaceChildren(...x){this.childNodes=[...x]},remove(){},setAttribute(k,v){this.attrs[k]=v},addEventListener(k,f){this['on'+k]=f},querySelector:()=>null});
 const w={asks:[],urls:[],live:0,peak:0,t:US_NOW,store:new Map(saved?[['myinvest_top20_period_v1',JSON.stringify(saved)]]:[]),bars:new Map()};
 globalThis.document={hidden:false,createElement:mk,getElementById:()=>null,head:mk()};
 w.panel=T.create({},{now:()=>w.t,bars:w.bars,storage:()=>({getItem:k=>w.store.get(k)??null,setItem:(k,v)=>w.store.set(k,v)}),post:async a=>{w.asks.push(a);return post?.(a)??{success:false}},...(pick?{pick:()=>pick}:{}),
  usTop:()=>({usd:n=>'$'+n,shared:{load:async o=>{w.lists=(w.lists||0)+1;w.force=o.force;return list()}}}),
  read:async(u,o)=>{const s=/chart\/([^?]+)\?/.exec(u)[1];w.urls.push(s);(w.ranges??=[]).push(/range=(\w+)/.exec(u)[1]);w.peak=Math.max(w.peak,++w.live);await Promise.resolve();w.live--;return read(s,o)}});
 w.root=mk('div');w.settle=async()=>{for(let i=0;i<400;i++)await Promise.resolve()};
 w.nodes=n=>[n,...(n.childNodes||[]).flatMap(w.nodes)];w.text=()=>w.nodes(w.root).map(n=>n.textContent||'').join('|');w.find=s=>w.nodes(w.root).find(n=>n.textContent===s);w.names=()=>w.nodes(w.root).filter(n=>n.className==='t2p-name').map(n=>n.textContent);
 return w;
}
const abc=i=>'A'+String.fromCharCode(65+Math.floor(i/26))+String.fromCharCode(65+i%26),many=n=>Array.from({length:n},(_,i)=>usItem(abc(i),{usd:1e9-i}));
const onScreen=async f=>{const had=Object.hasOwn(globalThis,'document'),old=globalThis.document;try{await f()}finally{if(had)globalThis.document=old;else delete globalThis.document}};
test('미국 화면: 5일은 60종목까지 12개씩 차례로 받고, 받은 일봉은 다시 묻지 않으며, 한국 서버 기능을 부르지 않는다',()=>onScreen(async()=>{
 const w=usScreen({list:()=>({ok:true,at:US_NOW,rows:many(75)}),read:async s=>usChart(s),saved:{tab:'etf',period:'60d',usPeriod:'5d'}});
 w.panel.mount(w.root,{market:'US'});await w.settle();
 assert.equal(w.urls.length,60);assert.ok(w.peak<=12,'한 번에 '+w.peak);assert.deepEqual(w.asks,[]);assert.equal(w.names().length,20);assert.match(w.names()[0],/^1\. 가상A.. \(A..\)$/);assert.match(w.text(),/2026-12-28\(뉴욕\) 확정 일봉까지/);assert.match(w.text(),/거래대금 상위 60개/);assert.match(w.text(),/매수 신호가 아닙니다/);
 await w.panel.refresh(true);await w.settle();assert.equal(w.urls.length,60);
 // 기준과 기간은 따로 저장되고 한국에서 고른 것은 그대로다.
 w.find('단타').onclick();await w.settle();const p=JSON.parse(w.store.get('myinvest_top20_period_v1'));assert.equal(p.usPeriod,'day');assert.equal(p.tab,'etf');assert.equal(p.period,'60d');assert.equal(p.criteria.minCapEok,1000);
 w.panel.unmount();
}));
test('미국 화면: 20일은 1년치를 받고, 3개월치로 충분한 종목은 다시 묻지 않으며, 1년치는 5일에도 쓴다',()=>onScreen(async()=>{
 const w=usScreen({list:()=>({ok:true,at:US_NOW,rows:many(4)}),read:async s=>usChart(s,{n:w.ranges.at(-1)==='1y'?250:s==='AAA'?61:55}),saved:{usPeriod:'5d'}});
 w.panel.mount(w.root,{market:'US'});await w.settle();assert.deepEqual(w.ranges,Array(4).fill('3mo'));
 w.find('20일').onclick();await w.settle();assert.deepEqual(w.ranges.slice(4),Array(3).fill('1y'));assert.ok(!w.urls.slice(4).includes('AAA'),'61일이 있는 종목은 그대로 씀');
 assert.equal(w.names().length,4);assert.match(w.text(),/20일선>60일선/);assert.equal(JSON.parse(w.store.get('myinvest_top20_period_v1')).usPeriod,'20d');
 w.find('5일').onclick();await w.settle();assert.equal(w.urls.length,7);assert.equal(w.names().length,4);assert.equal(w.find('60일'),undefined);assert.deepEqual(w.asks,[]);w.panel.unmount();
}));
test('미국 화면: 서버가 붐비면 거기서 멈추고 까닭과 다시 조회를 보이며, 저절로 되묻지 않는다',()=>onScreen(async()=>{
 let busy=true;const w=usScreen({list:()=>({ok:true,at:US_NOW,rows:many(40)}),read:async(s,o)=>{if(busy&&w.urls.length>12){o.onReadError({code:'RELAY_BUSY'});return null}return usChart(s)},saved:{usPeriod:'5d'}});
 w.panel.mount(w.root,{market:'US'});await w.settle();assert.equal(w.urls.length,24,'둘째 묶음에서 멈춤');assert.equal(w.names().length,12,'받은 만큼은 보임');assert.match(w.text(),/서버가 붐벼 일봉을 다 받지 못했습니다/);
 await w.panel.refresh(false);await w.settle();assert.equal(w.urls.length,24);
 busy=false;w.find('다시 조회').onclick();await w.settle();assert.equal(w.urls.length,24+28);assert.equal(w.force,true);assert.equal(w.names().length,20);assert.equal(w.find('다시 조회'),undefined);w.panel.unmount();
}));
test('미국 화면: 목록을 못 받으면 까닭만, 한 종목만 이상하면 나머지는 보이고 그 종목은 잠시 묻지 않는다',()=>onScreen(async()=>{
 const x=usScreen({list:()=>({ok:false,message:'가상 까닭'}),read:async()=>null});x.panel.mount(x.root,{market:'US'});await x.settle();assert.match(x.text(),/가상 까닭/);assert.equal(x.urls.length,0);assert.ok(x.find('다시 조회'));x.panel.unmount();
 const w=usScreen({list:()=>({ok:true,at:US_NOW,rows:many(5)}),read:async s=>s==='AAB'?'깨진 답':usChart(s),saved:{usPeriod:'5d'}});w.panel.mount(w.root,{market:'US'});await w.settle();assert.equal(w.names().length,4);assert.equal(w.find('다시 조회'),undefined);
 w.t+=60000;await w.panel.refresh(true);await w.settle();assert.equal(w.urls.length,5);w.panel.unmount();
}));
test('시장을 바꾸면 늦게 온 앞 시장의 답은 버리고, 한국으로 오면 고르던 한국 기간을 그대로 묻는다',()=>onScreen(async()=>{
 let go;const w=usScreen({list:()=>new Promise(r=>{go=r}),read:async s=>usChart(s),saved:{period:'20d',usPeriod:'5d'},post:a=>a==='krxPeriodTop'?{day:'2026-12-28',days:233,fields:F,rows:[r({code:'111110',name:'가상한국',close:10,ret:.1})]}:null});
 w.panel.mount(w.root,{market:'US'});await w.settle();w.panel.setMarket('KR');await w.settle();assert.ok(w.asks.includes('krxPeriodTop'));assert.deepEqual(w.names(),['1. 가상한국']);
 go({ok:true,at:US_NOW,rows:many(3)});await w.settle();assert.deepEqual(w.names(),['1. 가상한국']);assert.equal(w.urls.length,0);w.panel.unmount();
}));
test('미국 단타 화면: 켜 둔 채 장이 끝나면 새로 묻지 않고 상태 글만 바뀌고, 글이 같으면 다시 그리지 않는다',()=>onScreen(async()=>{
 const w=usScreen({list:()=>({ok:true,at:US_NOW,rows:many(3)}),read:async s=>usChart(s),saved:{usPeriod:'day'}});
 w.panel.mount(w.root,{market:'US'});await w.settle();assert.match(w.text(),/오늘 정규장 진행 중 기준/);
 const first=w.find('1. 가상AAA (AAA)'),asked=[w.lists,w.urls.length];assert.ok(first);
 w.t+=60000;w.panel.tick();assert.equal(w.find('1. 가상AAA (AAA)'),first,'장중에는 그대로 둠');
 w.t=Date.parse('2026-12-29T21:00:30Z');w.panel.tick();assert.doesNotMatch(w.text(),/진행 중/);assert.match(w.text(),/지난 정규장 2026-12-29\(뉴욕\) 마감 전에 받은 값 기준/);
 assert.deepEqual([w.lists,w.urls.length],asked,'글만 바꾸고 조회하지 않음');w.panel.unmount();w.panel.tick();
}));
test('미국 기준 숫자: 범위 밖 값은 기본값이고 한국 기준과 섞이지 않는다',()=>{
 const p=T.loadPrefs({getItem:()=>JSON.stringify({usPeriod:'60d',criteria:{near:7},usCriteria:{near:99,minCap:50}})});assert.equal(p.usPeriod,'day');assert.deepEqual(p.usCriteria,{...T.US_DEFAULTS,minCap:50});assert.equal(p.criteria.near,7);
 assert.match(T.usMethodLines('5d').join('\n'),/미국 전체 종목에서 고른 것이 아닙니다[\s\S]*단타·5일·20일까지만 고릅니다\. 60일 후보는 없습니다/);
});

// 주도주 칸: 고르는 계산은 leader-pick-v1이 하고, 여기서는 그 결과를 그대로 보여 주는지만 본다.
const P=require('../js/leader-pick-v1.js');
const pickOf=answer=>{const w={calls:[]};w.api={...P,shared:{peek:()=>null,kr:async o=>{w.calls.push(['KR',o.force]);return answer('KR')},us:async o=>{w.calls.push(['US',o.force,o.need]);return answer('US')}}};return w};
const chosen=(market,o={})=>{const j=P.judge({price:99,rate:5,value:market==='US'?3e9:3e11,h19:98,high:100},market);return {ok:true,market,day:'2026-12-29',t:'1005',state:'정규장',live:true,passed:3,unknown:1,missing:0,left:0,leaders:[{code:market==='US'?'ABC':'000010',name:'가상주도',price:99,rate:5,value:3e11,rank:1,top:market==='US'?'':'테마가',themes:market==='US'?[]:['테마가'],...j}],...o}};
test('주도주 칸: 한국과 미국 모두 첫 단추로 고르고, 조건 값과 대장주를 보이며, 기준 숫자 칸은 숨긴다. 다른 기간의 조회는 부르지 않는다',()=>onScreen(async()=>{
 const k=pickOf(m=>chosen(m)),w=usScreen({list:()=>({ok:true,at:US_NOW,rows:many(3)}),read:async s=>usChart(s),saved:{period:'20d',usPeriod:'5d',lead:true,usLead:true},pick:k.api});
 w.panel.mount(w.root,{market:'KR'});await w.settle();
 assert.deepEqual(k.calls,[['KR',false]]);assert.deepEqual(w.asks,[]);assert.deepEqual(w.names(),['1. 가상주도']);assert.match(w.text(),/대장주 · 테마가\|고가보다 -1\.0%\|고점보다 -1\.0%/);
 assert.equal(w.find('주도주').attrs['aria-pressed'],'true');assert.equal(w.find('20일').attrs['aria-pressed'],'false');assert.equal(w.find('기준 숫자'),w.nodes(w.root).find(n=>n.textContent==='기준 숫자'));
 assert.equal(w.nodes(w.root).find(n=>n.childNodes?.[0]?.textContent==='기준 숫자').hidden,true);assert.match(w.text(),/재 보지 않았습니다/);assert.match(w.text(),/고가를 몰라 뺀 종목 1개/);assert.match(w.text(),/매수 신호가 아닙니다/);
 w.panel.setMarket('US');await w.settle();assert.deepEqual(k.calls[1],['US',false,20]);assert.deepEqual(w.names(),['1. 가상주도 (ABC)']);assert.equal(w.urls.length,0);
 w.find('5일').onclick();await w.settle();assert.equal(w.names().length,3);const p=JSON.parse(w.store.get('myinvest_top20_period_v1'));assert.deepEqual([p.lead,p.usLead,p.period,p.usPeriod],[true,false,'20d','5d']);
 w.panel.setMarket('KR');await w.settle();w.find('ETF').onclick();await w.settle();assert.equal(w.find('주도주'),undefined,'ETF에는 주도주 칸이 없다');assert.ok(w.asks.includes('krxEtfTop'));
 w.find('일반 종목').onclick();await w.settle();assert.equal(w.find('주도주').attrs['aria-pressed'],'true');w.panel.unmount();
}));
test('주도주 칸: 없으면 까닭, 못 받으면 까닭과 다시 조회, 늦게 온 다른 시장의 답은 버린다',()=>onScreen(async()=>{
 let bad=true;const k=pickOf(m=>bad?{ok:false,market:m,failed:true,msg:'서버가 붐벼 받지 못했어요.'}:chosen(m,{leaders:[]})),w=usScreen({list:()=>null,read:async()=>null,saved:{lead:true},pick:k.api});
 w.panel.mount(w.root,{market:'KR'});await w.settle();assert.match(w.text(),/서버가 붐벼/);assert.equal(k.calls.length,1,'저절로 되묻지 않음');
 bad=false;w.find('다시 조회').onclick();await w.settle();assert.deepEqual(k.calls[1],['KR',true]);assert.match(w.text(),/네 조건을 모두 채운 종목이 없어요/);assert.equal(w.names().length,0);assert.equal(w.find('다시 조회'),undefined);w.panel.unmount();
 let go;const late=pickOf(m=>m==='US'?new Promise(r=>{go=r}):chosen(m)),x=usScreen({list:()=>null,read:async()=>null,saved:{lead:true,usLead:true},pick:late.api});
 x.panel.mount(x.root,{market:'US'});await x.settle();x.panel.setMarket('KR');await x.settle();go(chosen('US'));await x.settle();assert.deepEqual(x.names(),['1. 가상주도']);x.panel.unmount();
}));
