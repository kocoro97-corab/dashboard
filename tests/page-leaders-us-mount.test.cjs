'use strict';
// 시장주도 TOP20 화면: 미국 시장일 때 중계 usTop 목록으로 카드를 그리고, 한국용 목록 기준을 숨기며 선정 방식을 미국 설명으로 바꾼다.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function fakeDom(){
 const mk=tag=>{const e={tagName:String(tag).toUpperCase(),children:[],textContent:'',className:'',hidden:false,dataset:{},attrs:{},listeners:{},style:{},value:'',
  append(...c){for(const x of c)this.children.push(typeof x==='string'?{textContent:x,children:[]}:x)},prepend(...c){this.children.unshift(...c)},replaceChildren(...c){this.children=[];this.append(...c)},remove(){},
  setAttribute(k,v){this.attrs[k]=String(v)},getAttribute(k){return this.attrs[k]??null},addEventListener(k,f){this.listeners[k]=f},querySelectorAll(){return []},querySelector(){return null}};return e};
 return {createElement:mk,createElementNS:(ns,t)=>mk(t),getElementById:()=>null,head:mk('head'),body:mk('body')};
}
const walk=(e,out=[])=>{if(!e)return out;out.push(e);for(const c of e.children||[])walk(c,out);return out};
const text=e=>walk(e).map(x=>x.textContent||'').join(' ');
function load(prefs,post){
 const doc=fakeDom(),store=new Map([['myinvest_leaders_top20_v1',JSON.stringify(prefs)]]);let factory=null;
 const node=(tag,t,c)=>{const e=doc.createElement(tag);if(t!=null)e.textContent=String(t);if(c)e.className=c;return e};
 const button=(t,f)=>{const b=node('button',t);b.addEventListener('click',f);return b};
 const ctx={document:doc,localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},location:{hash:'#/leaders'},addEventListener(){},removeEventListener(){},
  DashboardPages:{node,button,register:(n,f)=>{factory=f}},AppRouter:{routes:['leaders']},console};
 ctx.globalThis=ctx;vm.createContext(ctx);
 const us=fs.readFileSync(path.join(__dirname,'../js/us-top-v1.js'),'utf8').replace("const shared=create();","const shared=create({post:globalThis.__post});");
 ctx.__post=post;
 vm.runInContext(us,ctx);vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/page-leaders-v1.js'),'utf8'),ctx);
 return {ctx,factory,store};
}
const payload={status:'ok',at:Date.parse('2026-12-22T15:00:00Z'),session:'open',lists:['most_actives','day_gainers'],stale:false,rows:[
 {s:'NVDA',n:'NVIDIA',p:140,c:3.1,v:2e8,av:1e8,t:'EQ',ex:'NasdaqGS'},{s:'SPY',n:'SPDR S&P 500',p:600,c:0.4,v:4e7,av:6e7,t:'ETF',ex:'NYSEArca'},{s:'ABCD',n:'Abcd Inc',p:3,c:40,v:9e7,av:1e7,t:'EQ',ex:'NasdaqCM'}]};
