'use strict';
// AI 뉴스 화면: 정기 뉴스에서 시장 전망만 추리기, 개인 내용이 섞이면 통째로 안 보내기, 지난 뉴스 골라 보기, 보유 종목은 화면 안에서만 표시.
// 정기 뉴스 글·종목·계좌 값은 모두 지어낸 것이다.
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url'),{webcrypto,createHash}=require('node:crypto');
const AI=require('../js/ai-market-brief-v1.js'),{mount,createSessionCache}=require('../js/briefing-browser-v2.js');
const relay=()=>import(pathToFileURL(path.join(__dirname,'../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/ai-market-brief.mjs')).href);
const NOW=Date.parse('2026-12-21T10:20:00+09:00'),DAY='2026-12-21';
const HELD=[{code:'000990',name:'가상전자 (000990)',accounts:['예시계좌']},{code:'ZZQX',name:'Zeta Quux (ZZQX)',accounts:['예시계좌']}];
function report({core='',themes='',scen='',extra=''}={}){return `# 예시 투자 브리핑

작성 기준 문장. 머리말의 계좌 잔고 777만원 문구는 읽지 않는다.

## 1. 핵심 판단

- **반도체가 지수를 이끌 가능성.** 간밤 나스닥이 올라 외국인 순매수가 이어질 수 있다. [근거](https://example.com/a?b=c)
- **환율이 부담.** 원달러 환율이 높아 외국인 수급이 흔들릴 수 있다.
${core}
**출처**
- 예시통신 https://example.com/x

## 2. 시장지표

<Chart type="line" data="보유비밀지표" />
지표장비밀문구

## 3. 미국·글로벌 주요 뉴스

뉴스장비밀문구

## 5. 주도 테마 후보

| 테마 | 대장주 후보 | 근거 | 장초 확인 조건 |
|---|---|---|---|
| 반도체 | 예시칩 | 메모리 가격 상승 | 외국인 순매수 확인 |
${themes}
## 6. 오늘 단타 계획

내 계좌 보유 수량 123주, 평단 45,678원에서 매도한다.

## 7. 스윙 계획

스윙장비밀문구

## 8. 시나리오

<svg viewBox="0 0 10 10"><rect width="3"/><text x="1">강세 45%: 외국인 순매수 지속</text><text x="1">약세 20%: 환율 급등</text></svg>
${scen}
## 9. 일정과 자료 한계

일정장비밀문구
${extra}`}
test('시장 전망 장(핵심 판단·주도 테마·시나리오)만 추리고, 다른 장·링크·출처·표 머리는 싣지 않는다. 중계 검사도 통과한다',async()=>{
 const W=await relay(),x=AI.extractOutlook(report(),DAY,HELD);assert.ok(x.outlook,JSON.stringify(x));const o=x.outlook,all=JSON.stringify(o);
 assert.equal(o.points.length,2);assert.match(o.points[0],/^반도체가 지수를 이끌 가능성\. 간밤 나스닥이/);
 assert.deepEqual(o.themes,['반도체 | 예시칩 | 메모리 가격 상승 | 외국인 순매수 확인']);
 assert.deepEqual(o.scenarios,['강세 45%: 외국인 순매수 지속','약세 20%: 환율 급등']);
 assert.doesNotMatch(all,/비밀|잔고|777|123주|45,678|http|example|예시통신|대장주 후보|[*<>]/);
 assert.ok(W.outlookShape(o));assert.deepEqual(W.checkOutlook(o,NOW),{state:'USED',date:DAY});
});
test('전망 장 안에 계좌·보유를 뜻하는 말이 하나라도 있으면 그 정기 뉴스는 통째로 보내지 않는다',()=>{
 for(const t of ['내 계좌에서는 방산을 줄인다.','보유 종목 중 반도체 비중이 크다.','평단 12,300원 부근이다.','평가손익이 −8%다.','예수금 300만원이 있다.','내 포트폴리오는 방어적이다.']){
  assert.deepEqual(AI.extractOutlook(report({core:'- '+t}),DAY),{missing:'PRIVATE'},t);
  assert.deepEqual(AI.extractOutlook(report({scen:'- '+t}),DAY),{missing:'PRIVATE'},t);
  assert.deepEqual(AI.extractOutlook(report({themes:'| 방산 | 예시 | '+t+' | 확인 |\n'}),DAY),{missing:'PRIVATE'},t);
 }
});
test('매매 계획 문장과 보유 종목이 나온 문장은 그 문장만 뺀다',()=>{
 const x=AI.extractOutlook(report({core:'- 금리는 안정될 수 있다. 가상전자는 실적이 좋다. Zeta Quux도 강하다.\n- 분할 매수로 진입하고 손절가 9,000원을 지킨다.'}),DAY,HELD),all=JSON.stringify(x.outlook);
 assert.ok(x.outlook.points.includes('금리는 안정될 수 있다.'));assert.doesNotMatch(all,/가상전자|Zeta|손절|분할/);assert.equal(x.left,2);
});
test('구조가 다르거나 핵심 판단이 없거나 같은 장이 두 번이면 보내지 않는다, 길어도 상한을 넘지 않는다',async()=>{
 const W=await relay();
 for(const bad of ['','제목 없는 글','## 1. 핵심 판단\n- 하나',report().replace('핵심 판단','오늘 할 일'),report({extra:'\n## 10. 핵심 판단 다시\n- 다른 글'})])assert.deepEqual(AI.extractOutlook(bad,DAY),{missing:'FORMAT'});
 const long=AI.extractOutlook(report({core:Array.from({length:60},(_,i)=>'- 외국인 순매수가 '+i+'번째로 이어질 수 있다. '+'시장 전망 문장이 길다. '.repeat(30)).join('\n')}),DAY).outlook;
 assert.equal(long.points.length,12);assert.ok(long.points.every(p=>p.length<=300));assert.equal(W.checkOutlook(long,NOW).state,'USED');
});
test('화면과 중계의 개인 내용 검사 규칙이 글자까지 같다',async()=>{
 const W=await relay();
 assert.deepEqual(Object.keys(AI.OUTLOOK_RULES),Object.keys(W.OUTLOOK_RULES));
 for(const k of Object.keys(AI.OUTLOOK_RULES))assert.equal(String(AI.OUTLOOK_RULES[k]),String(W.OUTLOOK_RULES[k]),k);
 assert.equal(AI.outlookDay(Date.parse('2026-12-22T06:59:00+09:00')),DAY);assert.equal(AI.outlookDay(Date.parse('2026-12-22T07:00:00+09:00')),'2026-12-22');
 assert.equal(AI.outlookDay(NOW),W.outlookDay(NOW));
});
function fakeDoc(){const mk=tag=>{const n={tagName:tag,children:[],dataset:{},style:{},attrs:{},textContent:'',disabled:false,hidden:false,className:'',listeners:{},
  append(...c){this.children.push(...c)},replaceChildren(...c){this.children=c},remove(){},setAttribute(k,v){this.attrs[k]=String(v)},addEventListener(t,f){(this.listeners[t]??=[]).push(f)},removeEventListener(){},click(){for(const f of this.listeners.click||[])f()}};n.ownerDocument=doc;return n};
 const doc={createElement:mk,addEventListener(){},removeEventListener(){}};return doc}
