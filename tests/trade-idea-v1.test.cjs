'use strict';
// 매매 제안: 지어낸 일봉·시세로 상태 글, 손절가, 오래된 값 처리와 화면 사이 판정이 같은지를 확인한다.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const quotes=new Map();
globalThis.MYInvestQuoteHubV1={read:k=>quotes.get(k)||null,subscribe:()=>()=>{}};
globalThis.MYInvestMarketHolidays=require('../js/calendar-market-holidays.js');
const P=globalThis.MYInvestLeaderPickV1=require('../js/leader-pick-v1.js');
const L=globalThis.MYInvestLeaderRadarV1=require('../js/leader-radar-v1.js');
const I=require('../js/trade-idea-v1.js'),W=require('../js/today-watch-v1.js');
const kst=s=>Date.parse(s+'+09:00');
// 평일만 이어지는 일봉 40개. 마지막 봉은 opts로 정한다.
function series(lastDay,{base=10000,last={},vol=2e7,step=20,w=30}={}){
 const dates=[],d=new Date(lastDay+'T00:00:00Z');while(dates.length<40){if(d.getUTCDay()%6)dates.unshift(d.toISOString().slice(0,10));d.setUTCDate(d.getUTCDate()-1)}
 const bars=dates.map((day,i)=>{const c=base+i*step;return {t:Date.parse(day+'T00:00:00Z'),o:c-w/3,h:c+w,l:c-w,c,v:vol}});
 Object.assign(bars.at(-1),last);return {bars,dates};
}
const analysis=(x,o={})=>({bars:x.bars,metrics:{},currency:'KRW',observedAt:kst('2026-12-29T20:00:00'),sessionProof:{status:'ready',dates:x.dates,openDates:o.open||[]},...o});
const up={o:10800,h:11200,l:10790,c:11150};
const EVE=kst('2026-12-29T20:00:00'),TEN=kst('2026-12-30T10:05:00');

