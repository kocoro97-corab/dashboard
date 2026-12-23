'use strict';
// 기사 목록의 '보유' 배지: 화면에서만 맞춰 보고, 보유가 아니면 붙이지 않으며, 밖으로 보내지 않는다. 모두 지어낸 종목.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'..','js','page-news.js'),'utf8');
const from=src.indexOf(' async function annotateNews(){'),to=src.indexOf('\n function symbols(){',from);
class N{constructor(t,x,c){this.tag=t;this.textContent=x||'';this.className=c||'';this.children=[];this.dataset={}}
 append(...x){for(const n of x){n.parent=this;this.children.push(n)}}
 replaceWith(n){const p=this.parent;p.children[p.children.indexOf(this)]=n;n.parent=p}
 querySelector(q){return this.children.find(c=>q.startsWith('.')?c.className===q.slice(1):c.tag===q)||null}}
const el=(t,x,c)=>new N(t,x,c);
function setup(titles){
 assert.ok(from>0&&to>from);
 const cards=titles.map(t=>{const a=el('article',undefined,'news');a.append(el('strong',t));return a}),own={now:[]},calls=[];
 const net=new Proxy(function(){},{apply(){calls.push('call');throw Error('밖으로 보내면 안 됨')}});
 const make=new Function('root','EXT_MASTER','view','el','btn','newsHoldings','articleMatches','filterNewsByDay','fetch','XMLHttpRequest',
  "let newsVersion=0,krNamesKey=null,nameRevision=0,active=true,titleMatchCache=new Map();"+src.slice(from,to)+";return annotateNews;");
 const run=make({InstrumentNames:{load:async()=>true,search:()=>[]}},{byCode:new Map([['990010',{code:'990010',name:'가나전기'}],['990020',{code:'990020',name:'다라중공'}]])},{querySelectorAll:()=>cards},el,t=>el('button',t),()=>own.now,new WeakMap(),()=>{},net,net);
 const seen=i=>(cards[i].querySelector('.nev5-news-links')?.children||[]).map(n=>n.className==='nev5-owned'?'['+n.textContent+']':n.tag==='button'?n.textContent:'').filter(Boolean);
 return {run,own,seen,calls};
}
test('보유한 종목이 제목에 있는 기사만 배지가 붙고, 보유가 바뀌면 배지도 바뀐다',async()=>{
 const x=setup(['가나전기, 새 공장 착공','다라중공 수주 소식','시장 전체 소식','가나전기·다라중공 협력']);
 await x.run();assert.deepEqual([0,1,2,3].map(x.seen),[['가나전기 (990010) 분석'],['다라중공 (990020) 분석'],[],['가나전기 (990010) 분석','다라중공 (990020) 분석']],'계좌를 읽기 전에는 배지가 없다');
 x.own.now=['990010'];await x.run();
 assert.deepEqual([0,1,2,3].map(x.seen),[['[보유]','가나전기 (990010) 분석'],['다라중공 (990020) 분석'],[],['[보유]','가나전기 (990010) 분석','다라중공 (990020) 분석']]);
 x.own.now=[];await x.run();assert.deepEqual(x.seen(0),['가나전기 (990010) 분석'],'보유가 없어지면 배지도 없어진다');assert.deepEqual(x.calls,[]);
});

test('AI 뉴스에 넘기는 보유 목록: 계좌를 못 읽었으면 없음(null), 일부만 읽었으면 그렇다고 표시한다',()=>{
 const at=src.indexOf('   const aiOpts={held:'),line=src.slice(at,src.indexOf('\n',at));assert.ok(at>0);
 const held=(snap,list=[{code:'990010'}])=>new Function('ctxRef','holdings','root',line+';return aiOpts.held();')({snapshot(){if(snap instanceof Error)throw snap;return snap}},()=>list,{});
 for(const s of [undefined,{},{status:'unqueried',details:[]},new Error('x')])assert.equal(held(s),null);
 const all=held({status:'ok',complete:true,details:[{}]}),part=held({status:'ok',complete:false,details:[{}]}),unknown=held({status:'ok',details:[{}]});
 assert.equal(all.length,1);assert.ok(!all.partial);assert.equal(part.partial,true);assert.equal(unknown.partial,true,'다 읽었는지 모르면 일부로 본다');
});
