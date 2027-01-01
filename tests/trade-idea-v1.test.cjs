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
 // 그날 저녁에는 '오늘 깼는지'를 앞선 봉 저점으로 보므로, 다음 날 장 전 값으로 확인한다.
 const p=I.build({symbol:'000010',analysis:analysis(wide),mode:'day',now:kst('2026-12-30T08:00:00')}).plan;
 assert.equal(p.stopBy,'avg');assert.ok(Math.abs(p.stop/p.avg-0.95)<0.002);
});
test('장중 새 시세가 있을 때만 매수 구간이라고 하고, 15분 넘게 묵으면 다음 장에서 다시 보라고 한다',()=>{
 const x=series('2026-12-29',{last:up}),a=analysis(x);
 const top=I.build({symbol:'000010',analysis:a,mode:'swing',now:TEN}).plan,price=top.steps[0].price-10;
 quotes.set('000010',{price,observedAt:TEN-60000,sourceName:'시세'});
 let i=I.build({symbol:'000010',analysis:a,mode:'swing',now:TEN});
 assert.equal(i.live,true);assert.equal(i.state,'zone');assert.equal(i.title,'최근 주도주 · 눌림 1차 구간');assert.match(i.basis,/지금 값 · 10:04/);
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
  stop.add(i.plan.stop);assert.equal(i.plan.stop,L.plan({bars:x.bars,metrics:{},currency:'KRW',mode:'swing',dayHigh:11200,forming:true}).pullback.stop);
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

// 2026-12-30 독립 검토 재현: 어제(12/29) 주도주, 20봉 고점 100,000원, 앞선 10봉 저점 96,100원. 오늘 봉은 진행 중.
const TODAY='2026-12-30';// 앞 시험이 남긴 5분 기록과 섞이지 않게 여기서는 000050을 쓴다.
function fallen(price,{low=price,high=99000,final=false,floor=96100}={}){
 const x=series(TODAY,{base:97000,step:0,w:900,vol:3e6});
 x.bars.forEach((b,i)=>Object.assign(b,{o:97000,h:98000,l:i<29?Math.min(95000,floor):floor,c:97000}));
 Object.assign(x.bars.at(-2),{o:97200,h:100000,l:97000,c:99800});
 Object.assign(x.bars.at(-1),{o:98900,h:high,l:low,c:price});
 return {...x,open:final?[]:[TODAY]};
}
const see=(price,o={},b={})=>{const x=fallen(price,o),now=o.now||TEN;return I.build({symbol:'000050',analysis:analysis(x,{open:x.open,observedAt:now-60000}),mode:'swing',now,...b})};
test('손절: 오늘 저가가 내려가도 10봉 저점과 손절가는 그대로이고, 손절가 아래에서는 매수 구간이 아니다',()=>{
 const first=see(98500);assert.equal(first.plan.stop,96100);assert.equal(first.plan.stopBy,'box');
 for(const price of [96000,94200,91200,89500]){const i=see(price);assert.equal(i.plan.stop,96100,String(price));assert.equal(i.state,'out');assert.match(i.title,/이미 손절가 아래/)}
 // 자세히 표도 같은 계산 결과를 쓴다.
 assert.equal(first.full.pullback.stop,first.plan.stop);
});
test('손절: 오늘 손절가를 한 번 깼으면 다시 올라와도 그날은 매수 구간이 아니고, 마감한 저녁에도 같다. 다음 날에는 새 저점으로 센다',()=>{
 let i=see(96900,{low:95500});assert.equal(i.state,'out');assert.match(i.title,/오늘 손절가를 한 번 깼어요/);assert.equal(i.plan.stop,96100);
 i=see(96900,{low:95500,final:true,now:kst(TODAY+'T18:00:00')});assert.equal(i.state,'out');assert.match(i.title,/오늘 손절가를 한 번 깼어요/);assert.equal(i.plan.stop,96100);
 i=see(96900,{low:95500,final:true,now:kst('2027-01-01T18:00:00')});assert.equal(i.state,'zone');assert.equal(i.plan.stop,95500);assert.equal(i.live,false);
 i=see(96900,{low:96500});assert.equal(i.state,'zone','저점을 지키면 그대로 매수 구간');
});
test('손절: 고점이 오늘 새로 났으면, 고점 앞에 있었을 수 있는 저가만으로 깼다고 하지 않고 모른다고 밝힌다',()=>{
 const x=series(TODAY,{base:10000,step:0,w:50});x.bars.slice(0,-1).forEach(b=>Object.assign(b,{l:9000}));
 Object.assign(x.bars.at(-1),{o:9500,h:11500,l:9450,c:11100});
 const i=I.build({symbol:'000050',analysis:analysis(x,{open:[TODAY],observedAt:TEN-60000}),mode:'day',now:TEN});
 assert.ok(x.bars.at(-1).l<i.plan.stop);assert.equal(i.state,'zone');assert.match(i.why.join(' '),/고점 앞인지 뒤인지/);
 Object.assign(x.bars.at(-1),{l:8950});assert.match(I.build({symbol:'000050',analysis:analysis(x,{open:[TODAY],observedAt:TEN-60000}),mode:'day',now:TEN}).title,/오늘 손절가를 한 번 깼어요/);
});
test('손절: 오늘 봉이 없어 오늘 저가를 모르면 매수 구간에 그 사실을 적는다',()=>{
 const x=fallen(0);x.bars.pop();x.dates.pop();quotes.set('000050',{price:96900,observedAt:TEN-60000});
 const i=I.build({symbol:'000050',analysis:analysis(x),mode:'swing',now:TEN});quotes.clear();
 assert.equal(i.state,'zone');assert.match(i.why.join(' '),/오늘 저가는 아직 몰라요/);assert.equal(i.plan.stop,96100);
});
test('손절: 오늘 봉을 받은 뒤 가격만 15분 넘게 새로 왔으면, 그 뒤 저가는 모른다고 적는다',()=>{
 const x=fallen(97500),build=(seen,price=96900)=>{quotes.set('000050',{price,observedAt:TEN-60000});const i=I.build({symbol:'000050',analysis:analysis(x,{open:x.open,observedAt:seen}),mode:'swing',now:TEN});quotes.clear();return i};
 let i=build(kst(TODAY+'T09:20:00'));assert.equal(i.state,'zone');assert.equal(i.live,true);assert.match(i.why.join(' '),/09:20 뒤 저가는 아직 몰라요\. 손절가를 이미 깼는지 확인하세요/);
 i=build(TEN-10*60000);assert.equal(i.state,'zone');assert.doesNotMatch(i.why.join(' '),/저가는 아직/);
 i=build(null);assert.match(i.why.join(' '),/오늘 저가는 아직 몰라요/);
 // 이미 받은 봉에서 깼으면 봉이 오래됐어도 깬 것으로 둔다.
 const y=fallen(97500,{low:95500});quotes.set('000050',{price:96900,observedAt:TEN-60000});
 i=I.build({symbol:'000050',analysis:analysis(y,{open:y.open,observedAt:kst(TODAY+'T09:20:00')}),mode:'swing',now:TEN});quotes.clear();assert.match(i.title,/오늘 손절가를 한 번 깼어요/);
});
test('손절: 전날 장중에 받아 둔 봉이 남아 있어도 다음 날 오늘 손절가를 깼다고 하지 않는다',()=>{
 const x=series('2026-12-29',{base:97000,step:0,w:900,vol:3e6});x.bars.forEach((b,i)=>Object.assign(b,{o:97000,h:98000,l:i<29?95000:96100,c:97000}));
 Object.assign(x.bars.at(-2),{o:97200,h:100000,l:97000,c:99800});Object.assign(x.bars.at(-1),{o:98900,h:99000,l:95500,c:96900});
 const a=analysis(x,{open:['2026-12-29'],observedAt:kst('2026-12-29T10:00:00')});
 assert.match(I.build({symbol:'000050',analysis:a,mode:'swing',now:kst('2026-12-29T10:01:00')}).title,/오늘 손절가를 한 번 깼어요/,'그날에는 깬 것으로 본다');
 quotes.set('000050',{price:96900,observedAt:TEN-60000});let i=I.build({symbol:'000050',analysis:a,mode:'swing',now:TEN});quotes.clear();
 assert.equal(i.state,'zone');assert.doesNotMatch(i.title+i.why.join(' '),/한 번 깼어요/);assert.match(i.why.join(' '),/오늘 저가는 아직 몰라요/);
 i=I.build({symbol:'000050',analysis:a,mode:'swing',now:kst('2026-12-30T08:00:00')});assert.doesNotMatch(i.title,/오늘 손절가/);
});
test('최근 거래일은 장이 열린 직후 오늘 값이 없을 때도 오늘 앞 5일이고, 6일 전은 보지 않는다',()=>{
 const make=(last,after)=>{const x=series(last),k=x.bars.length-1-after;Object.assign(x.bars[k],up);for(let i=k+1;i<x.bars.length;i++)Object.assign(x.bars[i],{o:11000,h:11050,l:10950,c:11000});return x};
 const at=(x,now,open=[])=>I.build({symbol:'000060',analysis:analysis(x,{open,observedAt:now-60000}),mode:'swing',now}).qualified;
 const OPEN=kst('2026-12-30T09:01:00');
 // 마지막 봉이 어제(12/29)면 어제가 하루 전이다: 4칸 앞이 5일 전, 5칸 앞이 6일 전.
 assert.equal(at(make('2026-12-29',4),OPEN),'recent');assert.equal(at(make('2026-12-29',5),OPEN),null);
 // 오늘 봉이 들어온 뒤와 같은 날을 본다.
 assert.equal(at(make('2026-12-30',5),OPEN,['2026-12-30']),'recent');assert.equal(at(make('2026-12-30',6),OPEN,['2026-12-30']),null);
 // 장이 닫혀 있을 때는 그대로다.
 assert.equal(at(make('2026-12-29',5),EVE),'recent');
});
test('최근 거래일은 마감 전에 받아 둔 전날 봉이 남아 있고 오늘 5분 기록만 새로 왔을 때도 6일 전을 보지 않는다',async()=>{
 const make=after=>{const x=series('2026-12-29'),k=x.bars.length-1-after;Object.assign(x.bars[k],up);for(let i=k+1;i<x.bars.length;i++)Object.assign(x.bars[i],{o:11000,h:11050,l:10950,c:11000});return x};
 const F=['code','name','price','rate','value','v20','h19','hi','t'],S=P.create({now:()=>TEN,post:async()=>({day:TODAY,fields:F,rows:[['000060','마바상사',11000,0,2e10,1e11,11200,11050,'1000']]})});await S.kr({});
 const saved=globalThis.MYInvestLeaderPickV1;globalThis.MYInvestLeaderPickV1={...P,shared:S};
 try{const at=(after,open)=>I.build({symbol:'000060',analysis:analysis(make(after),{open,observedAt:open.length?kst('2026-12-29T10:00:00'):EVE}),mode:'swing',now:TEN}).qualified;
  // 마지막 봉이 어제(12/29)다: 4칸 앞이 5일 전, 5칸 앞이 6일 전. 어제 봉이 마감 전 값이면 그 봉만 빼고 창은 넓히지 않는다.
  assert.equal(at(4,['2026-12-29']),'recent');assert.equal(at(5,['2026-12-29']),null);assert.equal(at(0,['2026-12-29']),null);
  assert.equal(at(4,[]),'recent');assert.equal(at(5,[]),null);assert.equal(at(0,[]),'recent');
 }finally{globalThis.MYInvestLeaderPickV1=saved}
});
test('손절: 저가를 본 시각은 가격 시각이 아니라 지금과 견주고, 손절가가 멀 때 정상으로 늦은 자료에는 경고 대신 어디까지 본 값인지만 적는다',()=>{
 const x=fallen(97500,{floor:92000}),build=(ago,priceAgo)=>{quotes.set('000050',{price:96900,observedAt:TEN-priceAgo*60000});const i=I.build({symbol:'000050',analysis:analysis(x,{open:x.open,observedAt:TEN-ago*60000}),mode:'swing',now:TEN});quotes.clear();assert.equal(i.state,'zone');assert.equal(i.live,true);return i};
 let i=build(15,1);assert.doesNotMatch(i.why.join(' ')+i.basis,/저가는/);
 for(const [ago,priceAgo] of [[16,1],[25,1],[30,15]]){i=build(ago,priceAgo);assert.doesNotMatch(i.why.join(' '),/저가는/);assert.match(i.basis,/ · 오늘 저가는 09:\d\d까지 본 값$/)}
 // 가격이 14분 전, 봉이 31분 전이면 둘 사이는 17분이지만 지금부터는 31분이다. 가격이 언제 것이든 같은 말을 한다.
 for(const priceAgo of [1,14]){i=build(31,priceAgo);assert.match(i.why.join(' '),/09:34 뒤 저가는 아직 몰라요\. 손절가를 이미 깼는지 확인하세요/);assert.doesNotMatch(i.basis,/저가는/)}
});
test('손절: 가격이 손절가 위 1% 안이면 오늘 저가를 본 지 15분만 지나도 바로 확인하라고 적는다',()=>{
 const x=fallen(97500),build=(ago,price)=>{quotes.set('000050',{price,observedAt:TEN-60000});const i=I.build({symbol:'000050',analysis:analysis(x,{open:x.open,observedAt:TEN-ago*60000}),mode:'swing',now:TEN});quotes.clear();return i};
 // 손절가는 96,100원, 그 1% 위는 97,061원이다. 1차 가격(97,000원)까지가 모두 그 안이다.
 let i=build(15,96900);assert.equal(i.state,'zone');assert.equal(i.plan.stop,96100);assert.doesNotMatch(i.why.join(' ')+i.basis,/저가는/);
 for(const ago of [16,25,30])for(const price of [96110,96900]){i=build(ago,price);assert.equal(i.state,'zone');assert.equal(i.plan.stop,96100);assert.match(i.why.join(' '),/09:\d\d 뒤 저가는 아직 몰라요\. 손절가를 이미 깼는지 확인하세요/);assert.doesNotMatch(i.basis,/저가는/)}
 // 경계: 손절가가 95,900원이면 1% 위는 96,859원이다.
 const y=fallen(97500,{floor:95900}),at=price=>{quotes.set('000050',{price,observedAt:TEN-60000});const i=I.build({symbol:'000050',analysis:analysis(y,{open:y.open,observedAt:TEN-20*60000}),mode:'swing',now:TEN});quotes.clear();assert.equal(i.plan.stop,95900);return i};
 i=at(96850);assert.match(i.why.join(' '),/저가는 아직 몰라요/);i=at(96870);assert.doesNotMatch(i.why.join(' '),/저가는/);assert.match(i.basis,/오늘 저가는 09:45까지 본 값$/);
});
test('손절: 장이 끝난 뒤에도 봉이 오전 것이면 그 뒤 저가를 모른다고 적고, 마감까지 본 봉과 다음 날 장 전에는 적지 않는다',()=>{
 const x=fallen(96900,{low:96500,floor:92000}),build=(seen,now,open=x.open)=>I.build({symbol:'000050',analysis:analysis(x,{open,observedAt:seen}),mode:'swing',now}),NIGHT=kst(TODAY+'T18:00:00');
 let i=build(TEN-5*60000,NIGHT);assert.equal(i.state,'zone');assert.match(i.title,/다음 장에서 다시 확인/);assert.match(i.why.join(' '),/10:00 뒤 저가는 아직 몰라요/);
 i=build(kst(TODAY+'T15:30:00'),NIGHT);assert.doesNotMatch(i.why.join(' ')+i.basis,/저가는/);
 i=build(kst(TODAY+'T15:10:00'),NIGHT);assert.doesNotMatch(i.why.join(' '),/저가는/);assert.match(i.basis,/오늘 저가는 15:10까지/);
 // 마감이 확인된 봉은 받은 시각이 없어도 그날 저가를 끝까지 본 것이다.
 i=build(null,NIGHT,[]);assert.doesNotMatch(i.why.join(' ')+i.basis,/저가는/);
 i=build(TEN-5*60000,kst('2026-12-31T08:00:00'));assert.doesNotMatch(i.why.join(' ')+i.basis,/저가는/);
});
test('매도: +3% 절반은 1차만 샀을 때와 다 샀을 때를 나눠 적고, 1차만 산 사람에게 산 값보다 싼 매도가만 보이지 않는다',()=>{
 const p=L.split(100000,80000,'KRW');assert.deepEqual(p.steps.map(s=>s.price),[97000,94000,91000]);assert.deepEqual([p.steps[0].takeHalf,p.takeHalf],[99900,96800]);
 const row=I.lines({plan:{...p,base:100000,target:100000},rules:L.RULES,currency:'KRW',mode:'swing',time:{}}).find(r=>r[0]==='매도');
 assert.match(row[1],/1차만 샀다면 99,900원/);assert.match(row[1],/3차까지 샀다면 96,800원/);assert.match(row[1],/전고점 100,000원/);
 const one=L.split(100000,96000,'KRW');assert.equal(one.steps.length,1);
 const only=I.lines({plan:{...one,base:100000,target:100000},rules:L.RULES,currency:'KRW',mode:'swing',time:{}}).find(r=>r[0]==='매도');assert.match(only[1],/99,900원에 절반/);assert.doesNotMatch(only[1],/샀다면/);
});
test('매도: +3% 절반이 전고점과 같은 값이면 한 줄로 합친다',()=>{
 const p=L.split(1,0.95,'USD');assert.equal(p.steps[0].takeHalf,1);
 const row=I.lines({plan:{...p,base:1,target:1},rules:L.RULES,currency:'USD',mode:'swing',time:{}}).find(r=>r[0]==='매도');
 assert.equal((row[1].match(/1 USD/g)||[]).length,1,row[1]);assert.match(row[1],/모두/);
});
test('제목: 조건 충족은 지금 네 조건을 채운 종목에만 쓰고, 최근 주도주와 오늘 고점에서 밀린 종목은 따로 적는다',()=>{
 const x=series(TODAY,{base:10000,step:0,w:50});Object.assign(x.bars.at(-2),{o:10000,h:11000,l:9950,c:10950});Object.assign(x.bars.at(-1),{o:10900,h:10900,l:9960,c:9980,v:1e6});
 let i=I.build({symbol:'000050',analysis:analysis(x,{observedAt:kst('2026-12-31T20:00:00')}),mode:'swing',now:kst('2026-12-31T20:00:00')});
 assert.equal(i.met,0);assert.equal(i.qualified,'recent');assert.match(i.title,/^최근 주도주 · /);assert.doesNotMatch(i.title,/조건 충족/);
 i=see(96900,{low:96500});assert.equal(i.title,'최근 주도주 · 눌림 1차 구간');
 const y=series(TODAY,{base:10000,step:0,w:50});Object.assign(y.bars.at(-1),{o:10100,h:11500,l:10050,c:11100});
 i=I.build({symbol:'000050',analysis:analysis(y,{open:[TODAY],observedAt:TEN-60000}),mode:'day',now:TEN});
 assert.equal(i.qualified,'pulled');assert.match(i.title,/^오늘 고점에서 눌림 · 1차 구간/);assert.match(i.why[0],/거래대금은 지금 값/);assert.doesNotMatch(i.why[0],/조건을 채운 뒤/);
});
test('조건 표시는 새로 온 가격으로 다시 보고, 앞선 거래대금 값의 시각을 적는다',()=>{
 const x=series(TODAY,{last:up});Object.assign(x.bars.at(-2),{o:10500,l:10470,c:10500});const a=analysis(x,{open:[TODAY],observedAt:TEN-8*60000});
 assert.equal(I.build({symbol:'000050',analysis:a,mode:'day',now:TEN}).leader,true);
 quotes.set('000050',{price:10800,observedAt:TEN-60000});const i=I.build({symbol:'000050',analysis:a,mode:'day',now:TEN});quotes.clear();
 assert.equal(i.leader,false);assert.equal(i.qualified,'pulled');assert.match(i.conds.find(c=>c.key==='gapDay').text,/-3\.6%/);assert.match(i.condNote,/거래대금은 09:57/);
});
test('최근 5거래일 규칙은 한 곳에서만 끄고 켠다',()=>{
 assert.equal(P.RECENT_DAYS,5);const read=n=>fs.readFileSync(path.join(__dirname,'..',n),'utf8');
 assert.match(read('js/leader-pick-v1.js'),/const RECENT_DAYS=5/);assert.doesNotMatch(read('js/trade-idea-v1.js'),/5거래일/);
 const src=read('js/leader-pick-v1.js').replace('const RECENT_DAYS=5','const RECENT_DAYS=0'),m={exports:{}};
 new Function('module','require','globalThis',src)(m,n=>require(path.join(__dirname,'../js',n)),{MYInvestLeaderRadarV1:L});const off=m.exports;assert.equal(off.RECENT_DAYS,0);assert.doesNotMatch(off.METHOD.join(' '),/거래일 안에/);
 const saved=globalThis.MYInvestLeaderPickV1;globalThis.MYInvestLeaderPickV1=off;
 try{const i=see(96900,{low:96500});assert.equal(i.state,'out');assert.doesNotMatch(i.why.join(' '),/거래일에도/);assert.doesNotMatch(I.METHOD.join(' '),/거래일 안에/)}finally{globalThis.MYInvestLeaderPickV1=saved}
});
test('종목마다 자기 기록 시각을 쓴다: 09:10 뒤로 끊긴 종목은 10:06에 지금 값이 아니고 홈·TOP20 주도주에서도 뺀다',async()=>{
 const F=['code','name','price','rate','value','v20','h19','hi','t'],S=P.create({now:()=>kst(TODAY+'T10:06:00'),post:async()=>({day:TODAY,fields:F,rows:[['000010','가나전자',11150,3.5,3e11,1e11,10800,11200,'0910'],['000030','다라화학',11150,2.5,2e11,1e11,10800,11200,'1005']]})});
 const v=await S.kr({});assert.deepEqual(v.leaders.map(x=>x.code),['000030']);assert.equal(v.behind,1);assert.match(P.countText(v),/15분 넘게 늦어 뺀 종목 1개/);assert.equal(v.all.get('000010').t,'0910');
 const saved=globalThis.MYInvestLeaderPickV1,now=kst(TODAY+'T10:06:00');globalThis.MYInvestLeaderPickV1={...P,shared:S};
 try{const x=series(TODAY,{last:up}),a=analysis(x,{open:[TODAY],observedAt:now-60*60000});
  const old=I.build({symbol:'000010',analysis:a,mode:'day',now}),ok=I.build({symbol:'000030',analysis:a,mode:'day',now});
  assert.equal(old.live,false);assert.match(old.basis,/09:10 5분 기록 · 오래된 값/);assert.equal(ok.live,true);assert.match(ok.basis,/지금 값 · 10:05/);
  assert.equal(I.pickOf('000010').t,'0910');assert.equal(I.pickOf('000010').leader,false);
  // 더 새로운 일봉이 있으면 끊긴 종목은 일봉으로 본다.
  assert.match(I.build({symbol:'000010',analysis:{...a,observedAt:now-60000},mode:'day',now}).basis,/지금 값 · 10:05 일봉/);
 }finally{globalThis.MYInvestLeaderPickV1=saved}
});
test('1월 첫 거래일은 10시에 열므로 단타 판단은 10:50~11:00이다. 정리 시각은 그대로',()=>{
 require('../js/kr-completed-session-calendar-v1.js');require('../js/krx-saved-close-panel.js');
 const had=!!globalThis.MyInvestKrxSavedClosePanel;assert.ok(had);
 const c=I.clock('KR',kst('2027-01-04T10:30:00'));assert.deepEqual([c.from,c.to,c.done,c.open,c.early],['10:50','11:00','15:20',true,true]);
 assert.equal(I.clock('KR',kst('2027-01-04T10:55:00')).early,false);assert.equal(I.clock('KR',kst('2027-01-04T09:55:00')).open,false);
 assert.deepEqual([I.clock('KR',kst('2027-01-05T09:40:00')).from,I.clock('KR',kst('2027-01-05T09:50:00')).early],['09:50',false]);
 assert.equal(L.session(kst('2027-01-04T09:55:00')).phase.key,'auction');const s=L.session(kst('2027-01-04T10:55:00'));assert.equal(s.phase.key,'decide');assert.match(s.phase.tip,/10:50~11:00/);
 assert.equal(L.session(kst('2027-01-05T09:55:00')).phase.key,'decide');
});
test('보유 줄에는 알림에 넣은 손절가와 따로라고 적는다',()=>{
 const doc={createElement:t=>({tag:t,children:[],dataset:{},textContent:'',append(...a){this.children.push(...a)},addEventListener(){}})},all=n=>[n.textContent,...n.children.flatMap(all)].join(' ');
 const i=see(98500,{},{holdings:[{quantity:1,avgPrice:98000,currency:'KRW'}]}),text=all(I.render(doc,i));
 assert.match(text,/알림에 넣은 손절가와는 따로/);
 const y=series(TODAY,{base:10000,step:0,w:50});y.bars.slice(0,-1).forEach(b=>Object.assign(b,{l:9000}));Object.assign(y.bars.at(-1),{h:11500});
 const more=L.renderPlan(doc,L.plan({bars:y.bars,currency:'KRW',mode:'day',forming:true}));assert.match(all(more),/1차만 샀다면/);assert.match(all(more),/3차까지 샀다면/);
 assert.doesNotMatch(all(L.renderPlan(doc,i.full)),/샀다면/,'한 단계뿐이면 나누지 않는다');
});