const all=n=>[n,...n.children.flatMap(all)],text=n=>all(n).map(x=>x.textContent).join('\n'),wait=(ms=20)=>new Promise(r=>setTimeout(r,ms));
const brief={text:'지금 장 한 줄\n- 가상전자가 올랐다. 가상전자우는 내렸다.\n- <img src=x onerror=1>',model:'gemini-3.5-flash-lite',generatedAt:Date.parse('2026-12-21T10:05:00+09:00'),dataAt:Date.parse('2026-12-21T10:00:00+09:00'),
 counts:{indices:5,movers:12,news:40,articles:3,events:9},mode:'open',outlook:{state:'USED',date:DAY},unverified:['12.3%'],
 articles:[{s:'예시통신',t:'가상전자 새 공장',at:Date.parse('2026-12-21T09:30:00+09:00'),u:'https://news.example.com/1',n:3,o:[['다른신문',Date.parse('2026-12-21T09:40:00+09:00')]]},{s:'x',t:'나쁜 링크',at:1,u:'javascript:alert(1)',n:1}]};
test('보유 종목은 화면 안에서만 맞춰 보고, 이름이 더 긴 다른 종목은 보유로 보지 않는다',()=>{
 assert.deepEqual(AI.heldIn('가상전자우와 가상전자서비스가 올랐다',HELD),[]);
 for(const t of ['가상전자가 올랐다','가상전자, 신고가','(000990)','가상전자에서는','Zeta Quux도'])assert.equal(AI.heldIn(t,HELD).length,1,t);
 assert.equal(AI.markHeld('오늘 가상전자는 올랐다',HELD).map(p=>p.t).join(''),'오늘 가상전자는 올랐다');
 const doc=fakeDoc(),opened=[],v=AI.renderBrief(doc,AI.cleanBrief(brief),{held:HELD,openStock:h=>opened.push(h.code)}),nodes=all(v);
 assert.equal(nodes.filter(n=>n.tagName==='mark').length,2,'본문 1 + 기사 제목 1');
 const b=nodes.find(n=>n.tagName==='button');assert.equal(b.textContent,'가상전자');b.click();assert.deepEqual(opened,['000990']);
 const links=nodes.filter(n=>n.tagName==='a');assert.deepEqual(links.map(a=>[a.href,a.rel]),[['https://news.example.com/1','noopener noreferrer']]);
 const t=text(v);assert.match(t,/· <img src=x onerror=1>/,'태그도 글자로만');assert.match(t,/예시통신 .*09:30.*다른신문 .*09:40.* · 매체 3곳/);assert.match(t,/앞부분까지만/);assert.match(t,/확인되지 않은 숫자: 12\.3%/);assert.match(t,/아침 정기 뉴스의 시장 전망과 비교/);
 assert.match(text(AI.renderBrief(doc,AI.cleanBrief(brief),{held:null})),/계좌를 아직 불러오지 않아/);
 assert.match(text(AI.renderBrief(doc,AI.cleanBrief({...brief,text:'다른 이야기',articles:[]}),{held:HELD})),/내 보유 종목은 나오지 않습니다/);
});
const id='regular:'+DAY,body=report(),rec={id,date:DAY,kind:'regular',generatedAt:null,status:'VERIFIED',savedAt:'2026-12-20T21:32:29.000Z',utf8Bytes:Buffer.byteLength(body),sha256:createHash('sha256').update(body).digest('hex'),partCount:1};
const OLD=Date.parse('2026-12-19T22:40:00+09:00');
function screen({post,reports=()=>body,held=()=>HELD,cache=null,at=()=>NOW,who=()=>'s',setTimer}){
 const doc=fakeDoc(),host=doc.createElement('host'),asked=[],calls=[];
 const m=mount(host,{...(setTimer?{setTimer,clearTimer(){}}:{}),scope:who,crypto:webcrypto,TextEncoder,now:at,cache,memo:cache?()=>cache.aside(who()):undefined,request:async q=>{asked.push(q);const content=reports(q);if(content===null)throw Object.assign(Error('x'),{code:'PRIVATE_BRIEFING_NOT_FOUND'});
   return {success:true,schemaVersion:2,private:true,cacheable:false,records:[rec],latestId:id,report:{...rec,content,format:'verbatim-text',origin:'scheduled-task-archive-unverified'}}}},
  {renderOriginal:(_d,t)=>Object.assign(doc.createElement('pre'),{textContent:t}),addon:o=>AI.attach({...o,held,openStock(){},usable:()=>true,now:at,retryMs:0,post:async x=>{calls.push(x);return post(x)}})});
 const find=re=>all(host).find(n=>n.tagName==='button'&&re.test(n.textContent));
 return {m,host,asked,calls,find,article:()=>host.children[0].children.at(-1)};
}
const archive=[[brief.generatedAt,'open'],[OLD,'us']];
test('생성 요청에는 시장 전망만 실리고 보유 종목·계좌는 어디에도 실리지 않는다. 만든 뒤 날짜·시간 목록에 들어간다',async()=>{
 const x=screen({post:async q=>q.generate?{status:'ok',ai:true,brief,archive,count:1,max:12}:{status:'ok',ai:true,brief:null,archive:[[OLD,'us']]}});
 await x.m.refresh();await wait();x.find(/^AI 생성$/).click();await wait();
 const sent=x.calls.find(q=>q.generate);assert.deepEqual(Object.keys(sent).sort(),['generate','outlook']);assert.equal(sent.outlook.date,DAY);
 assert.doesNotMatch(JSON.stringify([x.calls,x.asked]),/가상전자|000990|Zeta|ZZQX|예시계좌|비밀|잔고/);
 assert.match(text(x.article()),/내 보유 종목 언급/);assert.ok(x.find(/^날짜 2026-12-21/)&&x.find(/^시간 AI 10:05/));
 const times=all(x.host).filter(n=>n.tagName==='button').map(n=>n.textContent);assert.ok(times.includes('2026-12-21 · 1건 + AI 1건')&&times.includes('2026-12-19 · AI 1건')&&times.includes('10:05 AI 장중'),times.join('|'));
 x.m.destroy();
});
test('지난 AI 뉴스는 날짜·시간으로 골라 읽고(두 번째는 다시 읽지 않음), 실패하면 보던 글을 두고 이유를 적는다',async()=>{
 let fail=false;const past={...brief,text:'지난 미국장 글',generatedAt:OLD,mode:'us'};
 const x=screen({post:async q=>q.read?fail?{status:'failed',reason:'NOT_FOUND'}:{status:'ok',brief:past}:{status:'ok',ai:true,brief,archive:[...archive,[OLD-864e5,'close']]}});
 await x.m.refresh();await wait();const before=x.article().children[0].textContent;
 x.find(/^날짜/).click();x.find(/^2026-12-19/).click();await wait();
 assert.deepEqual(x.calls.at(-1),{read:OLD});assert.match(text(x.article()),/지난 미국장 글/);assert.ok(x.find(/^날짜 2026-12-19/));
 x.find(/^날짜/).click();x.find(/^2026-12-21/).click();x.find(/^06:32 정기/).click();await wait();assert.equal(x.article().children[0].textContent,before);
 const n=x.calls.length;x.find(/^날짜/).click();x.find(/^2026-12-19/).click();await wait();assert.equal(x.calls.length,n,'이미 읽은 글은 다시 읽지 않는다');
 fail=true;x.find(/^날짜/).click();x.find(/^2026-12-18/).click();await wait();
 assert.match(text(x.article()),/지난 미국장 글/);assert.match(text(x.host),/지난 AI 뉴스를 불러오지 못했습니다\. 보관 기간/);x.m.destroy();
});
test('세션이 끝나면 보유 종목 표시가 있는 AI 뉴스도 바로 치운다',async()=>{
 const x=screen({post:async()=>({status:'ok',ai:true,brief,archive})});await x.m.refresh();await wait();x.find(/^보기$/).click();
 assert.match(text(x.article()),/내 보유 종목 언급/);x.m.invalidate();assert.doesNotMatch(text(x.host),/가상전자/);assert.equal(x.article().children.length,0);x.m.destroy();
});
test('정기 뉴스가 없거나 개인 내용이 섞였거나 못 읽으면 까닭만 보내고, 보관 목록을 주지 않는 예전 중계에는 예전 요청만 보낸다',async()=>{
 const run=async(reports,extra={})=>{let first=true;const x=screen({reports:q=>first?(first=false,body):reports(q),post:async q=>({status:'ok',ai:true,brief:q.generate?brief:null,...(extra.old?{}:{archive:[]})})});
  // 보고 있던 정기 뉴스를 다시 쓰지 않도록 다른 날로 본다.
  await x.m.refresh();await wait();if(extra.drop)x.m.invalidate();x.find(/^AI 생성$/).click();await wait();const q=x.calls.find(c=>c.generate);x.m.destroy();return q};
 assert.deepEqual(await run(()=>null,{drop:true}),{generate:true,noOutlook:'NONE'});
 assert.deepEqual(await run(()=>body+'바뀜',{drop:true}),{generate:true,noOutlook:'UNREAD'},'해시가 다르면 쓰지 않는다');
 assert.deepEqual(await run(()=>body,{old:true}),{generate:true});
});

