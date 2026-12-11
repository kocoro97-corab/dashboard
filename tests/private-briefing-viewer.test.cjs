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
