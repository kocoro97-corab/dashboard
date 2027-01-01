'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {model,layout,position,color}=require('../js/portfolio-risk-v1.js');
const row=(name,valueKrw,avg,cur,o={})=>({name,code:name,market:'domestic',currency:'KRW',valueKrw,profitKrw:valueKrw-avg*valueKrw/cur,returnPct:(cur/avg-1)*100,avgPrice:avg,currentPrice:cur,verified:true,...o});

test('concentration shares and effective holdings',()=>{
 const m=model({complete:true,combined:[row('A',500,100,110),row('B',300,100,90),row('C',200,100,100)]});
 assert.equal(m.total,1000);assert.equal(m.concentration.top1,0.5);assert.equal(m.concentration.top3,1);
 assert.equal(m.concentration.effectiveN.toFixed(3),(1/(0.25+0.09+0.04)).toFixed(3));
 assert.equal(m.signals.concentrated,2);assert.deepEqual(m.concentration.over.map(r=>r.label),['A','B']);
 assert.equal(m.market.domestic,1);
});

test('stop/target states and risk ordering',()=>{
 assert.equal(position({avgPrice:100,currentPrice:92}).state,'stop');
 assert.equal(position({avgPrice:100,currentPrice:96}).state,'below');
 assert.equal(position({avgPrice:100,currentPrice:120}).state,'target');
 assert.equal(position({avgPrice:100,currentPrice:null}).state,'unknown');
 const m=model({combined:[row('UP',100,100,120),row('DOWN',100,100,90),row('NEAR',100,100,97),row('X',100,100,100,{currentPrice:null})]});
 assert.deepEqual(m.risk.map(r=>r.label),['DOWN','NEAR','UP','X']);
 assert.equal(m.signals.stop,1);assert.equal(m.signals.target,1);assert.equal(m.signals.unknown,1);
 assert.equal(m.complete,false);
});

test('zero, negative and missing values are excluded; empty is not judged',()=>{
 const m=model({combined:[row('Z',0,100,100),{name:'N',valueKrw:null,verified:false}]});
 assert.equal(m.count,0);assert.equal(m.total,null);assert.equal(m.concentration.effectiveN,null);assert.equal(m.market,null);
 assert.equal(m.signals.unknown,1);
});

test('treemap boxes tile the full area proportionally',()=>{
 const boxes=layout([{value:50},{value:30},{value:20}]);
 assert.equal(boxes.length,3);
 const area=boxes.reduce((a,b)=>a+b.w*b.h,0);assert.ok(Math.abs(area-10000)<1e-6);
 assert.ok(Math.abs(boxes[0].w*boxes[0].h-5000)<1e-6);
 for(const b of boxes){assert.ok(b.x>=0&&b.y>=0&&b.x+b.w<=100+1e-9&&b.y+b.h<=100+1e-9)}
});

test('colour scale: gain green, loss red, unknown grey',()=>{
 assert.match(color(20),/^rgb\(22,150,90\)$/);assert.match(color(-20),/^rgb\(190,45,55\)$/);assert.equal(color(null),'#3a4658');
});

test('position distribution buckets and value-weighted pnl',()=>{
 const m=model({combined:[row('L',100,100,80),row('S',300,100,95),row('G',100,100,120),row('U',100,100,100,{currentPrice:null})]});
 assert.deepEqual(m.distribution.map(b=>b.count),[1,0,1,0,0,1]);
 assert.equal(m.unknownPosition,1);
 assert.equal(m.weightedPnl.toFixed(3),((-20*100+-5*300+20*100)/500).toFixed(3));
});

test('현재가 기준 안내: 관측·조회 시각 종목 수와 가장 이른 조회 시각(한국 시각)',()=>{
 const R=require('../js/portfolio-risk-v1.js');
 const rows=[{currentPrice:10,priceBasis:'observed',priceAt:'2026-12-16T06:30:00.000Z'},{currentPrice:10,priceBasis:'received',priceAt:'2026-12-16T13:06:01.000Z'},{currentPrice:10,priceBasis:'received',priceAt:'2026-12-16T12:00:00.000Z'},{currentPrice:null,priceBasis:null,priceAt:null}];
 assert.equal(R.priceBasisNote(rows),'현재가 기준: 시세 관측 1종목 · 조회해 받은 시각 기준 2종목(가장 이른 12/16 21:00)');
 assert.equal(R.priceBasisNote([{currentPrice:null}]),null);
 const snap={complete:true,combined:[{identity:'KR:900010',name:'합성',code:'900010',market:'domestic',currency:'KRW',valueKrw:100,avgPrice:10,currentPrice:9.6,priceBasis:'received',priceAt:'2026-12-16T13:06:01.000Z',verified:true}]};
 const m=R.model(snap);assert.equal(m.holdings[0].state,'below');assert.equal(m.holdings[0].priceBasis,'received');assert.equal(m.signals.unknown,0);
});