test('숫자 범위의 물결표는 남는다(퍼센트·시각·억·조·지수), 취소선만 지운다',()=>{
 const t='엔비디아가 +10~12% 올랐고 마이크론은 -4~5% 밀렸다. 09:50~10:00 확인. 거래대금 3~4조, 수주 1,200~1,500억, 지수 4,000~4,050선.';
 const p=AI.extractOutlook(report({core:'- '+t+'\n- ~~틀린 말~~ 금리는 안정.'}),DAY).outlook.points;
 assert.ok(p.includes(t),p.join('\n'));assert.ok(p.includes('틀린 말 금리는 안정.'));
});
// 화면과 중계가 같은 답을 내는지 함께 본다. 모두 지어낸 문장.
const PRIVATE=['투자금 유입 2억원','투자금 유입 1.8천만원','3년 내 투자 규모 3,000,000원','퇴직연금 시장에 1,800만원','은행권 총자산 1,800만원','지난달 내 반도체 주식','내 가상자산 7만 달러','가상자산 1,800만원','제 미국 종목','코스피 내 계좌','들고 있는 가나전기 투자금 3,000만원이 부담이다.','물려 있는 방산주','갖고 있는 반도체','가지고 있는 종목','담아 둔 종목','총자산 1,800만원','취득가 45,678원','평균가 45,678원','매입 평균 45,678원','12% 손실 중','퇴직연금은 채권으로','우리 종목은 버틴다','내가 산 것','My holdings are up','avg price 45,678','account 12345678901','12345678901로 입금','보유'.normalize('NFD')+' 비중','보\u200b유 종목','보 유 종목','평 단 45,678원','내 순매수 3천만원','내 순매도 2천만원','평단 9,900원','120주 추가','계 좌 확인',
 '자산 18,000,000원','자산은 약 1,800만원','자산 3억 달러','백이십 주를 더 담았다','120 株','편입한 가나전기','펀드에 편입한 종목','내 반도체 주식','제 방산 종목','지난달 내 반도체 주식',
 // 시장 말로 풀어 준 것과 닮은 개인 문장은 계속 막는다.
 '작년 내 투자 규모','2026년 내 투자 규모','3년 내 투자 규모 3천만원','분기 내 투자 3천만원','업종 내 계좌','시장 내 종목','내 투자금이 몰린다','투자금이 몰려 있다','투자금 유입 300만원','투자금이 몰빵','My Arm Holdings','Arm Holdings 120','Current Holdings 가나','Total Holdings','My current account','current account 1234','내 투자증권 계좌','관심 종목을 갖고 있다','퇴직연금 자금을 옮긴다','은행 총자산 3천만원','우리 주식 시장가',
 // 한글로 쓴 금액과 가족의 가상자산(12-25 검토)
 '투자금 유입 이천만원','투자금 유입 이천만 원','투자금이 몰려 이천만원','투자금 유입 삼억 원','투자금이 몰려 오천 달러','3년 내 투자 규모 이천만원','은행권 총자산 이천만원','퇴직연금 시장에 이천만원','저의 가상자산 7만 달러','아내 가상자산 7만 달러','제 아내의 가상자산 7만 달러','남편 명의 가상자산 7만 달러','한국 내 계좌'];
