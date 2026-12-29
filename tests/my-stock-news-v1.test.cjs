'use strict';
// '내 종목 소식' 카드(js/my-stock-news-v1.js)와 차트 표시(js/move-reasons-v1.js, js/stock-peek-v1.js). 종목·계좌·소식은 모두 지어낸 것이다.
const {test}=require('node:test'),assert=require('node:assert/strict');
const M=require('../js/move-reasons-v1.js');globalThis.MYInvestTodayWatchV1=require('../js/today-watch-v1.js');
const N=require('../js/my-stock-news-v1.js'),P=require('../js/stock-peek-v1.js');
class E{constructor(t){this.tagName=t;this.children=[];this.dataset={};this.attributes={};this.listeners={};this._text='';this.className='';this.hidden=false;this.ownerDocument=doc}
 set textContent(v){this._text=String(v);this.children=[]}get textContent(){return this._text+this.children.map(c=>c.textContent).join('')}
 append(...x){for(const c of x)this.children.push(typeof c==='string'?Object.assign(new E('#text'),{_text:c}):c)}replaceChildren(...x){this._text='';this.children=[];this.append(...x)}
 setAttribute(k,v){this.attributes[k]=String(v)}getAttribute(k){return this.attributes[k]??null}addEventListener(t,f){(this.listeners[t]??=[]).push(f)}fire(t,e={}){for(const f of this.listeners[t]||[])f(e)}
 all(f,out=[]){if(f(this))out.push(this);for(const c of this.children)c.all(f,out);return out}}
