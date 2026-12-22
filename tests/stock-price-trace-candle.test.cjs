'use strict';
// 종목 분석 '가격 추세 · 최근 60봉': 시가·고가·저가가 있으면 미리보기와 같은 캔들 + 아래 날짜 축, 없으면 예전 종가 선.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const src=fs.readFileSync(path.join(__dirname,'../js/page-stocks.js'),'utf8');
const pick=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i);assert.ok(i>=0&&j>i,a);return src.slice(i,j)};
const code=pick('const el=','\n',)+'\n'+pick('const fmt=','\n')+'\n'+pick('const isKrCode=','\n')+'\n'+pick('function priceTrace(','function watchRead(')+'\nthis.priceTracePanel=priceTracePanel;';
class N{constructor(t){this.tagName=t;this.children=[];this.attrs={};this.textContent='';this.dataset={}}append(...c){this.children.push(...c)}setAttribute(k,v){this.attrs[k]=String(v)}}
const doc={createElement:t=>new N(t),createElementNS:(ns,t)=>new N(t)};
const walk=(e,o=[])=>{o.push(e);for(const c of e.children||[])walk(c,o);return o};
function run(withPeek){
 const ctx={document:doc,Intl,Date,Math,Number,Object,String};ctx.root=ctx;
 if(withPeek){const P=require('../js/stock-peek-v1.js');ctx.MYInvestStockPeekV1=P}
 vm.createContext(ctx);vm.runInContext(code,ctx);return ctx;
}
const bars=Array.from({length:70},(_,i)=>{const t=Date.UTC(2026,8,1,0,0)+i*86400000,c=1000+i*10;return {t,o:c-5,h:c+20,l:c-20,c,v:1000+i}});
test('OHLC가 있으면 캔들과 날짜 축, 기간 문구',()=>{
 const ctx=run(true),panel=ctx.priceTracePanel(bars,'KRW',false),all=walk(panel);
 assert.ok(all.some(e=>/^최근 일봉 캔들 60개 · 2026\.09\.11 ~ 11\.09/.test(e.attrs['aria-label']||'')));
 const labels=all.filter(e=>e.tagName==='text').map(e=>e.textContent);
 assert.equal(labels[0],'26/9/11');assert.equal(labels.at(-1),'11/9');assert.ok(labels.length>=4);
 assert.ok(all.some(e=>/일봉 캔들 · KRW · 2026\.09\.11 ~ 11\.09/.test(e.textContent)));
 assert.ok(all.some(e=>/마지막 봉 2026-11-09/.test(e.textContent)));
 assert.equal(all.filter(e=>e.tagName==='polyline').length,0);
});
test('미국 종목 날짜는 뉴욕 기준',()=>{
 const ctx=run(true),us=bars.map(b=>({...b,t:b.t+14.5*3600000})),all=walk(ctx.priceTracePanel(us,'USD',false));
 assert.ok(all.some(e=>/2026\.09\.11 ~ 11\.09/.test(e.textContent)));
});
test('OHLC가 없거나 미리보기 모듈이 없으면 종가 선',()=>{
 const noOhlc=bars.map(({t,c})=>({t,c}));
 assert.equal(walk(run(true).priceTracePanel(noOhlc,'KRW',false)).filter(e=>e.tagName==='polyline').length,1);
 assert.equal(walk(run(false).priceTracePanel(bars,'KRW',false)).filter(e=>e.tagName==='polyline').length,1);
});
// 오늘(잠정) 봉: Yahoo 일봉 마지막 날 뒤인 오늘 5분 기록이 있으면 점선 빈 봉을 맨 뒤에 붙이고 60개를 유지한다.
function runToday(intra,hub){
 const ctx=run(true);
 ctx.MYInvestStockStoreV1={shared:{intraday:async codes=>{assert.deepEqual([...codes],['005380']);return intra}}};
 ctx.MYInvestQuoteHubV1={toMs:v=>Date.parse(v+'+09:00'),read:()=>hub};
 return ctx;
}
test('오늘 5분 기록이 있으면 오늘(잠정) 봉을 붙임',async()=>{
 const ctx=runToday({ok:true,day:'2026-11-10',series:{'005380':[['0905',1700,1,5e8,1000],['1445',1750,2,9e9,5000]]}},null);
 const panel=ctx.priceTracePanel(bars,'KRW',false,'005380'),done=await panel.ready,all=walk(panel);
 assert.equal(done,true);
 const prov=all.filter(e=>e.attrs['data-prov']==='1');assert.equal(prov.length,1);
 assert.ok(all.some(e=>/11\/10 잠정 포함\) 60개 · 2026\.09\.12 ~ 11\.10/.test(e.attrs['aria-label']||'')),'오늘이 아닌 날은 날짜로');
 assert.ok(all.some(e=>/마지막 봉 2026-11-10 잠정\(저장 일봉이 아직 없어.*5분 기록 14:45 기준/.test(e.textContent)));
 assert.ok(!all.some(e=>/오늘/.test(e.textContent+(e.attrs['aria-label']||''))),'지난 날을 오늘이라 부르지 않음');
 assert.ok(all.some(e=>/고가 1,?750/.test(e.textContent)));
});
test('더 새 공용 현재가는 종가에 반영, 5분 기록이 없으면 현재가만으로 봉',async()=>{
 const at=Date.parse('2026-11-10T15:10:00+09:00');
 const ctx=runToday({ok:true,day:'2026-11-10',series:{'005380':[['0905',1700,1,5e8,1000]]}},{price:1800,rate:3,observedAt:at});
 const all=walk(await (async p=>{await p.ready;return p})(ctx.priceTracePanel(bars,'KRW',false,'005380')));
 assert.ok(all.some(e=>/고가 1,?800/.test(e.textContent)));
 const ctx2=runToday({ok:false},{price:1800,rate:3,observedAt:at});
 const p2=ctx2.priceTracePanel(bars,'KRW',false,'005380');assert.equal(await p2.ready,true);
 assert.ok(walk(p2).some(e=>/현재가 기준/.test(e.textContent)));
});
test('오늘 봉이 이미 있거나 자료가 없거나 미국 종목이면 그대로',async()=>{
 const same=runToday({ok:true,day:'2026-11-09',series:{'005380':[['1445',1750,2,9e9,5000]]}},null).priceTracePanel(bars,'KRW',false,'005380');
 assert.equal(await same.ready,false);assert.equal(walk(same).filter(e=>e.attrs['data-prov']==='1').length,0);
 const none=runToday(null,null).priceTracePanel(bars,'KRW',false,'005380');assert.equal(await none.ready,false);
 const broken=run(true);broken.MYInvestStockStoreV1={shared:{intraday:async()=>{throw Error('x')}}};
 assert.equal(await broken.priceTracePanel(bars,'KRW',false,'005380').ready,false);
 assert.equal(run(true).priceTracePanel(bars,'USD',false,'AAPL').ready,undefined);
});

test('수집일이 오늘(KST)이면 오늘(잠정), 영문 섞인 한국 코드도 붙음(검토 4·5)',async()=>{
 const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 const ctx=run(true);ctx.MYInvestStockStoreV1={shared:{intraday:async codes=>({ok:true,day:today,series:{[codes[0]]:[['0905',1700,1,5e8,1000],['1445',1750,2,9e9,5000]]}})}};
 ctx.MYInvestQuoteHubV1={toMs:v=>Date.parse(v+'+09:00'),read:()=>null};
 const p=ctx.priceTracePanel(bars,'KRW',false,'0088M0');assert.equal(await p.ready,true);
 const all=walk(p);assert.ok(all.some(e=>/오늘 잠정 포함\)/.test(e.attrs['aria-label']||'')));assert.ok(all.some(e=>/오늘\(잠정, 점선 빈 봉/.test(e.textContent)));
 assert.equal(run(true).priceTracePanel(bars,'KRW',false,'ABC123').ready,undefined,'한국 코드 형식이 아니면 안 붙임');
});