const FINE=['미국 내 반도체 종목이 강하다.','중국 내 전기차 주식이 올랐다.','나스닥100 내 기술 종목이 강하다.','반도체 내 소부장 종목이 강하다.','가상자산 7만 달러 선이 관심이다.','투자금 유입이 이어질 수 있다.','퇴직연금 시장이 커진다.','은행권 총자산이 늘었다.','자사주 매입 발표가 이어질 수 있다.','경쟁력을 갖고 있는 업종이 강하다.','외국인 투자금이 들어올 수 있다.','국채 수익률이 4.1%로 올랐다.','외국인 순매수가 이어질 수 있다.','3주 연속 상승했다.','52주 신고가가 늘었다.','원칙적으로 금리 동결 가능성이 크다.','국내 자산운용사 자금이 돈다.','투자금융 업종이 강하다.','가계대출 증가세가 둔화했다.','올해 +10~12% 성장',
 '향후 3년 내 투자 규모가 늘 수 있다.','분기 내 순매수 전환 가능성이 있다.','우리투자증권은 의견을 유지했다.','Arm Holdings가 올랐다.','미국 current account 적자가 줄었다.','AI 인프라 투자금이 몰린다.','시장은 우려를 갖고 있다.','은행권 총자산이 늘었다.','퇴직연금 시장이 커진다.','업종 내 종목 차별화가 이어진다.','테마 내 종목이 돌아가며 오른다.','우리 주식시장이 강하다.',
 '업종 내 대형 종목이 강하다.','코스피 내 반도체 종목이 강하다.','3개월 내 신규 종목이 는다.','내일 반도체 종목이 강할 수 있다.','대체자산 3종이 올랐다.','운용자산 500억 달러를 넘겼다.','자산 5조원 이상 기업이 대상이다.','반도체株 강세가 이어진다.','지수에 편입한 종목이 강하다.','외국인이 새로 편입한 종목이 강하다.','이십 주 연속 올랐다.','경남 사천 주민 설명회가 열린다.',
 '한국 내 반도체 종목이 강하다.','홍콩 내 기술 주식이 올랐다.','대형 가상자산 7만 달러 선이 관심이다.','투자금 유입만 이어질 수 있다.'];
