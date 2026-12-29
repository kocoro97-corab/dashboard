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

test('홈 대장주: 한국은 여러 테마의 1등이 같은 종목이면 한 번만, 다음 종목이 빈자리를 채우고 겹친 테마는 설명에 적는다',()=>{
 const mk=t=>({tag:t,children:[],textContent:'',className:'',title:'',listeners:{},dataset:{},style:{},setAttribute(){},append(...c){this.children.push(...c)},replaceChildren(...c){this.children=c},addEventListener(k,f){this.listeners[k]=f}});
 const doc={createElement:mk,createTextNode:t=>({textContent:t,children:[]}),getElementById:()=>null,head:mk('head')},text=e=>[e.textContent||'',...(e.children||[]).map(text)].join('');
 const walk=n=>[n,...(n.children||[]).flatMap(walk)];
 const th=(name,code,sname,val)=>({name,rows:[{code,name:sname,rate:5,val},{code:'9'+code.slice(1),name:sname+'이등',rate:1,val:1}]});
 const list=[th('테마가','000001','가상일',900),th('테마나','000001','가상일',900),th('테마다','000002','가상이',800),th('테마라','000001','가상일',900),th('테마마','000003','가상삼',700)];
 const home=themes=>{const h=mk('div');h.ownerDocument=doc;L.renderHomeSummary(h,{themes});return walk(h).filter(e=>e.className==='ldr-home-pick')};
 const p=home(list);assert.deepEqual(p.map(b=>text(b).split(' ')[0]),['가상일','가상이','가상삼']);
 assert.match(p[0].title,/^테마가, 테마나, 테마라 대장주/);assert.match(p[1].title,/^테마다 대장주/);
 assert.equal(home(list.slice(0,3)).length,2,'모자라면 있는 만큼만');
 const h=mk('div');h.ownerDocument=doc;L.renderRadar(h,{themes:list});const ol=walk(h).find(e=>e.className==='ldr-rank');
 assert.equal(ol.children.length,3);assert.match(text(ol.children[0]),/테마가 외 2/);
});
test('홈 대장주: 미국도 같은 종목은 한 번만(코드가 같거나 같은 회사의 A주·C주), 다음 종목이 빈자리를 채운다',()=>{
 const U=require('../js/us-top-v1.js');
 const mk=t=>({tag:t,children:[],textContent:'',className:'',title:'',listeners:{},dataset:{},append(...c){this.children.push(...c)},replaceChildren(...c){this.children=c},addEventListener(k,f){this.listeners[k]=f}});
 const doc={createElement:mk,createTextNode:t=>({textContent:t,children:[]}),getElementById:()=>null,head:mk('head')},walk=n=>[n,...(n.children||[]).flatMap(walk)];
 const row=(code,name,usd)=>({code,name,rate:1,price:10,usd,vol:1,type:'EQ',etf:false}),api={...U,rank:r=>r.slice().sort((a,b)=>b.usd-a.usd)};
 const home=rows=>{const h=mk('div');h.ownerDocument=doc;L.renderHomeSummary(h,{us:{api,value:{ok:true,rows}}});return walk(h).filter(e=>e.className==='ldr-home-pick').map(b=>b.title.split(' ')[0])};
 assert.deepEqual(home([row('AAA','Alpha',9),row('AAA','Alpha',9),row('BBB','Beta',8),row('CCC','Gamma',7)]),['AAA','BBB','CCC']);
 assert.deepEqual(home([row('XYA','Xylo Inc. Class A',9),row('XYC','Xylo Inc. Class C',8),row('BBB','Beta',7),row('CCC','Gamma',6)]),['XYA','BBB','CCC']);
 assert.deepEqual(home([row('AAA','Alpha',9),row('AAA','Alpha',9)]),['AAA']);
 assert.equal(L.uniqueStocks([{code:'005930',name:'가상전자'},{code:'005935',name:'가상전자우'}]).length,2,'우선주는 다른 종목');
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
test('미국 레이더 그리기: 거래대금 상위와 급등 상위 두 목록, 한 종목 한 줄, ETF 제외, 누르면 그 종목, 못 받으면 까닭과 다시 받기',()=>{
 const U=require('../js/us-top-v1.js');
 class El{constructor(t){this.tagName=t;this.children=[];this.className='';this.style={};this.dataset={};this.textContent='';this.attrs={};this.on={}}append(...c){this.children.push(...c)}replaceChildren(...c){this.children=[...c]}addEventListener(k,f){this.on[k]=f}setAttribute(k,v){this.attrs[k]=v}}
 const doc={createElement:t=>new El(t),createTextNode:t=>{const x=new El('#');x.textContent=t;return x},head:new El('head')},walk=n=>[n,...n.children.flatMap(walk)];
 const draw=o=>{const host=new El('div');host.ownerDocument=doc;L.renderUsRadar(host,{us:U,now:Date.parse('2026-12-29T15:03:00Z'),...o});return walk(host)},say=a=>a.map(e=>e.textContent).join(' ');
 const src=[{s:'AAA',n:'Alpha',p:100,c:-2,v:3e7,av:1e7,t:'EQ'},{s:'ETFX',n:'Fund',p:600,c:1,v:9e7,t:'ETF'},{s:'BBB',n:'Beta',p:10,c:25,v:1e7,av:1e7,t:'EQ'},...Array.from({length:12},(_,i)=>({s:'C'+String.fromCharCode(65+i),n:'Co'+i,p:5,c:i/10+.1,v:1e6,t:'EQ'}))];
 const value={ok:true,at:Date.parse('2026-12-29T15:00:00Z'),session:'open',stale:false,src:'Y',rows:U.rows({rows:src})},picks=[];
 const all=draw({value,held:new Set(['AAA']),onPick:r=>picks.push(r.code)}),lists=a=>a.filter(e=>e.className==='ldr-uslist'),tables=lists(all),names=t=>walk(t).filter(e=>e.className==='ldr-usname').map(e=>e.textContent);
 assert.equal(tables.length,2);assert.equal(names(tables[0]).length,8);assert.deepEqual(names(tables[0]).slice(0,2),['◆ Alpha','Beta']);assert.equal(names(tables[1])[0],'Beta');assert.ok(!names(tables[1]).includes('◆ Alpha'),'내린 종목은 급등에 없음');
 assert.doesNotMatch(say(all),/Fund/);assert.match(say(all),/정규장 · 12\. 30\. 00:00 KST 기준/);
 // 한 줄: 종목마다 단추 하나, 그 안에 순위·이름·배수·등락률·거래대금. 표 머리와 둘째 줄은 없다. 거래대금 목록이 먼저다(접으면 위).
 assert.ok(!all.some(e=>e.tagName==='table'));assert.deepEqual(tables.map(t=>t.children[0].textContent),['거래대금 상위','급등 상위']);
 const row=walk(tables[0]).find(e=>e.tagName==='button');assert.deepEqual(row.children.map(e=>e.textContent),['1','◆ Alpha','3.0배','-2.00%',U.usd(3e9)]);assert.equal(row.children[2].children[0].textContent,'AAA');
 assert.match(row.title,/^Alpha \(AAA\) · 보유 · 거래량 평소의 3\.0배/);assert.match(row.attrs['aria-label'],/1위 Alpha AAA, 보유, 등락률 -2\.00%, 거래대금 .+, 거래량 평소의 3\.0배/);
 assert.match(say(all),/미국 전체 순위가 아니고/);assert.ok(!all.some(e=>e.textContent==='다시 받기'));
 walk(tables[1]).find(e=>e.tagName==='button').on.click();assert.deepEqual(picks,['BBB']);
 let hit=0;const bad=draw({value:{ok:false,message:'가상 까닭'},onRetry:()=>hit++});assert.match(say(bad),/가상 까닭/);bad.find(e=>e.textContent==='다시 받기').on.click();assert.equal(hit,1);
 const old=draw({value:{...value,stale:true},note:'새로 받지 못함',onRetry:()=>{}});assert.match(say(old),/지난 목록/);assert.match(say(old),/새로 받지 못함/);assert.equal(lists(old).length,2);assert.ok(old.some(e=>e.textContent==='다시 받기'));
 
 // 시장 단추 묶음을 주면 제목 줄에 함께 두고, 긴 회사 꼬리표는 보이는 이름에서만 뺀다.
 const bar=new El('div');bar.className='ldr-market';const long=draw({lead:bar,value:{...value,rows:value.rows.map(x=>x.code==='AAA'?{...x,name:'Alpha Holdings, Inc.'}:x)}}),head=long.find(e=>e.className==='ldr-ushead');
 assert.ok(head.children.includes(bar));assert.ok(long.some(e=>e.className==='ldr-usname'&&e.textContent==='Alpha Holdings'));assert.ok(long.some(e=>/^Alpha Holdings, Inc\. \(AAA\)/.test(e.title||'')));
 assert.match(say(draw({value:null,loading:true})),/받는 중/);assert.match(say(draw({value:{ok:true,rows:[]}})),/비어 있어요/);
});
test('레이더 시장 단추: 자동과 누를 때마다 바뀌는 단추 둘',()=>{
 class El{constructor(t){this.tagName=t;this.children=[];this.className='';this.attrs={};this.on={};this.dataset={};this.textContent=''}append(...c){this.children.push(...c)}replaceChildren(...c){this.children=[...c]}addEventListener(k,f){this.on[k]=f}setAttribute(k,v){this.attrs[k]=v}}
 const doc={createElement:t=>new El(t),head:new El('head')},host=new El('div'),got=[];host.ownerDocument=doc;
 L.marketButtons(host,{setting:'AUTO',market:'US',onChoose:v=>got.push(v)});let [auto,swap]=host.children;
 assert.equal(swap.textContent,'미국 ⇄');assert.equal(auto.attrs['aria-pressed'],'true');assert.equal(swap.attrs['aria-pressed'],'false');assert.match(swap.attrs['aria-label'],/누르면 한국으로/);swap.on.click();auto.on.click();
 L.marketButtons(host,{setting:'KR',market:'KR',onChoose:v=>got.push(v)});[auto,swap]=host.children;assert.equal(host.children.length,2);assert.equal(swap.textContent,'한국 ⇄');assert.equal(swap.attrs['aria-pressed'],'true');swap.on.click();
 assert.deepEqual(got,['KR','AUTO','US']);
});