test('극단값(현재가가 평단의 1/5 미만·10배 초과)은 판정을 그대로 두고 확인 표시만 붙인다',()=>{
 const R=require('../js/portfolio-risk-v1.js');
 const row=(name,avgPrice,currentPrice,returnPct,currency='KRW',valueKrw=100)=>({identity:'KR:'+name,name,code:name,market:currency==='KRW'?'domestic':'overseas',currency,valueKrw,avgPrice,currentPrice,returnPct,verified:true});
 const snap={complete:true,combined:[row('900010',100000,1000,null),row('900020',1000,1300,0),row('900030',1000,2160,100),row('900040',100,90,5,'USD'),row('900050',1000,900,-10),row('900060',1000,9000,null),row('900070',1000,11000,null),row('900080',50000,7000,null)]};
 const m=R.model(snap),by=Object.fromEntries(m.holdings.map(h=>[h.code,h]));
 assert.equal(by['900010'].state,'stop','−99%도 손절선 도달로 판정');assert.equal(by['900010'].extreme,true);assert.ok(Math.abs(by['900010'].pnlPct+99)<1e-9);
 assert.equal(by['900080'].state,'stop');assert.equal(by['900080'].extreme,true,'−85% 손실은 판정하고 확인 표시');
 assert.equal(by['900020'].state,'target','상한가 30%는 그대로 목표 도달');assert.equal(by['900020'].extreme,false);
 assert.equal(by['900030'].state,'target','큰 수익 종목도 그대로');
 assert.equal(by['900040'].state,'stop','해외 외화 기준 −10%는 원화 손익률과 상관없이 손절선 도달');
 assert.equal(by['900050'].state,'stop');assert.equal(by['900060'].extreme,false);assert.equal(by['900070'].state,'target');assert.equal(by['900070'].extreme,true);
 assert.equal(m.signals.extreme,3);assert.equal(m.signals.stop,4);assert.equal(m.risk[0].code,'900010','손절 중 가장 깊은 종목이 맨 위');
 assert.equal(m.unknownPosition,0);assert.equal(m.distribution.reduce((a,b)=>a+b.count,0),8,'극단값도 분포에 포함');
 assert.ok(Math.abs(by['900050'].stopPrice-930)<1e-9);assert.ok(Math.abs(by['900050'].targetPrice-1150)<1e-9);
});
const fakeDoc=()=>{class El{constructor(t){this.tagName=t;this.children=[];this.className='';this.style={};this.dataset={};this.textContent='';this.attrs={};this.on={}}append(...c){this.children.push(...c)}replaceChildren(...c){this.children=[...c]}addEventListener(k,f){this.on[k]=f}setAttribute(k,v){this.attrs[k]=v}get isConnected(){return true}}
 const doc={createElement:t=>new El(t)},target=new El('div');target.ownerDocument=doc;return target};
