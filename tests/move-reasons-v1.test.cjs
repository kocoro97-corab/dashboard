'use strict';
// '왜 움직였나' 화면: 크게 움직인 날 고르기, 차트 표시, 한 줄 요약, 오류 문구. 종목과 값은 모두 지어낸 것.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const M=require('../js/move-reasons-v1.js'),P=require('../js/stock-peek-v1.js');
class N{constructor(t){this.tagName=t;this.children=[];this.attrs={};this.dataset={};this.on={};this.textContent='';this.hidden=false;this.open=false}
 append(...c){this.children.push(...c)}replaceChildren(...c){this.children=c}setAttribute(k,v){this.attrs[k]=String(v)}addEventListener(k,f){(this.on[k]??=[]).push(f)}focus(){this.focused=true}scrollIntoView(){this.scrolled=true}}
const doc={createElement:t=>new N(t),createElementNS:(ns,t)=>new N(t)},walk=(e,o=[])=>{o.push(e);for(const c of e.children||[])if(c&&typeof c==='object')walk(c,o);return o},text=e=>walk(e).filter(x=>x.tagName!=='style').map(x=>x.textContent).filter(Boolean).join(' | ');
const NOW=Date.parse('2026-12-24T09:00:00Z'),dayOf=i=>new Date(Date.UTC(2026,10,2)+i*86400000).toISOString().slice(0,10);
const rows=changes=>{let c=1000;return changes.map((p,i)=>{c*=1+p/100;return {day:dayOf(i),o:c,h:c*1.01,l:c*.99,c,v:100}})};
const flatWith=(at,n=30)=>rows(Array.from({length:n},(_,i)=>at[i]??(i%2?.5:-.5)));
const R=(day,prev,x={})=>({day,prev,disclosures:[],more:0,news:[],newsState:'ok',...x}),res=(days,disclosure={state:'ok'})=>({status:'ok',at:NOW,disclosure,days});
const disc={d:dayOf(10),t:'단일판매ㆍ공급계약체결',u:'https://dart.fss.or.kr/dsaf001/main.do?rcpNo=20261112000001'},art={t:'가상전자 급등',s:'가상일보',at:NOW,u:'https://news.google.com/rss/articles/x'};

