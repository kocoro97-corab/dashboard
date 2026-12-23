'use strict';
// 홈 '오늘 볼 것': 합성 보유 종목으로 −5% 손절선·3% 경계·알림 손절가 우선·미확인 처리와 주도주 변화 표시를 확인한다.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const W=require('../js/today-watch-v1.js'),R=require('../js/portfolio-risk-v1.js');
const h=(code,avgPrice,currentPrice,o={})=>({code,name:'예시'+code,market:'domestic',currency:'KRW',quantity:10,avgPrice,currentPrice,...o});
test('평단 −5% 기준으로 3% 안과 손절선 아래만 고르고 손절선에 가까운 순서로 놓는다',()=>{
 const v=W.watch([h('000010',10000,9500),h('000020',10000,9785),h('000030',10000,9786),h('000040',10000,9000),h('000050',10000,12000)]);
 assert.deepEqual(v.near.map(x=>[x.code,x.hit]),[['000010',true],['000020',false],['000040',true]]);
 assert.equal(v.near[1].gap,3);assert.deepEqual(v.near.map(x=>x.deep),[false,false,true]);assert.equal(v.count,5);assert.equal(v.unknown,0);
 assert.equal(W.gapText(v.near[0]),'손절선에 닿음');assert.match(W.gapText(v.near[2]),/손절선 아래 5\.3%/);
});
test('위험표 기본 −7%는 그대로이고, −5% 계산은 위험표 함수와 같다',()=>{
 assert.equal(R.DEFAULTS.stopPct,7);assert.equal(W.STOP_PCT,5);
 const p=R.position({avgPrice:10000,currentPrice:9700},5),mine=W.watch([h('000010',10000,9700)]).near[0];
 assert.equal(mine.stop,p.stopPrice);assert.ok(Math.abs(mine.gap-p.toStopPct)<1e-5);
});
test('알림에 넣은 손절가가 먼저이고, 해외 종목에는 쓰지 않는다',()=>{
 const levels=c=>c==='000010'?{stop:9900}:c==='AAPL'?{stop:1}:null;
 const v=W.watch([h('000010',10000,10000),h('AAPL',100,96,{market:'overseas',currency:'USD'})],{levels});
 assert.deepEqual(v.near.map(x=>[x.code,x.own]),[['000010',true],['AAPL',false]]);
 assert.equal(W.watch([h('000010',null,9950)],{levels}).near[0].stop,9900,'평단을 몰라도 직접 정한 손절가로 본다');
 assert.equal(W.watch([h('000010',10000,9600)],{levels:()=>{throw Error('x')}}).near.length,1);
});
test('시세·평단을 모르면 0으로 보지 않고 따로 세고, 임시 줄과 수량 0은 뺀다',()=>{
 const v=W.watch([h('000010',10000,null),h('000020',null,100),h('000030',10000,0),h('000040',10000,9000,{draft:true}),h('000050',10000,9000,{quantity:0}),null]);
 assert.deepEqual([v.count,v.unknown,v.near.length],[3,3,0]);
 assert.deepEqual(W.watch(undefined),{count:0,unknown:0,near:[]});
});
test('서버 응답 모양이 다르면 버리고, 종목 코드 형식이 다른 줄은 뺀다',()=>{
 assert.equal(W.change({success:true}),null);
 const v=W.change({day:'2026-12-22',items:[{period:'5d',prev:'2026-12-21',steady:true,in:[['000010','가'],['<b>','x']],out:[]},{period:'9d',prev:null}]});
 assert.deepEqual(v.items.map(x=>x.period),['5d']);assert.deepEqual(v.items[0].in,[{code:'000010',name:'가'}]);
});
test('서버 읽기: 30분 재사용, 실패하면 5분 쉬고, 로그인 전에는 보내지 않는다',async()=>{
 let t=1e6,n=0,bad=false,ok=false;const calls=[];
 const s=W.create({now:()=>t,ready:()=>ok,post:async a=>{calls.push(a);n++;if(bad)throw Error('x');return {day:'2026-12-22',items:[]}}});
 await s.load();assert.equal(n,0);ok=true;
 const [a,b]=await Promise.all([s.load(),s.load()]);assert.equal(n,1);assert.ok(a&&b);assert.deepEqual(calls,['krxLeaderChange']);
 assert.equal(await s.load(),false);t+=30*60000;bad=true;await s.load();assert.equal(n,2);assert.equal(s.state().failed,true);assert.ok(s.state().data,'앞서 받은 값은 남긴다');
 assert.equal(await s.load(),false);t+=5*60000;bad=false;await s.load();assert.equal(n,3);assert.equal(s.state().failed,false);
});
class N{constructor(t,d){this.tagName=t;this.ownerDocument=d;this.children=[];this.dataset={};this.on={}}append(...x){this.children.push(...x)}replaceChildren(...x){this.children=x}addEventListener(k,f){this.on[k]=f}}
const doc={createElement:t=>new N(t,doc)},all=n=>[n,...n.children.flatMap(c=>c instanceof N?all(c):[{textContent:String(c)}])],text=n=>all(n).map(x=>x.textContent||'').join(' ');
test('화면: 기준 문구, 종목 열기, 비교 자료 쌓는 중, 채우는 중 안내',()=>{
 const hold=new N('div',doc),low=new N('div',doc),picked=[];
 const base={snap:{complete:false,combined:[h('000010',10000,9600),h('AAPL',100,96,{market:'overseas',currency:'USD'}),h('7203',100,96,{market:'overseas',currency:'JPY'})]},onPick:r=>picked.push([r.code,r.market])};
 assert.equal(W.render({hold,low},{...base,lead:{data:null}}),true);assert.equal(W.render({hold,low},{...base,lead:{data:null}}),false,'같으면 다시 그리지 않음');
 assert.match(text(hold),/평단 −5% 기준\(위험표는 −7%\)/);assert.match(text(hold),/일부 계좌/);assert.match(text(hold),/95\.00 USD/);
 for(const b of all(hold).filter(x=>x.tagName==='button'))b.on.click();
 assert.deepEqual(picked.sort(),[['000010','KR'],['AAPL','US']],'국내와 미국 종목만 눌러서 연다');
 W.render({hold,low},{...base,lead:{data:W.change({day:'2026-12-22',items:[{period:'5d',prev:null,in:[],out:[]}]})}});assert.match(text(low),/비교 자료를 쌓는 중/);
 W.render({hold,low},{...base,lead:{data:W.change({day:'2026-12-22',items:[{period:'5d',prev:'2026-12-21',steady:false,in:[['000010','가나']],out:[['000020','다라']]},{period:'20d',prev:'2026-12-21',steady:true,in:[],out:[]}]})}});
 assert.match(text(low),/새로 가나 빠짐 다라/);assert.match(text(low),/상위 20 그대로/);assert.match(text(low),/과거 일봉을 채우는 중/);assert.match(text(low),/12-22 종가 · 12-21과 비교/);
 W.render({hold,low},{snap:{complete:false},lead:{failed:true}});assert.match(text(hold),/아직 읽지 않았습니다/);assert.match(text(low),/받지 못했습니다/);
});
test('손절선 점검: 한 종목 한 줄, 가까운 순, 크게 내려간 종목은 접고 펼친 상태는 지킨다',()=>{
 const hold=new N('div',doc),low=new N('div',doc),rows=[h('000010',10000,9000),h('000020',10000,9600),h('000030',10000,5000),h('000040',10000,9300)];
 W.render({hold,low},{snap:{complete:true,combined:rows}});
 const names=n=>all(n).filter(x=>x.tagName==='button').map(x=>x.textContent),fold=()=>hold.children.find(x=>x.tagName==='details');
 const list=hold.children.find(x=>x.tagName==='ul');assert.deepEqual(names(list),['예시000020','예시000040']);
 for(const li of list.children)assert.deepEqual([li.className,li.children.length],['tdw-line',3]);
 assert.ok(!fold().open);assert.match(text(fold()),/손절선보다 5% 넘게 내려간 2종목 보기/);assert.deepEqual(names(fold()),['예시000010','예시000030']);
 fold().open=true;fold().on.toggle();
 W.render({hold,low},{snap:{complete:true,combined:rows.map(r=>({...r,currentPrice:r.currentPrice+1}))}});assert.equal(fold().open,true);
 // 가까운 종목이 많으면 6개까지만 보이고 나머지도 접힌 칸에 있다(빠뜨리지 않음).
 W.render({hold,low},{snap:{complete:true,combined:Array.from({length:9},(_,i)=>h('00010'+i,10000,9500+i))}});
 assert.equal(names(hold).length,9);assert.match(text(fold()),/^\s*손절선 가까운 종목 3개 더 보기/);
});
test('좁은 화면: 손절 값은 늘 보이고 현재가만 숨기며, 전체 값은 줄 설명에 있다',()=>{
 const hold=new N('div',doc),low=new N('div',doc);W.render({hold,low},{snap:{complete:true,combined:[h('000010',10000,9600)]}});
 const li=hold.children.find(x=>x.tagName==='ul').children[0],[now,stop]=li.children[2].children;
 assert.equal(now.className,'tdw-now');assert.match(now.textContent,/^현재 9,600/);assert.ok(!stop.className);assert.match(stop.textContent,/^손절 9,500/);
 for(const t of ['예시000010','현재 9,600','손절 9,500'])assert.ok(li.title.includes(t),li.title);
 const css=fs.readFileSync(path.join(__dirname,'..','js','today-watch-v1.js'),'utf8');
 assert.match(css,/\.tdw-lines\{container-type:inline-size\}/);assert.match(css,/@container \(min-width:430px\)\{[^@]*\.tdw-now\{display:inline\}/);
});
test('계좌 값을 저장하거나 보내지 않는다',()=>{
 const s=fs.readFileSync(path.join(__dirname,'..','js','today-watch-v1.js'),'utf8');
 assert.doesNotMatch(s,/localStorage|sessionStorage|indexedDB|\bfetch\(/);assert.equal((s.match(/fn\('/g)||[]).length,1);
});
