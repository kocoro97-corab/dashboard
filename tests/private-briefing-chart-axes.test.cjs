'use strict';
// 뉴스·이벤트 AI 원문 차트: 막대 이름 전부 표시(좁으면 위아래 두 줄, 그래도 겹치면 가로 막대), 내부 키 이름(name·who)을 축 제목으로 쓰지 않음,
// 세로축 눈금은 보기 좋은 간격, 막대 값 글자는 막대 밖에.
const test=require('node:test'),assert=require('node:assert/strict');
const viewer=require('../js/private-briefing-viewer.js');
class N{constructor(t){this.tagName=t;this.children=[];this.attrs={};this.textContent='';this.style={};this.className='';this.classList={add:()=>{}}}
 append(...c){for(const x of c){if(x&&x.frag){this.children.push(...x.children)}else this.children.push(x)}}setAttribute(k,v){this.attrs[k]=String(v)}getAttribute(k){return this.attrs[k]??null}}
const doc={createElement:t=>new N(t),createElementNS:(ns,t)=>new N(t),createTextNode:t=>Object.assign(new N('#text'),{textContent:t}),createDocumentFragment:()=>Object.assign(new N('#frag'),{frag:true})};
const walk=(e,o=[])=>{o.push(e);for(const c of e.children||[])walk(c,o);return o};
// 실제 폭 W와 본문 글자 크기 fs를 흉내 낸 화면에서 그린다. 폭이 바뀌면 resize로 다시 그린다.
function screen(c,W,fs=16){
 let fire,off=false,width=W;const real={...doc,defaultView:{ResizeObserver:class{constructor(f){fire=f}observe(){}disconnect(){off=true}},getComputedStyle:()=>({fontSize:fs+'px'})}};
 class M extends N{getBoundingClientRect(){return {width}}replaceChildren(...x){this.children=[];this.append(...x)}}
 real.createElement=t=>new M(t);real.createElementNS=(ns,t)=>new M(t);
 const root=viewer.render(real,'<Chart content={'+JSON.stringify(c)+'}/>'),svg=()=>walk(root).find(e=>e.tagName==='svg');fire();
 return {root,svg,resize:w=>{width=w;fire()},drop:()=>{walk(root).find(e=>e.tagName==='figure').isConnected=false;fire();return off}};
}
const em=s=>[...String(s)].reduce((w,ch)=>w+(ch.charCodeAt(0)>0x2e80?1:0.6),0);
const boxes=svg=>texts(svg).filter(x=>x.t).map(({t,a})=>{const f=Number(a['font-size']),w=em(t)*f,x=Number(a.x)-(a['text-anchor']==='middle'?w/2:a['text-anchor']==='end'?w:0),y=Number(a.y);return {t,l:x,r:x+w,top:y-f*.8,b:y+f*.2,a}});
const clean=(svg,W,msg)=>{const b=boxes(svg),H=Number(svg.attrs.viewBox.split(' ')[3]);
 assert.equal(svg.attrs.viewBox.split(' ')[2],String(W),msg+' 그림 폭 = 화면 폭');
 for(const x of b)assert.ok(x.l>=-1&&x.r<=W+1&&x.top>=-2&&x.b<=H+2,msg+' 그림 밖: '+x.t);
 b.forEach((x,i)=>b.slice(i+1).forEach(y=>assert.ok(!(x.l<y.r-1&&y.l<x.r-1&&x.top<y.b-1&&y.top<x.b-1),msg+' 겹침: '+x.t+' / '+y.t)));return b};
