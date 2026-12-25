'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const viewer=require('../js/private-briefing-viewer.js');
test('parses supplied display structures without retaining executable attributes or original mutations',()=>{
 const source='# 제목\n<grid columns={2}><box><title>요약</title>**강조**<Cite refs={["internal"]}/></box></grid>';
 const before=source;const tree=viewer.parse(source);
 assert.equal(source,before);assert.equal(tree.children[1].tag,'grid');
 assert.ok(JSON.stringify(tree).includes('〔인용〕'));assert.ok(!JSON.stringify(tree).includes('internal'));
});
test('script, resource and form elements never enter the viewer AST',()=>{
 const tree=viewer.parse('<script>PRIVATE_SCRIPT</script><iframe src="https://forbidden.invalid"></iframe><img src="https://forbidden.invalid"><p onclick="alert(1)">유지할 문장</p>');
 assert.ok(!JSON.stringify(tree).includes('PRIVATE_SCRIPT'));assert.deepEqual(tree.children.map(x=>x.tag),['p']);
});
test('links reject executable schemes, credentials and entity-encoded payloads',()=>{
 for(const url of ['javascript:alert(1)','data:text/html,code','https://user:password@example.test','/relative'])assert.equal(viewer.safeUrl(url),null);
 assert.equal(viewer.safeUrl('https://example.test/report'),'https://example.test/report');
 const tree=viewer.parse('| 항목 | 내용 |\n| --- | --- |\n| 자료 | <Link url="https://example.test">공식 자료</Link><Cite ref="internal"/> |');
 assert.equal(tree.children.length,1,'inline component tags must not split markdown table rows');
 assert.ok(tree.children[0].includes('[공식 자료](https://example.test/)〔인용〕'));
});
test('deep or oversized content is bounded before rendering',()=>{
 assert.throws(()=>viewer.parse('x'.repeat(280001)));
 assert.throws(()=>viewer.parse('<box>'.repeat(40)));
});

const chartMarkup=c=>'<Chart content={'+JSON.stringify(c)+'}/>';
const line={chartType:'line',xKey:'date',series:[{dataKey:'close',label:'합성 지수',valueFormat:'integer'}],data:[{date:'D1',close:101},{date:'D2',close:null},{date:'D3',close:105}]};
test('literal line chart retains values, order, nulls and original bytes',()=>{
 const source=chartMarkup(line),before=Buffer.from(source);const c=viewer.parse(source).children[0].chart;
 assert.equal(c.type,'line');assert.deepEqual(c.rows,[{x:'D1',values:[101]},{x:'D2',values:[null]},{x:'D3',values:[105]}]);assert.deepEqual(Buffer.from(source),before);
});
test('supported static chart types, axes and units retain source data',()=>{
 const chart=c=>viewer.parseChart(chartMarkup(c));
 assert.equal(chart({...line,chartType:'bar',layout:'vertical',valueSuffix:'%'}).horizontal,true);
 assert.equal(chart({...line,chartType:'scatter',data:[{date:1,close:2},{date:5,close:-2}]}).linear,true);
 assert.equal(chart({chartType:'pie',nameKey:'name',valueKey:'amount',series:[{dataKey:'amount'}],data:[{name:'A',amount:3},{name:'B',amount:7}]}).type,'pie');
 assert.equal(chart({...line,xAxisScale:'linear',data:[{date:1,close:2},{date:3,close:4}],yAxisMin:0,yAxisMax:5}).max,5);
});
test('unsafe and unsupported chart data fail closed with no inferred values',()=>{
 const bad=[{...line,chartType:'html'},{...line,series:[{dataKey:'close',band:{lower:1,upper:2}}]},{...line,series:[{dataKey:'__proto__'}]},{...line,series:[{dataKey:'close',label:'<script>bad</script>'}]},{...line,data:[{date:'D1',close:'1'}]},{...line,yAxisMin:102},{...line,chartType:'bar',yAxisMin:1},{...line,data:Array.from({length:81},(_,i)=>({date:i,close:i}))},{chartType:'pie',nameKey:'name',valueKey:'v',series:[{dataKey:'v'}],data:[{name:'A',v:-1}]}];
 for(const c of bad)assert.equal(viewer.parseChart(chartMarkup(c)),null);
 for(const c of ['<Chart content={globalThis.alert(1)}/>','<Chart content={{"chartType":"line"}} onclick="bad()"/>',chartMarkup({...line,series:[{dataKey:'close',label:'<Cite ref="x"/>'}]})])assert.equal(viewer.parse(c).children[0].tag,'visual-unavailable');
});
test('unresolved dynamic SVG and control blocks never show partial chart values',()=>{
 const tree=viewer.parse('<svg viewBox="0 0 100 100"><rect x="0" y="0" width="50" height="20"/>{#each [{x:2}] as a}<text x={a.x}>{a.x}</text>{/each}</svg><p>뒤 문장</p>');
 assert.equal(tree.children[0].dynamic,true);assert.equal(tree.children[1].tag,'p');assert.ok(JSON.stringify(tree).includes('뒤 문장'));
 const next=viewer.parse('{#each [{x:2}] as a}<row>{a.x}</row>{/each}<p>끝</p>');assert.equal(next.children[0].tag,'visual-unavailable');assert.equal(next.children[1].tag,'p');
 const stat=viewer.parse('<svg viewBox="0 0 100 100"><rect x={10} y="10" width="20" height="20"/><text x="10" y="20">확정</text></svg>');assert.notEqual(stat.children[0].dynamic,true);
});
test('chart count and total cells are bounded, plain reports remain plain',()=>{
 const t=viewer.parse(chartMarkup(line).repeat(13));assert.equal(t.children.filter(n=>n.tag==='chart').length,12);assert.equal(t.children.at(-1).tag,'visual-unavailable');
 const plain=viewer.parse('# 원문\n| 지수 | 값 |\n|---|---|\n|A|1|');assert.equal(plain.children.length,1);assert.equal(typeof plain.children[0],'string');
});