test('마감 뒤에는 조건을 채워도 마감 기준으로 적고, 지금 사라는 말을 쓰지 않는다',()=>{
 const x=series('2026-12-29',{last:up});
 for(const mode of ['day','swing']){
  const i=I.build({symbol:'000010',analysis:analysis(x),mode,now:EVE});
  assert.equal(i.state,'wait');assert.equal(i.leader,true);assert.equal(i.live,false);
  assert.match(i.basis,/12\/29 마감 기준 일봉/);assert.doesNotMatch(i.title+i.why.join(''),/지금/);assert.equal(i.met,4);
 }
});
test('손절은 10봉 저점과 산 값 평균 −5% 중 높은 값이고, 매수 가격은 모두 손절보다 높다',()=>{
 const x=series('2026-12-29',{last:up});
 for(const mode of ['day','swing']){
  const p=I.build({symbol:'000010',analysis:analysis(x),mode,now:EVE}).plan,box=Math.min(...x.bars.slice(-10).map(b=>b.l));
  assert.ok(p.stop>=box);assert.ok(p.steps.length&&p.steps.every(s=>s.price>p.stop));
  assert.ok(p.stop>=p.avg*0.95-10);assert.equal(p.stopBy,p.stop===box||Math.abs(p.stop-box)<=10?'box':'avg');
  assert.ok(p.takeHalf>p.avg&&p.target>=p.base*0.999);
 }
 const wide=series('2026-12-29',{last:{o:10700,h:11200,l:9000,c:11150}});
 const p=I.build({symbol:'000010',analysis:analysis(wide),mode:'day',now:EVE}).plan;
 assert.equal(p.stopBy,'avg');assert.ok(Math.abs(p.stop/p.avg-0.95)<0.002);
});
test('장중 새 시세가 있을 때만 매수 구간이라고 하고, 15분 넘게 묵으면 다음 장에서 다시 보라고 한다',()=>{
 const x=series('2026-12-29',{last:up}),a=analysis(x);
 const top=I.build({symbol:'000010',analysis:a,mode:'swing',now:TEN}).plan,price=top.steps[0].price-10;
 quotes.set('000010',{price,observedAt:TEN-60000,sourceName:'시세'});
 let i=I.build({symbol:'000010',analysis:a,mode:'swing',now:TEN});
 assert.equal(i.live,true);assert.equal(i.state,'zone');assert.match(i.title,/1차 매수 구간/);assert.match(i.basis,/지금 값 · 10:04/);
 quotes.set('000010',{price,observedAt:TEN-16*60000});
 i=I.build({symbol:'000010',analysis:a,mode:'swing',now:TEN});
 assert.equal(i.live,false);assert.match(i.title,/다음 장에서 다시 확인/);assert.match(i.basis,/오래된 값/);
 quotes.set('000010',{price});// 언제 값인지 모르면 쓰지 않는다
 i=I.build({symbol:'000010',analysis:a,mode:'swing',now:TEN});assert.equal(i.price,x.bars.at(-1).c);assert.equal(i.live,false);
 quotes.set('000010',{price:top.stop-10,observedAt:TEN-60000});
 assert.match(I.build({symbol:'000010',analysis:a,mode:'swing',now:TEN}).title,/이미 손절가 아래/);
 quotes.clear();
});
test('장중인데 오늘 기록이 없으면 단타는 지난 거래일 판정으로 권하지 않고, 스윙은 언제 채웠는지 날짜를 밝힌다',()=>{
 const a=analysis(series('2026-12-29',{last:up})),d=I.build({symbol:'000010',analysis:a,mode:'day',now:TEN}),s=I.build({symbol:'000010',analysis:a,mode:'swing',now:TEN});
 assert.equal(d.state,'hold');assert.match(d.title,/오늘 값을 아직/);assert.match(s.why[0],/12\/29에 주도주 조건/);
});
test('단타는 09:50 전과 14:30 뒤에는 새로 사라고 하지 않는다',()=>{
 const x=series('2026-12-30',{last:up}),at=(t)=>{const now=kst('2026-12-30T'+t+':00');return I.build({symbol:'000010',analysis:analysis(x,{open:['2026-12-30'],observedAt:now-60000}),mode:'day',now})};
 assert.match(at('09:20').title,/판단 시간 전 · 09:50/);assert.equal(at('10:00').state,'wait');
 assert.equal(at('14:31').state,'closed');assert.match(at('14:31').why.join(' '),/15:20 전에 정리/);
});
test('미국은 미국장 시간으로 한국 시각을 적고, 휴장일과 일찍 닫는 날을 지킨다',()=>{
 const c=I.clock('US',kst('2026-12-30T00:00:00'));
 assert.deepEqual([c.open,c.from,c.to,c.done,c.note],[true,'00:20','00:30','05:50','한국 시각']);
 const s=I.clock('US',Date.parse('2026-07-15T14:00:00Z'));assert.deepEqual([s.from,s.done],['23:20','04:50']);
 assert.equal(I.clock('US',Date.parse('2026-12-25T16:00:00Z')).open,false);
 const half=I.clock('US',Date.parse('2026-12-24T16:00:00Z'));assert.deepEqual([half.open,half.done],[true,'02:50']);
 assert.equal(I.clock('US',Date.parse('2026-12-26T16:00:00Z')).open,false);
 const x=series('2026-12-29',{base:100,step:.2,w:.3,vol:2e7,last:{o:108,h:112,l:107.9,c:111.5}});
 const i=I.build({symbol:'AAPL',analysis:analysis(x,{currency:'USD'}),mode:'day',now:Date.parse('2026-12-29T22:00:00Z')});
 assert.equal(i.leader,true);assert.match(I.lines(i)[0][2],/00:20~00:30\(한국 시각\)/);assert.match(I.lines(i)[1][1],/\d USD/);
});
test('ETF·조건 못 미침·모르는 값·짧은 일봉을 까닭과 함께 가른다',()=>{
 const x=series('2026-12-29',{last:up});
 globalThis.EXT_MASTER={byCode:new Map([['000020',{type:'ETF'}]])};
 assert.match(I.build({symbol:'000020',analysis:analysis(x),now:EVE}).title,/ETF/);delete globalThis.EXT_MASTER;
 const flat=I.build({symbol:'000010',analysis:analysis(series('2026-12-29')),now:EVE});
 assert.equal(flat.state,'out');assert.match(flat.why.join(' '),/등락률 2% 이상에 못 미침/);
 const none=series('2026-12-29',{last:{...up,v:0}}),h=I.build({symbol:'000010',analysis:analysis(none),mode:'day',now:EVE});
 assert.equal(h.state,'hold');assert.match(h.title,/거래대금/);
 assert.equal(I.build({symbol:'000010',analysis:{bars:x.bars.slice(-5)}}).state,'none');
 assert.equal(I.build({symbol:'000010',analysis:null}).state,'none');
});
test('스윙은 최근 5거래일 안의 주도주도 눌림 대상으로 보고, 단타와 6거래일 전은 보지 않는다',()=>{
 const make=after=>{const x=series('2026-12-29'),k=x.bars.length-1-after;
  Object.assign(x.bars[k],up);for(let i=k+1;i<x.bars.length;i++)Object.assign(x.bars[i],{o:11000,h:11050,l:10950,c:11000});return x};
 const s=I.build({symbol:'000010',analysis:analysis(make(3)),mode:'swing',now:EVE});
 assert.equal(s.qualified,'recent');assert.match(s.why[0],/12\/24에 주도주/);
 assert.equal(I.build({symbol:'000010',analysis:analysis(make(3)),mode:'day',now:EVE}).state,'out');
 assert.equal(I.build({symbol:'000010',analysis:analysis(make(7)),mode:'swing',now:EVE}).state,'out');
});
test('보유 종목 손절은 홈 오늘 볼 것과 같은 평단 −5%이고, 여러 계좌는 수량으로 평균한다',()=>{
 const h=(quantity,avgPrice)=>({code:'000010',name:'예시',market:'domestic',currency:'KRW',quantity,avgPrice,currentPrice:9500});
 const x=series('2026-12-29'),i=I.build({symbol:'000010',analysis:analysis(x),now:EVE,holdings:[h(10,10000),h(30,9600)]});
 assert.equal(i.owned.avg,9700);assert.ok(Math.abs(i.owned.stop-9215)<=10);
 const one=I.build({symbol:'000010',analysis:analysis(x),now:EVE,holdings:[h(10,10000)]});
 assert.equal(one.owned.stop,W.watch([h(10,10000)]).near[0].stop);assert.equal(L.RULES.stopLoss,W.STOP_PCT);
});
test('복기에서 견주는 눌림·익절·손절 숫자가 제안과 같다',async()=>{
 const {PLAN}=await import('../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/review-notes.mjs');
 assert.deepEqual([...PLAN.pull],[...L.RULES.pullback].map(Math.abs));assert.equal(PLAN.take,L.RULES.takeHalf);assert.equal(PLAN.stop,L.RULES.stopLoss);
});
test('홈·TOP20·산업테마·투자 전략에서 같은 종목의 판정과 손절가가 같고, 새로 조회하지 않는다',async()=>{
 const x=series('2026-12-30',{last:up});let asked=0;
 globalThis.extPost=async()=>{asked++;return {day:'2026-12-30',fields:['code','name','price','rate','value','v20','h19','hi','t'],
  rows:[['000010','가나전자',11150,3.5,3e11,1e11,10800,11200,'1000'],['000030','다라화학',9500,2.5,2e11,1e11,10800,10500,'1000']]}};
 const home=await P.shared.kr({themes:[]});assert.equal(asked,1);
 const now=kst('2026-12-30T10:02:00'),a=analysis(x,{open:['2026-12-30'],observedAt:now-60000});
 const stop=new Set();
 for(const from of ['home','top20','industry','candidate']){
  const pick=I.pickOf('000010'),i=I.build({symbol:'000010',analysis:a,mode:'swing',now});
  assert.equal(i.leader,home.all.get('000010').leader);assert.equal(pick.leader,true);assert.equal(pick.conds,'yyyy');
  assert.match(I.origin({from,pick}),new RegExp('^'+I.FROM[from]+'에서 고름 · 주도주 1번째 · 조건 4개 중 4개 충족'));
  stop.add(i.plan.stop);assert.equal(i.plan.stop,L.plan({bars:x.bars,metrics:{},currency:'KRW',mode:'swing',dayHigh:11200}).pullback.stop);
 }
 assert.equal(stop.size,1);assert.equal(asked,1);
 // 홈에서 뺀 종목은 여기서도 뺀다(일봉만 보면 조건을 채워도).
 assert.equal(home.all.get('000030').leader,false);assert.notEqual(I.build({symbol:'000030',analysis:a,mode:'day',now}).state,'wait');
 delete globalThis.extPost;
});
test('화면 코드는 판정·손절 계산을 따로 갖지 않고 같은 카드를 쓰며, 카드는 조회·저장을 하지 않는다',()=>{
 const read=n=>fs.readFileSync(path.join(__dirname,'..',n),'utf8');
 for(const n of ['js/page-strategy.js','js/page-stocks.js'])assert.match(read(n),/MYInvestTradeIdeaV1\?\.panel\?\.\(document/);
 const src=read('js/trade-idea-v1.js');assert.doesNotMatch(src,/fetch\(|extPost|getTxt|getJSON|localStorage|sessionStorage|shared\.(kr|us)\(/);
 const html=read('index.html');for(const n of ['leader-rule-v1','leader-pick-v1','leader-radar-v1'])assert.ok(html.indexOf(n+'.js')>0&&html.indexOf('trade-idea-v1.js')>html.indexOf(n+'.js'),n);
});