test('개인 내용 검사: 흔한 말·띄어 쓴 글자·풀어 쓴 한글·보이지 않는 글자까지 화면과 중계 둘 다 막고, 시장 문장은 둘 다 통과시킨다',async()=>{
 const W=await relay();
 for(const t of PRIVATE){assert.deepEqual(AI.extractOutlook(report({core:'- '+t}),DAY),{missing:'PRIVATE'},t);assert.equal(W.checkOutlook({date:DAY,points:[t],themes:[],scenarios:[]},NOW).state,'PRIVATE',t)}
 for(const t of FINE){const o=AI.extractOutlook(report({core:'- '+t}),DAY).outlook;assert.ok(o?.points.includes(t),t);assert.equal(W.checkOutlook({date:DAY,points:[t],themes:[],scenarios:[]},NOW).state,'USED',t)}
});
test('매매 원칙 줄과 링크가 지워진 출처 부스러기는 싣지 않고, 본문 낱말은 자르지 않는다',()=>{
 const o=AI.extractOutlook(report({core:'- 원칙: 무리하지 않는다. 하루 두 번만 본다.\n- 매매 원칙: 지킨다.\n- 물가가 안정된다. 근거: [가](https://a.example), [](https://b.example)\n- 관심은 실적 자료',themes:'| 원칙 | 세 번 확인 | 가 | 나 |\n| 조선 | 예시중공 | 근거: [](https://c.example), , | 수주 |\n'}),DAY).outlook,all=JSON.stringify(o);
 assert.doesNotMatch(all,/원칙|하루 두 번|세 번 확인|: *,|, *,/,all);assert.ok(o.points.includes('관심은 실적 자료'),all);assert.ok(o.points.some(p=>p.startsWith('물가가 안정된다.')),all);assert.ok(o.themes.includes('조선 | 예시중공 | 수주'),all);
});
test('보유 이름은 띄어쓰기·대소문자·A코드·여러 조사로도 찾고, 우선주나 다른 말은 찾지 않는다',()=>{
 for(const t of ['가상 전자가 올랐다','A000990 급등','zeta quux 상승','ZetaQuux도','가상전자라서','가상전자까지는','가상전자에도','가상전자였다','가상전자보다는'])assert.equal(AI.heldIn(t,HELD).length,1,t);
 for(const t of ['가상전자우가 올랐다','가상전자우선주','B000990','0009901','비가상전자','zzqx 상승'])assert.equal(AI.heldIn(t,HELD).length,0,t);
 const short=[{code:'000880',name:'한화 (000880)',accounts:[]},{code:'ALL',name:'ALL (ALL)',accounts:[]}];
 assert.equal(AI.heldIn('한화가 올랐다',short).length,1);assert.deepEqual(AI.heldIn('한 화가의 그림, all stocks',short),[]);
 assert.deepEqual(AI.markHeld('오늘 가상 전자는 올랐다',HELD).filter(p=>p.held).map(p=>p.t),['가상 전자']);
});
const once=(x,q)=>x.calls.filter(q);
test('첫 조회가 실패했거나 아직이면 먼저 물어본 뒤 전망을 실어 만들고, 끝내 모르면 만들지 않는다',async()=>{
 const good=q=>q.generate?{status:'ok',ai:true,brief,archive,count:1,max:12}:{status:'ok',ai:true,brief:null,archive:[]};
 // 첫 조회 실패 → 클릭 때 다시 물어 성공
 let n=0;const a=screen({post:async q=>{if(!q.generate&&!n++)throw Object.assign(new Error('x'),{diagnostic:{code:'RELAY_BUSY',http:503}});return good(q)}});
 await a.m.refresh();await wait();a.find(/^AI 생성$/).click();await wait(60);
 assert.equal(once(a,q=>!q.generate).length,2);assert.equal(once(a,q=>q.generate)[0].outlook.date,DAY);a.m.destroy();
 // 첫 조회가 아직 안 끝남
 let first=true,free;const b=screen({post:async q=>{if(!q.generate&&first){first=false;return new Promise(r=>{free=r})}return good(q)}});
 await b.m.refresh();await wait();b.find(/^AI 생성$/).click();await wait(60);assert.equal(once(b,q=>q.generate)[0].outlook.date,DAY);b.m.destroy();free({});
 // 확인도 실패하면 생성 0번, 횟수를 쓰지 않았다고 알리고 버튼은 다시 켠다
 const c=screen({post:async()=>{throw Object.assign(new Error('x'),{diagnostic:{code:'RELAY_BUSY',http:503}})}});
 await c.m.refresh();await wait();c.find(/^AI 생성$/).click();await wait(60);
 assert.equal(once(c,q=>q.generate).length,0);assert.match(text(c.host),/만들기를 시작하지 않았습니다\. 하루 횟수는 쓰지 않았습니다\. .*코드 RELAY_BUSY/);assert.equal(c.find(/^AI 생성$/).disabled,false);c.m.destroy();
 // 만드는 동안 늦게 온 첫 조회가 안내를 덮지 않는다
 let late,made;const d=screen({post:async q=>{if(q.generate)return new Promise(r=>{made=r});if(!late)return new Promise(r=>{late=r});return good(q)}});
 await d.m.refresh();await wait();d.find(/^AI 생성$/).click();await wait(40);late({status:'ok',ai:true,brief,archive});await wait();assert.match(text(d.host),/요약하는 중입니다/);assert.ok(d.find(/^보기$/).hidden);d.m.destroy();made({});
});
test('계좌를 못 읽었거나 일부만 읽었으면 이름을 다 가려내지 못했을 수 있다고 알린다',async()=>{
 const run=async held=>{const x=screen({held,post:async q=>q.generate?{status:'ok',ai:true,brief,archive,count:1,max:12}:{status:'ok',ai:true,brief:null,archive:[]}});await x.m.refresh();await wait();x.find(/^AI 생성$/).click();await wait();const t=text(x.host);x.m.destroy();return t};
 assert.match(await run(()=>null),/계좌를 아직 읽지 않아, 보낸 시장 전망에서/);
 const part=await run(()=>Object.assign([...HELD],{partial:true}));assert.match(part,/계좌를 일부만 읽어, 보낸 시장 전망에/);assert.match(part,/빠진 보유 종목이 있을 수 있습니다/);
 assert.doesNotMatch(await run(()=>HELD),/일부만 읽어|아직 읽지 않아/);
});
test('주인 계정이 아니면 까닭을 알리고 만들기 버튼을 켜지 않는다',async()=>{
 const x=screen({post:async()=>({success:true,status:'failed',reason:'OWNER_ONLY'})});await x.m.refresh();await wait();
 assert.match(text(x.host),/주인 계정에서만/);assert.equal(x.find(/^AI 생성$/).disabled,true);x.m.destroy();
 let hold;const y=screen({post:async()=>hold?{success:true,status:'failed',reason:'OWNER_ONLY'}:(hold=true,Promise.reject(new Error('x')))});await y.m.refresh();await wait();
 y.find(/^AI 생성$/).click();await wait(40);assert.equal(once(y,q=>q.generate).length,0);assert.match(text(y.host),/주인 계정에서만/);assert.equal(y.find(/^AI 생성$/).disabled,true);y.m.destroy();
});

