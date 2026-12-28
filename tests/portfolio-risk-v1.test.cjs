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
 R.render(target,{complete:true,combined:[r('합성미국1','TSTA','미국'),r('합성미국2','TSTB','USA'),r('합성일본','TSTC','일본'),r('합성국가없음','TSTD',null),r('합성원화','TSTE','미국','KRW'),r('합성숫자','900011','미국')]},{format:v=>String(v)});
 const all=walk(target),buttons=all.filter(e=>e.tagName==='button'&&e.className==='prk-link');
 assert.deepEqual(buttons.map(b=>b.attrs['data-stock']).sort(),['TSTA|합성미국1','TSTB|합성미국2']);
 for(const n of ['합성일본','합성국가없음','합성원화','합성숫자'])assert.ok(all.some(e=>e.tagName==='span'&&e.textContent===n),n+'은 추측하지 않고 글자로');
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
test('오늘 등락률: 공용 현재가에 등락률이 없으면 서버 저장본을 쓰고, 오늘 값이 아니면 날짜를, 거래가 없던 종목은 —를 보인다',()=>{
 const R=require('../js/portfolio-risk-v1.js'),now=Date.parse('2026-12-22T07:22:00Z'),at=Date.parse('2026-12-22T06:35:00Z'),H={
  '900010':{rate:-2.5,idle:false,day:'2026-12-22',at,source:'서버 5분 기록 12/22 15:35'},'900020':{rate:1,idle:false,day:'2026-12-21',at:Date.parse('2026-12-21T06:30:00Z'),source:'KRX 종가 12/21'},
  '900030':{rate:null,idle:true,day:'2026-12-22',at,source:'x'},'900040':{rate:3,idle:false,day:'2026-12-22',at,source:'x'},'900050':{rate:null,idle:true,day:'2026-12-22',at,source:'x'}};
 const Q={'900010':{rate:null,observedAt:at},'900030':{rate:0,observedAt:at,label:'네이버'},'900040':{rate:2,observedAt:Date.parse('2026-12-21T06:30:00Z'),label:'네이버'},'900060':{rate:4,observedAt:at,label:'네이버'}};
 const f=code=>R.todayText(R.todayOf({code,market:'domestic'},{hub:{read:k=>Q[k]||null},hold:{rate:k=>H[k]||null},us:null,now}));
 assert.deepEqual(['900010','900020','900030','900040','900050','900060','900070'].map(f),['-2.50%','+1.00% (12/21)','—','+3.00%','—','+4.00%','—']);
 assert.equal(R.todayText(R.todayOf({code:'900010',market:'domestic'},{hub:{read:()=>{throw Error('x')}},hold:{rate:()=>{throw Error('x')}},us:null,now})),'—');
});