const draw=c=>{const f=viewer.render(doc,'<Chart content={'+JSON.stringify(c)+'}/>');const svg=walk(f).find(e=>e.tagName==='svg');assert.ok(svg,'svg');return svg};
const texts=svg=>walk(svg).filter(e=>e.tagName==='text').map(e=>({t:e.children.length?'':e.textContent,a:e.attrs}));
const rates={chartType:'bar',xKey:'name',series:[{dataKey:'r',label:'12/21 등락률'}],valueSuffix:'%',data:[['S&P500',0.73],['나스닥',0.52],['다우',0.38],['러셀2000',0.21],['SOX',-0.68],['코스피',2.72],['코스닥',1.65]].map(([name,r])=>({name,r}))};
test('막대 7개면 이름 7개, 축 제목에 내부 키 없음, 눈금은 1 간격',()=>{
 const t=texts(draw(rates)).map(x=>x.t);
 for(const n of ['S&P500','나스닥','다우','러셀2000','SOX','코스피','코스닥'])assert.ok(t.includes(n),n);
 assert.ok(!t.includes('name'));
 const ticks=texts(draw(rates)).filter(x=>x.a['text-anchor']==='end').map(x=>x.t);
 assert.deepEqual(ticks,['-1%','0%','1%','2%','3%']);
});
test('투자자별 순매수: 천 단위 쉼표 눈금, 값 글자는 막대 밖(양수 위, 음수 아래)',()=>{
 const c={chartType:'bar',xKey:'who',series:[{dataKey:'k',label:'코스피'},{dataKey:'q',label:'코스닥'}],valueSuffix:'억',data:[{who:'외국인',k:-4210,q:-1025},{who:'기관',k:12962,q:1284},{who:'개인',k:-9076,q:46}]};
 const svg=screen(c,800).svg(),all=texts(svg),t=all.map(x=>x.t);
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
const seven=['가나','가나다라마','가나ABC','가나다라바','가나다라사','AB가나다라마바사아','가나다라자'];
const bars=(names,suffix='억')=>({chartType:'bar',xKey:'name',series:[{dataKey:'v',label:'값',valueSuffix:suffix}],data:names.map((name,i)=>({name,v:5500-i*700}))});
test('글자는 본문 크기 그대로: 좁은 화면에서도 줄지 않고, 기울이지 않는다',()=>{
 for(const [W,fs] of [[300,16],[620,16],[860,18]]){const b=clean(screen(bars(seven),W,fs).svg(),W,W+'px');assert.ok(b.every(x=>Number(x.a['font-size'])===fs&&!x.a.transform));}
});
test('이름이 겹치면 위아래 두 줄로 번갈아, 한 줄에 들어가면 한 줄',()=>{
 const rows=(names,W)=>{const b=clean(screen(bars(names),W).svg(),W,W+'px');const ys=names.map(n=>b.find(x=>x.t===n)?.a.y);assert.ok(ys.every(Boolean),'이름이 모두 보임');return ys};
 const two=rows(seven,620);assert.equal(new Set(two).size,2);two.forEach((y,i)=>assert.equal(y,two[i%2]));assert.ok(Number(two[1])>Number(two[0]));
 assert.equal(new Set(rows(['가','나','다'],620)).size,1);
});
test('두 줄로도 겹치면 가로 막대로 눕히고 이름은 왼쪽, 긴 이름은 두 줄로 나눠 모두 보인다',()=>{
 const svg=screen(bars(seven),300).svg(),b=clean(svg,300,'300px'),rects=walk(svg).filter(e=>e.tagName==='rect');
 assert.equal(rects.length,7);assert.equal(new Set(rects.map(r=>r.attrs.x)).size,1,'같은 0선에서 시작');
 const w=rects.map(r=>Number(r.attrs.width));assert.ok(w.every((v,i)=>!i||v<w[i-1]),'값 순서대로 짧아짐');
 const all=b.map(x=>x.t).join('');for(const n of seven)assert.ok(all.includes(n),n);
 assert.ok(b.find(x=>x.t==='가나').r<=Number(rects[0].attrs.x));
});
test('접고 펴서 폭이 바뀌면 다시 그리고, 원문 숫자 표는 그대로다. 화면에서 빠지면 그만둔다',()=>{
 const s=screen(bars(seven),620),table=()=>JSON.stringify(walk(walk(s.root).find(e=>e.tagName==='table')).map(e=>e.textContent)),before=table();
 clean(s.svg(),620,'펼침');s.resize(300);clean(s.svg(),300,'접음');s.resize(620);clean(s.svg(),620,'다시 펼침');assert.equal(table(),before);
 assert.equal(walk(s.root).filter(e=>e.tagName==='svg').length,1);assert.equal(s.drop(),true);
});
test('날짜가 많은 선 차트는 눕히지 않고 겹치지 않는 날짜만 적으며 마지막 날짜는 남긴다',()=>{
 const c={chartType:'line',xKey:'d',series:[{dataKey:'v',label:'값'}],data:Array.from({length:40},(_,i)=>({d:'12/'+String(i+10),v:100+i%7}))};
 for(const W of [300,620,860]){const b=clean(screen(c,W).svg(),W,W+'px');assert.ok(b.some(x=>x.t==='12/49'),'마지막 날짜');assert.ok(b.filter(x=>x.t.startsWith('12/')).length>=3)}
});
test('여러 막대·음수·가로 배치도 어느 폭에서나 글자가 겹치거나 잘리지 않는다',()=>{
 const two={chartType:'bar',xKey:'who',series:[{dataKey:'k',label:'가'},{dataKey:'q',label:'나'}],valueSuffix:'억',data:[{who:'외국인',k:-4210,q:-1025},{who:'기관',k:12962,q:1284},{who:'개인',k:-9076,q:46}]};
 for(const W of [260,300,344,480,620,690,860])for(const [n,c] of [['둘',two],['등락률',rates],['눕힘',{...two,layout:'vertical'}],['스무 개',bars(Array.from({length:20},(_,i)=>'가상종목'+i))],['여든 개',{...bars(Array.from({length:80},(_,i)=>'항목'+i)),data:Array.from({length:80},(_,i)=>({name:'항목'+i,v:i-40}))}]])clean(screen(c,W).svg(),W,n+' '+W+'px');
});
test('원문이 직접 그린 그림도 칸 폭까지 키운다',()=>{
 const f=viewer.render(doc,'<svg viewBox="0 0 400 200"><rect x="1" y="1" width="9" height="9"/><text x="10" y="40" font-size="9">가</text></svg>'),s=walk(f).find(e=>e.tagName==='svg');
 assert.equal(s.style.maxWidth,'600px');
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