test('크게 움직인 날: 3% 이상이면서 평균의 2배 이상, 큰 순 6일을 최근 날짜부터',()=>{
 assert.deepEqual(M.pickDays(flatWith({10:8,20:-5,25:2.5})).map(d=>[d.day,Math.round(d.pct),d.prev]),[[dayOf(20),-5,dayOf(19)],[dayOf(10),8,dayOf(9)]]);
 assert.deepEqual(M.pickDays(rows(Array.from({length:30},(_,i)=>i%2?5:-5))),[],'원래 크게 흔들리는 종목은 평소 폭이면 표시하지 않음');
 const many=M.pickDays(flatWith(Object.fromEntries([3,8,13,18,23,28,33,38].map((d,k)=>[d,20+k])),60));assert.equal(many.length,6);assert.ok(!many.some(d=>d.day===dayOf(3)));assert.ok(many[0].day>many[1].day);
 assert.deepEqual(M.pickDays([]),[]);assert.deepEqual(M.pickDays(null),[]);
 const r=flatWith({});assert.equal(M.pickDays(r,{day:'2026-11-01',c:r[0].c/1.1})[0].day,r[0].day,'첫 봉은 직전 봉과 비교');assert.deepEqual(M.pickDays(r,{day:'2026-11-05',c:1}),[],'날짜가 거꾸로면 비교하지 않음');
 r.push({day:dayOf(30),c:r.at(-1).c*1.1,prov:true});assert.equal(M.pickDays(r)[0].prov,true);
});
const is=(n,c,m,w)=>assert.deepEqual(M.searchNames(n,c,m),w,n+' '+c);
test('뉴스에서 찾을 이름: 미국 꼬리말과 우선주 표시를 떼고, 쓸 수 없으면 종목코드',()=>{
 is('Synthetic Motors, Inc. - Common Stock','ZZZZ','US',['Synthetic Motors']);is('Alpha Beta Corporation Class A Common Stock','AB','US',['Alpha Beta']);is('Synthetic Technology, Inc.','SYN','US',['Synthetic Technology','Synthetic']);
 for(const [n,c,w] of [['가상전자우','000015','가상전자'],['가상증권2우B','000017','가상증권'],['가상건설3우(전환)','00001K','가상건설'],['가상전자우','000010','가상전자우'],['가우','000015','가우']])is(n,c,'KR',[w]);
 is('Synthetic Lilly and Company Common Stock','SYN','US',['Synthetic Lilly']);is('','000010','KR',['000010']);is('가상"<b>전자','000010','KR',['가상 b 전자']);is('X','X','US',[]);is('SYN반도체','000010','KR',['SYN반도체','에스와이엔반도체']);
});
test('뉴스에서 찾을 이름: 등록된 국내외 이름 전체가 중계 형식을 통과하고, 바꾼 이름이 다른 등록 회사와 겹치지 않는다',async()=>{
 const R=await import('../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/move-reasons.mjs'),kr=require('../data/krx-instruments.json').instruments.filter(x=>x.type==='STOCK'),us=require('../data/us-instruments.json').instruments;
 const of={KR:new Map(kr.map(x=>[x.code,M.searchNames(x.name,x.code,'KR')])),US:new Map(us.map(x=>[x.symbol,M.searchNames(x.nameKo||x.nameEn,x.symbol,'US')]))},day=[['2026-12-22','2026-12-23']];
 for(const m of ['KR','US'])for(const [symbol,names] of of[m])assert.ok(R.reasonsShape({symbol,market:m,names,days:day},NOW),symbol+' '+names);
 for(const c of M.ALSO_CODES.KR)assert.ok(of.KR.has(c),'국내 이름표의 코드가 목록에 없음: '+c);for(const c of M.ALSO_CODES.US)assert.ok(of.US.has(c),'미국 이름표의 코드가 목록에 없음: '+c);
 for(const x of kr)if(!x.code.endsWith('0')){const base=of.KR.get(x.code.slice(0,5)+'0');if(base)assert.equal(of.KR.get(x.code)[0],base[0],'우선주는 보통주 이름: '+x.name)}
 const tests=kr.map(x=>[x,R.titleTest(of.KR.get(x.code),x.code,'KR')]),names=kr.flatMap(x=>of.KR.get(x.code).map(n=>[x,n])),hit=[];
 for(const [x,t] of tests)for(const [y,n] of names)if(x.code.slice(0,5)!==y.code.slice(0,5)&&t(n+' 주가 급등'))hit.push(x.name+'←'+n);assert.deepEqual(hit,[]);
});
test("'확인된 이유 없음'은 공시와 뉴스를 둘 다 확인했는데 없을 때만",()=>{
 assert.equal(M.summary(R('a','b'),'ok').none,true);assert.equal(M.summary(R('a','b'),'NO_COMPANY').none,true);
 for(const [d,s] of [[R('a','b'),'KEY_MISSING'],[R('a','b',{newsState:'HTTP_429'}),'ok']])assert.equal(M.summary(d,s).none,false);
 assert.deepEqual(M.summary(R('a','b',{disclosures:[disc,disc],more:3,news:[art]}),'ok'),{disclosure:disc.t+' 외 4건',news:art.t,none:false});
 assert.equal(M.summary(R('a','b'),'KEY_MISSING').disclosure,'확인하지 못함');
});
test('이전에 받은 자료나 일부만 읽은 공시가 비어 있으면 확인하지 못함이라고 한다',()=>{
 assert.deepEqual(M.summary(R('a','b'),'ok',true),{disclosure:'확인하지 못함',news:'없음',none:false});
 assert.deepEqual(M.summary(R('a','b',{newsStale:true}),'ok'),{disclosure:'없음',news:'확인하지 못함',none:false});
 assert.deepEqual(M.summary(R('a','b',{discPart:true}),'ok'),{disclosure:'확인하지 못함',news:'없음',none:false});
 assert.equal(M.summary(R('a','b',{disclosures:[disc],discPart:true}),'ok',true).disclosure,disc.t,'받은 것은 그대로 보임');
});
test('응답 검사: 정해 둔 곳의 https 링크만 남기고 이상한 값은 버린다',()=>{
 const c=M.clean(res([R(dayOf(10),dayOf(9),{disclosures:[{...disc,u:'javascript:alert(1)'},{...disc,u:'https://dart.fss.or.kr.evil.example/x'},{d:'x',t:'y'}],news:[{...art,u:'http://news.google.com/x'},{...art,t:'가\u202e나'},null],more:-1}),{day:'<b>'}],{state:'ok',base:'<x>'}));
 const d=c.days.get(dayOf(10));assert.deepEqual(d.disclosures.map(x=>x.u),[null,null]);assert.equal(d.news[0].u,null);assert.equal(d.news[1].t,'가 나');assert.equal(d.more,0);assert.equal(c.days.size,1);assert.equal(c.disclosure.base,null);
 for(const bad of [null,{},{status:'failed'},{status:'ok',days:{}}])assert.equal(M.clean(bad),null);
});
const days=()=>M.pickDays(flatWith({10:8,20:-5}));
test('조회: 거래가 15일 넘게 멈췄던 날은 그날 앞 15일부터로 줄여 보내고, 중계의 실제 형식 검사를 통과한다',async()=>{
 const {reasonsShape}=await import('../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/move-reasons.mjs');
 const sent=[],c=M.create({post:async(a,b)=>{sent.push(b);return res([])},now:()=>NOW});
 await c.read({symbol:'000010',market:'KR',names:['가상전자'],days:[{day:'2026-12-01',prev:'2026-11-03',pct:-20},{day:'2026-10-20',prev:'2026-10-19',pct:15}]});
 assert.deepEqual(sent[0].days,[['2026-11-16','2026-12-01'],['2026-10-19','2026-10-20']]);assert.ok(reasonsShape(sent[0],NOW));
 assert.equal(reasonsShape({...sent[0],days:[['2026-11-03','2026-12-01']]},NOW),null,'줄이지 않으면 요청 전체가 거절됨');
 const bad=M.create({post:async()=>{throw Object.assign(Error('x'),{code:'RELAY_BAD_REQUEST'})},now:()=>NOW}),v=await bad.read({symbol:'000010',market:'KR',names:['가상전자'],days:days()});
 assert.equal(v.ok,false);assert.ok(!/배포/.test(v.message));assert.match(v.message,/받아들이지 않아/);
});
test('조회: 일부를 못 받은 답도 10분 동안 다시 묻지 않고, 다시 확인은 바로 묻는다고 알린다',async()=>{
 const sent=[];let n=0,t=NOW;const c=M.create({post:async(a,b)=>{n++;sent.push(b.force);return res(days().map(d=>R(d.day,d.prev)),{state:'ok',stale:true})},now:()=>t}),q={symbol:'000010',market:'KR',names:['가상전자'],days:days()};
 await c.read(q);t+=9*60000;await c.read(q);assert.equal(n,1);await c.read(q,{force:true});assert.equal(n,2);await c.read(q);assert.equal(n,2,'다시 확인한 답을 이어 씀');t+=11*60000;await c.read(q);assert.deepEqual(sent,[undefined,true,undefined]);
});
test('조회: 종목코드·시장·이름·날짜만 보내고, 같은 요청은 한 번만, 실패는 1분 뒤 다시',async()=>{
 const sent=[];let t=NOW,answer=()=>res(days().map(d=>R(d.day,d.prev)));const c=M.create({post:async(a,b)=>{sent.push([a,b]);return answer()},now:()=>t}),q={symbol:'000010',market:'KR',names:['가상전자'],days:days()};
 await Promise.all([c.read(q),c.read(q)]);await c.read(q);assert.equal(sent.length,1);assert.deepEqual(sent[0],['moveReasons',{symbol:'000010',market:'KR',names:['가상전자'],days:days().map(d=>[d.prev,d.day])}]);
 t+=11*60000;answer=()=>{throw Object.assign(Error('x'),{code:'RELAY_SCOPE_BLOCKED'})};const v=await c.read(q);assert.equal(v.ok,false);assert.match(v.message,/아직 배포되지 않았어요/);
 t+=30000;await c.read(q);assert.equal(sent.length,2);t+=40000;await c.read(q);assert.equal(sent.length,3);await c.read(q,{force:true});assert.equal(sent.length,4);
 assert.match((await c.read({...q,days:[{day:'2026-01-05',prev:'2026-01-04',pct:5}]})).message,/오래되어/);assert.equal(sent.length,4);
});
const panelWith=async(value,opt={})=>{const d=days(),asked=[],p=M.panel(doc,{symbol:'000010',market:'KR',name:'가상전자',reader:{read:async(q,o)=>{asked.push([q,o]);return typeof value==='function'?value():value}},...opt});p.mark(d);const before=text(p.element);assert.equal(asked.length,0);await p.show(d);return {p,d,asked,before,all:()=>text(p.element)}};
const good=()=>({ok:true,...M.clean(res([R(dayOf(10),dayOf(9),{disclosures:[disc],news:[art]}),R(dayOf(20),dayOf(19))]))});
test('칸: 날짜·등락률·공시·뉴스를 한 줄씩, 원인이라고 말하지 않으며, 표시를 누르면 그날이 펼쳐진다',async()=>{
 const x=await panelWith(good());assert.match(x.before,/확인하고 있어요/);const s=x.all();
 for(const want of ['왜 움직였나','11/12','+8.0%','-5.0%',disc.t,art.t,'확인된 이유 없음','원인으로 확인된 것은 아닙니다','DART 전자공시'])assert.ok(s.includes(want),want);
 assert.ok(!/때문|덕분|로 인해/.test(s));assert.ok(!s.includes('다시 확인'));
 x.p.pick(dayOf(10));const e=walk(x.p.element).find(n=>n.dataset.day===dayOf(10));assert.equal(e.open,true);assert.equal(e.dataset.on,'1');assert.ok(e.scrolled);assert.deepEqual(x.p.opened(),[dayOf(10)]);
 const a=walk(x.p.element).filter(n=>n.tagName==='a');assert.ok(a.every(n=>n.rel==='noopener noreferrer'&&n.target==='_blank'));
 x.p.pick('2020-01-01');x.p.destroy();
 const again=await panelWith(good(),{opened:[dayOf(10)]});assert.deepEqual(again.p.opened(),[dayOf(10)],'새로 그려도 펼친 줄은 유지');
});
test('칸: 키가 없으면 뉴스는 보이고 공시만 안내, 일시 실패면 다시 확인 단추',async()=>{
 const nokey=await panelWith({ok:true,...M.clean(res([R(dayOf(10),dayOf(9),{news:[art]}),R(dayOf(20),dayOf(19))],{state:'KEY_MISSING'}))}),s=nokey.all();
 assert.ok(s.includes('DART 인증키를 아직 넣지 않아'));assert.ok(s.includes(art.t));assert.ok(!s.includes('확인된 이유 없음'));assert.ok(!s.includes('다시 확인'),'키를 넣기 전에는 다시 눌러도 같으므로 단추 없음');
 let v={ok:false,message:'공시·뉴스를 받지 못했어요.'};const x=await panelWith(()=>v);const b=walk(x.p.element).find(n=>n.tagName==='button');assert.equal(b.textContent,'다시 확인');
 v=good();b.on.click[0]();await new Promise(r=>setImmediate(r));assert.equal(x.asked[1][1].force,true);assert.ok(x.all().includes(disc.t));
});
test('칸: 새로 받지 못해 지난 자료만 있으면 이유 없음이라고 하지 않고 다시 확인 단추를 둔다',async()=>{
 const x=await panelWith({ok:true,...M.clean(res(days().map(d=>R(d.day,d.prev,{newsStale:true})),{state:'ok',stale:true}))}),s=x.all();
 assert.ok(!s.includes('확인된 이유 없음'));assert.ok(!s.includes('확인된 공시가 없어요'));assert.ok(!s.includes('뉴스를 찾지 못했어요'));
 for(const w of ['확인하지 못함','이전에 받은 자료에는 없어요. 새로 확인하지 못했어요.','공시는 이전에 받은 자료예요.','다시 확인'])assert.ok(s.includes(w),w);
 const news=await panelWith({ok:true,...M.clean(res(days().map((d,i)=>R(d.day,d.prev,{newsStale:i===0}))))});assert.ok(news.all().includes('다시 확인'));assert.ok(news.all().includes('확인된 이유 없음'),'둘 다 새로 확인한 다른 날은 그대로');
});
test('칸: 공시가 너무 많아 다 읽지 못한 날과 우선주로 찾은 이름을 밝힌다',async()=>{
 const x=await panelWith({ok:true,...M.clean(res([R(dayOf(20),dayOf(19),{disclosures:[disc],discPart:true}),R(dayOf(10),dayOf(9),{discPart:true})],{state:'ok',base:'000010'}))},{symbol:'000015',name:'가상전자우'}),s=x.all();
 assert.ok(s.includes('이 날 것은 일부만 읽었어요'));assert.ok(s.includes('이 날까지 읽지 못했어요'));assert.ok(!s.includes('확인된 이유 없음'));assert.ok(!s.includes('다시 확인'),'다시 눌러도 같으므로 단추 없음');
 assert.deepEqual(x.asked[0][0].names,['가상전자']);assert.ok(s.includes('뉴스에서 찾은 이름: 가상전자(보통주 이름).'));
});
test('칸: 찾은 이름을 모두 적고, 이름이 너무 짧은 종목은 뉴스를 못 찾는다고 말한다',async()=>{
 const x=await panelWith(good(),{symbol:'035420',name:'NAVER'});assert.deepEqual(x.asked[0][0].names,['NAVER','네이버']);assert.ok(x.all().includes('뉴스에서 찾은 이름: NAVER, 네이버.'));
 const y=await panelWith(good(),{symbol:'205500',name:'원'}),s=y.all();assert.ok(!s.includes('찾은 이름'));assert.ok(s.includes('종목 이름이 너무 짧아 뉴스를 찾지 못해요.'));assert.ok(!s.includes('확인된 이유 없음'));
});
test('칸: 오래 멈췄다 거래된 날은 앞 15일치만 찾았다고 요약과 펼친 칸에 밝힌다',async()=>{
 const d=[{day:'2026-12-01',prev:'2026-11-03',pct:-20}],p=M.panel(doc,{symbol:'000010',market:'KR',name:'가상전자',reader:{read:async()=>({ok:true,...M.clean(res([R('2026-12-01','2026-11-16')]))})}});await p.show(d);const s=text(p.element);
 assert.ok(s.includes('앞 15일치에는 없음'));assert.ok(s.includes('거래가 오래 멈췄던 날이라 앞 15일치(11/16부터)만 찾았어요.'));assert.ok(!s.includes('확인된 이유 없음'));
});
test('칸: 크게 움직인 날이 없으면 조회하지 않고 그렇게 적는다. 닫은 뒤 온 답은 그리지 않는다',async()=>{
 const asked=[],p=M.panel(doc,{symbol:'000010',market:'KR',name:'가상전자',reader:{read:async()=>{asked.push(1)}}});await p.show([]);assert.equal(asked.length,0);assert.match(text(p.element),/크게 움직인 날.*없어요/);
 let go;const q=M.panel(doc,{symbol:'000010',market:'KR',name:'가상전자',reader:{read:()=>new Promise(r=>{go=r})}}),job=q.show(days());q.destroy();go(good());await job;assert.ok(!text(q.element).includes(disc.t));
});
test('차트 표시: 고른 날에만 세모, 폰에서 누를 자리는 이웃과 겹치지 않고, 키보드로도 된다',()=>{
 const r=flatWith({10:8,11:9,20:-5}),d=M.pickDays(r),picked=[],e=P.candleChart(doc,r,{label:'봉',marks:d.map(x=>({day:x.day,pct:x.pct,text:M.markText(x)})),onPick:x=>picked.push(x)});
 const g=walk(e).filter(n=>n.attrs.class==='spk-mark');assert.deepEqual(g.map(n=>n.attrs['data-day']),[dayOf(10),dayOf(11),dayOf(20)]);assert.match(g[0].attrs['aria-label'],/11\/12 \+8\.0% 크게 오른 날/);
 const area=g.map(n=>n.children[0].attrs).map(a=>[+a.x,+a.x + +a.width]);for(let i=1;i<area.length;i++)assert.ok(area[i][0]>=area[i-1][1]-1e-6);assert.ok(area.every(([a,b])=>a>=0&&b<=320));
 g[0].on.click[0]();g[2].on.keydown[0]({key:'Enter',preventDefault(){}});g[2].on.keydown[0]({key:'a'});assert.deepEqual(picked,[dayOf(10),dayOf(20)]);
 assert.equal(walk(P.candleChart(doc,r,{label:'봉'})).filter(n=>n.attrs.class==='spk-mark').length,0,'다른 화면 차트는 그대로');
});
// 종목 분석 화면 연결: 실제 page-stocks.js의 차트 함수로
const src=fs.readFileSync(path.join(__dirname,'../js/page-stocks.js'),'utf8'),cut=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i);assert.ok(i>=0&&j>i,a);return src.slice(i,j)};
const code=[cut('const el=','\n'),cut('const fmt=','\n'),cut('const isKrCode=','\n'),cut('function priceTrace(','function watchRead(')].join('\n')+'\nthis.go=priceTracePanel;';
function screen({intra=null}={}){
 const shown=[],real=M.panel,ctx={document:doc,Intl,Date,Math,Number,Object,String,Promise,MYInvestStockPeekV1:P};ctx.root=ctx;
 ctx.MYInvestMoveReasonsV1={...M,panel:(d,o)=>{const p=real(d,{...o,reader:{read:async q=>{shown.push(q);return good()}}});return p}};
 if(intra)ctx.MYInvestStockStoreV1={shared:{intraday:async()=>intra}};
 N.prototype.replaceWith=function(n){this.gone=n};
 vm.createContext(ctx);vm.runInContext(code,ctx);return {ctx,shown};
}
const bars=(n,at)=>{let c=1000;return Array.from({length:n},(_,i)=>{c*=1+(at[i]??(i%2?.5:-.5))/100;return {t:Date.UTC(2026,8,1)+i*86400000,o:c,h:c*1.01,l:c*.99,c,v:1000}})};
test('종목 분석: 보유하지 않은 종목도 차트 아래에 칸이 붙고, 표시와 칸의 날짜가 같으며, 한 번만 조회한다',async()=>{
 const {ctx,shown}=screen(),b=bars(70,{10:12,30:9,50:-7}),panel=ctx.go(b,'KRW',false,'000010',{symbol:'000010',name:'가상전자'});await panel.reasonsReady;
 assert.equal(shown.length,1);assert.deepEqual(shown[0].days.map(d=>Math.round(d.pct)),[-7,9,12]);assert.equal(panel.children.at(-1),panel.reasons.element);
 assert.equal(walk(panel).filter(n=>n.attrs.class==='spk-mark').length,3,'60봉의 첫 봉도 그 앞 봉과 비교');
 const mark=walk(panel).find(n=>n.attrs.class==='spk-mark');mark.on.click[0]();assert.deepEqual([...panel.reasons.opened()],[mark.attrs['data-day']]);
});
test('종목 분석: 오늘 잠정 봉이 붙은 뒤에 한 번만 조회하고 잠정이라고 적는다',async()=>{
 const b=bars(70,{50:-7}),close=b.at(-1).c,{ctx,shown}=screen({intra:{ok:true,day:'2026-11-10',series:{'000010':[['0905',close*1.1,1,5e8,1000]]}}});
 const panel=ctx.go(b,'KRW',false,'000010',{symbol:'000010',name:'가상전자'});assert.equal(await panel.ready,true);await panel.reasonsReady;
 assert.equal(shown.length,1);assert.equal(shown[0].days[0].day,'2026-11-10');assert.match(text(panel.reasons.element),/11\/10 잠정/);
});
test('종목 분석: 잠정 봉을 붙이며 맨 앞 봉을 빼도 맨 왼쪽 봉은 바로 앞 봉과 비교한다',async()=>{
 const run=async(n,at)=>{const b=bars(n,at),close=b.at(-1).c,{ctx,shown}=screen({intra:{ok:true,day:'2026-11-20',series:{'000010':[['0905',close,1,5e8,1000]]}}}),panel=ctx.go(b,'KRW',false,'000010',{symbol:'000010',name:'가상전자'});assert.equal(await panel.ready,true);await panel.reasonsReady;return {b,got:shown[0]?.days.map(d=>[d.day,d.prev,Math.round(d.pct*10)/10])||[]}};
 const D=i=>new Date(Date.UTC(2026,8,1)+i*86400000).toISOString().slice(0,10);
 // 70봉이면 화면 60봉은 10번부터, 잠정 봉이 붙으면 11번부터. 10번은 비교 기준이 된다.
 assert.deepEqual((await run(70,{10:12,11:.5})).got,[],'전날 +12%를 그날 것으로 적지 않음');
 assert.deepEqual((await run(70,{10:-8,11:9})).got,[[D(11),D(10),9]],'진짜 급등한 날은 표시');
 assert.deepEqual((await run(60,{0:12,1:9})).got,[[D(1),D(0),9]],'딱 60봉이어도 같음');
 assert.deepEqual((await run(40,{1:9})).got,[[D(1),D(0),9]],'60봉보다 적으면 빠지는 봉이 없음');
});
test('종목 분석: 종목을 모르거나 시장이 맞지 않으면 칸 없이 차트만',()=>{
 const {ctx}=screen(),b=bars(70,{50:-7});for(const [cur,who] of [['KRW',undefined],['KRW',{symbol:'AAPL',name:'x'}],['USD',{symbol:'000010',name:'x'}]]){const p=ctx.go(b,cur,false,null,who);assert.equal(p.reasons,undefined);assert.equal(walk(p).filter(n=>n.attrs.class==='spk-mark').length,0)}
});
test('칸: 공시와 뉴스가 막힌 까닭을 응답 번호와 넘겨준 곳까지 보여 주고, 물음표가 든 주소는 보여 주지 않는다',async()=>{
 const v=over=>({ok:true,...M.clean(res(days().map(d=>R(d.day,d.prev,{newsState:'HTTP_503'})),{state:'REDIRECT',detail:'302 opendart.fss.or.kr/error1.html',...over}))});
 const s=(await panelWith(v())).all();for(const w of ['공시는 원천이 다른 주소로 넘겨서 읽지 못했어요(응답 302 opendart.fss.or.kr/error1.html).','뉴스는 잠시 막혀 있어요(응답 503).','다시 확인'])assert.ok(s.includes(w),w);assert.ok(!s.includes('일부 뉴스를 받지 못했어요'));
 for(const detail of ['302 opendart.fss.or.kr/x?crtfc_key=1','<b>x</b>',{a:1},'x'.repeat(101)]){const t=(await panelWith(v({detail}))).all();assert.ok(t.includes('넘겨서 읽지 못했어요.'),String(detail))}
 assert.equal(M.whyText('NETWORK','TLS'),'연결하지 못했어요(보안 연결 실패)');assert.equal(M.whyText('FORMAT','HTML'),'자료 형식이 바뀌어 읽지 못했어요(자료 대신 안내 화면이 옴)');assert.equal(M.whyText('TIMEOUT','TLS'),'시간 안에 받지 못했어요');
 const old=(await panelWith({ok:true,...M.clean(res(days().map(d=>R(d.day,d.prev,{newsStale:true,newsWhy:'HTTP_503'})),{state:'ok',stale:true,why:'REDIRECT',detail:'302 a.example/x'}))})).all();
 assert.ok(old.includes('공시는 이전에 받은 자료예요(새로 받지 못한 까닭: 원천이 다른 주소로 넘겨서 읽지 못했어요(응답 302 a.example/x)).'));assert.ok(old.includes('일부 뉴스는 이전에 받은 자료예요(새로 받지 못한 까닭: 잠시 막혀 있어요(응답 503)).'));
});

test('칸: 기사가 많아 못 받은 날과 구글 스크립트까지 막힌 것을 말로 알리고 다시 확인 단추를 보인다',async()=>{
 const x=await panelWith({ok:true,...M.clean({...res([R(dayOf(10),dayOf(9),{news:[art]}),R(dayOf(20),dayOf(19),{newsState:'PART'})]),gas:{why:'HTTP_429'}})}),s=x.all();
 assert.match(s,/기사가 많아 이 날 것까지 받지 못했어요/);assert.match(s,/그날 것만 따로 찾아요/);assert.match(s,/구글 스크립트로도 받지 못했어요/);assert.match(s,/다시 확인/);assert.doesNotMatch(s,/확인된 이유 없음/);
});
