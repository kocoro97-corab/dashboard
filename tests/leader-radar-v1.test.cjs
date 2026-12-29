'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const L=require('../js/leader-radar-v1.js');

test('trading value unit is detected from price x volume',()=>{
 assert.equal(L.amountWon({val:150000,price:50000,vol:3000000}),150000*1e6);
 assert.equal(L.amountWon({val:1.5e11,price:50000,vol:3000000}),1.5e11);
 assert.equal(L.amountWon({val:12,price:50000,vol:3000000}),null);
 assert.equal(L.amountWon({val:1000,price:null,vol:10}),null);
});

const themes=[
 {name:'로봇',rate:6.1,sc:88,rows:[
  {code:'000001',name:'대장',rate:12,val:150000,price:50000,vol:3000000},
  {code:'000002',name:'둘째',rate:18,val:40000,price:10000,vol:4000000},
  {code:'000003',name:'셋째',rate:2,val:1000,price:1000,vol:1000000}]},
 {name:'조선',rate:2.0,sc:70,rows:[
  {code:'000004',name:'조선대장',rate:30,val:60000,price:20000,vol:3000000}]}
];

test('leader is the trading value top with rule checks and the rate top noted',()=>{
 const [a,b]=L.leaders(themes);
 assert.equal(a.leader.code,'000001');assert.equal(a.second.code,'000002');
 assert.equal(a.rateLeader.code,'000002');assert.equal(a.leader.alsoRateTop,false);
 assert.deepEqual(a.leader.checks.map(c=>c.ok),[true,true,false]);
 assert.equal(b.second,null);assert.equal(b.rateLeader,null);
 assert.deepEqual(b.leader.checks.map(c=>c.ok),[false,true,true]);
});

test('flow sorts by trading value and keeps the rate rank',()=>{
 const f=L.flow(themes);
 assert.deepEqual(f.map(x=>x.theme),['로봇','조선']);
 assert.equal(f[0].rateRank,1);assert.ok(Math.abs(f[0].share-191000/251000)<1e-9);
 assert.equal(f[0].won,191000*1e6);
});

function bars(n,fn){const out=[];for(let i=0;i<n;i++){const c=fn(i);out.push({t:i,o:c*0.99,h:c*1.01,l:c*0.98,c,v:1000000})}return out}

test('plan gives pullback splits, box stop and new-high flags rounded to KRX ticks',()=>{
 const b=bars(80,i=>10000+i*10);b.push({t:80,o:10800,h:12100,l:10790,c:12000,v:10000000});
 const p=L.plan({bars:b,currency:'KRW',mode:'swing'});
 assert.equal(p.flags.find(f=>f.key==='high20').ok,true);
 assert.equal(p.flags.find(f=>f.key==='high60').ok,true);
 assert.equal(p.flags.find(f=>f.key==='candle').ok,true);
 assert.equal(p.flags.find(f=>f.key==='turnover').ok,true);
 assert.equal(p.recentHigh,12100);
 assert.deepEqual(p.pullback.steps.map(s=>s.price),[11730,11370,11010]);
 assert.equal(p.pullback.stop,Math.floor(Math.min(...b.slice(-10).map(x=>x.l))/10)*10);
 assert.equal(p.swing.trend,'상승 추세 간격');assert.equal(p.swing.candleOpen,10800);
 assert.equal(p.closingBet.ok,true);
 assert.equal(L.plan({bars:b.slice(0,10)}),null);
});

test('session phases follow KST and weekends are closed',()=>{
 const kst=(d,h,m)=>Date.UTC(2026,11,d,h-9,m);
 assert.equal(L.session(kst(11,9,55)).phase.key,'decide');
 assert.equal(L.session(kst(11,9,20)).phase.key,'watch');
 assert.equal(L.session(kst(11,14,40)).phase.key,'close');
 assert.equal(L.session(kst(11,16,0)).phase.key,'after');
 assert.equal(L.session(kst(12,10,0)).phase.key,'closed');
});