test('미국 선택: 거래대금 순 카드, 이유 배지, 목록 기준·기간 후보 숨김, 미국 선정 방식',async()=>{
 const calls=[];const {ctx,factory}=load({mv:2,market:'US',metric:'turnover',filter:'all',usFilter:'all',layout:'cards',basis:'theme'},async(a,b)=>{calls.push(a);return payload});
 assert.equal(typeof factory,'function');
 ctx.MYInvestTop20PeriodV1={create:()=>({mount:v=>{const h=ctx.document.createElement('section');h.textContent='기간별';v.prepend(h);return h},refresh(){},unmount(){}})};
 const page=factory(),host=ctx.document.createElement('div');
 page.mount(host,{subscribe:()=>()=>{}});
 await new Promise(r=>setTimeout(r,10));
 const view=host.children[0],all=walk(view);
 assert.deepEqual(calls,['usTop']);
 const cards=all.filter(e=>e.className==='ldt-card');assert.equal(cards.length,3);
 assert.match(cards[0].children[0].textContent,/^1\. NVIDIA \(NVDA\)/);
 assert.match(text(cards[0]),/거래량 평소의 2\.0배/);
 assert.match(text(cards[2]),/\+10%↑ 급등/);
 const period=all.find(e=>e.textContent==='기간별');assert.equal(period.hidden,true);
 const basis=all.find(e=>e.tagName==='LABEL'&&e.textContent==='목록 기준');assert.equal(basis.hidden,true);
 const filter=all.find(e=>e.tagName==='SELECT'&&e.dataset.pref==='filter');assert.ok(walk(filter).some(o=>o.value==='etf'));
 const method=all.find(e=>e.className==='ldt-method');assert.match(text(method),/Yahoo Finance/);
 assert.match(text(view),/미국 전체 순위 아님/);
 assert.equal(page.getStatus().market,'US');
 page.unmount();
});
test('미국 목록 실패: 사유 안내만, 카드 없음',async()=>{
 const {ctx,factory}=load({mv:2,market:'US',metric:'rate',filter:'all',usFilter:'etf',layout:'table',basis:'theme'},async()=>({status:'failed',reason:'FORMAT'}));
 const page=factory(),host=ctx.document.createElement('div');page.mount(host,{subscribe:()=>()=>{}});
 await new Promise(r=>setTimeout(r,10));
 assert.match(text(host),/미국 목록을 받지 못했어요 · 원천 형식이 바뀜/);
 assert.equal(walk(host).filter(e=>e.className==='ldt-card'||e.className==='ldt-row').length,0);
 page.unmount();
});
test('한국 선택: 미국 목록을 부르지 않고 기간 후보·목록 기준을 보이며 한국 선정 방식을 보여 준다',async()=>{
 const calls=[];const {ctx,factory}=load({mv:2,market:'KR',metric:'turnover',filter:'leader',usFilter:'etf',layout:'cards',basis:'theme'},async a=>{calls.push(a);return payload});
 ctx.MYInvestTop20PeriodV1={create:()=>({mount:v=>{const h=ctx.document.createElement('section');h.textContent='기간별';v.prepend(h);return h},refresh(){},unmount(){}})};
 const page=factory(),host=ctx.document.createElement('div');page.mount(host,{subscribe:()=>()=>{},authenticated:()=>true});
 await new Promise(r=>setTimeout(r,10));
 const all=walk(host);
 assert.deepEqual(calls,[]);
 assert.equal(all.find(e=>e.textContent==='기간별').hidden,false);
 assert.equal(all.find(e=>e.tagName==='LABEL'&&e.textContent==='목록 기준').hidden,false);
 const filter=all.find(e=>e.tagName==='SELECT'&&e.dataset.pref==='filter');assert.equal(filter.value,'leader');assert.ok(walk(filter).some(o=>o.value==='new60'));
 assert.match(text(all.find(e=>e.className==='ldt-method')),/오르는 테마 12개.*상위 6개 테마/);
 page.unmount();
});
test('미국: 받은 지 5분 지나면 refresh가 새로 받고, 자동 모드는 1분마다 시장 바뀜을 확인한다',async()=>{
 const calls=[];const {ctx,factory}=load({mv:2,market:'US',metric:'turnover',filter:'all',usFilter:'all',layout:'cards',basis:'theme'},async a=>{calls.push(a);return payload});
 const page=factory(),host=ctx.document.createElement('div');page.mount(host,{subscribe:()=>()=>{}});
 await new Promise(r=>setTimeout(r,10));assert.equal(calls.length,1);
 await page.refresh({},false);assert.equal(calls.length,1,'5분 안이면 다시 받지 않음');
 const base=Date.now();ctx.__t=base+6*60000;vm.runInContext('Date.now=()=>globalThis.__t',ctx);
 await page.refresh({},false);await new Promise(r=>setTimeout(r,10));assert.equal(calls.length,2,'5분 지나면 새로 받음');
 page.unmount();
 const timers=[];const b=load({mv:2,market:'AUTO',metric:'turnover',filter:'all',usFilter:'all',layout:'cards',basis:'theme'},async()=>payload);
 b.ctx.setInterval=(f,ms)=>{timers.push({f,ms});return timers.length};let cleared=0;b.ctx.clearInterval=()=>{cleared++};
 const p2=b.factory(),h2=b.ctx.document.createElement('div');p2.mount(h2,{subscribe:()=>()=>{}});
 assert.ok(timers.some(t=>t.ms===60000),'1분 시장 확인 타이머');
 p2.unmount();assert.ok(cleared>=1,'화면을 떠나면 타이머 정리');
});
test('미국을 직접 고른 화면도 1분마다 장 상태를 보고, 장이 끝나면 글을 바꾼다',async()=>{
 const calls=[],timers=[];const {ctx,factory}=load({mv:2,market:'US',metric:'turnover',filter:'all',usFilter:'all',layout:'cards',basis:'theme'},async a=>{calls.push(a);return payload});
 ctx.__t=payload.at+60000;vm.runInContext('Date.now=()=>globalThis.__t',ctx);ctx.setInterval=(f,ms)=>{timers.push({f,ms});return timers.length};ctx.clearInterval=()=>{};let ticks=0;
 ctx.MYInvestTop20PeriodV1={create:()=>({mount:v=>{const h=ctx.document.createElement('section');v.prepend(h);return h},setMarket(){},tick(){ticks++},refresh(){},unmount(){}})};
 const page=factory(),host=ctx.document.createElement('div');page.mount(host,{subscribe:()=>()=>{}});await new Promise(r=>setTimeout(r,10));
 const minute=timers.find(t=>t.ms===60000),card=()=>walk(host).find(e=>e.className==='ldt-card');assert.match(text(host),/미국 정규장 · /);
 const before=card();minute.f();assert.equal(card(),before,'글이 같으면 다시 그리지 않음');assert.equal(ticks,1);
 ctx.__t=Date.parse('2026-12-22T21:00:30Z');minute.f();assert.doesNotMatch(text(host),/미국 정규장 · /);assert.match(text(host),/미국 장 후\(마감 전에 받은 값\)/);
 page.unmount();
});
// 실제 기간별 후보 패널까지 함께 띄운다(버튼이 '일반 종목' 왼쪽에 놓이는지 보려고).
function withPanel(prefs,post){
 const r=load(prefs,post);r.ctx.setTimeout=()=>0;r.ctx.clearTimeout=()=>{};
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/top20-period-v1.js'),'utf8'),r.ctx);
 const page=r.factory(),host=r.ctx.document.createElement('div');page.mount(host,{subscribe:()=>()=>{},authenticated:()=>true});
 const view=host.children[0],panel=view.children[0],bar=panel.children.find(e=>e.className==='t2p-bar'),group=bar.children[0],[auto,swap]=group.children;
 return {...r,page,view,panel,bar,group,auto,swap,on:()=>group.children.filter(b=>b.attrs['aria-pressed']==='true').map(b=>b.textContent),cards:()=>walk(view).filter(e=>e.className==='ldt-card').length};
}
const base={mv:2,metric:'turnover',filter:'all',usFilter:'all',layout:'cards',basis:'theme'},wait=()=>new Promise(r=>setTimeout(r,10));
test('시장 버튼은 일반 종목 왼쪽에 둘뿐이고, 한 버튼을 누를 때마다 한국과 미국이 번갈아 바뀌며 기억된다',async()=>{
 const calls=[],t=withPanel({...base,market:'KR'},async a=>{calls.push(a);return payload}),us=()=>calls.filter(a=>a==='usTop').length;
 assert.equal(t.group.attrs['aria-label'],'시장');assert.equal(t.group.children.length,2);
 assert.equal(t.bar.children[1].children[0].textContent,'일반 종목','바로 오른쪽이 일반 종목');
 assert.equal(t.auto.textContent,'자동');assert.equal(t.swap.textContent,'한국 ⇄');assert.deepEqual(t.on(),['한국 ⇄']);assert.match(t.swap.attrs['aria-label'],/누르면 미국으로/);
 assert.ok(!walk(t.view).some(e=>e.tagName==='SELECT'&&e.dataset.pref==='market'),'같은 선택 칸을 두 곳에 두지 않음');
 await wait();assert.equal(us(),0);
 t.swap.listeners.click();await wait();
 assert.equal(us(),1);assert.equal(t.swap.textContent,'미국 ⇄');assert.deepEqual(t.on(),['미국 ⇄']);assert.equal(t.cards(),3);
 assert.equal(JSON.parse(t.store.get('myinvest_leaders_top20_v1')).market,'US');assert.equal(t.page.getStatus().market,'US');
 t.swap.listeners.click();await wait();assert.equal(t.swap.textContent,'한국 ⇄');assert.equal(t.page.getStatus().market,'KR');
 t.swap.listeners.click();await wait();assert.equal(t.page.getStatus().market,'US');assert.equal(us(),1,'받아 둔 목록이 있으면 새로 받지 않음');
 t.page.unmount();
});
test('미국일 때 기간별 후보는 단타·5일·20일만 보이고, 시장 버튼은 같은 자리에 남아 한국으로 돌아올 수 있다',async()=>{
 const asks=[],t=withPanel({...base,market:'US'},async()=>payload);t.ctx.extPost=async a=>{asks.push(a);return {success:false}};await wait();
 const names=()=>t.bar.children.slice(1).filter(e=>!e.hidden).flatMap(e=>e.children.map(b=>b.textContent));
 assert.equal(t.panel.hidden,false);assert.equal(t.panel.className,'t2p');assert.equal(t.bar.children[0],t.group);assert.deepEqual(names(),['일반 종목','주도주','단타','5일','20일']);assert.match(text(t.panel),/미국 전체 순위가 아닙니다/);
 assert.deepEqual(asks.filter(a=>/^krx/.test(a)),[],'미국일 때 한국 후보를 묻지 않음');
 t.swap.listeners.click();await wait();assert.equal(t.bar.children[0],t.group);assert.deepEqual(names(),['일반 종목','ETF','주도주','단타','5일','20일','60일']);assert.equal(t.page.getStatus().market,'KR');assert.ok(asks.includes('krxDayTop'));
 t.swap.listeners.click();await wait();assert.deepEqual(names(),['일반 종목','주도주','단타','5일','20일']);
 t.page.unmount();
});
// 2026-12-14부터 있던 멈춤: 평일 09시 뒤 '전 종목(KRX)' 기준에서 장중 순위를 받지 못하면 그리기와 받기가 쉬지 않고 서로를 불렀다.
test('장중 순위를 받지 못해도 쉬지 않고 되묻지 않아 화면이 굳지 않는다',async()=>{
 for(const fail of [()=>({ok:false,message:'가상 실패'}),()=>{throw Error('가상 끊김')}]){
  const t=load({...base,market:'KR',basis:'krx'},async()=>payload);let n=0;t.ctx.window=t.ctx;t.ctx.__t=Date.parse('2026-12-29T05:00:00Z');
  vm.runInContext('Date=class extends Date{constructor(...a){super(...(a.length?a:[globalThis.__t]))}static now(){return globalThis.__t}}',t.ctx);
  // 고치기 전 코드가 시험을 영영 붙들지 않도록 50번째부터는 답하지 않는다.
  t.ctx.MYInvestKrxStockDailyV1={shared:{load:async()=>({ok:true,tradingDay:'2026-12-28',rows:[],counts:{}}),loadIntradayTop:async()=>{if(++n>50)return new Promise(()=>{});return fail()}}};
  const page=t.factory(),host=t.ctx.document.createElement('div');page.mount(host,{subscribe:()=>()=>{},authenticated:()=>true});await wait();
  assert.ok(n>=1,'장중 순위를 묻는 상황이어야 함');assert.ok(n<=2,'되물은 횟수 '+n);page.unmount();
 }
});
test('자동에서는 지금 보이는 시장을 적고, 시장 버튼을 누르면 반대 시장으로 고정된다',async()=>{
 for(const [at,now,next] of [['2026-12-29T05:00:00Z','한국','US'],['2026-12-29T15:00:00Z','미국','KR']]){
  const t=withPanel({...base,market:'KR'},async()=>payload);t.ctx.window=t.ctx;vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/home-market-policy.js'),'utf8'),t.ctx);t.ctx.__t=Date.parse(at);vm.runInContext('Date=class extends Date{constructor(...a){super(...(a.length?a:[globalThis.__t]))}static now(){return globalThis.__t}}',t.ctx);
  t.auto.listeners.click();assert.deepEqual(t.on(),['자동']);assert.equal(t.swap.textContent,now+' ⇄');assert.match(text(t.view),new RegExp('자동: 지금 '+now+' 목록'));
  t.swap.listeners.click();assert.equal(t.page.getStatus().market,next);assert.deepEqual(t.on(),[(next==='US'?'미국':'한국')+' ⇄']);assert.doesNotMatch(text(t.view),/자동: 지금/);
  t.page.unmount();
 }
});
test('미국 목록을 받지 못했으면 다시 미국으로 바꿀 때 새로 받는다',async()=>{
 let ok=false,n=0;const t=withPanel({...base,market:'US'},async a=>{if(a==='usTop')n++;return ok?payload:{status:'failed',reason:'FORMAT'}});await wait();
 assert.equal(t.cards(),0);const before=n;ok=true;
 t.swap.listeners.click();await wait();assert.equal(n,before,'한국으로 갈 때는 묻지 않음');
 t.swap.listeners.click();await wait();assert.ok(n>before);assert.equal(t.cards(),3);t.page.unmount();
});
test('기간별 후보를 띄우지 못해도 시장 버튼은 화면 맨 처음에 남는다',()=>{
 const {ctx,factory}=load({...base,market:'KR'},async()=>payload),page=factory(),host=ctx.document.createElement('div');page.mount(host,{subscribe:()=>()=>{},authenticated:()=>true});
 assert.equal(host.children[0].children[0].attrs['aria-label'],'시장');page.unmount();
});