const MIN=60000;
function session(post,extra={}){let t=NOW,s='s',fail=null;const cache=createSessionCache({now:()=>t}),all=[];
 return {cache,all,advance:ms=>{t+=ms},login:v=>{s=v},fail:v=>{fail=v},now:()=>t,open:async(o={})=>{const x=screen({cache,at:()=>t,who:()=>s,post:async q=>{all.push(q);if(fail)throw Object.assign(new Error('x'),{diagnostic:{code:fail,http:503}});return post(q)},...extra,...o});await x.m.refreshIfNeeded();await wait();return x}}}
const stored=q=>q.generate?{status:'ok',ai:true,brief,archive,count:4,max:12}:q.read?{status:'ok',brief:{...brief,text:'지난 미국장 글',generatedAt:OLD,mode:'us'}}:{status:'ok',ai:true,brief,archive,count:3,max:12};
test('AI 뉴스도 메뉴에 돌아오면 조회 없이 바로 보이고, 지난 글도 다시 읽지 않는다',async()=>{
 const f=session(stored),a=await f.open();assert.deepEqual(f.all,[{}]);a.find(/^날짜/).click();a.find(/^2026-12-19/).click();await wait();assert.equal(f.all.length,2);a.m.destroy();
 f.advance(20*MIN);const b=await f.open();assert.equal(f.all.length,2);assert.match(text(b.host),/마지막 AI 요약 10:05 생성\. 오늘 3\/12회 사용/);assert.equal(b.asked.length,0,'원문도 묻지 않는다');
 b.find(/^보기$/).click();assert.match(text(b.article()),/내 보유 종목 언급/);b.find(/^날짜/).click();b.find(/^2026-12-19/).click();await wait();assert.match(text(b.article()),/지난 미국장 글/);assert.equal(f.all.length,2);b.m.destroy();
 assert.doesNotMatch(JSON.stringify(f.cache.aside('s')),/000990|ZZQX|예시계좌/,'보유 종목 목록은 보관하지 않는다');
});
test('AI 뉴스는 30분이 지났으면 보이는 채로 한 번 확인하고, 막히면 마지막 확인 시각을 적고 10분 쉰다',async()=>{
 const f=session(stored);(await f.open()).m.destroy();f.advance(31*MIN);f.fail('RELAY_BUSY');
 const a=await f.open();assert.equal(f.all.length,2);assert.match(text(a.host),/마지막 AI 요약 10:05 생성\..*확인하지 못했습니다\(마지막 확인 12\. 21\. 오전 10:20\).*RELAY_BUSY/);assert.equal(a.find(/^보기$/).hidden,false);a.m.destroy();
 f.advance(5*MIN);const b=await f.open();assert.equal(f.all.length,2,'쉬는 동안은 묻지 않는다');assert.match(text(b.host),/확인하지 못했습니다\(마지막 확인/);b.m.destroy();
 f.advance(6*MIN);f.fail(null);const c=await f.open();assert.equal(f.all.length,3);assert.doesNotMatch(text(c.host),/확인하지 못했습니다/);c.m.destroy();
});
test('뉴스 화면을 켜 둔 채 30분이 지나면 보이는 채로 뒤에서 한 번 확인하고, 권한이 없어졌으면 원문과 AI 뉴스를 치운다',async()=>{
 let tick=null,deny=false;const f=session(q=>deny?{success:true,status:'failed',reason:'OWNER_ONLY'}:stored(q));
 const a=await f.open({setTimer:fn=>{tick=fn;return 1},reports:()=>{if(deny)throw Object.assign(Error('x'),{code:'AUTH_REQUIRED'});return body}});
 const n=a.asked.length,k=f.all.length,shown=text(a.article());assert.ok(shown.length>20);
 f.advance(10*MIN);tick();await wait();assert.deepEqual([a.asked.length,f.all.length],[n,k],'30분 전에는 묻지 않는다');
 f.advance(21*MIN);tick();assert.equal(text(a.article()),shown,'확인하는 동안에도 그대로 보인다');await wait();
 assert.deepEqual([a.asked.length,f.all.length],[n+1,k+1]);assert.equal(text(a.article()),shown);
 tick();await wait();assert.equal(a.asked.length,n+1,'한 번만 묻는다');
 deny=true;f.advance(31*MIN);tick();await wait();assert.equal(a.article().children.length,0,'권한이 없어지면 원문을 치운다');
 assert.equal(a.find(/^보기$/).hidden,true);assert.equal(f.cache.aside('s').ai,undefined);a.m.destroy();
});
test('새로고침과 AI 생성은 바로 묻고, 만든 글은 보관본이 된다',async()=>{
 const f=session(stored),a=await f.open();a.find(/^↻ 최신$/).click();await wait();assert.deepEqual(f.all,[{},{}]);assert.equal(a.asked.length,2);
 a.find(/^AI 생성$/).click();await wait();assert.equal(f.all.filter(q=>q.generate).length,1);const n=f.all.length;a.m.destroy();
 const b=await f.open();assert.equal(f.all.length,n);assert.match(text(b.host),/오늘 4\/12회/);b.m.destroy();
});
test('로그아웃하거나 다른 계정이면 받아 둔 AI 뉴스를 쓰지 않고, 주인 계정이 아니라는 답이 오면 버린다',async()=>{
 const f=session(stored);const a=await f.open();a.find(/^보기$/).click();a.m.invalidate();assert.equal(a.find(/^보기$/).hidden,true);assert.doesNotMatch(text(a.host),/마지막 AI 요약|AI 1건/);a.m.destroy();
 (await f.open()).m.destroy();assert.equal(f.all.length,2);f.login('other');(await f.open()).m.destroy();assert.equal(f.all.length,3);
 let owner=true;const g=session(q=>owner?stored(q):{success:true,status:'failed',reason:'OWNER_ONLY'});(await g.open()).m.destroy();g.advance(31*MIN);owner=false;
 const b=await g.open();assert.match(text(b.host),/주인 계정에서만/);assert.equal(b.find(/^보기$/).hidden,true);assert.doesNotMatch(text(b.host),/AI 1건/);assert.equal(g.cache.aside('s').ai,undefined);b.m.destroy();
});