test('portfolio rules flag names, weights and non-leaders',()=>{
 const h=[{label:'A',code:'000001',market:'domestic',weight:0.4},{label:'B',code:'000009',market:'domestic',weight:0.3},{label:'C',code:'AAPL',market:'overseas',weight:0.2},{label:'D',code:'000008',market:'domestic',weight:0.1}];
 const r=L.portfolioRules(h,new Set(['000001']));
 assert.equal(r.tooMany,true);assert.deepEqual(r.over.map(x=>x.label),['A']);
 assert.deepEqual(r.leadersHeld,['A']);assert.deepEqual(r.nonLeaders.map(x=>x.label),['B','D']);
 assert.equal(L.portfolioRules(h,new Set()).leaderKnown,false);
});
test('홈 요약: 미국 시간에는 미국 목록의 주식 거래대금 상위 3이 오늘의 대장주, 둘째 칸은 급등 1위',()=>{
 const R=require('../js/leader-radar-v1.js'),U=require('../js/us-top-v1.js');
 const mk=t=>({tag:t,children:[],textContent:'',className:'',title:'',listeners:{},dataset:{},ownerDocument:null,append(...c){this.children.push(...c)},replaceChildren(...c){this.children=c},addEventListener(k,f){this.listeners[k]=f}});
 const doc={createElement:mk,createTextNode:t=>({textContent:t,children:[]}),getElementById:()=>null,head:mk('head')};
 const host=mk('div');host.ownerDocument=doc;
 const text=e=>[e.textContent||'',...(e.children||[]).map(text)].join(' ');
 const value={ok:true,rows:U.rows({rows:[{s:'AAA',n:'Alpha',p:100,c:2,v:1e7,t:'EQ'},{s:'SPY',n:'SPY ETF',p:600,c:1,v:9e7,t:'ETF'},{s:'BBB',n:'Beta',p:10,c:25,v:1e7,t:'EQ'}]}),receivedAt:1};
 const picks=[];R.renderHomeSummary(host,{themes:[],us:{api:U,value,loading:false},onPick:r=>picks.push(r)});
 const t=text(host);
 assert.match(t,/오늘의 대장주 · 미국/);assert.doesNotMatch(t,/SPY ETF/);assert.match(t,/급등 1위 · 미국[\s\S]*Beta \+25\.00%/);
 const first=host.children[0].children[0].children[1];first.listeners.click();assert.deepEqual(picks,[{code:'AAA',name:'Alpha',market:'US'}]);
 const h2=mk('div');h2.ownerDocument=doc;R.renderHomeSummary(h2,{themes:[],us:{api:U,value:{ok:false,message:'미국 목록을 받지 못했어요 · 원천 형식이 바뀜'},loading:false}});
 assert.match(text(h2),/원천 형식이 바뀜/);
 const h3=mk('div');h3.ownerDocument=doc;R.renderHomeSummary(h3,{themes:[]});assert.match(text(h3),/돈 몰리는 테마/);
});

test('레이더 그리기: 비면 까닭과 다시 받기 단추, 일부면 받은 수를 적고 목록도 그린다',()=>{
 class El{constructor(t){this.tagName=t;this.children=[];this.className='';this.style={};this.dataset={};this.textContent='';this.attrs={};this.on={}}append(...c){this.children.push(...c)}replaceChildren(...c){this.children=[...c]}addEventListener(k,f){this.on[k]=f}setAttribute(k,v){this.attrs[k]=v}}
 const doc={createElement:t=>new El(t),createTextNode:t=>{const x=new El('#');x.textContent=t;return x},head:new El('head')},walk=n=>[n,...n.children.flatMap(walk)];
 const draw=o=>{const host=new El('div');host.ownerDocument=doc;L.renderRadar(host,o);return walk(host)};
 let hit=0;const empty=draw({themes:[],reason:'가상 까닭.',onRetry:()=>hit++});assert.ok(empty.some(e=>e.textContent==='가상 까닭.'));const b=empty.find(e=>e.textContent==='다시 받기');b.on.click();assert.equal(hit,1);
 assert.ok(!draw({themes:[]}).some(e=>e.textContent==='다시 받기'));assert.ok(draw({themes:[{name:'가상',rows:[]}]}).some(e=>/종목이 없어요/.test(e.textContent)));
 const part=draw({themes,partial:'2/12',onRetry:()=>{}});assert.ok(part.some(e=>/테마 2\/12개만 받아/.test(e.textContent)));assert.ok(part.some(e=>e.tagName==='table'));assert.ok(part.some(e=>e.textContent==='다시 받기'));
 assert.ok(!draw({themes,onRetry:()=>{}}).some(e=>e.textContent==='다시 받기'),'온전히 받은 목록에는 단추가 없음');
});