const doc={createElement:t=>new E(t),createElementNS:(n,t)=>new E(t)};
const byText=(b,t)=>b.all(n=>n.tagName==='button'&&n.textContent.includes(t))[0],tick=async()=>{for(let i=0;i<12;i++)await Promise.resolve()};
const NOW=Date.parse('2026-12-28T06:00:00Z'),TODAY='2026-12-28';
const hold=(code,name,x={})=>({code,name,market:'domestic',currency:'KRW',quantity:7,avgPrice:12345,currentPrice:12000,draft:false,...x});
const stock=(code,name,x={})=>({code,name,market:'KR',etf:false,names:[name],since:TODAY,news:{at:NOW-600000,state:'ok'},d:[],n:[],more:0,...x});
const reply=(stocks,x={})=>({status:'ok',on:true,at:NOW,alert:true,telegram:true,start:NOW,disclosure:{state:'ok',okAt:NOW-300000,wait:0,from:'2026-12-14'},news:{state:'ok'},alerts:{pending:0,failed:0},stocks,...x});
const disc=(t,x={})=>({no:'20261228000001',d:TODAY,t,r:1,...x}),news=(t,x={})=>({t,s:'가상일보',at:NOW-3600000,u:'https://news.google.com/rss/articles/x',...x});
function rig(answers,o={}){
 const seen=[],now={v:NOW},store=N.create({now:()=>now.v,scope:()=>o.scope?.()??'a',post:async(action,body)=>{assert.equal(action,'stockNews');seen.push(structuredClone(body));const a=typeof answers==='function'?answers(body):answers;if(a instanceof Error)throw a;return structuredClone(a)}});
 const box=new E('div');let sort='risk';const paint=x=>N.render(box,{store,combined:o.combined??[],complete:o.complete??true,isEtf:o.isEtf??(()=>false),levels:o.levels??(()=>null),sort,now:now.v,onSort:v=>{sort=v},redraw:()=>paint(),...x});
 return {seen,now,store,box,paint};
}
test('보낼 목록: 코드·시장·이름만 담고 수량·평단·금액은 담지 않는다. 확인되지 않은 종목은 빼고 센다',()=>{
 const {list,left}=N.listFrom([hold('000010','가상전자'),hold('000010','가상전자'),hold('000020','팔림',{quantity:0}),hold(null,'이름만'),hold('ZZZZ','Synthetic Motors Inc',{market:'overseas',currency:'USD'}),hold('7203','일본주',{market:'overseas',currency:'JPY'}),hold('000030','임시',{draft:true}),hold('000040','이상"<이름>\u0000')],{searchNames:M.searchNames,isEtf:()=>false});
 assert.deepEqual(list.map(x=>[x.code,x.market]),[['000010','KR'],['ZZZZ','US'],['000040','KR']]);assert.equal(left,2);
 for(const x of list){assert.deepEqual(Object.keys(x).sort(),['code','etf','market','name','names']);assert.ok(x.names.length>=1&&x.names.length<=4&&x.names.every(n=>n.length>=2&&n.length<=40))}
 assert.ok(!/12345|12000|"?quantity/.test(JSON.stringify(list)));assert.ok(!/["<>]/.test(list[2].name));
});
test('보낸 목록은 실제 중계 형식 검사를 그대로 통과한다',async()=>{
 const {newsShape}=await import('../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/my-stock-news.mjs');
 const {list}=N.listFrom([hold('000010','가상전자 & 화학(주)'),hold('0000K0','가'),hold('BRK.B','Synthetic, Inc. Class B Common Stock '.repeat(3),{market:'overseas',currency:'USD'}),hold('000040','이\\상"<한>\n이름')],{searchNames:M.searchNames});
 assert.equal(list.length,4);assert.ok(newsShape({op:'save',alert:true,list}),JSON.stringify(list));
});
test('목록 맞추기: 계좌를 다 읽지 못했으면 빼지 않고, 아무것도 읽지 못했으면 건드리지 않는다',()=>{
 const a=stock('000010','가상전자'),b=stock('000020','가상화학'),c={code:'000030',name:'가상제약',market:'KR',etf:false,names:['가상제약']},cur=(...x)=>({list:x.map(({code,name,market,etf,names})=>({code,name,market,etf,names})),unsure:[]});
 assert.equal(N.plan([a,b],cur(),true).list,null);assert.equal(N.plan([a,b],cur(a,b),true).list,null);assert.equal(N.plan([a,b],cur(b,a),true).list,null,'순서만 다르면 그대로');
 const part=N.plan([a,b],cur(a),false);assert.equal(part.list,null);assert.deepEqual(part.gone.map(x=>x.code),['000020']);
 assert.deepEqual(N.plan([a,b],cur(a,c),false).list.map(x=>x.code),['000010','000030','000020']);assert.deepEqual(N.plan([a,b],cur(a,c),true).list.map(x=>x.code),['000010','000030']);
 const etf=stock('000040','가상ETF',{etf:true}),un={...cur({...etf,etf:false}),unsure:['000040']};assert.equal(N.plan([etf],un,true).list,null,'유형을 모를 때 서버의 유형을 바꾸지 않음');
});
test('켜기 전에는 무엇을 저장하는지 알리고, 누르기 전에는 보유 종목을 보내지 않는다',async()=>{
 let on=false;const r=rig(b=>{if(b.op==='save')on=true;return on?reply([stock('000010','가상전자')]):{status:'ok',on:false,telegram:false,dart:'KEY_MISSING'}},{combined:[hold('000010','가상전자')]});
 await r.store.load();r.paint();await r.store.sync(N.listFrom([hold('000010','가상전자')]),true);assert.deepEqual(r.seen,[{op:'read'}]);
 const t=r.box.textContent;assert.match(t,/코드와 이름만 내 중계 서버에 저장/);assert.match(t,/끄면 저장한 것을 모두 지웁니다/);assert.match(t,/DART 인증키를 아직/);assert.match(t,/텔레그램이 연결되지 않아/);
 assert.match(t,/빠진 종목은 모아 둔 소식을 바로 지우고, 코드와 날짜는 7일 뒤에 지워요/);assert.match(t,/알림 기록\(코드·공시 제목·접수일\)은 두 번 보내지 않으려고 더 남겨 둬요\. '끄고 지우기'를 누르면 모두 지워요/,'빠진 종목의 알림 기록이 남는 것을 숨기지 않음');
 byText(r.box,'1종목 소식 켜기').fire('click');await tick();assert.equal(r.seen.length,2);assert.equal(r.seen[1].op,'save');assert.equal(r.seen[1].alert,true);assert.ok(!/12345|12000/.test(JSON.stringify(r.seen)));assert.match(r.box.textContent,/가상전자/);
 const e=rig({status:'ok',on:false,telegram:true,dart:'ok'});await e.store.load();e.paint();assert.match(e.box.textContent,/아직 읽지 않았어요/);assert.equal(byText(e.box,'켜기'),undefined);
});
test("확인하지 못한 것을 '없음'이라고 하지 않는다",()=>{
 const v=(x={},s={})=>N.clean(reply([stock('000010','가상전자',s)],x)),say=(x,s,sort='risk')=>{const c=v(x,s);return N.emptyText(c.stocks[0],c,sort,NOW)},D=x=>({disclosure:{state:'ok',okAt:NOW-300000,wait:0,...x}});
 assert.equal(say(),'12/14부터 공시 없음 · 뉴스 없음');assert.match(say({disclosure:{state:'KEY_MISSING',okAt:null}}),/^공시 확인 못 함 · 12\/14부터 뉴스 없음$/);
 for(const state of ['KEY_MISSING','HTTP_500','QUOTA','WAIT'])assert.match(say(D({state})),/^공시 확인 못 함/);
 assert.match(say(D({okAt:null})),/공시 확인 못 함/);assert.match(say(D({okAt:NOW-3*3600000})),/공시 확인 못 함/,'서버가 멈춰 있으면 옛 확인을 없음으로 쓰지 않음');assert.match(say(D({wait:3})),/공시 읽는 중/);assert.match(say({disclosure:{state:'ok',okAt:NOW}}),/공시 읽는 중/,'남은 날 수를 모르면 없음이 아님');
 assert.match(say({}, {news:{at:null,state:'WAIT'}}),/뉴스 찾는 중/);assert.match(say({}, {news:{at:NOW,state:'HTTP_429'}}),/뉴스 확인 못 함/);assert.match(say({}, {news:{at:NOW-9*3600000,state:'ok'}}),/뉴스 확인 못 함/);assert.match(say({}, {news:{at:NOW,state:'ok',stockOnly:true}}),/주식 이야기 제목의 뉴스 없음/);
 assert.match(say({}, {etf:true}),/공시 대상 아님/);assert.match(say({}, {market:'US'}),/미국 공시는 아직 모으지 않음/);assert.equal(say({}, {},'disc'),'12/14부터 공시 없음');for(const since of ['2026-12-24','2026-10-01'])assert.equal(say({}, {since}),'12/14부터 공시 없음 · 뉴스 없음','켠 지 오래여도 끝까지 읽었다고 확인한 2주만 적음');assert.equal(say(D({}),{},'disc'),'12/14부터 공시 없음','중계가 첫날을 보내지 않아도 2주를 넘기지 않음');
 const n=N.notices(v(D({state:'KEY_MISSING',okAt:null})),NOW);assert.match(n.bad.join(' '),/인증키를 아직.*위험 공시 알림도 오지 않아요/);assert.match(N.notices(v(D({okAt:NOW-3*3600000})),NOW).bad.join(' '),/뒤로 확인하지 못하고/);
 assert.match(N.notices(v({telegram:false}),NOW).bad.join(' '),/텔레그램이 연결되지 않아/);assert.match(N.notices(v({alerts:{pending:0,failed:2}}),NOW).bad.join(' '),/보내지 못한 알림이 2건/);assert.deepEqual(N.notices(v(),NOW).bad,[]);
});
test('밤에 모아 둔 알림은 고장이 아니라 아침에 보낼 것이라고 적는다. 7시가 지났거나 옛 중계면 대기 건수만 적는다',()=>{
 const end=Date.parse('2026-12-29T07:00:00+09:00'),say=(alerts,now,x={})=>{const n=N.notices(N.clean(reply([stock('000010','가상전자')],{alerts:{pending:2,failed:0,...alerts},disclosure:{state:'ok',okAt:now,wait:0,from:'2026-12-14'},...x})),now);return {...n,plain:n.plain.join(' · ')}};
 const n=say({until:end},end-1);assert.match(n.plain,/밤이라 알림 2건을 모아 두었어요\. .*07:00 뒤 보내요/);assert.doesNotMatch(n.plain,/대기/);assert.deepEqual(n.bad,[]);
 for(const [a,t] of [[{until:end},end],[{until:null},end-1],[{},end-1],[{until:'x'},end-1]])assert.match(say(a,t).plain,/보낼 알림 2건 대기/);
 assert.doesNotMatch(say({until:end,pending:0},end-1).plain,/밤이라|대기/);const off=say({until:end},end-1,{telegram:false});assert.doesNotMatch(off.plain,/밤이라/);assert.match(off.bad.join(' '),/텔레그램이 연결되지 않아/);
});
test('순서: 위험 공시, 중요한 공시, 움직임 뉴스 차례로 두고 2주가 지난 위험 공시는 뒤로 보낸다',()=>{
 const s=[stock('000010','가',{n:[news('가 급등',{m:1})]}),stock('000020','나',{d:[disc('유상증자결정',{z:'유상증자',r:0,d:'2026-12-20'})]}),stock('000030','다',{d:[disc('감자결정',{z:'감자',r:0,d:'2026-11-20'})]}),stock('000040','라',{d:[disc('공급계약체결',{r:0})]}),stock('000050','마')],v=N.clean(reply(s)),of=k=>N.arrange(v,k,NOW).full.map(x=>x.s.code);
 assert.deepEqual(of('risk'),['000020','000040','000010','000030']);assert.deepEqual(of('recent'),['000010','000040','000020','000030']);assert.deepEqual(of('disc'),['000020','000040','000030']);assert.deepEqual(of('news'),['000010']);assert.deepEqual(N.arrange(v,'risk',NOW).empty.map(x=>x.code),['000050']);
});
test('카드: 위험 표시·알림 상태·손절선까지 폭을 보이고, 고른 순서와 펼친 칸을 지킨다',async()=>{
 const v=reply([stock('000010','가상전자',{d:[disc('유상증자결정',{z:'유상증자',r:0,a:'sent'}),disc('기업설명회',{no:'20261228000002',r:2}),disc('분기보고서',{no:'20261228000003'})],more:4}),stock('000020','가상화학',{n:[news('가상화학 강세',{n:3})]}),stock('000030','가상제약')]);
 const r=rig(b=>b.op==='one'?reply([stock('000010','가상전자',{d:[disc('아주 예전 공시',{d:'2026-08-01'})]})]):v,{combined:[hold('000010','가상전자',{avgPrice:10000,currentPrice:12000}),hold('000020','가상화학',{avgPrice:10000,currentPrice:9600})]});
 await r.store.load();r.paint();const t=r.box.textContent;assert.match(t,/위험 · 유상증자/);assert.match(t,/12\/28 접수 · 알림 보냄/);assert.match(t,/손절선까지 26\.3%/,'위험 공시가 있으면 여유가 있어도 손절선을 보임');assert.match(t,/손절선까지 1\.1%/);assert.match(t,/비슷한 기사 3건/);assert.match(t,/12\/14부터 공시 없음 · 뉴스 없음: 가상제약/);
 const a=r.box.all(n=>n.tagName==='a')[0];assert.equal(a.href,'https://dart.fss.or.kr/dsaf001/main.do?rcpNo=20261228000001');assert.equal(a.rel,'noopener noreferrer');
 const more=r.box.all(n=>n.tagName==='details')[0];more.open=true;more.fire('toggle');byText(r.box,'이전 소식까지').fire('click');await tick();assert.match(r.box.textContent,/아주 예전 공시/);
 const sel=r.box.all(n=>n.tagName==='select')[0];sel.value='news';sel.fire('change');assert.ok(!r.box.textContent.includes('유상증자결정'));assert.match(r.box.textContent,/가상화학 강세/);assert.equal(r.paint(),false,'내용이 같으면 다시 그리지 않음');
});
test('묶인 기사는 처음 것과 가장 나중 것을 함께 보이고, 나중 시각으로 줄을 세운다. 이상한 주소는 잇지 않는다',async()=>{
 const l={t:'가상전자 공급계약 새 소식',s:'나일보',at:NOW-600000,u:'https://news.google.com/rss/articles/z'},r=rig(reply([stock('000010','가상전자',{n:[news('가상전자 공급계약 추진',{n:2,l}),news('가상전자 다른 소식',{at:NOW-1800000})]})]));await r.store.load();r.paint();
 assert.match(r.box.textContent,/공급계약 추진.*비슷한 기사 2건가장 나중 기사: 가상전자 공급계약 새 소식 · 나일보 · 12\/28 14:50/);
 assert.deepEqual(r.box.all(n=>n.tagName==='a').map(a=>a.href.at(-1)),['x','z','x']);const of=x=>N.clean(reply([stock('000010','가',{n:[news('나',x)]})])).stocks[0].n[0].l;
 assert.equal(of({l:{...l,u:'https://evil.example/'}}).u,null);assert.equal(of({l:{t:'',at:NOW}}),null);assert.equal(of({l:{t:'가',at:'x'}}),null);
});
test("화면 기간보다 오래된 소식만 있는 종목에도 '이전 소식' 단추가 있다",async()=>{
 const r=rig(b=>b.op==='one'?reply([stock('000010','가상전자',{d:[disc('아주 예전 공시',{d:'2026-08-01'})]})]):reply([stock('000010','가상전자',{more:1}),stock('000020','가상화학',{d:[disc('감자결정',{z:'감자',r:0})]}),stock('000030','가상제약')]));
 await r.store.load();r.paint();assert.match(r.box.textContent,/이전 소식을 볼 수 있는 종목 1개가상전자12\/14부터 공시 없음 · 뉴스 없음모아 둔 이전 소식까지 보기/);assert.match(r.box.textContent,/소식이 없는 종목 1개/);
 byText(r.box,'이전 소식까지').fire('click');await tick();assert.match(r.box.textContent,/아주 예전 공시/);assert.equal(byText(r.box,'이전 소식까지'),undefined);
 r.paint({sort:'news'});assert.match(r.box.textContent,/모아 둔 이전 소식에도 뉴스가 없어요/);
});
test('끄기는 한 번 더 물은 뒤에만 보낸다',async()=>{
 const r=rig(b=>b.op==='off'?{status:'ok',on:false,telegram:true,dart:'ok'}:reply([stock('000010','가상전자')]));await r.store.load();r.paint();byText(r.box,'소식 끄기').fire('click');await tick();assert.equal(r.seen.length,1);assert.match(r.box.textContent,/모두 지울까요/);byText(r.box,'끄고 지우기').fire('click');await tick();assert.deepEqual(r.seen[1],{op:'off'});assert.match(r.box.textContent,/켜면 보유 종목의/);
});
test('다른 계정에는 카드를 감추고, 실패하면 받은 자료를 지우지 않으며, 계정이 바뀌면 비운다',async()=>{
 const o=rig({status:'failed',reason:'OWNER_ONLY'});await o.store.load();o.paint();assert.equal(o.box.hidden,true);assert.equal(o.box.textContent,'');await o.store.load();assert.equal(o.seen.length,1,'본인 전용이면 다시 부르지 않음');
 let bad=false,who='a';const r=rig(()=>bad?Object.assign(Error('x'),{code:'RELAY_TIMEOUT'}):reply([stock('000010','가상전자',{d:[disc('감자결정',{z:'감자'})]})]),{scope:()=>who});
 await r.store.load();bad=true;r.now.v+=6*60000;await r.store.load();r.paint();assert.match(r.box.textContent,/받지 못했어요.*앞서 받은 소식/);assert.match(r.box.textContent,/감자결정/);
 who='b';assert.equal(r.store.state().data,null);r.paint();assert.ok(!r.box.textContent.includes('감자결정'));
 const old=rig(Object.assign(Error('SCOPE_BLOCKED'),{code:'SCOPE_BLOCKED'}));await old.store.load();old.paint();assert.match(old.box.textContent,/아직 배포되지 않았어요/);
 assert.equal(N.clean({status:'ok'}),null);assert.equal(N.clean(reply([stock('000010','가',{n:[news('나',{u:'javascript:alert(1)'})]})])).stocks[0].n[0].u,null);
});
test('자동 맞추기: 켜 둔 동안 보유가 바뀌면 10분에 한 번까지만 보낸다',async()=>{
 const r=rig(reply([stock('000010','가상전자')]));await r.store.load();const cur=N.listFrom([hold('000010','가상전자'),hold('000020','가상화학')],{isEtf:()=>false});
 assert.equal(await r.store.sync(cur,true),true);assert.deepEqual(r.seen[1].list.map(x=>x.code),['000010','000020']);assert.equal(await r.store.sync(cur,true),false);r.now.v+=11*60000;assert.equal(await r.store.sync(cur,true),true);
});
test('뉴스가 막혔을 때만 채우기를 부르고, 10분에 한 번(남았으면 1분 뒤), 실패해도 화면은 그대로다',async()=>{
 const ok=rig(reply([stock('000010','가상전자')]));assert.equal(await ok.store.fill(),false);await ok.store.load();assert.equal(await ok.store.fill(),false);assert.equal(ok.seen.length,1);
 const shut={news:{state:'HTTP_429'}};let more=true,fail=false;const r=rig(b=>b.op==='fill'?fail?Object.assign(Error('x'),{code:'RELAY_BAD_REQUEST'}):{...reply([stock('000010','가상전자',{n:[news('가상전자 급등')]})],shut),more}:reply([stock('000010','가상전자')],shut));
 await r.store.load();assert.equal(await r.store.fill(),true);assert.deepEqual(r.seen[1],{op:'fill'});assert.equal(r.store.state().data.stocks[0].n.length,1);assert.equal(await r.store.fill(),false);
 r.now.v+=61000;more=false;assert.equal(await r.store.fill(),true);r.now.v+=61000;assert.equal(await r.store.fill(),false);r.now.v+=10*60000;fail=true;assert.equal(await r.store.fill(),false);assert.equal(r.store.state().error,null);assert.equal(r.store.state().data.stocks[0].n.length,1);
});
test('채우는 사이 끄기를 누르면 늦게 온 답으로 되살아나지 않는다',async()=>{
 let go;const s=N.create({now:()=>NOW,post:async(a,b)=>b.op==='fill'?new Promise(r=>{go=r}):b.op==='off'?{status:'ok',on:false}:reply([stock('000010','가상전자')],{news:{state:'HTTP_429'}})});
 await s.load();const p=s.fill();await tick();await s.off();go(reply([stock('000010','가상전자')]));assert.equal(await p,false);assert.equal(s.state().data.on,false);
});
test('로그아웃하는 사이 도착한 답은 버린다',async()=>{
 let go;const s=N.create({now:()=>NOW,post:()=>new Promise(r=>{go=r})});const p=s.load();await tick();s.clear();go(reply([stock('000010','가상전자')]));await p;assert.equal(s.state().data,null);assert.equal(s.state().error,null);
});