const walk=t=>{const all=[];(function w(e){all.push(e);for(const c of e.children||[])if(c&&typeof c==='object')w(c)})(t);return all};
test('위험표: thead·keep-rows, 열을 숨기지 않고 가로 스크롤, 가격 열, 큰 손실에 확인 표시 없음',()=>{
 const R=require('../js/portfolio-risk-v1.js'),target=fakeDoc();
 const snap={complete:true,combined:[{identity:'KR:900010',name:'합성',code:'900010',market:'domestic',currency:'KRW',valueKrw:100,avgPrice:100000,currentPrice:1000,priceSource:'KRX 종가',verified:true}]};
 R.render(target,snap,{format:v=>String(v)});
 const all=walk(target),table=all.find(e=>e.tagName==='table');assert.match(table.className,/keep-rows/);
 assert.deepEqual(table.children.map(c=>c.tagName),['thead','tbody']);
 assert.deepEqual(table.children[0].children[0].children.map(c=>c.textContent),['종목','상태','비중','평단가','현재가','오늘','평단 대비','손절가','손절선까지','목표가','목표까지']);
 assert.ok(all.every(e=>!/prk-hide/.test(e.className)),'좁은 화면에서도 숨기는 열 없음');
 const row=table.children[1].children[0].children.map(c=>c.textContent);
 assert.deepEqual(row.slice(2),['100.0%','100,000','1,000','—','-99.0%','93,000','도달','115,000','+11400.0%']);
 assert.ok(all.every(e=>e.className!=='prk-flag'&&!/^확인 표시/.test(String(e.textContent))),'실제 큰 손실에 \'확인\'(조회 안 됨처럼 읽힘) 표시를 붙이지 않음');
 assert.equal(row[1],'손절선 도달');
 const style=all.find(e=>e.tagName==='style').textContent;assert.match(style,/\.prk-scroll\{overflow-x:auto/);assert.match(style,/\.prk-table\{width:max-content;min-width:100%/);
 assert.doesNotMatch(style,/prk-hide/);
});
test('위험표 종목 이름은 종목 미리보기(data-stock) 단추: 국내·미국 코드만',()=>{
 const R=require('../js/portfolio-risk-v1.js'),target=fakeDoc();
 R.render(target,{complete:true,combined:[
  {identity:'KR:900010',name:'합성국내',code:'900010',market:'domestic',currency:'KRW',valueKrw:200,avgPrice:1000,currentPrice:950,verified:true},
  {identity:'US:XNAS:TEST',name:'합성해외',code:'TEST',market:'overseas',currency:'USD',valueKrw:100,avgPrice:100,currentPrice:95.5,verified:true},
  {identity:'X:1',name:'코드 이상',code:'bad code!',market:null,currency:'KRW',valueKrw:50,avgPrice:10,currentPrice:10,verified:true},
  {identity:'CN:XSHE:900099',name:'합성선전',code:'900099',market:'overseas',currency:'CNY',valueKrw:40,avgPrice:12.5,currentPrice:12,verified:true},
  {identity:'JP:XTKS:9999',name:'합성도쿄',code:'ABCD',market:'overseas',currency:'JPY',valueKrw:30,avgPrice:1234,currentPrice:1200,verified:true},
  {identity:'US:XNAS:NOCUR',name:'합성통화없음',code:'NOCUR',market:'overseas',currency:null,valueKrw:20,avgPrice:12.5,currentPrice:0.5,verified:true}]},{format:v=>String(v)});
 const all=walk(target),buttons=all.filter(e=>e.tagName==='button'&&e.className==='prk-link');
 assert.deepEqual(buttons.map(b=>b.attrs['data-stock']).sort(),['900010|합성국내','NOCUR|합성통화없음','TEST|합성해외']);
 assert.ok(buttons.every(b=>b.type==='button'));
 assert.ok(all.some(e=>e.tagName==='span'&&e.textContent==='코드 이상'));
 assert.ok(all.some(e=>e.tagName==='span'&&e.textContent==='합성선전'),'6자리 숫자 해외 코드는 국내 차트로 열지 않음');
 assert.ok(all.some(e=>e.tagName==='span'&&e.textContent==='합성도쿄'),'미국이 아닌 해외 티커는 미리보기 단추로 만들지 않음');
 assert.ok(all.some(e=>e.textContent==='1,234 JPY'),'엔화는 소수 없이');
 assert.ok(all.some(e=>e.textContent==='12.50 (통화 미확인)')&&all.some(e=>e.textContent==='0.50 (통화 미확인)'),'통화 모르는 해외 값은 원화로 보이지 않게');
 assert.ok(all.some(e=>e.textContent==='100.00 USD')&&all.some(e=>e.textContent==='95.50 USD'),'외화 가격은 소수 둘째 자리와 통화 코드');
});
test('시세가 아직 없는 보유 종목도 위험표 아래에 시세 미확인으로 보이고 비중 분모에는 빠진다',()=>{
 const R=require('../js/portfolio-risk-v1.js'),target=fakeDoc();
 const rows=[...Array.from({length:13},(_,i)=>({identity:'KR:9001'+String(i).padStart(2,'0'),name:'합성'+i,code:'9001'+String(i).padStart(2,'0'),market:'domestic',currency:'KRW',valueKrw:100+i,avgPrice:1000,currentPrice:990,verified:true})),
  {identity:'KR:900200',name:'합성대기',code:'900200',market:'domestic',currency:'KRW',valueKrw:null,avgPrice:1000,currentPrice:null,verified:false}];
 const m=R.model({complete:false,combined:rows});
 assert.equal(m.count,13);assert.equal(m.risk.length,14);assert.equal(m.risk.at(-1).label,'합성대기');assert.equal(m.risk.at(-1).state,'unknown');
 assert.ok(Math.abs(m.holdings.reduce((a,r)=>a+r.weight,0)-1)<1e-9);
 R.render(target,{complete:false,combined:rows},{format:v=>String(v)});
 const all=walk(target),body=all.find(e=>e.tagName==='tbody');
 assert.equal(body.children.length,13,'위험 순 12개 + 시세 미확인 1개');
 assert.deepEqual(body.children.at(-1).children.slice(1,5).map(c=>c.textContent),['시세 미확인','미확인','1,000','미확인']);
 assert.ok(all.some(e=>e.textContent==='위험 순 상위 12개 표시 · 전체 14종목 · 시세·평단 미확인 1종목은 맨 아래(시세가 들어오면 자동으로 다시 계산)'));
 const more=all.find(e=>e.tagName==='button'&&e.className==='prk-more');assert.equal(more.textContent,'나머지 1종목도 보기');
 assert.equal(more.attrs['aria-controls'],'prk-risk-table');
 more.on.click();
 assert.equal(body.children.length,14,'펼치면 전체');assert.equal(body.children.at(-1).children[1].textContent,'시세 미확인','미확인 종목은 펼쳐도 맨 아래');
 assert.equal(more.textContent,'위험 순 상위 12개만 보기');assert.equal(more.attrs['aria-expanded'],'true');
 more.on.click();assert.equal(body.children.length,13);
});
test('평가액은 있는데 현재가가 늦게 오는 종목(시세 미확인)도 위험 순 12개 밖으로 밀려 숨지 않는다',()=>{
 const R=require('../js/portfolio-risk-v1.js'),target=fakeDoc();
 const rows=[...Array.from({length:14},(_,i)=>({identity:'KR:9003'+String(i).padStart(2,'0'),name:'합성'+i,code:'9003'+String(i).padStart(2,'0'),market:'domestic',currency:'KRW',valueKrw:1000+i,avgPrice:1000,currentPrice:900,verified:true})),
  {identity:'US:XNAS:LATE',name:'합성늦은해외',code:'LATE',market:'overseas',currency:'USD',valueKrw:500,avgPrice:10,currentPrice:null,verified:true}];
 R.render(target,{complete:false,nhLoaded:true,externalLoaded:false,combined:rows},{format:v=>String(v)});
 const all=walk(target),body=all.find(e=>e.tagName==='tbody');
 assert.equal(body.children.length,13,'위험 순 12개 + 시세 미확인 1개');
 assert.equal(body.children.at(-1).children[0].children[0].textContent,'합성늦은해외');
 assert.ok(all.some(e=>e.textContent==='업로드 계좌(ISA·연금 등) 자료는 아직 이 표에 없어요. 들어오면 자동으로 더해요.'));
 assert.ok(all.some(e=>e.className==='prk-more'&&e.textContent==='나머지 2종목도 보기'));
 const later=fakeDoc();R.render(later,{complete:true,nhLoaded:true,externalLoaded:true,combined:rows.slice(0,3)},{format:v=>String(v)});
 const done=walk(later);assert.ok(done.every(e=>!/아직 이 표에 없어요/.test(String(e.textContent))));assert.ok(done.every(e=>e.className!=='prk-more'));
 assert.ok(done.some(e=>e.textContent==='전체 3종목 표시'));
});
test('알림 후보: 국내 종목만, 원 단위, 이미 손절·목표·극단값은 기본으로 고르지 않음',()=>{
 const R=require('../js/portfolio-risk-v1.js');
 const m=R.model({complete:true,combined:[
  {identity:'KR:900010',name:'보통',code:'900010',market:'domestic',currency:'KRW',valueKrw:300,avgPrice:10000,currentPrice:9800,verified:true},
  {identity:'KR:900011',name:'손절아래',code:'900011',market:'domestic',currency:'KRW',valueKrw:200,avgPrice:10000,currentPrice:9000,verified:true},
  {identity:'KR:900012',name:'극단',code:'900012',market:'domestic',currency:'KRW',valueKrw:150,avgPrice:100000,currentPrice:1000,verified:true},
  {identity:'US:XNAS:TEST',name:'해외',code:'TEST',market:'overseas',currency:'USD',valueKrw:100,avgPrice:100,currentPrice:99,verified:true},
  {identity:'KR:900013',name:'평단없음',code:'900013',market:'domestic',currency:'KRW',valueKrw:50,currentPrice:1000,verified:true}]});
 const plan=R.alertPlan(m.risk,c=>c==='900010'?{stop:9000,target:null}:null);
 assert.deepEqual(plan.map(x=>x.code).sort(),['900010','900011','900012']);
 const by=Object.fromEntries(plan.map(x=>[x.code,x]));
 assert.deepEqual([by['900010'].stop,by['900010'].target,by['900010'].pick],[9300,11500,true]);
 assert.deepEqual(by['900010'].old,{stop:9000,target:null});
 assert.equal(by['900011'].pick,false);assert.match(by['900011'].note,/손절선 아래/);
 assert.equal(by['900012'].pick,false);assert.match(by['900012'].note,/평단 확인/);
});
test('알림 확인표: 알림 기능이 있을 때만, 고른 종목만 한 번에 저장',async()=>{
 const R=require('../js/portfolio-risk-v1.js'),target=fakeDoc(),saved=[];
 globalThis.MYInvestAlertSettingsV1={shared:{levels:()=>null,setLevelsMany:async l=>{saved.push(l);return {ok:true,count:l.length,dropped:0}}}};
 try{
  R.render(target,{complete:true,combined:[
   {identity:'KR:900010',name:'보통',code:'900010',market:'domestic',currency:'KRW',valueKrw:300,avgPrice:10000,currentPrice:9800,verified:true},
   {identity:'KR:900011',name:'손절아래',code:'900011',market:'domestic',currency:'KRW',valueKrw:200,avgPrice:10000,currentPrice:9000,verified:true}]},{format:v=>String(v)});
  const all=walk(target),box=all.find(e=>e.className==='prk-alert');assert.ok(box,'확인표 칸');
  const [toggle,panel]=box.children;assert.equal(panel.hidden,true,'처음엔 닫힘');toggle.on.click();assert.equal(panel.hidden,false);
  const tables=walk(box).filter(e=>e.tagName==='table');assert.equal(tables.length,1);
  const rows=tables[0].children[1].children;assert.equal(rows.length,2);
  const save=walk(box).find(e=>/알림 저장$/.test(e.textContent));assert.equal(save.textContent,'고른 1종목 알림 저장');
  await save.on.click();assert.deepEqual(saved,[[{code:'900010',name:'보통',stop:9300,target:11500}]]);
  assert.match(box.children[2].textContent,/1종목 알림을 저장/);
  toggle.on.click();
 }finally{delete globalThis.MYInvestAlertSettingsV1}
});
test('위험표: 증권사가 준 거래 국가가 미국이고 달러인 해외 종목은 식별자 없이도 미리보기 단추',()=>{
 const R=require('../js/portfolio-risk-v1.js'),target=fakeDoc();
 const r=(name,code,country,currency='USD')=>({identity:null,name,code,market:'overseas',currency,country,valueKrw:100,avgPrice:10,currentPrice:11,verified:false});
 R.render(target,{complete:true,combined:[r('합성미국1','TSTA','미국'),r('합성미국2','TSTB','USA'),r('합성일본','TSTC','일본'),r('합성국가없음','TSTD',null),r('합성원화','TSTE','미국','KRW'),r('합성숫자','900011','미국'),r('합성유로','TSTG','미국','EUR'),r('합성미국령','TSTH','미국령 가상섬')]},{format:v=>String(v)});
 const all=walk(target),buttons=all.filter(e=>e.tagName==='button'&&e.className==='prk-link');
 assert.deepEqual(buttons.map(b=>b.attrs['data-stock']).sort(),['TSTA|합성미국1','TSTB|합성미국2','TSTE|합성원화'],'해외 잔고를 원화 기준으로 물어 통화가 KRW로 와도 증권사가 준 국가가 미국이면 미국 종목');
 for(const n of ['합성일본','합성국가없음','합성숫자','합성유로','합성미국령'])assert.ok(all.some(e=>e.tagName==='span'&&e.textContent===n),n+'은 추측하지 않고 글자로');
});
test('위험표: 아직 평가액이 없는 미국 종목도 국가 정보를 잃지 않음',()=>{
 const R=require('../js/portfolio-risk-v1.js');
 const m=R.model({complete:false,combined:[{identity:null,name:'합성대기',code:'TSTF',market:'overseas',currency:'USD',country:'미국',valueKrw:null}]});
 assert.equal(m.risk.find(x=>x.code==='TSTF').country,'미국');
});

test('오늘 등락률: 받아 둔 값만(국내 공용 현재가, 미국은 공용 값 또는 미국 TOP20 목록), 모르면 null',()=>{
 const R=require('../js/portfolio-risk-v1.js');
 const now=Date.parse('2026-12-22T02:00:00Z');// 한국 11시, 뉴욕 12/21 21시
 const hub={read:k=>k==='900010'?{rate:2.345,observedAt:Date.parse('2026-12-22T01:55:00Z'),label:'서버 5분 기록 · 10:55'}:k==='900020'?{rate:-1,observedAt:Date.parse('2026-12-19T06:30:00Z'),label:'KRX 종가'}:k==='900030'?{rate:null}:null};
 const us={shared:{peek:()=>({ok:true,rows:[{code:'TEST',rate:-3.5,at:Date.parse('2026-12-21T21:00:00Z')}]})}};
 const kr=R.todayOf({code:'900010',market:'domestic'},{hub,us,now});
 assert.equal(kr.rate,2.345);assert.equal(kr.today,true);assert.equal(R.todayText(kr),'+2.35%');
 const old=R.todayOf({code:'900020',market:'domestic'},{hub,us,now});assert.equal(old.today,false);assert.equal(R.todayText(old),'-1.00% (12/19)','오늘 값이 아니면 날짜');
 assert.equal(R.todayOf({code:'900030',market:'domestic'},{hub,us,now}),null,'전일 종가 없는 값은 등락률 없음');
 assert.equal(R.todayOf({code:'900040',market:'domestic'},{hub,us,now}),null);
 const u=R.todayOf({code:'TEST',market:'overseas',identity:'US:XNAS:TEST',currency:'USD'},{hub,us,now});
 assert.equal(u.rate,-3.5);assert.equal(u.today,true,'뉴욕 날짜로 오늘');assert.equal(u.source,'Yahoo 미국 목록');
 assert.equal(R.todayOf({code:'OTHER',market:'overseas',identity:'US:XNAS:OTHER',currency:'USD'},{hub,us,now}),null,'목록에 없으면 모름(0 아님)');
 assert.equal(R.todayOf({code:'ABCD',market:'overseas',identity:'JP:XTKS:9999',currency:'JPY'},{hub,us,now}),null,'미국 아닌 해외는 보지 않음');
 assert.equal(R.todayText(null),'—');
 assert.equal(R.peekCode({code:'test',market:'overseas',currency:'USD',country:'미국'}),'TEST');
 assert.equal(R.peekCode({code:'TEST',market:'overseas',currency:'USD',country:''}),null,'국가 모르면 추측하지 않음');
});
test('미국 종목 판단: 증권사가 준 국가가 미국이면 표기·통화가 조금 달라도 인정하고, 국가 없이 종목코드만으로는 정하지 않는다',()=>{
 const R=require('../js/portfolio-risk-v1.js'),f=(country,currency='USD',code='TSTA')=>R.peekCode({code,market:'overseas',currency,country});
 for(const c of ['미국',' 미 국 ','미국(나스닥)','미국 NYSE','미합중국','US','u.s.a.','United States of America','NASDAQ'])assert.equal(f(c),'TSTA',c);
 for(const m of ['USD','KRW',null,undefined,''])assert.equal(R.peekCode({code:'TSTA',market:'overseas',currency:m,country:'미국'}),'TSTA','통화 '+m);
 for(const c of ['',null,'일본','중국','미국령 가상섬','US Virgin Islands','RUSSIA','AUSTRALIA','CYPRUS'])assert.equal(f(c),null,String(c));
 for(const m of ['JPY','HKD','EUR'])assert.equal(f('미국',m),null,m);
 assert.equal(R.peekCode({code:'TSTA',market:'domestic',currency:'USD',country:'미국'}),null);
});
test('해외 종목의 오늘 등락률이 비면 까닭을 알려 주고, 값이 있거나 국내 종목이면 적지 않는다',()=>{
 const R=require('../js/portfolio-risk-v1.js'),now=Date.parse('2026-12-22T02:00:00Z'),opt=(state,rate=null)=>({hold:{usState:()=>state},hub:{read:()=>rate===null?null:{rate,observedAt:now}},us:null,now});
 const row=(over={})=>({code:'TSTA',market:'overseas',currency:'USD',country:'미국',...over}),why=(r,o=opt('wait'))=>R.todayWhy(r,o);
 assert.match(why(row({country:''})),/국가가 비어/);assert.match(why(row({country:'일본',currency:'JPY'})),/미국 종목만.*일본/);assert.match(why(row({currency:'EUR'})),/통화\(EUR\)/);assert.match(why(row({code:'900011'})),/종목코드/);
 assert.equal(new Set(['off','none','wait','busy','failed','rest'].map(s=>why(row(),opt(s)))).size,6,'상태마다 다른 글');assert.match(why(row(),opt('failed')),/받지 못했어요.*잠시 뒤/);assert.match(why(row(),opt('rest')),/받지 못했어요.*다음 미국 장/);
 assert.equal(why(row(),{...opt('wait'),hold:{usState:()=>{throw Error('x')}}}),why(row()),'상태를 못 읽어도 멈추지 않음');
 assert.equal(why(row(),opt('failed',1.5)),null);assert.equal(why({code:'900010',market:'domestic'}),null);assert.equal(R.todayWhy(null),null);
 const notes=R.todayNotes(['가','나','다','라','라'].map((x,i)=>({name:'가상'+x,row:row({code:'TST'+'ABCDD'[i]})})).concat({name:'가상국가없음',row:row({country:''})}),opt('failed'));
 assert.equal(notes.length,2);assert.match(notes[0],/가상가, 가상나, 가상다 외 1종목: 시세를 받지 못했어요/);assert.match(notes[1],/가상국가없음: 증권사/);
});
test('위험표: 빈 해외 등락률의 까닭이 표 아래 글로 보이고, 평가액이 아직 없는 미국 종목도 받은 등락률은 보인다',()=>{
 const R=require('../js/portfolio-risk-v1.js'),target=fakeDoc(),keep=[globalThis.MYInvestHoldingQuotesV1,globalThis.MYInvestQuoteHubV1];
 globalThis.MYInvestHoldingQuotesV1={shared:{usState:()=>'failed'},krOpen:()=>false};globalThis.MYInvestQuoteHubV1={read:k=>k==='TSTB'?{rate:2,observedAt:Date.now()}:null};
 try{
  const r=(name,code,valueKrw,country='미국')=>({identity:null,name,code,market:'overseas',currency:'USD',country,valueKrw,avgPrice:10,currentPrice:11,verified:false});
  R.render(target,{complete:true,combined:[r('가상실패','TSTA',100),r('가상대기','TSTB',null),r('가상국가없음','TSTC',100,'')]},{format:v=>String(v)});
  const text=walk(target).map(e=>e.textContent||'');
  assert.ok(text.some(t=>/가상실패: 시세를 받지 못했어요/.test(t)));assert.ok(text.some(t=>/가상국가없음: 증권사 자료에 국가가 비어/.test(t)));assert.ok(text.includes('+2.00%'));assert.ok(!text.some(t=>/등락률이 빈.*가상대기/.test(t)));
 }finally{[globalThis.MYInvestHoldingQuotesV1,globalThis.MYInvestQuoteHubV1]=keep}
});
test('오늘 등락률: 공용 현재가에 등락률이 없으면 서버 저장본을 쓰고, 오늘 값이 아니면 날짜를, 거래가 없던 종목은 —를 보인다',()=>{
 const R=require('../js/portfolio-risk-v1.js'),now=Date.parse('2026-12-22T07:22:00Z'),at=Date.parse('2026-12-22T06:35:00Z'),H={
  '900010':{rate:-2.5,idle:false,day:'2026-12-22',at,source:'서버 5분 기록 12/22 15:35'},'900020':{rate:1,idle:false,day:'2026-12-21',at:Date.parse('2026-12-21T06:30:00Z'),source:'KRX 종가 12/21'},
  '900030':{rate:null,idle:true,day:'2026-12-22',at,source:'x'},'900040':{rate:3,idle:false,day:'2026-12-22',at,source:'x'},'900050':{rate:null,idle:true,day:'2026-12-22',at,source:'x'}};
 const Q={'900010':{rate:null,observedAt:at},'900030':{rate:0,observedAt:at,label:'네이버'},'900040':{rate:2,observedAt:Date.parse('2026-12-21T06:30:00Z'),label:'네이버'},'900060':{rate:4,observedAt:at,label:'네이버'}};
 const f=code=>R.todayText(R.todayOf({code,market:'domestic'},{hub:{read:k=>Q[k]||null},hold:{rate:k=>H[k]||null},us:null,now}));
 assert.deepEqual(['900010','900020','900030','900040','900050','900060','900070'].map(f),['-2.50%','+1.00% (12/21)','—','+3.00%','—','+4.00%','—']);
 assert.equal(R.todayText(R.todayOf({code:'900010',market:'domestic'},{hub:{read:()=>{throw Error('x')}},hold:{rate:()=>{throw Error('x')}},us:null,now})),'—');
});
// 실제 공용 현재가·서버 저장본·네이버 값 읽기(nq) 코드로, 지어낸 종목만 써서 확인한다.
const kst=s=>Date.parse(s+'+09:00');
async function todayLab(){
 const fs=require('node:fs'),path=require('node:path'),js=f=>fs.readFileSync(path.join(__dirname,'../js',f),'utf8');
 globalThis.__MYINVEST_TEST_NO_AUTOSTART=true;globalThis.DashboardTransport??={isRelay:()=>true};
 const R=require('../js/portfolio-risk-v1.js'),H=require('../js/holding-quotes-v1.js'),box=require('node:vm').createContext({});
 box.window=box;require('node:vm').runInContext('var Q={},SRC={},QT={};'+js('quote-hub-v1.js')+js('market.js').match(/const nnum=[\s\S]*?\nfunction nq\(o\)[^\n]*/)[0],box);
 const F=['code','name','venue','price','rate','value','hi','t'],tick=([c,price,rate,t='1535',value=1e9])=>[c,'가상','KOSPI',price,rate,value,price,t];
 let now=0,server={},close=null;const inst=H.create({now:()=>now,daily:()=>null,post:async a=>a==='krxDayTop'?server:close||{success:true,tradingDay:null,rows:[]}});
 const codes=['900010','900020','900030'];
 return {box,
  at:async(s,day,rows,daily)=>{now=kst(s);server={day,fields:F,rows:rows.map(tick)};close=daily||null;await inst.fill({force:true,missing:codes})},
  // 네이버 응답 모양: 시각은 nq가 남기지 않는다. 등락률은 전일 대비로 구한다.
  naver:(code,p,diff,s)=>{box.Q[code]=box.nq({closePrice:p.toLocaleString('en-US'),compareToPreviousClosePrice:String(diff),compareToPreviousPrice:{name:diff<0?'FALLING':'RISING'}});box.SRC[code]='N';box.QT[code]=kst(s)},
  nh:(code,p,diff,s)=>{box.Q[code]={p,prev:p-diff};box.SRC[code]='H';box.QT[code]=kst(s)},
  put:(code,q,source,at)=>{box.Q[code]=q;box.SRC[code]=source;box.QT[code]=at},clear:()=>{for(const o of [box.Q,box.SRC,box.QT])for(const k in o)delete o[k]},
  text:(code,s)=>R.todayText(R.todayOf({code,market:'domestic'},{hub:box.MYInvestQuoteHubV1,hold:inst,us:null,open:H.krOpen,now:s?kst(s):now}))};
}
test('오늘 등락률: 쉬는 날과 장 시작 전에는 시각 없는 네이버·NH 값이 있어도 지난 거래일 날짜를 붙이고, 거래정지는 —로 둔다',async()=>{
 for(const [name,s,last] of [['토요일','2026-12-26T11:00:00','2026-12-24'],['성탄절','2026-12-25T11:00:00','2026-12-24'],['평일 장 전','2026-12-28T08:30:00','2026-12-24'],['평일 새벽','2026-12-29T01:00:00','2026-12-28'],['12-31 휴장','2026-12-31T11:00:00','2026-12-30'],['새해 첫날','2027-01-01T11:00:00','2026-12-30']]){
  const L=await todayLab(),mark=' ('+last.slice(5).replace('-','/')+')';
  await L.at(s,last,[['900010',1050,5],['900020',500,0,'1535',0]]);
  assert.deepEqual(['900010','900020','900030'].map(c=>L.text(c)),['+5.00%'+mark,'—','—'],name+' 저장본만');
  for(const from of ['naver','nh']){L.clear();L[from]('900010',1050,50,s);L[from]('900020',500,0,s);L[from]('900030',1020,20,s);
   assert.deepEqual(['900010','900020','900030'].map(c=>L.text(c)),['+5.00%'+mark,'—','+2.00% (시각 미확인)'],name+' '+from)}
 }
});
test('오늘 등락률: 장이 열린 날 받은 시각 없는 값은 오늘 값으로 쓰되, 아침에 받은 값과 거래정지 0%는 오늘 값으로 보지 않는다',async()=>{
 const L=await todayLab(),close={success:true,tradingDay:'2026-12-24',rows:[['900010','가상','KOSPI',1000,0,2,1,1,1,9,1,1],['900020','가상','KOSPI',500,0,0,1,1,1,0,1,1],['900030','가상','KOSPI',700,0,3,1,1,1,9,1,1]]};
 // 09:02: 아직 오늘 기록이 없으면 지난 거래일 날짜를 붙인다.
 await L.at('2026-12-28T09:02:00','2026-12-24',[['900010',1000,2]],close);L.naver('900010',1030,30,'2026-12-28T09:02:00');assert.equal(L.text('900010'),'+2.00% (12/24)');
 // 장중: 오늘 기록이 있으면 더 새로 받은 네이버 값을 쓴다.
 await L.at('2026-12-28T10:12:00','2026-12-28',[['900010',1010,1,'1010']],close);
 L.naver('900010',1030,30,'2026-12-28T10:11:00');L.naver('900020',500,0,'2026-12-28T10:11:00');L.naver('900030',700,0,'2026-12-28T10:11:00');
 assert.deepEqual(['900010','900020','900030'].map(c=>L.text(c)),['+3.00%','—','+3.00% (12/24)'],'거래정지 중인 종목과 오늘 멈춘 종목은 0.00%가 아님');
 L.nh('900020',500,0,'2026-12-28T10:11:00');assert.equal(L.text('900020'),'—');
 // 거래가 있는 종목의 진짜 보합은 그대로 0.00%, 오늘 다시 거래된 종목은 오늘 값.
 await L.at('2026-12-28T10:17:00','2026-12-28',[['900010',1000,0,'1015'],['900020',500,0,'1015',0]],close);L.naver('900010',1000,0,'2026-12-28T10:16:00');assert.equal(L.text('900010'),'0.00%');
 L.naver('900020',520,20,'2026-12-28T10:16:00');assert.equal(L.text('900020'),'+4.00%');
 // 08:30에 받은 값은 장이 열린 뒤에도 오늘 값이 아니다. 저장본이 없으면 시각 미확인.
 L.naver('900010',1050,50,'2026-12-28T08:30:00');assert.equal(L.text('900010'),'0.00%','서버 기록을 씀');
 const M=await todayLab();await M.at('2026-12-28T10:17:00','2026-12-28',[['900010',1000,1,'1015']]);M.naver('900030',1050,50,'2026-12-28T08:30:00');assert.equal(M.text('900030'),'+5.00% (시각 미확인)');
 // 금요일 장중에 받은 값보다 같은 날 마지막 기록이 새로우면 그것을 쓴다.
 const W=await todayLab();W.naver('900010',1010,10,'2026-12-24T10:00:00');await W.at('2026-12-26T11:00:00','2026-12-24',[['900010',1050,5]]);assert.equal(W.text('900010'),'+5.00% (12/24)');
});
test('오늘 등락률: 장중에 20분 넘게 새 값을 못 받으면 시각을 붙이고, 장이 끝난 뒤와 방금 받은 값에는 붙이지 않는다',async()=>{
 const L=await todayLab();await L.at('2026-12-28T10:56:00','2026-12-28',[['900010',1030,3,'1055']]);
 assert.deepEqual(['2026-12-28T10:56:00','2026-12-28T11:15:00','2026-12-28T11:16:00','2026-12-28T14:00:00'].map(s=>L.text('900010',s)),['+3.00%','+3.00%','+3.00% (10:55)','+3.00% (10:55)']);
 L.naver('900010',1040,40,'2026-12-28T13:58:00');assert.equal(L.text('900010','2026-12-28T14:00:00'),'+4.00%');
 L.clear();await L.at('2026-12-28T16:30:00','2026-12-28',[['900010',1030,3]]);assert.equal(L.text('900010'),'+3.00%');
});
test('오늘 등락률: 장이 열린 날 거래가 없던 종목의 지난 등락률은 오늘 값으로 보지 않고, 거래된 종목의 값은 그대로 둔다',async()=>{
 const close={success:true,tradingDay:'2026-12-24',rows:[['900010','가상','KOSPI',1000,0,2,1,1,1,9,1,1],['900030','가상','KOSPI',1050,0,5,1,1,1,9,1,1]]};
 for(const from of ['naver','nh']){
  // 11시: 다른 종목은 오늘 기록이 있고 900030은 지난 종가만 있다. 시세가 지난 등락률을 그대로 줘도 날짜를 붙인다.
  const L=await todayLab();await L.at('2026-12-28T11:00:00','2026-12-28',[['900010',1010,1,'1055'],['900020',500,0,'1055',0]],close);
  L[from]('900010',1030,30,'2026-12-28T10:59:00');L[from]('900020',520,20,'2026-12-28T10:50:00');L[from]('900030',1050,50,'2026-12-28T10:59:00');
  assert.deepEqual(['900010','900020','900030'].map(c=>L.text(c)),['+3.00%','—','+5.00% (12/24)'],from+' 거래 없음 기록보다 먼저 받은 값도 쓰지 않음');
  // 첫 거래가 늦은 종목: 오늘 기록이 생기면 오늘 값. '거래 없음' 기록보다 뒤에 받은 값도 오늘 값.
  await L.at('2026-12-28T11:06:00','2026-12-28',[['900010',1010,1,'1105'],['900020',500,0,'1105',0],['900030',1070,1.9,'1105']],close);
  L[from]('900030',1071,21,'2026-12-28T11:05:30');L[from]('900020',520,20,'2026-12-28T11:05:30');
  assert.deepEqual(['900010','900020','900030'].map(c=>L.text(c)),['+1.00%','+4.00%','+2.00%'],from+' 거래된 종목');
  // 장이 끝날 때까지 거래가 없던 종목은 그 뒤에 받은 값도 오늘 값이 아니다.
  await L.at('2026-12-28T17:00:00','2026-12-28',[['900010',1010,1],['900020',500,0,'1535',0]],close);L[from]('900020',520,20,'2026-12-28T16:50:00');L[from]('900010',1010,10,'2026-12-28T16:50:00');
  assert.deepEqual(['900010','900020'].map(c=>L.text(c)),['+1.00%','—'],from+' 장 뒤');
 }
 // 저장본이 아예 없는 종목은 받은 날의 장이 열렸으면 그대로 오늘 값.
 const N=await todayLab();await N.at('2026-12-28T11:00:00','2026-12-28',[['900010',1010,1,'1055']]);N.naver('900030',1050,50,'2026-12-28T10:59:00');assert.equal(N.text('900030'),'+5.00%');
});
test('오늘 등락률: 장이 끝난 뒤에도 15:20 전에 멈춘 값에는 시각을 붙이고, 마감 값에는 붙이지 않는다',async()=>{
 const L=await todayLab();await L.at('2026-12-28T10:56:00','2026-12-28',[['900010',1030,3,'1055'],['900030',700,1,'1520']]);
 assert.deepEqual(['2026-12-28T15:35:00','2026-12-28T15:36:00','2026-12-28T20:00:00','2026-12-29T07:00:00'].map(s=>L.text('900010',s)),['+3.00% (10:55)','+3.00% (10:55)','+3.00% (10:55)','+3.00% (12/28)']);
 assert.equal(L.text('900030','2026-12-28T16:30:00'),'+1.00%');
});
test('오늘 등락률: 시세 시각이 없는 미국 값은 받은 날을 거래일로 보지 않고, 시각이 있는 목록 값이 있으면 그것을 쓴다',()=>{
 const R=require('../js/portfolio-risk-v1.js'),now=Date.parse('2026-12-26T16:00:00Z'),r={code:'TEST',market:'overseas',identity:'US:XNAS:TEST',currency:'USD'},f=(v,rows)=>R.todayText(R.todayOf(r,{hub:{read:()=>v},us:{shared:{peek:()=>({ok:true,rows})}},now}));
 const v={rate:2,observedAt:null,receivedAt:now,label:'NH 현재가'};assert.equal(f(v,[]),'+2.00% (시각 미확인)');
 assert.equal(f(v,[{code:'TEST',rate:1,at:Date.parse('2026-12-24T18:00:00Z')}]),'+1.00% (12/24)');assert.equal(f({...v,observedAt:Date.parse('2026-12-24T18:00:00Z')},[]),'+2.00% (12/24)');
});
