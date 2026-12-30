'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const M=require('../js/method-note-v1.js');
function fakeDoc(){
 const mk=tag=>({tagName:tag,children:[],textContent:'',className:'',dataset:{},id:'',append(...x){this.children.push(...x)}});
 const head=mk('head');
 return {head,createElement:mk,getElementById:id=>head.children.find(x=>x.id===id)||null};
}
const texts=n=>[n.textContent,...(n.children||[]).flatMap(texts)].filter(Boolean);
test('선정·분석 방식: 화면마다 접힌 설명, 글자만 그림',()=>{
 for(const key of ['sectors','stocks','strategy','accountsOverview','accountsHoldings']){
  const doc=fakeDoc(),d=M.make(doc,key);
  assert.equal(d.tagName,'details');assert.equal(d.className,'mth-note');assert.notEqual(d.open,true,'처음에는 접힘');
  assert.equal(d.children[0].tagName,'summary');assert.equal(d.children[0].textContent,'선정·분석 방식');
  assert.ok(d.children.some(x=>x.tagName==='ul'&&x.children.length>0));
  assert.equal(doc.head.children.filter(x=>x.tagName==='style').length,1);
 }
 assert.equal(M.make(fakeDoc(),'없는화면'),null);
});
test('설명 문구가 실제 계산 기준과 맞음',()=>{
 const all=k=>M.TEXTS[k].flatMap(([h,l])=>[h,...l]).join(' ');
 assert.match(all('sectors'),/35%.*45%.*20%/);assert.match(all('sectors'),/12개/);assert.match(all('sectors'),/상위 6개/);assert.match(all('sectors'),/60% 이상/);
 assert.match(all('stocks'),/RSI 75 이상/);assert.match(all('stocks'),/1\.2배/);assert.match(all('stocks'),/RSI\(14/);
 assert.match(all('strategy'),/2% 이하.*30% 이하.*10% 이내.*3:1/);
 assert.match(all('accountsOverview'),/−7%/);assert.match(all('accountsOverview'),/\+15%/);assert.match(all('accountsOverview'),/25%/);
 // 문구가 실제 상수와 어긋나지 않게 원본 값도 확인
 const fs=require('node:fs'),path=require('node:path'),read=f=>fs.readFileSync(path.join(__dirname,'../js',f),'utf8');
 assert.match(read('themes.js'),/\.35\*rr\[i\]\+\.45\*rv\[i\]\+\.2\*rq\[i\]/);assert.match(read('themes.js'),/TH_CAND=12,TH_TOP=6/);
 assert.match(read('invest-workflow.js'),/m\.rsi>=75/);assert.match(read('invest-workflow.js'),/m\.volumeRatio>=1\.2/);
 assert.match(read('portfolio-risk-v1.js'),/stopPct:7,targetPct:15,concentration:0\.25/);
 assert.match(read('leader-radar-v1.js'),/maxWeight:0\.3/);
});
test('화면 연결: 산업·테마·종목 분석·투자 전략·계좌가 설명을 붙임',()=>{
 const fs=require('node:fs'),path=require('node:path'),read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
 assert.match(read('js/page-sectors.js'),/MYInvestMethodNoteV1\?\.make\?\.\(document,'sectors'\)/);
 assert.match(read('js/page-stocks.js'),/MYInvestMethodNoteV1\?\.make\?\.\(document,'stocks'\)/);
 assert.match(read('js/page-strategy.js'),/MYInvestMethodNoteV1\?\.make\?\.\(document,'strategy'\)/);
 const acc=read('js/page-accounts.js');assert.match(acc,/'accountsOverview'/);assert.match(acc,/'accountsHoldings'/);
 assert.match(read('index.html'),/<script defer src="js\/method-note-v1\.js\?v=1"><\/script>/);
});
test('매매 제안 카드의 규칙이 투자 전략·종목 분석 안내 맨 앞과 TOP20 주도주 설명에 있음',()=>{
 globalThis.MYInvestTradeIdeaV1=require('../js/trade-idea-v1.js');
 try{for(const key of ['strategy','stocks']){const all=texts(M.make(fakeDoc(),key));assert.equal(all[1],'매매 제안 카드');const t=all.join(' ');
  assert.match(t,/최근 5거래일 안에/);assert.match(t,/오늘 고점에서 눌림/);assert.match(t,/마감된 최근 10봉 저점/);assert.match(t,/3·6·9%/)}
  assert.doesNotMatch(texts(M.make(fakeDoc(),'sectors')).join(' '),/매매 제안 카드/)}finally{delete globalThis.MYInvestTradeIdeaV1}
 assert.match(require('../js/leader-pick-v1.js').METHOD.join(' '),/최근 5거래일 안에 네 조건/);
});
