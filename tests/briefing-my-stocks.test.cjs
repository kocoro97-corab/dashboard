'use strict';
// 아침 브리핑 맨 앞의 내 종목 소식 요약. 종목과 제목은 모두 지어낸 값이다.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
globalThis.MYInvestMoveReasonsV1=require('../js/move-reasons-v1.js');const N=require('../js/my-stock-news-v1.js');
class E{constructor(t){this.tagName=t;this.children=[];this.dataset={};this.style={};this.attrs={};this.on={};this.className='';this._t='';this.hidden=false}
 get ownerDocument(){return doc}get textContent(){return this._t+this.children.map(x=>x.textContent??String(x)).join('')}set textContent(v){this._t=String(v);this.children=[]}
 append(...x){this.children.push(...x)}replaceChildren(...x){this._t='';this.children=[...x]}setAttribute(k,v){this.attrs[k]=v}addEventListener(k,f){this.on[k]=f}
 all(f){return this.children.flatMap(c=>c instanceof E?[...(f(c)?[c]:[]),...c.all(f)]:[])}}
const doc={createElement:t=>new E(t)};
const at=s=>Date.parse(s+'+09:00'),NOW=at('2026-12-30T07:20:00');// 수요일
const stock=(code,name,x={})=>({code,name,market:'KR',etf:false,names:[name],news:{at:NOW-600000,state:'ok'},d:[],n:[],more:0,...x});
const data=(stocks,x={})=>N.clean({status:'ok',on:true,alert:true,telegram:true,start:at('2026-12-20T00:00:00'),disclosure:{state:'ok',okAt:NOW-300000,wait:0,from:'2026-12-16'},news:{state:'ok'},alerts:{pending:0,failed:0},stocks,...x});
const disc=(t,d,x={})=>({no:'20261229000001',d,t,r:1,...x}),news=(t,when,x={})=>({t,s:'가상일보',at:at(when),u:'https://news.google.com/rss/articles/x',...x});
const show=(v,o={})=>{const box=new E('section');N.renderBrief(box,{store:{state:()=>({data:v,error:null,ready:true,...o.state})},now:o.now||NOW,...o});return box};
test('기간: 앞선 브리핑(전날 아침 7시) 뒤, 주말과 월요일에는 금요일 아침 뒤',()=>{
 const f=s=>new Date(N.briefFrom(at(s))+9*3600000).toISOString().slice(0,16);
 assert.equal(f('2026-12-30T07:20:00'),'2026-12-29T07:00');assert.equal(f('2026-12-30T06:59:00'),'2026-12-28T07:00','7시 전에는 아직 어제 브리핑');assert.equal(f('2026-12-30T23:50:00'),'2026-12-29T07:00');
 for(const d of ['2026-12-26T09:00:00','2026-12-27T09:00:00','2026-12-28T07:00:00'])assert.equal(f(d),'2026-12-25T07:00',d);assert.equal(f('2026-12-29T07:00:00'),'2026-12-28T07:00');
});
test('요약: 새로 나온 것만 위험한 것부터, 확인하지 못한 종목은 새 소식 없음으로 세지 않는다',()=>{
 const v=data([stock('990010','가나전기',{n:[news('가나전기 신제품','2026-12-29T20:00:00'),news('옛 기사','2026-12-28T20:00:00')]}),stock('990020','다라중공',{d:[disc('유상증자결정','2026-12-29',{r:0,z:'유상증자'}),disc('옛 공시','2026-12-28')],n:[news('다라중공 급락','2026-12-30T06:00:00',{m:1})]}),
  stock('990030','마바화학',{d:[disc('지난주 공시','2026-12-23')]}),stock('990040','사아제약',{news:{at:null,state:'WAIT'}}),stock('990050','자차ETF',{etf:true,news:{at:NOW-600000,state:'HTTP_429'}})]);
 const b=N.brief(v,NOW);assert.deepEqual(b.rows.map(x=>[x.s.name,x.items.length]),[['다라중공',2],['가나전기',1]]);assert.deepEqual(b.quiet.map(s=>s.name),['마바화학']);assert.deepEqual(b.unsure.map(s=>s.name),['사아제약','자차ETF']);
 const box=show(v),t=box.textContent;assert.match(t,/12\/29 07:00 뒤 새 소식/);assert.ok(t.indexOf('다라중공')<t.indexOf('가나전기'));assert.match(t,/위험 · 유상증자 유상증자결정 외 1건/);assert.doesNotMatch(t,/옛 기사|옛 공시/);assert.match(t,/1종목은 새 소식 없음 · 2종목은 아직 확인 못 함/);
 // 묶인 기사는 나중 기사의 시각으로 본다.
 assert.equal(N.brief(data([stock('990010','가나전기',{n:[news('묶음','2026-12-28T20:00:00',{n:3,l:{t:'나중 기사',s:'가',at:at('2026-12-30T01:00:00')}})]})]),NOW).rows.length,1);
});
test('카드: 막힌 까닭을 적고, 여섯 종목이 넘으면 접으며, 누르면 그 종목으로 간다',()=>{
 const many=Array.from({length:8},(_,i)=>stock('99010'+i,'합성'+i,{n:[news('소식 '+i,'2026-12-30T0'+(i%7)+':00:00')]})),got=[];let home=0;
 const box=show(data(many,{disclosure:{state:'QUOTA',okAt:null,wait:0}}),{onPick:r=>got.push(r),onHome:()=>home++});assert.match(box.textContent,/공시를 잠시 뒤 다시 확인/);assert.equal(box.all(n=>n.tagName==='details').length,1);assert.match(box.textContent,/소식 있는 종목 2개 더/);
 const b=box.all(n=>n.tagName==='button');b[0].on.click();assert.equal(got[0].code,'990106');b.at(-1).on.click();assert.equal(home,1);
 for(const a of box.all(n=>n.tagName==='a')){assert.match(a.href,/^https:\/\/(news\.google\.com|dart\.fss\.or\.kr)\//);assert.equal(a.rel,'noopener noreferrer')}
});
test('카드: 주인이 아니거나 로그인 전이면 감추고, 꺼져 있으면 홈에서 켜라고만 하며, 실패하면 앞서 받은 것을 남긴다',()=>{
 assert.equal(show(null,{state:{error:'OWNER_ONLY'}}).hidden,true);assert.equal(show(null,{state:{ready:false}}).hidden,true);assert.match(show(null).textContent,/확인하고 있어요/);
 const off=show(N.clean({status:'ok',on:false}));assert.match(off.textContent,/홈에서 켜기/);
 assert.match(show(data([stock('990010','가나전기')]),{state:{error:'서버에서 소식을 받지 못했어요.'}}).textContent,/앞서 받은 소식이에요.*1종목은 새 소식 없음/);
});
const page=fs.readFileSync(path.join(__dirname,'..','js','page-news.js'),'utf8');
test('뉴스 화면: 브리핑보다 앞에 두고, 서버가 모아 둔 것을 읽기만 하며, 보유 목록을 저장하거나 보내지 않는다',async()=>{
 const a=page.indexOf('  mountMine(view);'),b=page.indexOf("newsBlock='drivers'"),c=page.indexOf("newsBlock='private-original'");assert.ok(a>0&&a<b&&b<c);
 const from=page.indexOf(' function mountMine(host){'),src=page.slice(from,page.indexOf('\n function mount(container,ctx){',from));assert.ok(from>0);
 const calls=[],shared={load:async()=>{calls.push('load')},fill:async()=>{calls.push('fill');return true},save(){throw Error('저장 금지')},sync(){throw Error('저장 금지')}};let paints=0;
 const run=(alive=true)=>{const host=new E('section'),root={location:{},MYInvestMyStockNewsV1:{shared,BRIEF_CSS:'',renderBrief(){paints++}}};new Function('root','el','view','active',src+';return mountMine;')(root,(t,x,k)=>{const n=new E(t);if(k)n.className=k;return n},alive?host:null,true)(host);return host};
 const host=run();for(let i=0;i<10;i++)await null;assert.deepEqual(calls,['load','fill']);assert.equal(paints,3);assert.equal(host.children[1].dataset.newsBlock,'my-stocks');
 // 화면을 떠난 뒤에는 그리지도, 더 부르지도 않는다.
 calls.length=0;paints=0;run(false);for(let i=0;i<10;i++)await null;assert.deepEqual(calls,['load']);assert.equal(paints,0);
});