test('legacy identical series units are normalized only for presentation',()=>{
 const base={chartType:'bar',xKey:'index',series:[{dataKey:'change',label:'등락률',valueSuffix:'%'}],data:[{index:'A',change:-2.9},{index:'B',change:1.71}]};
 const source=chartMarkup(base),before=Buffer.from(source);
 const c=viewer.parse(source).children[0].chart;
 assert.equal(c.suffix,'%');assert.deepEqual(c.rows,[{x:'A',values:[-2.9]},{x:'B',values:[1.71]}]);assert.deepEqual(Buffer.from(source),before);
 assert.equal(viewer.parseChart(chartMarkup({...base,valueSuffix:'%'})).suffix,'%');
 assert.equal(viewer.parseChart(chartMarkup({...base,valueSuffix:'원'})),null);
 const dual={...base,series:[...base.series,{dataKey:'other',valueSuffix:'%'}],data:[{index:'A',change:1,other:2}]};
 assert.equal(viewer.parseChart(chartMarkup(dual)).suffix,'%');
 for(const other of [{dataKey:'other',valueSuffix:'원'},{dataKey:'other'},{dataKey:'other',valueSuffix:'<script>'}]){
  assert.equal(viewer.parseChart(chartMarkup({...dual,series:[base.series[0],other]})),null);
 }
 assert.equal(viewer.parseChart(chartMarkup({...base,series:[{...base.series[0],valueSuffix:'x'.repeat(13)}]})),null);
});

// 원문 그림의 글자색: 밝은 칸 위는 어둡게, 어두운 바탕은 밝게. 자료는 모두 지어낸 것.
class El{constructor(t){this.tag=t;this.children=[];this.attrs={};this.style={setProperty(){}};this.classList={add(){}}}
 append(...c){for(const x of c)this.children.push(...(x.tag==='#frag'?x.children:[x]))}setAttribute(k,v){this.attrs[k]=String(v)}getAttribute(k){return this.attrs[k]??null}}
