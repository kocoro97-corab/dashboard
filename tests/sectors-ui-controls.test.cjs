'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','js','page-sectors.js'),'utf8');

class FakeNode {
 constructor(tag='div'){this.tagName=tag.toUpperCase();this.children=[];this.handlers={};this.attrs={};this.style={};this.textContent='';this.className='';this.hidden=false}
 append(...items){this.children.push(...items)}
 appendChild(item){this.children.push(item);return item}
 prepend(...items){this.children.unshift(...items)}
 replaceChildren(...items){this.children=items}
 setAttribute(key,value){this.attrs[key]=String(value)}
 addEventListener(key,cb){this.handlers[key]=cb}
 querySelector(){return null}
 remove(){}
 click(){this.handlers.click?.({preventDefault(){}})}
}
function setup(){
 const stored=new Map();
 const localStorage={getItem:key=>stored.get(key)||null,setItem:(key,value)=>stored.set(key,value)};
 const document={createElement:tag=>new FakeNode(tag)};
 const root={MYINVEST_TRANSPORT_CONFIG:{publicIndustries:false}};
 const pages={};
 const DashboardPages={legacy:()=>({mount(){},unmount(){},refresh:async()=>{}}),register:(key,factory)=>{pages[key]=factory}};
 const themes=[{name:'검증용 국내 테마',rate:1.2,sc:85,rows:[]}];
 new Function('window','DashboardPages','document','localStorage','setTimeout','clearTimeout','THM',source)(root,DashboardPages,document,localStorage,()=>1,()=>{},themes);
 let notify=()=>{};
 const ctx={development:()=>true,publicConnected:()=>false,subscribe:fn=>{notify=fn;return()=>{notify=()=>{}}},sectors:async()=>{}};
 return {stored,ctx,notify:()=>notify(),themes,mount(){const container=new FakeNode('main'),app=pages.sectors();app.mount(container,ctx);const nodes=node=>[node,...node.children.flatMap(child=>child instanceof FakeNode?nodes(child):[])];return {app,container,nodes:()=>nodes(container),button:text=>nodes(container).find(x=>x.tagName==='BUTTON'&&x.textContent===text),findHeading:text=>nodes(container).find(x=>x.tagName==='H3'&&x.textContent===text)}}};
}
test('selecting swing shows 5/20/60-day intervals',()=>{
 const h=setup().mount();assert.ok(h.button('스윙'));h.button('스윙').click();
 assert.equal(h.app.getStatus().mode,'swing');
 assert.equal(h.app.getStatus().period,'5d');
 assert.ok(h.button('5일'));assert.ok(h.button('20일'));assert.ok(h.button('60일'));
});
test('selected 20-day period and combined market survive remount',()=>{
 const source=setup(),h=source.mount();h.button('스윙').click();h.button('20일').click();h.button('한국+미국').click();
 assert.equal(h.app.getStatus().market,'MIX');
 h.app.unmount();
 const next=source.mount();assert.equal(next.app.getStatus().period,'20d');assert.equal(next.app.getStatus().mode,'swing');
 assert.equal(next.app.getStatus().market,'MIX');assert.equal(next.button('한국+미국').attrs['aria-pressed'],'true');
 assert.ok(next.nodes().some(x=>String(x.textContent).includes('혼합 비교는')));
});
test('domestic industry refresh is right of its heading in day and swing mode',()=>{
 const h=setup().mount();
 h.button('한국').click(); // Explicit session-independent market selection.
 h.button('분석: 테마 → 산업').click();
 let heading=h.findHeading('국내 산업 · 네이버 업종 분류');
 assert.ok(heading);
 let row=h.nodes().find(x=>x.children.includes(heading));
 assert.equal(row.children[1].textContent,'국내 섹터 갱신');
 h.button('스윙').click();
 heading=h.findHeading('국내 산업 구성종목 표본 분석');assert.ok(heading);
 row=h.nodes().find(x=>x.children.includes(heading));
 assert.equal(row.children[1].textContent,'국내 섹터 갱신');
});
test('market controls expose separate Korea, US and mixed choices',()=>{
 const h=setup().mount();
 for(const market of ['한국','미국','한국+미국'])assert.ok(h.button(market));
 h.button('미국').click();assert.equal(h.app.getStatus().market,'US');
 h.button('한국').click();assert.equal(h.app.getStatus().market,'KR');
 h.button('한국+미국').click();assert.equal(h.app.getStatus().market,'MIX');
});

test('swing periods sit immediately to the right on the same horizontal control line',()=>{
 const h=setup().mount();
 h.button('스윙').click();
 const line=h.nodes().find(x=>x.className==='stv2-mode-line');
 assert.ok(line,'same-line mode controls must exist');
 assert.equal(line.children.length,2);
 const modes=line.children[0],intervals=line.children[1];
 assert.equal(intervals.className,'stv2-swing-periods');
 assert.deepEqual(modes.children.map(x=>x.textContent),['단타','스윙']);
 assert.deepEqual(intervals.children[0].children.map(x=>x.textContent),['5일','20일','60일']);
 h.button('단타').click();
 assert.ok(!h.nodes().some(x=>x.className==='stv2-swing-periods'),'intervals hidden in daytrade mode');
});


test('unrelated notifications preserve sector controls; mode changes still paint',()=>{
 const result=setup(),h=result.mount();h.button('한국').click();
 const tab=h.button('한국'),cards=h.nodes().find(x=>x.className==='stv2-ranks');
 assert.ok(cards);
 for(let i=0;i<8;i++)result.notify();
 assert.equal(h.button('한국'),tab);
 assert.equal(h.nodes().find(x=>x.className==='stv2-ranks'),cards);
 h.button('스윙').click();assert.notEqual(h.button('한국'),tab);
 assert.equal(h.app.getStatus().mode,'swing');
});

test('map switches view and metrics without changing analysis controls or manufacturing turnover',()=>{
 const fixture=setup();fixture.themes[0].rows=[
  {code:'005930',name:'검증용 A',rate:2.3,val:120},
  {code:'000660',name:'검증용 B',rate:-1,val:80}
 ];
 fixture.themes.push({name:'거래대금 누락 테마',rate:0.9,sc:80,rows:[
  {code:'035720',name:'검증용 C',rate:1.5,val:null}
 ]});
 let reads=0;
 fixture.ctx.sectors=async()=>{reads++;};
 const h=fixture.mount();
 h.button('한국').click();
 const group=label=>h.nodes().find(x=>x.attrs['aria-label']===label);
 const filter=(label,text)=>group(label).children.find(x=>x.textContent===text);
 const values=()=>h.nodes().filter(x=>x.className==='stv2-map-tile')
  .map(x=>[x.children[0].textContent,x.children[1].textContent,x.attrs['data-tone']]);
 filter('지도 지표','거래대금').click();
 assert.deepEqual(values(),[
  ['검증용 국내 테마','200','amount-strong'],['거래대금 누락 테마','미확인','unknown']
 ]);
 // 지도는 위 분석 기간을 따르며 자체 기간 버튼이 없다(12/14 재구성). 보기 전환은 조회하지 않는다.
 assert.equal(group('지도 기간'),undefined);
 filter('지도 보기','순위 목록').click();filter('지도 보기','지도').click();
 assert.deepEqual(values(),[
  ['검증용 국내 테마','200','amount-strong'],['거래대금 누락 테마','미확인','unknown']
 ]);
 assert.equal(h.app.getStatus().period,'1d');
 assert.equal(h.app.getStatus().mode,'day');
 assert.equal(reads,0);
 h.app.unmount();
});