test('한국 52주 신고가: 1년이 안 찼으면 배지와 안내에 며칠치인지 적고, 다 차면 52주로 적으며, 예전 중계면 까닭을 적는다',async()=>{
 const run=async value=>{
  const {ctx,factory}=load({mv:2,market:'KR',metric:'turnover',filter:'new52',usFilter:'all',layout:'cards',basis:'theme'},async()=>payload);
  const row=(code,val)=>({code,name:'합성'+code,rate:3,price:1000,vol:val,val});
  ctx.THM=[{name:'가상테마',rows:[row('000010',2e11),row('000020',1e11)]}];ctx.THM_AT=Date.parse('2026-12-30T06:00:00Z');
  ctx.MYInvestStockStoreV1={shared:{leaders:async()=>({...value,map:new (vm.runInContext('Map',ctx))(value.map)}),intraday:async()=>({ok:false}),syncWatch:async()=>{}}};
  const page=factory(),host=ctx.document.createElement('div');page.mount(host,{subscribe:()=>()=>{},authenticated:()=>true});await new Promise(r=>setTimeout(r,10));
  const all=walk(host.children[0]),out={cards:all.filter(e=>e.className==='ldt-card').map(text),say:all.filter(e=>e.className==='ldt-status').map(e=>e.textContent).join(' ')};page.unmount();return out;
 };
 const map=new Map([['000010',{new20:true,new60:true,new52:false}],['000020',{new20:true,new60:true,new52:true}]]),base={ok:true,map,day:'2026-12-30',has52:true};
 let r=await run({...base,storedDays:236});assert.equal(r.cards.length,1);assert.match(r.cards[0],/합성000020.*236일 신고가/);assert.doesNotMatch(r.cards[0],/52주 신고가|60일 신고가/);assert.match(r.say,/52주\(약 245거래일\)에 못 미쳐 저장된 236일 안의 최고가로 판정/);
 r=await run({...base,storedDays:245});assert.match(r.cards[0],/52주 신고가/);assert.doesNotMatch(r.say,/못 미쳐/);
 r=await run({...base,storedDays:245,has52:false,map:new Map([['000010',{new20:true,new60:true,new52:null}]])});assert.equal(r.cards.length,0);assert.match(r.say,/서버가 아직 52주 신고가 값을 보내지 않습니다/);
 // 칸은 왔는데 모두 비어 있으면 '없음'이 아니라 '판정 못 함'이다. 하나라도 판정했으면 정말 없는 것이다.
 r=await run({...base,storedDays:237,map:new Map([['000010',{new20:true,new60:true,new52:null}],['000020',{new20:true,new60:true,new52:null}]])});assert.equal(r.cards.length,0);assert.match(r.say,/52주 신고가를 판정하지 못했습니다/);assert.doesNotMatch(r.say,/맞는 종목이 없습니다|최고가로 판정/);
 r=await run({...base,storedDays:237,map:new Map([['000010',{new20:true,new60:true,new52:false}],['000020',{new20:true,new60:true,new52:null}]])});assert.match(r.say,/선택 조건에 맞는 종목이 없습니다/);
});
test('한국 장중 신고가: 오늘 장이 열린 뒤 받은 값만 장중으로 적고, 확정된 신고가와 나누며, 1년이 안 찼으면 며칠치인지 적는다',async()=>{
 const run=async({now,at,day='2026-12-29',storedDays=236,layout='cards',closed=[],rest=true,live=null})=>{
  const {ctx,factory}=load({mv:2,market:'KR',metric:'turnover',filter:'all',usFilter:'all',layout,basis:live?'krx':'theme'},async()=>payload);
  ctx.__t=Date.parse(now);vm.runInContext('Date=class extends Date{constructor(...a){super(...(a.length?a:[globalThis.__t]))}static now(){return globalThis.__t}}',ctx);
  ctx.MyInvestKrxSavedClosePanel={dayStatus:d=>closed.includes(d)?'closed':'regular',openMinute:d=>d==='2027-01-04'?600:540};
  ctx.__MYINVEST_TEST_NO_AUTOSTART=true;ctx.Intl=Intl;if(rest)vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/market-rest-v1.js'),'utf8'),ctx);
  const row=(code,price)=>({code,name:'합성'+code,rate:3,price,vol:1e8,val:1e11});
  if(live)ctx.MYInvestKrxStockDailyV1={shared:{load:async()=>({ok:true,tradingDay:day,rows:[],counts:{}}),loadIntradayTop:async()=>({ok:true,day:live.slice(0,10),t:live.slice(11,16).replace(':',''),receivedAt:Date.parse(now),rows:[{code:'000010',rate:3,price:1010,value:1e11,observedAt:Date.parse(live)}]})}};
  ctx.THM=[{name:'가상테마',rows:[row('000010',1010),row('000020',990)]}];ctx.THM_AT=Date.parse(at);
  const map=new (vm.runInContext('Map',ctx))([['000010',{new20:true,new60:true,new52:true,h250:1000}],['000020',{new20:false,new60:false,new52:false,h250:1000}]]);
  ctx.MYInvestStockStoreV1={shared:{leaders:async()=>({ok:true,map,day,has52:true,storedDays}),intraday:async()=>({ok:false}),syncWatch:async()=>{}}};
  const page=factory(),host=ctx.document.createElement('div');page.mount(host,{subscribe:()=>()=>{},authenticated:()=>true});await new Promise(r=>setTimeout(r,10));
  const all=walk(host.children[0]),out=all.filter(e=>e.className==='ldt-card'||e.className==='ldt-row').map(text);page.unmount();return out;
 };
 const ten='2026-12-30T10:00:00+09:00',five='2026-12-30T10:05:00+09:00';
 let c=await run({now:five,at:ten});assert.match(c[0],/장중 236일 신고가/);assert.match(c[0].replace('장중 236일 신고가',''),/236일 신고가/);assert.doesNotMatch(c[1],/신고가/);
 c=await run({now:five,at:ten,storedDays:245});assert.match(c[0],/장중 52주 신고가/);
 c=await run({now:five,at:ten,layout:'table'});assert.match(c[0],/장중 236일 신고가/);
 // 쉬는 날을 건너뛴 바로 전 거래일(12월 30일)까지 들어 있으면 1월 4일 10시부터 붙는다. 그보다 옛날이면 그 사이 고가를 모르므로 붙이지 않는다.
 const eve={day:'2026-12-30',closed:['2026-12-31','2027-01-01']},jan={now:'2027-01-04T10:10:00+09:00',at:'2027-01-04T10:06:00+09:00'};
 c=await run({...jan,...eve});assert.match(c[0],/장중 236일 신고가/);
 for(const o of [{...jan,...eve,day:'2026-12-29'},{now:five,at:ten,day:'2026-12-28'},{now:five,at:ten,rest:false}]){c=await run(o);assert.doesNotMatch(c[0],/장중 236일/);assert.match(c[0],/236일 신고가/)}
 // 서버 5분 기록으로 그리는 순위도 같다.
 const rec={now:five,at:ten,live:ten};c=await run(rec);assert.match(c[0],/장중 236일 신고가/);
 for(const day of ['2026-12-28','2026-12-30']){c=await run({...rec,day});if(c.length)assert.doesNotMatch(c[0],/장중 236일/)}
 // 장이 열리기 전 값, 지표 기준일이 이미 오늘, 휴장일, 늦게 여는 날의 9시대는 장중이 아니다.
 for(const o of [{now:five,at:'2026-12-30T08:50:00+09:00'},{now:five,at:ten,day:'2026-12-30'},{now:five,at:ten,closed:['2026-12-30']},{now:'2027-01-04T09:40:00+09:00',at:'2027-01-04T09:30:00+09:00',...eve}]){c=await run(o);assert.doesNotMatch(c[0],/장중 236일/);assert.match(c[0],/236일 신고가/)}
});
test('한국 화면을 며칠 켜 두면: 지표 기준일이 지난 거래일보다 이를 때만 30분 간격으로 다시 받고, 실패해도 있던 값을 지킨다',async()=>{
 const {ctx,factory}=load({mv:2,market:'KR',metric:'turnover',filter:'all',layout:'cards',basis:'theme'},async()=>({success:false}));
 let now=Date.parse('2027-01-05T01:00:00Z'),tick=null,asked=0,last='2027-01-04',give='2027-01-04';const RealDate=Date;
 ctx.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[now]))}static now(){return now}};
 ctx.setInterval=f=>{tick=f;return 1};ctx.clearInterval=()=>{};ctx.MYInvestMarketRestV1={lastDay:()=>last};
 ctx.MYInvestStockStoreV1={shared:{leaders:async()=>{asked++;return give?{ok:true,map:vm.runInContext("new Map([['000010',{new20:true}]])",ctx),storedDays:237,day:give,has52:true}:{ok:false,map:new Map(),storedDays:0,day:null}},intraday:async()=>null,syncWatch:async()=>({})}};
 ctx.THM=[{no:'1',name:'테마가',rate:3,rows:[{code:'000010',name:'가상일',rate:3,val:900,price:1000}],top:[]}];ctx.THM_AT=now;ctx.THM_STATUS={kind:'ready'};
 const page=factory(),host=ctx.document.createElement('div'),go=async min=>{now+=min*60000;tick();await new Promise(r=>setTimeout(r,2))};
 page.mount(host,{subscribe:()=>()=>{},authenticated:()=>true,sectors:async()=>{}});await new Promise(r=>setTimeout(r,5));assert.equal(asked,1);
 await go(600);assert.equal(asked,1,'기준일이 맞으면 오래 켜 두어도 다시 묻지 않음');
 last='2027-01-05';give=null;await go(1);assert.equal(asked,2,'날이 바뀌면 다시 받음');assert.match(text(host),/신고가 판정: KRX 일봉 237일 보관\(기준 2027-01-04\)/,'실패해도 있던 값 유지');
 await go(1);await go(28);assert.equal(asked,2,'30분 안에는 다시 묻지 않음');
 ctx.document.hidden=true;await go(30);assert.equal(asked,2,'화면을 안 볼 때는 묻지 않음');
 ctx.document.hidden=false;give='2027-01-05';await go(1);assert.equal(asked,3);assert.match(text(host),/기준 2027-01-05/);await go(300);assert.equal(asked,3);
 let reply;last='2027-01-06';ctx.MYInvestStockStoreV1.shared.leaders=()=>new Promise(r=>{reply=r});await go(31);assert.equal(typeof reply,'function');
 assert.ok(walk(host).some(e=>e.tagName==='SPAN'&&e.textContent==='20일 신고가'),'다시 받는 동안에도 배지 유지');
 page.unmount();
});