const page={createElement:t=>new El(t),createElementNS:(ns,t)=>new El(t),createTextNode:t=>Object.assign(new El('#text'),{textContent:t}),createDocumentFragment:()=>new El('#frag')};
const all=e=>[e,...e.children.flatMap(all)];
const inks=body=>Object.fromEntries(all(viewer.render(page,'<svg viewBox="0 0 300 100">'+body+'</svg>')).filter(e=>e.tag==='text').map(e=>[e.children.map(c=>c.textContent).join(''),e.attrs.fill]));
const DARK='#182331',LIGHT='#dbeafe';
test('밝은 칸 위 글자는 어둡게, 어두운 칸과 칸 밖 글자는 그대로 밝게',()=>{
 const got=inks('<rect x="0" y="0" width="90" height="60" fill="#e8f5e9"/><rect x="100" y="0" width="90" height="60" fill="#fffde7"/><rect x="200" y="0" width="90" height="60" fill="#0f2a44"/>'
  +'<text x="45" y="20" text-anchor="middle" font-size="12">초록 칸</text><text x="105" y="40" font-size="12">노랑 칸</text><text x="285" y="20" text-anchor="end" font-size="12">어두운 칸</text><text x="45" y="85" text-anchor="middle" font-size="12">칸 밖</text>');
 assert.deepEqual(got,{'초록 칸':DARK,'노랑 칸':DARK,'어두운 칸':undefined,'칸 밖':undefined});
});
test('원문이 글자색을 정했어도 바탕과 구분되지 않을 때만 바꾼다',()=>{
 const got=inks('<rect x="0" y="0" width="100" height="100" fill="#ffebee"/><rect x="100" y="0" width="100" height="100" fill="#d97706"/>'
  +'<text x="10" y="20" font-size="10" fill="#ffffff">흰 글자</text><text x="10" y="40" font-size="10" fill="#b71c1c">빨간 글자</text><text x="10" y="60" font-size="10" fill="currentColor">기본</text><text x="110" y="20" font-size="10" fill="#ffffff">주황 위 흰색</text>'
  +'<text x="210" y="20" font-size="10" fill="#182331">바탕 위 어두운 글자</text><text x="210" y="40" font-size="10" fill="none">숨김</text>');
 assert.deepEqual(got,{'흰 글자':DARK,'빨간 글자':'#b71c1c','기본':DARK,'주황 위 흰색':'#ffffff','바탕 위 어두운 글자':LIGHT,'숨김':'none'});
});
test('겹친 칸·투명도·묶음·원·다각형과 색 없는 도형도 실제로 보이는 바탕으로 판단한다',()=>{
 const t=(x,y,s)=>'<text x="'+x+'" y="'+y+'" font-size="10" text-anchor="middle">'+s+'</text>';
 assert.deepEqual(inks('<rect x="0" y="0" width="300" height="100" fill="#ffffff"/><rect x="0" y="0" width="60" height="40" fill="#123"/>'+t(30,20,'겹침')+t(100,20,'흰 바탕')),{'겹침':undefined,'흰 바탕':DARK});
 assert.deepEqual(inks('<rect x="0" y="0" width="60" height="40" fill="#ffffff" opacity="0.1"/>'+t(30,20,'옅음')+'<rect x="100" y="0" width="60" height="40" fill="#ffffff10"/>'+t(130,20,'옅음2')+'<rect x="200" y="0" width="60" height="40" fill="none" stroke="white"/>'+t(230,20,'테두리만')),{'옅음':undefined,'옅음2':undefined,'테두리만':undefined});
 assert.deepEqual(inks('<g fill="#eeeeee"><circle cx="30" cy="30" r="20"/></g>'+t(30,30,'원')+'<polygon points="100,0 160,0 130,60" fill="#ffe"/>'+t(130,20,'세모')+t(103,55,'세모 밖')+'<rect x="200" y="0" width="60" height="40"/>'+t(230,20,'색 없는 칸')),{'원':DARK,'세모':DARK,'세모 밖':undefined,'색 없는 칸':DARK});
 assert.deepEqual(inks('<g fill="#182331" font-size="10" text-anchor="middle"><text x="30" y="20">묶음 글자</text></g>'),{'묶음 글자':LIGHT});
});
test('그림 맨 바깥에 적힌 fill은 화면 스타일이 덮으므로 글자색 계산에 쓰지 않는다',()=>{
 for(const fill of ['none','#111111']){const src='<svg viewBox="0 0 300 100" fill="'+fill+'"><rect x="0" y="0" width="90" height="60" fill="#e8f5e9"/><text x="10" y="20" font-size="12">밝은 칸</text><text x="150" y="80" font-size="12">칸 밖</text></svg>';
  const got=Object.fromEntries(all(viewer.render(page,src)).filter(e=>e.tag==='text').map(e=>[e.children.map(c=>c.textContent).join(''),e.attrs.fill]));assert.deepEqual(got,{'밝은 칸':DARK,'칸 밖':undefined},fill)}
});
test('글자색 보정은 원문 해석 결과와 허용 속성을 바꾸지 않고, 안쪽 svg와 깨진 값에도 안전하다',()=>{
 const src='<svg viewBox="0 0 90 90"><rect width="90" height="90" fill="#efe"/><text x="9" y="30" style="fill:#fff" onclick="x()" fill="var(--c)">글</text></svg>',before=JSON.stringify(viewer.parse(src));
 const el=all(viewer.render(page,src)).find(e=>e.tag==='text');assert.deepEqual(el.attrs,{x:'9',y:'30',fill:DARK});assert.equal(JSON.stringify(viewer.parse(src)),before);
 assert.deepEqual(inks('<rect width="90" height="90" fill="#efe"/><svg viewBox="0 0 9 9"><text x="1" y="5">안쪽</text></svg>'),{'안쪽':undefined});
 assert.deepEqual(inks('<rect x="a" width="-5" fill="#12345"/><polygon points="1,2"/><circle fill="url(#a)"/><text>빈 자리</text>'),{'빈 자리':undefined});
 const t0=Date.now();inks('<rect x="0" y="0" width="90" height="90" fill="#efe"/>'.repeat(3900)+'<text x="9" y="30">가</text>'.repeat(2000));assert.ok(Date.now()-t0<4000);
});
