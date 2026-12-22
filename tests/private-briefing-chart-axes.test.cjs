'use strict';
// 뉴스·이벤트 AI 원문 차트: 막대 이름 전부 표시(좁으면 기울임), 내부 키 이름(name·who)을 축 제목으로 쓰지 않음,
// 세로축 눈금은 보기 좋은 간격, 막대 값 글자는 막대 밖에.
const test=require('node:test'),assert=require('node:assert/strict');
const viewer=require('../js/private-briefing-viewer.js');
class N{constructor(t){this.tagName=t;this.children=[];this.attrs={};this.textContent='';this.style={};this.className='';this.classList={add:()=>{}}}
 append(...c){for(const x of c){if(x&&x.frag){this.children.push(...x.children)}else this.children.push(x)}}setAttribute(k,v){this.attrs[k]=String(v)}}
const doc={createElement:t=>new N(t),createElementNS:(ns,t)=>new N(t),createTextNode:t=>Object.assign(new N('#text'),{textContent:t}),createDocumentFragment:()=>Object.assign(new N('#frag'),{frag:true})};
const walk=(e,o=[])=>{o.push(e);for(const c of e.children||[])walk(c,o);return o};
const draw=c=>{const f=viewer.render(doc,'<Chart content={'+JSON.stringify(c)+'}/>');const svg=walk(f).find(e=>e.tagName==='svg');assert.ok(svg,'svg');return svg};
const texts=svg=>walk(svg).filter(e=>e.tagName==='text').map(e=>({t:e.children.length?'':e.textContent,a:e.attrs}));
const rates={chartType:'bar',xKey:'name',series:[{dataKey:'r',label:'12/21 등락률'}],valueSuffix:'%',data:[['S&P500',0.73],['나스닥',0.52],['다우',0.38],['러셀2000',0.21],['SOX',-0.68],['코스피',2.72],['코스닥',1.65]].map(([name,r])=>({name,r}))};
test('막대 7개면 이름 7개, 축 제목에 내부 키 없음, 눈금은 1 간격',()=>{
 const t=texts(draw(rates)).map(x=>x.t);
 for(const n of ['S&P500','나스닥','다우','러셀2000','SOX','코스피','코스닥'])assert.ok(t.includes(n),n);
 assert.ok(!t.includes('name'));
 const ticks=t.filter(x=>/%$/.test(x));
 assert.deepEqual(ticks,['-1%','0%','1%','2%','3%']);
});
test('투자자별 순매수: 천 단위 쉼표 눈금, 값 글자는 막대 밖(양수 위, 음수 아래)',()=>{
 const c={chartType:'bar',xKey:'who',series:[{dataKey:'k',label:'코스피'},{dataKey:'q',label:'코스닥'}],valueSuffix:'억',data:[{who:'외국인',k:-4210,q:-1025},{who:'기관',k:12962,q:1284},{who:'개인',k:-9076,q:46}]};
 const svg=draw(c),all=texts(svg),t=all.map(x=>x.t);
 assert.ok(!t.includes('who'));assert.ok(t.includes('외국인')&&t.includes('기관')&&t.includes('개인'));
 assert.ok(t.includes('12,962억')&&t.includes('-9,076억'));
 const ticks=t.filter(x=>/^-?[\d,]+억$/.test(x)&&!['12,962억','-9,076억','-4,210억','-1,025억','1,284억','46억'].includes(x));
 assert.ok(ticks.every(x=>Number(x.replace(/[,억]/g,''))%5000===0),ticks.join(' '));
 const rects=walk(svg).filter(e=>e.tagName==='rect'),label=v=>all.find(x=>x.t===v).a;
 const big=rects.find(r=>Number(r.attrs.height)===Math.max(...rects.map(x=>Number(x.attrs.height))));
 assert.ok(Number(label('12,962억').y)<Number(big.attrs.y),'양수 값은 막대 위');
 const neg=rects.filter(r=>Number(r.attrs.height)>0).sort((a,b)=>Number(b.attrs.y)+Number(b.attrs.height)-Number(a.attrs.y)-Number(a.attrs.height))[0];
 assert.ok(Number(label('-9,076억').y)>Number(neg.attrs.y)+Number(neg.attrs.height),'음수 값은 막대 아래');
});
test('이름이 길어 칸보다 넓으면 기울여 모두 표시, 원문 축 제목은 그대로',()=>{
 const c={...rates,xAxisLabel:'지수',data:rates.data.map(d=>({...d,name:d.name+' 지수 선물'}))};
 const all=texts(draw(c));
 const names=all.filter(x=>/지수 선물|지수 …|선물/.test(x.t));assert.equal(names.length,7);assert.ok(names.every(x=>/rotate\(-40/.test(x.a.transform||'')));
 assert.ok(all.some(x=>x.t==='지수'));
});
test('눈금 소수 자리: 25는 정수, 2.5는 한 자리, 0.25는 두 자리',()=>{
 const t=c=>texts(draw({chartType:'line',xKey:'d',series:[{dataKey:'v',label:'값'}],data:c.map((v,i)=>({d:'D'+i,v}))})).map(x=>x.t).filter(x=>/^-?[\d.,]+$/.test(x));
 assert.deepEqual(t([0,90]),['0','25','50','75','100']);
 assert.deepEqual(t([0,9]),['0.0','2.5','5.0','7.5','10.0']);
 assert.deepEqual(t([0,0.9]),['0.00','0.25','0.50','0.75','1.00']);
});
test('세로축 범위를 원문이 정해도 값 글자는 그림 안에 머문다',()=>{
 const c={...rates,yAxisMin:-1,yAxisMax:3,data:[{name:'다우',r:0.38},{name:'SOX',r:-1},{name:'코스피',r:3},{name:'코스닥',r:1.65}]};
 const all=texts(draw(c)),nameY=Math.min(...all.filter(x=>['SOX','코스피'].includes(x.t)).map(x=>Number(x.a.y)));
 const vals=all.filter(x=>/%$/.test(x.t)&&x.a['text-anchor']==='middle');assert.equal(vals.length,4);
 for(const x of vals)assert.ok(Number(x.a.y)>=10&&Number(x.a.y)<nameY-10,'이름 줄과 겹치지 않음: '+x.t+' '+x.a.y);
});