// ── 차트 표시 ──
const DAYS=['2026-12-21','2026-12-22','2026-12-23','2026-12-24','2026-12-28'],bars=DAYS.map((day,i)=>({day,o:100+i,h:104+i,l:98+i,c:102+i,v:10}));
const ev=(x={})=>({status:'ok',at:NOW,disclosure:{state:'ok',rows:[{d:'2026-12-22',t:'감자결정',u:'https://dart.fss.or.kr/dsaf001/main.do?rcpNo=1',z:'감자'},{d:'2026-12-25',t:'휴일 공시',u:'https://evil.example/'}]},news:{state:'ok',rows:[{d:'2026-12-22',t:'가상전자 급락',s:'가',at:NOW,u:'https://news.google.com/x',n:4},{d:'2026-12-29',t:'뒤 기사',s:'가',at:NOW}]},dividend:{state:'ok',rows:[{d:'2026-12-24',a:500,c:'KRW'},{d:'2026-01-02',a:1,c:'KRW'}]},...x});
test('차트 표시: 쉬는 날 것은 다음 봉에 붙이고, 기간 밖은 그리지 않는다',()=>{
 const v=M.cleanEvents(ev()),g=M.eventDays(v,DAYS);assert.deepEqual(g.days.map(x=>[x.day,x.kinds,x.risk]),[['2026-12-22',['disc','news'],true],['2026-12-24',['div'],false],['2026-12-28',['disc'],false]]);assert.equal(g.after,1);assert.equal(v.disclosure.rows[1].u,null);
 assert.match(M.eventText(g.days[0]),/12\/22 위험 공시 포함 공시 1건, 뉴스 4건/);assert.equal(M.cleanEvents({status:'ok'}),null);
});
test('차트 표시는 큰 움직임 세모와 다른 줄에 그려 겹치지 않고, 표시가 없으면 그림이 그대로다',()=>{
 const marks=[{day:'2026-12-22',pct:-5,text:'x'}],plain=P.candleChart(doc,bars,{marks}),hits=[],c=P.candleChart(doc,bars,{marks,events:[{day:'2026-12-22',kinds:['disc','news','div'],risk:true,text:'가'},{day:'2026-12-23',kinds:['news'],on:true,text:'나'},{day:'2020-01-01',kinds:['news']}],onEvent:d=>hits.push(d)});
 assert.equal(plain.children.length,3);assert.equal(c.children.length,4);assert.match(c.children[2].attributes.class,/spk-ev/);assert.match(c.children[3].attributes.class,/spk-axis/);assert.equal(c.children[0].all(n=>n.attributes.class==='spk-mark').length,1);assert.equal(c.children[0].all(n=>n.attributes['data-kind']).length,0);
 const g=c.children[2].all(n=>n.attributes.class==='spk-event');assert.equal(g.length,2);const zone=g.map(x=>[+x.children[0].attributes.x,+x.children[0].attributes.x+ +x.children[0].attributes.width]);assert.ok(zone[0][1]<=zone[1][0]+1e-9,'누르는 칸이 겹치지 않음');
 g[0].fire('click');g[1].fire('keydown',{key:'Enter'});assert.deepEqual(hits,['2026-12-22','2026-12-23']);assert.equal(g[1].attributes['aria-pressed'],'true');
});
const panelOf=async v=>{const got=[],p=M.eventsPanel(doc,{symbol:'000010',market:'KR',name:'가상전자',reader:{events:async()=>v},onReady:x=>got.push(x)});await p.show(DAYS);return {p,got,text:()=>p.element.textContent}};
test("차트 표시 설명: 못 받은 것을 '없음'으로 읽히지 않게 적고, 누른 날의 내용을 보여 준다",async()=>{
 const a=await panelOf({ok:true,...M.cleanEvents(ev())});assert.equal(a.got[0].length,3);assert.match(a.text(),/마지막 봉 뒤에 나온 것이 1건/);a.p.pick('2026-12-22');assert.match(a.text(),/위험 · 감자 감자결정/);assert.match(a.text(),/가상전자 급락.*그날 관련 기사 4건/);assert.equal(a.got.at(-1)[0].on,true);byText(a.p.element,'다음 날').fire('click');assert.match(a.text(),/배당락 1주에 500원/);a.p.pick('2026-12-24');assert.ok(!a.text().includes('500원'));
 const empty={state:'ok',rows:[]};assert.match((await panelOf({ok:true,...M.cleanEvents(ev({disclosure:empty,news:empty,dividend:empty}))})).text(),/이 기간에 표시할 중요·위험 공시, 뉴스, 배당락이 없어요/);
 const off=(await panelOf({ok:true,...M.cleanEvents(ev({disclosure:{state:'KEY_MISSING',rows:[]},news:{state:'HTTP_429',rows:[]},dividend:{state:'TIMEOUT',rows:[]}}))})).text();assert.ok(!off.includes('없어요. DART')||/표시할 날이 없어요/.test(off));assert.ok(!/이 기간에 표시할/.test(off));assert.match(off,/인증키를 아직/);assert.match(off,/뉴스는 잠시 막혀/);assert.match(off,/배당락은 시간 안에/);
 assert.match((await panelOf({ok:false})).text(),/확인하지 못해 차트에 표시하지 않았어요/);assert.match((await panelOf({ok:true,...M.cleanEvents(ev({disclosure:{state:'ok',since:'2026-12-23',rows:[]}}))})).text(),/공시는 12\/23부터만/);
 const full=(await panelOf({ok:true,...M.cleanEvents(ev())})).text();assert.match(full,/공시는 중요하거나 위험한 것만, 뉴스는 기사가 많은 날부터 최대 12일만/);
 const common=(await panelOf({ok:true,...M.cleanEvents(ev({stockOnly:true,disclosure:empty,news:empty,dividend:empty}))})).text();assert.match(common,/이름이 흔한 말이라 뉴스는 주식 이야기가 있는 제목만/);assert.ok(!/이 기간에 표시할/.test(common),'일부만 찾았으면 없다고 하지 않음');
 const etf=(await panelOf({ok:true,...M.cleanEvents(ev({disclosure:{state:'NO_COMPANY',rows:[]},news:empty,dividend:{state:'NO_COMPANY',rows:[]}}))})).text();assert.match(etf,/배당락은 이 종목의 최근 자료를 찾지 못해/);assert.ok(!/공시를 내는 회사/.test(etf));
});
test('화면에 적힌 기간과 날 수는 중계가 실제로 쓰는 값과 같다',async()=>{
 const at='../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/',{LIMITS}=await import(at+'my-stock-news.mjs'),{EVENTS}=await import(at+'move-reasons.mjs'),src=require('node:fs').readFileSync(require('node:path').join(__dirname,'../js/my-stock-news-v1.js'),'utf8'),num=k=>Number(new RegExp('\\b'+k+'=(\\d+)').exec(src)[1]);
 assert.equal(M.NEWS_DAY_MAX,EVENTS.NEWS_DAY_MAX);assert.equal(num('READ_BACK'),LIMITS.BACK_DAYS);assert.equal(num('READ_BACK'),LIMITS.NEWS_FIRST_DAYS);assert.equal(num('GROUP_MAX'),LIMITS.NEWS_GROUP);
});
test('차트 표시 조회: 종목·이름만 보내고, 같은 종목은 10분 동안 다시 부르지 않는다',async()=>{
 let n=0,t=NOW,body;const r=M.create({now:()=>t,post:async(a,b)=>{assert.equal(a,'moveReasons');n++;body=b;return ev()}}),q={symbol:'000010',market:'KR',names:['가상전자']};
 assert.equal((await r.events(q)).ok,true);await r.events(q);assert.equal(n,1);assert.deepEqual(body,{...q,events:true});t+=11*60000;await r.events(q);assert.equal(n,2);r.clear();await r.events(q);assert.equal(n,3);
});
test("이름이 흔한 말인 종목: 뉴스가 없어도 '확인된 이유 없음'이라고 하지 않는다",()=>{
 const d={disclosures:[],news:[],newsState:'ok'};assert.equal(M.summary(d,'ok').none,true);const s=M.summary(d,'ok',false,{stockOnly:true});assert.equal(s.none,false);assert.equal(s.news,'주식 이야기 제목 중 없음');
});
test('화면 연결: 모든 폭의 홈 배치에서 뉴스 칸 바로 앞에 있고, 파일은 차트 이유 파일 뒤에 한 번만 불러온다',()=>{
 const fs=require('node:fs'),path=require('node:path'),read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8'),html=read('index.html'),home=read('js/page-home.js');
 const at=f=>[...html.matchAll(new RegExp('<script defer src="js/'+f+'\\?v=','g'))].map(m=>m.index);assert.equal(at('my-stock-news-v1\\.js').length,1);assert.ok(at('my-stock-news-v1\\.js')[0]>at('move-reasons-v1\\.js')[0]);
 const orders=[...home.matchAll(/'mynews'\s*,\s*'news'/g)].length,all=[...home.matchAll(/(?<!my)'news'/g)].length;assert.ok(orders>=3,'배치 '+orders);assert.ok(all>=orders);assert.match(home,/id:'mynews',label:'내 종목 소식'/);
 assert.ok(!/localStorage[^;]*(?:code|names|stocks)/.test(read('js/my-stock-news-v1.js')),'종목 목록은 브라우저 저장소에 남기지 않음');
});
test("'빼기'는 화면에 적힌 종목만 빼고 서버에 있던 ETF 구분은 바꾸지 않는다. 로그인 전에는 카드를 감춘다",async()=>{
 const r=rig(reply([stock('000010','가상ETF',{etf:true}),stock('000020','가상화학')]),{combined:[hold('000010','가상ETF')],complete:false,isEtf:()=>null});
 await r.store.load();r.paint();assert.match(r.box.textContent,/계좌에는 없는 종목: 가상화학\./);byText(r.box,'이 1종목 빼기').fire('click');await tick();
 assert.deepEqual(r.seen[1].list.map(x=>[x.code,x.etf]),[['000010',true]]);
 const box=new E('div'),s=N.create({post:async()=>assert.fail('로그인 전에는 부르지 않음'),ready:()=>false});await s.load();N.render(box,{store:s,combined:[],now:NOW});assert.equal(box.hidden,true);
});
