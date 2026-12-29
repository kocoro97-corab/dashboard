'use strict';
// 개발 중계 후보: '왜 움직였나'(moveReasons). DART·SEC·Google 뉴스는 모두 지어낸 응답이고 실제 접속은 하지 않는다.
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),zlib=require('node:zlib');
const MOD=path.join(__dirname,'../relay/worker/dev-relay-candidate/active-worker-1fd5de3a.mjs');
const RE=path.join(__dirname,'../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/move-reasons.mjs');
const KEY='SYNTHETIC0'.repeat(4),NOW=Date.parse('2026-12-24T09:00:00Z');
function zip(xml,{deflate=true}={}){
 const name=Buffer.from('CORPCODE.xml'),raw=Buffer.from(xml),data=deflate?zlib.deflateRawSync(raw):raw,L=Buffer.alloc(30),C=Buffer.alloc(46),E=Buffer.alloc(22),m=deflate?8:0;
 L.writeUInt32LE(0x04034b50,0);L.writeUInt16LE(m,8);L.writeUInt32LE(data.length,18);L.writeUInt32LE(raw.length,22);L.writeUInt16LE(name.length,26);
 C.writeUInt32LE(0x02014b50,0);C.writeUInt16LE(m,10);C.writeUInt32LE(data.length,20);C.writeUInt32LE(raw.length,24);C.writeUInt16LE(name.length,28);
 const at=30+name.length+data.length;E.writeUInt32LE(0x06054b50,0);E.writeUInt16LE(1,10);E.writeUInt32LE(46+name.length,12);E.writeUInt32LE(at,16);
 return Buffer.concat([L,name,data,C,name,E]);
}
const corp=(id,code,name)=>`<list><corp_code>${id}</corp_code><corp_name>${name}</corp_name><stock_code>${code}</stock_code><modify_date>20260101</modify_date></list>`;
const XML='<?xml version="1.0"?><result>'+corp('00000001',' ','비상장')+Array.from({length:3000},(_,i)=>corp(String(10000000+i),' ','비상장'+i)).join('')+corp('00123456','000010','가상전자')+corp('00765432','0012A0','가상신주')+'</result>';
const dartItem=(d,t,n)=>({corp_name:'가상전자',report_nm:t,rcept_no:d.replace(/-/g,'')+String(n).padStart(6,'0'),rcept_dt:d.replace(/-/g,''),flr_nm:'가상'});
const item=(t,at,s='가상일보')=>`<item><title>${t} - ${s}</title><link>https://news.google.com/rss/articles/x${encodeURIComponent(t)}</link><pubDate>${new Date(at).toUTCString()}</pubDate><source url="https://a.example">${s}</source></item>`;
const rss=items=>`<?xml version="1.0"?><rss version="2.0"><channel><title>q</title>${items.join('')}</channel></rss>`;
const store=()=>{const rows=new Map(),st={writes:0,rows,get:async k=>structuredClone(rows.get(k)),put:async(k,v)=>{st.writes++;rows.set(k,structuredClone(v))},delete:async k=>{for(const x of [k].flat())rows.delete(x)},list:async({prefix})=>new Map([...rows].filter(([k])=>k.startsWith(prefix)))};return st};
const google=n=>n.hosts().filter(h=>h==='news.google.com').length,many=(n,day,t='가상전자 소식')=>Array.from({length:n},(_,i)=>item(t+i,Date.parse(day+'T01:00:00Z')+i*1000));
const input=(x={})=>({symbol:'000010',market:'KR',names:['가상전자'],days:[['2026-12-21','2026-12-22'],['2026-12-04','2026-12-07']],...x});
const LIST=[dartItem('2026-12-22','임원ㆍ주요주주특정증권등소유상황보고서',1),dartItem('2026-12-22','단일판매ㆍ공급계약체결',2),dartItem('2026-12-21','기업설명회(IR)개최',3),dartItem('2026-12-10','현금ㆍ현물배당결정',4)];
// 원천별 응답을 바꿔 끼우는 가짜 접속. 부른 주소를 남긴다.
function net(over={}){
 const seen=[];
 const f=async(url,opts)=>{const u=String(url);seen.push({u,opts});const h=new URL(u).host,p=new URL(u).pathname;
  for(const [k,v] of Object.entries(over))if((h+p).includes(k)){const r=typeof v==='function'?v(u):v;if(r!==undefined)return r}
  if(p.endsWith('corpCode.xml'))return new Response(zip(XML));
  if(p.endsWith('list.json'))return Response.json({status:'000',message:'정상',page_no:1,total_page:1,list:LIST});
  if(h==='news.google.com')return new Response(rss([item('가상전자 급등, 공급계약 공시',Date.parse('2026-12-22T02:00:00Z')),item('가상전자우 이야기',Date.parse('2026-12-30T02:00:00Z')),item('다른회사 상승',Date.parse('2026-12-22T03:00:00Z'))]));
  throw Error('예상 밖 주소 '+h)};
 return {f,seen,hosts:()=>seen.map(x=>new URL(x.u).host)};
}
const op=async(o={})=>{const m=await import(RE);return m.moveReasonsOp({storage:o.storage||store(),env:o.env??{DART_API_KEY:KEY},input:o.input||input(),fetchImpl:o.f,now:o.now||(()=>NOW)})};

test('공시와 뉴스를 날짜별로 모으고, 관련 큰 공시를 앞에 두며, 두 번째 조회는 저장본을 쓴다',async()=>{
 const n=net(),storage=store(),r=await op({f:n.f,storage});
 assert.equal(r.status,'ok');assert.equal(r.disclosure.state,'ok');
 const d=r.days[0];assert.equal(d.day,'2026-12-22');assert.deepEqual(d.disclosures.map(x=>x.t),['단일판매ㆍ공급계약체결','임원ㆍ주요주주특정증권등소유상황보고서','기업설명회(IR)개최']);
 assert.equal(d.disclosures[0].u,'https://dart.fss.or.kr/dsaf001/main.do?rcpNo=20261222000002');
 assert.deepEqual(d.news.map(x=>x.t),['가상전자 급등, 공급계약 공시'],'다른 회사와 기간 밖 기사는 뺌');
 assert.deepEqual(r.days[1].disclosures,[]);assert.deepEqual(r.days[1].news,[]);assert.equal(r.days[1].newsState,'ok');
 assert.ok(n.seen.some(x=>x.u.includes('corp_code=00123456')));assert.ok(n.seen.every(x=>x.opts.redirect==='manual'),'다른 주소로 넘겨주면 따라가지 않음');
 const calls=n.seen.length;await op({f:n.f,storage});assert.equal(n.seen.length,calls);
 assert.ok(storage.writes<=8,'저장은 조회 한 번에 몇 줄뿐: '+storage.writes);
});
test('키는 응답·저장본·오류 어디에도 나오지 않는다',async()=>{
 for(const over of [{},{'list.json':()=>{throw Error('fetch failed https://opendart.fss.or.kr/api/list.json?crtfc_key='+KEY)}},{'list.json':()=>new Response('x'+KEY,{status:500})},{'corpCode':()=>new Response('<result><status>010</status><message>'+KEY+'</message></result>')}]){
  const n=net(over),storage=store(),r=await op({f:n.f,storage});assert.ok(!JSON.stringify([r,[...storage.rows]]).includes(KEY));assert.equal(r.status,'ok');assert.equal(r.days[0].news.length,1,'공시가 막혀도 뉴스는 나옴')}
});
test('키가 없거나 형식이 틀리면 DART를 부르지 않고 뉴스만 준다',async()=>{
 for(const [env,state] of [[{},'KEY_MISSING'],[{DART_API_KEY:'  '},'KEY_MISSING'],[{DART_API_KEY:'짧은키'},'KEY_INVALID']]){const n=net(),r=await op({f:n.f,env});assert.equal(r.disclosure.state,state);assert.deepEqual([...new Set(n.hosts())],['news.google.com']);assert.equal(r.days[0].news.length,1)}
});
test('DART 상태 번호를 사유로 바꾸고, 막히면 쉬는 동안 다시 부르지 않으며, 7일 안 저장본이 있으면 지난 자료로 준다',async()=>{
 for(const [st,want] of [['010','KEY_INVALID'],['012','KEY_BLOCKED'],['020','QUOTA'],['800','SOURCE_800']]){const r=await op({f:net({'list.json':()=>Response.json({status:st,message:'x'})}).f});assert.equal(r.disclosure.state,want)}
 const none=await op({f:net({'list.json':()=>Response.json({status:'013',message:'없음'})}).f});assert.equal(none.disclosure.state,'ok');assert.deepEqual(none.days[0].disclosures,[]);
 const storage=store();let t=NOW;await op({f:net().f,storage,now:()=>t});t+=3600000;
 const bad=net({'list.json':()=>Response.json({status:'020',message:'한도'})}),r=await op({f:bad.f,storage,now:()=>t});assert.equal(r.disclosure.stale,true);assert.equal(r.days[0].disclosures.length,3);
 const again=net();t+=60000;await op({f:again.f,storage,now:()=>t});assert.ok(!again.hosts().includes('opendart.fss.or.kr'),'한도를 넘으면 한 시간 쉼');
});
test('우선주는 보통주 회사로 찾고 표시하며, 없는 회사는 NO_COMPANY, 영문 섞인 코드도 찾는다',async()=>{
 const pref=await op({f:net().f,input:input({symbol:'000015',names:['가상전자우']})});assert.equal(pref.disclosure.base,'000010');
 const none=net(),r=await op({f:none.f,input:input({symbol:'999990'})});assert.equal(r.disclosure.state,'NO_COMPANY');assert.ok(!none.seen.some(x=>x.u.includes('list.json')));
 const n=net();await op({f:n.f,input:input({symbol:'0012A0'})});assert.ok(n.seen.some(x=>x.u.includes('corp_code=00765432')));
});
test('고유번호 파일: 압축·무압축을 읽고, 깨졌거나 너무 크면 사유만 남긴다',async()=>{
 const m=await import(RE);for(const deflate of [true,false]){const map=await m.corpMap(new Uint8Array(zip(XML,{deflate})));assert.equal(map.length,28);assert.equal(m.corpOf(map,'000010'),'00123456');assert.equal(m.corpOf(map,'100000'),null,'글자 경계가 어긋난 일치는 없음')}
 await assert.rejects(m.corpMap(new Uint8Array(100)),{code:'FORMAT'});const cut=zip(XML);cut.writeUInt32LE(0xfffffff0,cut.length-6);await assert.rejects(m.corpMap(new Uint8Array(cut)));
 const big=await op({f:net({corpCode:()=>new Response(zip(XML),{headers:{'content-length':String(50*1024*1024)}})}).f});assert.equal(big.disclosure.state,'TOO_LARGE');
});
test('뉴스가 429면 나머지 날은 부르지 않고 10분 쉰다',async()=>{
 const storage=store(),n=net({'news.google.com':()=>new Response('',{status:429})}),days=[['2026-12-21','2026-12-22'],['2026-12-04','2026-12-07'],['2026-11-19','2026-11-20'],['2026-11-05','2026-11-06']];
 const r=await op({f:n.f,storage,input:input({days})});assert.ok(r.days.every(d=>d.newsState==='HTTP_429'));assert.ok(n.hosts().filter(h=>h==='news.google.com').length<=2);
 const again=net();await op({f:again.f,storage,input:input({days}),now:()=>NOW+60000});assert.ok(!again.hosts().includes('news.google.com'));
 const later=net();const ok=await op({f:later.f,storage,input:input({days}),now:()=>NOW+11*60000});assert.ok(ok.days.every(d=>d.newsState==='ok'));
});
test('공시가 5쪽을 넘는 회사: 읽은 가장 오래된 날과 그 앞은 일부만 읽었다고 알린다',async()=>{
 const day=n=>['2026-12-22','2026-12-20','2026-12-18','2026-12-15','2026-12-11'][n-1],pages=[];
 const over=total=>({'list.json':u=>{const n=Number(new URL(u).searchParams.get('page_no'));pages.push(n);return Response.json({status:'000',message:'정상',page_no:n,total_page:total,list:[dartItem(day(n),'단일판매ㆍ공급계약체결',n)]})}});
 const storage=store(),q=input({days:[['2026-12-21','2026-12-22'],['2026-12-11','2026-12-14'],['2026-12-04','2026-12-07']]}),r=await op({f:net(over(13)).f,storage,input:q});
 assert.equal(pages.length,5);assert.deepEqual(r.days.map(d=>[d.disclosures.length,d.discPart===true]),[[1,false],[1,true],[0,true]]);
 const again=await op({f:net().f,storage,input:q});assert.deepEqual(again.days.map(d=>d.discPart===true),[false,true,true],'저장본에서도 알림');
 const all=await op({f:net(over(5)).f,input:q});assert.ok(all.days.every(d=>!('discPart' in d)),'5쪽까지는 다 읽은 것');
});
test('SEC 최근 목록이 1,000건으로 끊기면 같은 방식으로 알린다',async()=>{
 const m=await import(RE),n=1000,mk=k=>({filings:{recent:{form:Array(k).fill('424B2'),filingDate:Array.from({length:k},(_,i)=>i<k/2?'2026-12-22':'2026-12-10'),accessionNumber:Array(k).fill('0000000001-26-000001')}}});
 assert.deepEqual(m.secRows(mk(n),'1'),{rows:[],since:'2026-12-10'});assert.equal(m.secRows(mk(999),'1').since,null);
});
test('뉴스 제목: 이름 뒤에 다른 글자가 붙은 회사는 빼고, 조사·띄어쓰기·부호는 받아 준다',async()=>{
 const {titleTest}=await import(RE);
 const yes=[['LG','LG 급등'],['LG','LG가 급등'],['LG','(주)LG, 배당 확대'],['SK','SK·한화 강세'],['SK','SK는 하락'],['대상','대상, 실적 개선'],['대상','대상이 급등했다'],['SK하이닉스','SK 하이닉스도 상승'],['가상전자','美 규제에 가상전자 주가 급락'],['가상전자','가상전자측 "사실무근"'],['가상전자','[특징주]가상전자, 강세'],['S-Oil','S-OIL 상승'],['가상&전자','가상앤전자 가상&전자 상승']];
 const no=[['LG','LG전자 급등'],['LG','LG이노텍 급등'],['LG','LG에너지솔루션 급등'],['SK','SK하이닉스 급등'],['SK','SK가스 급등'],['SK','SK이노베이션 급등'],['대상','투자대상 선정 급증'],['대상','대상홀딩스 급등'],['대상','절대 상승'],['가상전자','가상전자우 급등'],['가상전자','비가상전자 급등'],['한국전력','한국전력기술 급등']];
 for(const [n,t] of yes)assert.equal(titleTest(n,'000010','KR')(t),true,n+' / '+t);for(const [n,t] of no)assert.equal(titleTest(n,'000010','KR')(t),false,n+' / '+t);
 for(const t of ['가상전자 급등','가상전자우 급등','가상전자우선주 강세','가상전자2우B 상한가'])assert.equal(titleTest('가상전자','000015','KR')(t),true,t);assert.equal(titleTest('가상전자','000015','KR')('가상전자우체국 급등'),false);
 assert.equal(titleTest('엔비디아','NVDA','US')('엔비디아가 급등'),true);
});
test('기사에 쓰는 이름: 등록 이름과 바꾼 이름 가운데 하나만 맞아도 그 회사 뉴스로 본다',async()=>{
 const {titleTest}=await import(RE),M=require('../js/move-reasons-v1.js'),kr=require('../data/krx-instruments.json').instruments,us=require('../data/us-instruments.json').instruments;
 const find=code=>{const k=kr.find(x=>x.code===code),u=us.find(x=>x.symbol===code),m=k?'KR':'US',names=M.searchNames(k?k.name:u.nameKo||u.nameEn,code,m);return titleTest(names,code,m)};
 for(const [code,...titles] of [['035420','네이버 신고가','NAVER, 실적 개선'],['005490','포스코홀딩스 급락','POSCO홀딩스 강세'],['010950','에쓰오일 정제마진 개선','S-Oil 상승'],['007815','코리아써키트 급등'],['008355','남선알미늄 상한가'],
  ['GOOGL','알파벳 급등','구글, AI 투자 확대'],['AMD','AMD 급등','엔비디아·AMD 하락'],['AMZN','아마존 실적 발표'],['PLTR','팔란티어 급등'],['COIN','코인베이스 급락'],['MU','Micron stock soars','Micron Technology beats estimates'],['COST','Costco shares fall'],['DIS','Disney earnings beat'],['NVO','Novo Nordisk cuts outlook'],['BRK.B','Berkshire Hathaway trims stake'],['JPM','JPMorgan raises guidance']])for(const t of titles)assert.equal(find(code)(t),true,code+' / '+t);
});
test('흔한 낱말과 같은 이름은 주식 이야기가 함께 있는 제목만 고른다',async()=>{
 const {titleTest}=await import(RE),is=(n,c,t,want,m='US')=>assert.equal(titleTest(n,c,m)(t),want,[n].flat()[0]+' / '+t);
 for(const t of ['Target stock slides','Target shares fall 5%',"Target's Q3 earnings beat",'TARGET STOCK JUMPS','Target Corp. names new CEO','Retailer (TGT) falls','Shares of Target fall'])is('Target','TGT',t,true);
 for(const t of ['Analysts raise price target','Target price raised to $50','price target stock pick','Target date funds explained','Hackers target stock exchange','Shares of Target Hospitality fall'])is('Target','TGT',t,false);
 for(const t of ['Mind the Gap stocks to buy','Gap between rich and poor'])is('Gap','GAP',t,false);is('Gap','GAP','Gap shares surge',true);
 for(const t of ['Visa rules for students change','Visa stocks up on snacks? No'])is('Visa','V',t,false);is('Visa','V','Visa Inc. sued by DOJ',true);
 is(['ADC Therapeutics','ADC'],'ADCT','New ADC drug approved',false);is(['ADC Therapeutics','ADC'],'ADCT','ADC Therapeutics wins approval',true);
 is('First Solar','FSLR','Town opens first solar panel plant',false);is('First Solar','FSLR','First Solar opens plant',true);is('NVIDIA','NVDA','Nvidia unveils chip',true);
 is('대상','001680','청년 대상 교육 실시',false,'KR');is('대상','001680','대상, 3분기 영업이익 증가',true,'KR');is('태양','053620','태양 흑점 폭발',false,'KR');is('태양','053620','태양, 특징주로 부각',true,'KR');
});
test("이름 뒤에 '&'나 다른 상장사 이름이 이어지면 빼고, 빠졌던 조사는 받아 준다",async()=>{
 const {titleTest}=await import(RE),kr=(n,t)=>titleTest(n,'000010','KR')(t);
 for(const [n,t] of [['KT','KT&G 강세'],['LG','LG CNS 급등'],['CJ','CJ ENM 하락'],['LG','LG 트윈스 우승'],['삼성전자','삼성전자서비스 채용']])assert.equal(kr(n,t),false,t);assert.equal(kr('KT','KT, 배당 확대'),true);assert.equal(kr('KT&G','KT&G 강세'),true);
 assert.equal(titleTest('Synthetic','SYNT','US')('Synthetic&Sons opens'),false);
 for(const j of ['와의','로부터','뿐','였다','조차','에서의','로서','라며','라는','에게는','만의','까지도','부터는','보다도','처럼','이고','랑','하고'])assert.equal(kr('삼성전자','삼성전자'+j+' 계약'),true,j);
});
test('뉴스 검색말: 이름과 날이 여럿이어도 종목당 한 번만 찾고, 흔한 낱말은 주식 말을 붙인다',async()=>{
 const {newsUrl}=await import(RE),p=['2026-12-21','2026-12-22'],tail=' after:2026-12-20 before:2026-12-24',q=(...a)=>new URL(newsUrl(...a)).searchParams.get('q');
 assert.equal(q(['NAVER','네이버'],p,'035420','KR'),'("NAVER" OR "네이버")'+tail);assert.equal(q(['Micron Technology','Micron'],p,'MU','US'),'("Micron Technology" OR "Micron" OR "MU stock" OR "MU shares")'+tail);
 assert.equal(q(['Target'],p,'TGT','US'),'("Target stock" OR "Target shares" OR "Target earnings" OR "TGT stock" OR "TGT shares")'+tail);assert.match(q(['대상'],p,'001680','KR'),/^"대상" \(주가 OR /);
 const n=net(),v=await op({f:n.f,input:input({names:['가상전자','가상일렉','SYN전자','에스와이엔전자']})});assert.equal(v.days.length,2);assert.equal(n.hosts().filter(h=>h==='news.google.com').length,1,'이름 4개, 이틀이어도 한 번');
});
test("'찾은 이름'으로 적는 이름은 국내외 전체에서 모두 실제 검색말에 들어 있다",async()=>{
 const {newsUrl}=await import(RE),M=require('../js/move-reasons-v1.js'),p=['2026-12-21','2026-12-22'],gone=[],long=[];
 const kr=require('../data/krx-instruments.json').instruments.filter(x=>x.type==='STOCK').map(x=>[x.code,x.name,'KR']),us=require('../data/us-instruments.json').instruments.map(x=>[x.symbol,x.nameKo||x.nameEn,'US']);
 for(const [code,name,m] of [...kr,...us]){
  const names=M.searchNames(name,code,m),q=new URL(newsUrl(names,p,code,m)).searchParams.get('q'),terms=[...q.matchAll(/"([^"]+)"/g)].map(x=>x[1]);
  // 흔한 영어 낱말 이름은 낱말만 찾지 않고 'Target stock'처럼 주식 말을 붙여 찾는다. 국내 이름은 언제나 그대로 들어 있어야 한다.
  for(const n of names)if(!terms.includes(n)&&!(m==='US'&&terms.includes(n+' stock')))gone.push(code+' '+n);if(q.split(/\s+/).length>32)long.push(code);
 }
 assert.deepEqual(gone,[]);assert.deepEqual(long,[],'Google 검색말은 32낱말까지');
 for(const [code,name] of [['GOOG','알파벳 Class C'],['GOOGL','알파벳 Class A']])assert.match(newsUrl(M.searchNames(name,code,'US'),p,code,'US'),new RegExp(encodeURIComponent('"알파벳" OR "구글"')));
});
test('흔한 말과 같은 이름(SBS, YTN, NICE, NEW, EG)도 원래 이름으로 찾아 기사를 보여 주고, 상관없는 기사는 섞지 않는다',async()=>{
 const M=require('../js/move-reasons-v1.js'),kr=require('../data/krx-instruments.json').instruments,at=Date.parse('2026-12-22T03:00:00Z');
 for(const code of ['034120','040300','034310','160550','037370','036570','004250','004255','007980']){
  const reg=kr.find(x=>x.code===code),names=M.searchNames(reg.name,code,'KR'),want=reg.name.replace(/우$/,'')+' 주가 9% 급등',titles=[want,'르세라핌 이지 뮤직비디오 공개','남산 티피 캠핑장 개장'];
  // 검색말의 이름과 주식 낱말이 제목에 있는 기사만 돌려주는 가짜 뉴스
  const n=net({'news.google.com':u=>{const q=new URL(u).searchParams.get('q'),ns=[...q.matchAll(/"([^"]+)"/g)].map(x=>x[1]),w=/ \((주가[^)]*)\)/.exec(q)?.[1].split(' OR ');return new Response(rss(titles.filter(t=>ns.some(x=>t.includes(x))&&(!w||w.some(x=>t.includes(x)))).map(t=>item(t,at))))}});
  const v=await op({f:n.f,input:input({symbol:code,names,days:[['2026-12-21','2026-12-22']]})});assert.deepEqual(v.days[0].news.map(x=>x.t),[want],code+' '+names);
 }
});
test('미국 뉴스는 종목코드로 쓴 제목도 찾되, 코드가 흔한 낱말과 같아도 섞이지 않는다',async()=>{
 const {titleTest,newsUrl}=await import(RE),p=['2026-12-21','2026-12-22'],q=(...a)=>new URL(newsUrl(...a)).searchParams.get('q');
 const meta=titleTest('Meta Platforms','META','US');for(const t of ['Meta shares jump','Why Meta Stock Is Falling','META stock surges',"Meta's stock slides",'Ad giant (META) rallies','Meta Platforms sued'])assert.equal(meta(t),true,t);for(const t of ['A meta stock analysis','Metals jump','Metaverse shares'])assert.equal(meta(t),false,t);
 const now=titleTest('Synthetic Service','NOW','US');for(const t of ['NOW stock jumps','Cloud firm (NOW) falls','$NOW rallies'])assert.equal(now(t),true,t);for(const t of ['Why now? Shares fall','Buy now stock tips','BUY NOW'])assert.equal(now(t),false,t);
 assert.equal(titleTest('Synthetic Motors','F','US')('F stock jumps'),false,'한 글자 코드는 쓰지 않음');
 assert.equal(q('Meta Platforms',p,'META','US'),'("Meta Platforms" OR "META stock" OR "META shares") after:2026-12-20 before:2026-12-24');
 for(const a of [['가상전자',p,'000010','KR'],['엔비디아',p,'NVDA','US'],['LG',p,'003550','KR']])assert.equal(q(...a),'"'+a[0]+'" after:2026-12-20 before:2026-12-24');
});
test('미국: 접속 연락처가 없으면 SEC를 부르지 않고, 있으면 공시를 종류 이름으로 바꿔 준다',async()=>{
 const us=input({symbol:'ZZZZ',market:'US',names:['Synthetic Motors'],days:[['2026-12-21','2026-12-22']]}),news=()=>new Response(rss([item('Synthetic Motors shares jump',Date.parse('2026-12-22T15:00:00Z')),item('Synthetic Motorsport opens',Date.parse('2026-12-22T15:00:00Z')),item('Synthetic Motors old',Date.parse('2026-12-21T15:00:00Z'))]));
 const a=net({'news.google.com':news}),r=await op({f:a.f,input:us});assert.equal(r.disclosure.state,'CONTACT_MISSING');assert.deepEqual([...new Set(a.hosts())],['news.google.com']);assert.deepEqual(r.days[0].news.map(x=>x.t),['Synthetic Motors shares jump']);
 const recent={form:['8-K','4','SD','8-K/A'],filingDate:['2026-12-22','2026-12-22','2026-12-22','2026-12-01'],accessionNumber:['0000000001-26-000001','0000000001-26-000002','0000000001-26-000003','0000000001-26-000004'],items:['2.02,9.01','','',''],primaryDocument:['a.htm','../x','','b.htm']};
 const b=net({'news.google.com':news,'company_tickers':()=>Response.json({0:{cik_str:1234,ticker:'ZZZZ',title:'S'}}),'data.sec.gov':()=>Response.json({filings:{recent}})});
 const v=await op({f:b.f,input:us,env:{SEC_USER_AGENT:'synthetic-agent contact'}});assert.deepEqual(v.days[0].disclosures.map(x=>x.t),['주요 사건 보고(8-K) · 실적 발표','내부자 거래 신고(Form 4)']);
 assert.equal(v.days[0].disclosures[0].u,'https://www.sec.gov/Archives/edgar/data/1234/000000000126000001/a.htm');assert.ok(!v.days[0].disclosures[1].u.includes('..'));
 assert.ok(b.seen.filter(x=>/sec\.gov/.test(x.u)).every(x=>x.opts.headers['User-Agent']==='synthetic-agent contact'));assert.ok(b.seen.some(x=>x.u.endsWith('CIK0000001234.json')));
});
test('요청 형식: 종목·이름·날짜 짝만 받고 나머지는 거절한다',async()=>{
 const m=await import(RE),ok=x=>m.reasonsShape(input(x),NOW);assert.ok(ok());
 for(const bad of [{extra:1},{symbol:'../x'},{market:'JP'},{names:[]},{names:'가상전자'},{names:['가']},{names:['가상"전자']},{names:[' 가상전자']},{names:['가'.repeat(41)]},{names:['가상전자','가상전자']},{names:['가1','가2','가3','가4','가5']},{names:['가상전자',null]},{name:'가상전자'},{days:[]},{days:[['2026-12-22','2026-12-21']]},{days:[['2026-02-30','2026-03-02']]},{days:[['2026-12-24','2026-12-26']]},{days:[['2026-01-05','2026-01-06']]},{days:[['2026-12-21','2026-12-22'],['2026-12-18','2026-12-22']]},{days:Array.from({length:7},(_,i)=>['2026-12-0'+(i+1),'2026-12-0'+(i+2)])},{symbol:'AAPL'}])assert.equal(ok(bad),null,JSON.stringify(bad));
});
test('뉴욕 자정은 서머타임을 따르고, 뉴스 범위는 직전 마감부터 그날 자정까지',async()=>{
 const m=await import(RE);assert.equal(m.nyMidnight('2026-07-01'),Date.parse('2026-07-01T04:00:00Z'));assert.equal(m.nyMidnight('2026-12-01'),Date.parse('2026-12-01T05:00:00Z'));
 assert.deepEqual(m.newsWindow('KR',['2026-12-21','2026-12-22']),[Date.parse('2026-12-21T15:30:00+09:00'),Date.parse('2026-12-23T00:00:00+09:00')]);
 assert.deepEqual(m.newsWindow('US',['2026-12-21','2026-12-22']),[Date.parse('2026-12-21T16:00:00-05:00'),Date.parse('2026-12-23T00:00:00-05:00')]);
});
test('같은 요청이 겹치면 한 번만 부르고, 오래된 저장본은 하루 한 번 정리한다',async()=>{
 const m=await import(RE),n=net(),storage=store(),inflight=new Map(),one=()=>m.moveReasonsOp({storage,env:{DART_API_KEY:KEY},input:input(),inflight,fetchImpl:n.f,now:()=>NOW});
 storage.rows.set('news:KR:000020:2026-01-02:2026-01-01',{at:NOW-200*86400000,rows:[]});
 await Promise.all([one(),one()]);assert.equal(n.hosts().filter(h=>h==='opendart.fss.or.kr').length,2);assert.equal(inflight.size,0);assert.ok(!storage.rows.has('news:KR:000020:2026-01-02:2026-01-01'));
});
// ── 종목당 한 번, 막히면 구글 스크립트 ──
test('뉴스는 차트 표시와 이유 칸을 합쳐 종목당 한 번만 묻는다(동시에 와도, 이어서 와도)',async()=>{
 const m=await import(RE),n=net(),storage=store(),inflight=new Map(),go=(i,t=NOW)=>m.moveReasonsOp({storage,env:{DART_API_KEY:KEY},input:i,inflight,fetchImpl:n.f,now:()=>t});
 const six=input({days:[['2026-12-21','2026-12-22'],['2026-12-04','2026-12-07'],['2026-11-19','2026-11-20'],['2026-11-05','2026-11-06'],['2026-10-05','2026-10-06'],['2026-09-21','2026-09-22']]});
 const [a]=await Promise.all([go(six),go(EV)]);assert.equal(google(n),1);assert.ok(a.days.every(d=>d.newsState==='ok'));await go(EV,NOW+5*60000);await go(six,NOW+5*60000);assert.equal(google(n),1);
});
test("기사가 많아 잘린 날은 '없음'이 아니라 PART로 남기고, 다시 확인 때만 그날 것을 따로 묻는다",async()=>{
 const storage=store(),n=net({'news.google.com':u=>{const q=new URL(u).searchParams.get('q');return new Response(rss(q.includes('after:2026-12-03')?[item('가상전자 급락',Date.parse('2026-12-07T01:00:00Z'))]:many(100,'2026-12-22')))}});
 const v=await op({f:n.f,storage});assert.equal(v.days[0].newsState,'ok');assert.deepEqual([v.days[1].newsState,v.days[1].news],['PART',[]]);assert.equal(google(n),1);
 assert.equal((await op({f:n.f,storage})).days[1].newsState,'PART');assert.equal(google(n),1,'그냥 다시 열면 묻지 않음');
 const w=await op({f:n.f,storage,input:input({force:true})});assert.equal(google(n),2);assert.deepEqual([w.days[1].newsState,w.days[1].news.map(x=>x.t)],['ok',['가상전자 급락']]);
 await op({f:n.f,storage,input:input({force:true})});assert.equal(google(n),2,'확정된 날은 저장본');
});
test('시간 초과는 그 종목만 10분 쉬고 다시 확인은 바로 묻는다. 429는 모든 종목이 쉬고 다시 확인도 묻지 않는다',async()=>{
 const slow=()=>{throw Object.assign(Error('t'),{name:'TimeoutError'})},storage=store(),n=net({'news.google.com':slow});
 assert.equal((await op({f:n.f,storage})).days[0].newsState,'TIMEOUT');assert.equal(google(n),1);await op({f:n.f,storage,now:()=>NOW+9*60000});assert.equal(google(n),1);
 const other=net();await op({f:other.f,storage,input:input({symbol:'0012A0',names:['가상신주']})});assert.equal(google(other),1,'다른 종목은 바로 물음');
 const ok=net();assert.equal((await op({f:ok.f,storage,input:input({force:true})})).days[0].newsState,'ok');assert.equal(google(ok),1);
 const s2=store(),b=net({'news.google.com':()=>new Response('',{status:429})});await op({f:b.f,storage:s2});for(const i of [input({force:true}),input({symbol:'0012A0',names:['가상신주']})])assert.equal((await op({f:b.f,storage:s2,input:i})).days[0].newsState,'HTTP_429');assert.equal(google(b),1);
});
test('구글 스크립트에 물을 말은 원래 검색과 같고, 받은 것은 같은 칸에 담아 다음에는 묻지 않는다',async()=>{
 const m=await import(RE),storage=store(),b=net({'news.google.com':()=>new Response('',{status:429})}),asked=[],good=rss([item('가상전자 급등',Date.parse('2026-12-22T02:00:00Z'))]);
 const run=(i,readGas,t=NOW)=>m.withGas({call:x=>op({f:b.f,storage,input:x,now:()=>t}),readGas,left:()=>20000})(i);
 const v=await run(input(),async a=>{asked.push(a);return {success:true,body:good}});assert.equal(asked.length,1);assert.deepEqual(Object.keys(asked[0]).sort(),['lang','q']);assert.equal(asked[0].lang,'ko');assert.equal(asked[0].q,new URL(b.seen.find(x=>x.u.includes('news.google')).u).searchParams.get('q'));
 assert.deepEqual([v.days[0].newsState,v.days[0].news[0].t,v.days[1].newsState],['ok','가상전자 급등','ok']);assert.ok(!('ask' in v)&&!('via' in v));assert.equal(v.disclosure.state,'ok');
 const e=await run(EV,async()=>{throw Error('부르면 안 됨')});assert.equal(e.news.state,'ok');assert.equal(e.news.rows.length,1);
});
test('구글 스크립트도 실패하면 뉴스만 확인하지 못함으로 두고 10분 쉬며, 이 기능을 모르는 판이면 부르지 않는다',async()=>{
 const m=await import(RE),storage=store(),b=net({'news.google.com':()=>new Response('',{status:429})});let n=0;
 const run=(i,readGas,t=NOW)=>m.withGas({call:x=>op({f:b.f,storage,input:x,now:()=>t}),readGas,left:()=>20000})(i),bad=async()=>{n++;return {success:false,code:'DEV_NEWS_UPSTREAM_HTTP',upstreamHttp:429}};
 const none=await run(input(),null);assert.equal(none.days[0].newsState,'HTTP_429');assert.ok(!('ask' in none));
 const v=await run(input(),bad);assert.equal(n,1);assert.equal(v.days[0].newsState,'HTTP_429');assert.deepEqual(v.gas,{why:'HTTP_429'});assert.equal(v.disclosure.state,'ok');
 await run(EV,bad);await run(input({force:true}),bad);assert.equal(n,1,'막힌 동안은 다시 확인도 쉼');await run(input(),bad,NOW+11*60000);assert.equal(n,2);
 assert.equal(m.gasWhy({code:'DEV_NEWS_NOT_RSS'}),'FORMAT');assert.equal(m.gasWhy({code:'x'}),'NETWORK');assert.equal(m.gasWhy({code:'DEV_NEWS_UPSTREAM_HTTP',upstreamHttp:'429<'}),'NETWORK');
});
test('다시 확인 표시(force)는 true만 받고, 중계 안에서만 쓰는 값은 바깥에서 받지 않는다',async()=>{
 const m=await import(RE);assert.equal(m.reasonsShape(input({force:true})).force,true);for(const force of [false,1,'true',null])assert.equal(m.reasonsShape(input({force})),null);assert.equal(m.eventsShape({...EV,force:true}).force,true);
 const orig=globalThis.fetch,n=net();globalThis.fetch=n.f;try{const h=await harness();for(const x of [{via:[]},{ask:[]},{force:false}])assert.ok((await h.send({action:'moveReasons',...input({days:recent()}),...x})).http>=400);assert.equal(n.seen.length,0)}finally{globalThis.fetch=orig}
});
// ── 중계 동작 ──
const HOST='relay-test.synthetic.workers.dev',GAS='https://script.google.com/macros/s/SYNTHETIC_TEST_DEPLOYMENT/exec';
const expected={freshTestEnvironment:true,testEnvironment:'nh-staging',gatewayVersion:2,storeEngine:'account-store-v2',scriptHash:'1'.repeat(64),sheetHash:'2'.repeat(64),sourceDigest:'3'.repeat(64)};
async function harness(actorEnv={DART_API_KEY:KEY},{session=true,gas=null}={}){
 const mod=await import(MOD),st=store();st.transaction=async fn=>fn(st);const actors=new Map(),names=[];
 const gate={idFromName:n=>n,get:n=>{names.push(n);if(!actors.has(n))actors.set(n,new mod.RelayGate({storage:st},actorEnv));return {fetch:async(u,o)=>actors.get(n).fetch(new Request(u,o))}}};
 const fetcher=async(u,o)=>{const b=JSON.parse(o.body),v=b.action==='appVersion'?{success:true,...expected,...(gas?{developmentNewsRss:1}:{})}:b.action==='devNewsRss'&&gas?gas(b):session?{success:true,mustChangePassword:false}:{success:false,message:'로그인이 필요합니다.'};return Response.json(v)};
 const env={MYINVEST_ENABLED:'true',MYINVEST_EXPECTED_METADATA:JSON.stringify(expected),MYINVEST_GAS_URL:GAS,MYINVEST_PUBLIC_HOST:HOST,MYINVEST_PUBLIC_MARKET:'true',MYINVEST_PUBLIC_FUTURES:'true',MYINVEST_ACCOUNT_READS:'false',MYINVEST_EXTERNAL_STORE:'false',MYINVEST_KRX_DISPLAY_ENABLED:'true',GATE:gate,
  get MARKET_DB(){throw Error('D1을 쓰면 안 됨')}};
 const handler=mod.createHandler({fetcher});
 return {names,st,send:async b=>{const r=await handler(new Request('https://'+HOST+'/api',{method:'POST',headers:{Origin:'https://kocoro97-corab.github.io','X-MyInvest-Dev-Client':'dashboard-v2-dev','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1',Authorization:'Bearer '+'c'.repeat(64)},body:JSON.stringify(b)}),env),text=await r.text();let j={};try{j=JSON.parse(text)}catch{}return {http:r.status,text,...j}}};
}
const recent=()=>{const d=n=>new Date(Date.now()+9*3600000-n*86400000).toISOString().slice(0,10);return [[d(3),d(2)]]};
test('중계: 로그인 세션에서만 별도 객체로 넘기고, 형식이 틀리면 막는다. D1은 건드리지 않는다',async()=>{
 const orig=globalThis.fetch,n=net();globalThis.fetch=n.f;
 try{
  const h=await harness(),a=await h.send({action:'moveReasons',...input({days:recent()})});assert.equal(a.http,200,a.text);assert.equal(a.status,'ok');assert.equal(a.disclosure.state,'ok');assert.ok(h.names.includes('move-reasons-v1'));assert.ok(!a.text.includes(KEY));
  const calls=n.seen.length,bad=await h.send({action:'moveReasons',...input({days:recent()}),memo:'x'});assert.ok(bad.http>=400);assert.equal(n.seen.length,calls);
  const out=await (await harness({}, {session:false})).send({action:'moveReasons',...input({days:recent()})});assert.notEqual(out.status,'ok');assert.equal(n.seen.length,calls,'세션이 없으면 원천을 부르지 않음');
  const nokey=await (await harness({})).send({action:'moveReasons',...input({days:recent()})});assert.equal(nokey.status,'ok');assert.equal(nokey.disclosure.state,'KEY_MISSING');
 }finally{globalThis.fetch=orig}
});
test('중계: 구글 스크립트로 읽기는 로그인한 요청에서, 그 기능을 아는 TEST GAS일 때만 한다',async()=>{
 const orig=globalThis.fetch,n=net({'news.google.com':()=>new Response('',{status:429})});globalThis.fetch=n.f;
 try{
  const asked=[],at=Date.now()-2*86400000,gas=b=>{asked.push(b);return {success:true,body:rss([item('가상전자 급등',at)]),fetchedAt:1,cached:false}},body={action:'moveReasons',...input({days:recent()})};
  const h=await harness(undefined,{gas}),v=await h.send(body);assert.equal(v.http,200,v.text);assert.equal(v.days[0].newsState,'ok',v.text);assert.equal(asked.length,1);assert.equal(asked[0].token,'c'.repeat(64));assert.deepEqual(Object.keys(asked[0]).filter(k=>k!=='stagingBinding').sort(),['action','q','stock','token']);assert.ok(!v.text.includes('"ask"')&&!v.text.includes('"via"'));
  const off=await (await harness(undefined,{gas,session:false})).send(body);assert.notEqual(off.status,'ok');assert.equal(asked.length,1,'로그인하지 않았으면 부르지 않음');
  const past=await (await harness(undefined,{gas:()=>({success:false,code:'DEV_NEWS_BAD_REQUEST',layer:'gas'})})).send(body);assert.equal(past.status,'ok','종목 검색을 모르는 이전 구글 스크립트면 원래 까닭 그대로');assert.notEqual(past.days[0].newsState,'ok');
  const old=await (await harness()).send(body);assert.equal(old.status,'ok');assert.equal(old.days[0].newsState,'HTTP_429');assert.ok(!old.text.includes('"ask"'));
 }finally{globalThis.fetch=orig}
});
test('이름 개선: 회사 말이 낀 미국 이름, 다른 회사로 새는 짧은 이름, 국내 흔한 이름',async()=>{
 const {titleTest,stockOnly}=await import(RE),M=require('../js/move-reasons-v1.js'),is=(n,c,m,t,want)=>assert.equal(titleTest(n,c,m)(t),want,t);
 for(const [n,c,t] of [['Booking','BKNG','Booking Holdings stock falls 4%'],['Lucid','LCID','Lucid Group shares jump'],['Target','TGT','Target Companies earnings beat']])is(n,c,'US',t,true);
 for(const [n,c,bad,good] of [['Citi','C','Citi Trends shares jump','Citi shares jump'],['J&J','JNJ','J&J Snack Foods stock falls','J&J stock falls'],['Hilton','HLT','Hilton Grand Vacations shares fall','Hilton shares fall'],['Marriott','MAR','Marriott Vacations stock drops','Marriott stock drops'],['Novo','NVO','Novo Banco shares sale','Novo shares slide']]){is(n,c,'US',bad,false);is(n,c,'US',good,true)}
 for(const t of ['임직원 대상 주식 지급','상장폐지 대상 종목 급락','개인투자자 대상 공시 강화','대상 종목 확대에 증시 상승'])is('대상','001680','KR',t,false);
 for(const t of ['대상, 3분기 영업이익 증가','[특징주] 대상 급등','대상이 실적 개선','대상(001680) 신고가'])is('대상','001680','KR',t,true);
 is('한국가스공사','036460','KR','한국가스공사, KCC 꺾고 3연승',false);is('한국가스공사','036460','KR','한국가스공사 3연승에 주가도 상승',true);is('한국가스공사','036460','KR','한국가스공사 요금 인상',true);
 assert.equal(stockOnly(['대상'],'KR'),true);assert.equal(stockOnly(['Target'],'US'),true);assert.equal(stockOnly(['삼성전자'],'KR'),false);assert.equal(stockOnly(['NVIDIA','엔비디아'],'US'),false);
 assert.ok(!M.searchNames('TP','007980','KR').includes('티피'));assert.ok(M.searchNames('Booking Holdings Inc.','BKNG','US').includes('Booking Holdings'));
});
test('위험 공시 고르기: 이름에 드러난 위험만 잡고, 풀렸거나 결과만 알리는 공시는 뺀다',async()=>{
 const {riskOf}=await import(RE);
 for(const [t,k] of [['주요사항보고서(유상증자결정)','유상증자'],['[기재정정]주요사항보고서(감자결정)','감자'],['(기재정정)횡령ㆍ배임혐의발생','횡령·배임'],['주권매매거래정지','거래정지'],['관리종목지정','관리종목'],['감사보고서제출지연','감사의견'],['단일판매ㆍ공급계약해지','계약 해지'],['불성실공시법인지정','불성실공시']])assert.equal(riskOf(t),k,t);
 for(const t of ['주권매매거래정지해제','관리종목지정해제','유상증자결정철회','유상증자또는주식관련사채등의발행결과','전환가액의조정','단일판매ㆍ공급계약체결','분기보고서','기업설명회(IR)개최','현금ㆍ현물배당결정','',null])assert.equal(riskOf(t),null,String(t));
});
const EV={symbol:'000010',market:'KR',names:['가상전자'],events:true};
const yahoo=(o={})=>Response.json({chart:{result:[{meta:{currency:'KRW',gmtoffset:32400,...o.meta},timestamp:[(o.last??NOW)/1000],events:{dividends:o.div??{a:{date:Date.parse('2026-12-10T00:00:00Z')/1000,amount:361},b:{date:'x',amount:1},c:{date:Date.parse('2026-11-10T00:00:00Z')/1000,amount:0}}}}]}});
test('차트 표시(events): 큰 공시·위험 공시만, 뉴스는 날마다 묶고, 배당락은 현지 날짜로 준다. 저장본이 있으면 다시 부르지 않는다',async()=>{
 const at=Date.parse('2026-12-22T02:00:00Z'),news=()=>new Response(rss([item('가상전자 급등',at),item('가상전자 신고가',at+60000),item('가상전자 상승',at+120000),item('가상전자 강세',at+180000),item('가상전자 신입 채용',at),item('다른회사 급락',at)]));
 const n=net({'news.google.com':news,'finance.yahoo.com':u=>u.includes('.KS')?new Response('',{status:404}):yahoo()}),storage=store(),r=await op({f:n.f,storage,input:EV});
 assert.equal(r.status,'ok');assert.equal(r.disclosure.state,'ok');assert.ok(r.disclosure.rows.some(x=>x.t==='단일판매ㆍ공급계약체결'));assert.ok(!r.disclosure.rows.some(x=>/IR|소유상황/.test(x.t)));
 assert.equal(r.news.rows.length,3);assert.equal(r.news.rows[0].n,4,'그날 전체 건수');assert.ok(r.news.rows.every(x=>x.d==='2026-12-22'));assert.deepEqual(r.dividend,{state:'ok',rows:[{d:'2026-12-10',a:361,c:'KRW'}]});assert.equal(r.stockOnly,undefined);
 assert.equal(n.hosts().filter(h=>h==='news.google.com').length,1);const calls=n.seen.length;await op({f:n.f,storage,input:EV});assert.equal(n.seen.length,calls);assert.ok(n.seen.every(x=>x.opts.redirect==='manual'));assert.ok(!JSON.stringify(r).includes(KEY));
});
test("차트 표시(events): 원천이 막히면 빈 줄이 아니라 사유를 주고, 한 곳이 막혀도 나머지는 준다",async()=>{
 const a=await op({f:net({'finance.yahoo.com':()=>new Response('',{status:429}),'news.google.com':()=>new Response('',{status:503})}).f,env:{},input:EV});assert.equal(a.status,'ok');assert.equal(a.disclosure.state,'KEY_MISSING');assert.equal(a.news.state,'HTTP_503');assert.equal(a.dividend.state,'HTTP_429');
 const old=await op({f:net({'finance.yahoo.com':()=>yahoo({last:NOW-20*86400000})}).f,input:EV});assert.equal(old.dividend.state,'NO_COMPANY','열흘 넘게 묵은 껍데기는 배당 없음으로 읽지 않음');assert.equal(old.disclosure.state,'ok');
 const none=await op({f:net({'finance.yahoo.com':()=>yahoo({div:{}})}).f,input:{...EV,names:['대상']}});assert.deepEqual(none.dividend,{state:'ok',rows:[]});assert.equal(none.stockOnly,true);
 const storage=store();let t=NOW;await op({f:net({'finance.yahoo.com':()=>yahoo()}).f,storage,input:EV,now:()=>t});t+=21*3600000;const bad=net({'finance.yahoo.com':()=>new Response('',{status:500})}),s=await op({f:bad.f,storage,input:EV,now:()=>t});assert.equal(s.dividend.stale,true);assert.equal(s.dividend.rows.length,1);
 const again=net({'finance.yahoo.com':()=>yahoo()});await op({f:again.f,storage,input:EV,now:()=>t+60000});assert.ok(!again.hosts().includes('query1.finance.yahoo.com'),'막히면 잠시 쉼');
});
test('차트 표시(events): 요청 형식이 틀리면 거절하고, 두 칸이 동시에 물어도 공시는 한 번만 부른다',async()=>{
 const {eventsShape}=await import(RE);assert.ok(eventsShape(EV,NOW));for(const v of [{...EV,events:1},{...EV,days:[]},{...EV,symbol:'../x'},{...EV,names:[]},{...EV,market:'JP'},null,[]])assert.equal(eventsShape(v,NOW),null);
 const n=net({'finance.yahoo.com':()=>yahoo()}),storage=store();const m=await import(RE),inflight=new Map(),go=input=>m.moveReasonsOp({storage,env:{DART_API_KEY:KEY},input,inflight,fetchImpl:n.f,now:()=>NOW});
 const [a,b]=await Promise.all([go(EV),go(input())]);assert.equal(a.disclosure.state,'ok');assert.equal(b.disclosure.state,'ok');assert.equal(n.seen.filter(x=>x.u.includes('list.json')).length,1);assert.equal(n.seen.filter(x=>x.u.includes('corpCode')).length,1);
});
// ── 막힌 까닭 남기기(2026-12-28 폰에서 '자료 주소가 바뀌어 읽지 못했어요'만 보여 원인을 알 수 없었음) ──
test('DART와 뉴스 검색에 접속 이름표를 보내고, 이름표에는 사람 이름·연락처·키가 없다',async()=>{
 const m=await import(path.join(path.dirname(RE),'ai-market-brief.mjs')),n=net();await op({f:n.f});
 assert.ok(n.seen.some(x=>x.u.includes('corpCode'))&&n.seen.some(x=>x.u.includes('list.json')));assert.ok(n.seen.every(x=>x.opts.headers['User-Agent']===m.READER_AGENT&&x.opts.headers.Accept));
 assert.ok(!/@|http|\d{3}/.test(m.READER_AGENT));assert.ok(!JSON.stringify(n.seen.map(x=>x.opts.headers)).includes(KEY));
});
test('넘겨준 곳은 호스트와 경로만 남기고, 물음표 뒤와 키처럼 긴 조각은 어디에도 남지 않는다. 넘겨준 곳으로는 가지 않는다',async()=>{
 const {redirectTarget}=await import(path.join(path.dirname(RE),'ai-market-brief.mjs')),from='https://opendart.fss.or.kr/api/list.json?crtfc_key='+KEY;
 for(const [to,want] of [['/error1.html?crtfc_key='+KEY,'opendart.fss.or.kr/error1.html'],['http://opendart.fss.or.kr/api/list.json?crtfc_key='+KEY+'#'+KEY,'http://opendart.fss.or.kr/api/list.json'],['https://consent.google.com/m?continue=x','consent.google.com/m'],
  ['https://a.example/'+KEY+'/b','a.example/…/b'],['https://a.example/x%3Fcrtfc_key='+KEY,'a.example/…'],['https://u:'+KEY+'@a.example/x','a.example/x'],['https://'+KEY+'.example/x',''],['javascript:alert(1)',''],['',''],[null,''],['?crtfc_key='+KEY,'opendart.fss.or.kr/api/list.json']])assert.equal(redirectTarget(to,from),want,String(to));
 const storage=store(),n=net({'opendart.fss.or.kr':()=>new Response(null,{status:302,headers:{Location:'/error1.html?crtfc_key='+KEY}}),'news.google.com':()=>new Response(null,{status:302,headers:{Location:'https://consent.google.com/m?continue=https://news.google.com/x'}})}),r=await op({f:n.f,storage});
 assert.equal(r.disclosure.state,'REDIRECT');assert.equal(r.disclosure.detail,'302 opendart.fss.or.kr/error1.html');assert.equal(r.days[0].newsState,'REDIRECT');assert.equal(r.days[0].newsDetail,'302 consent.google.com/m');
 assert.deepEqual([...new Set(n.hosts())].sort(),['news.google.com','opendart.fss.or.kr'],'넘겨준 주소를 부르지 않음');assert.ok(!JSON.stringify([r,[...storage.rows]]).includes(KEY));
 // 쉬는 동안 다시 물어도 같은 까닭이 나온다.
 const again=net(),r2=await op({f:again.f,storage,now:()=>NOW+60000});assert.equal(again.seen.length,0);assert.equal(r2.disclosure.detail,'302 opendart.fss.or.kr/error1.html');assert.equal(r2.days[1].newsDetail,'302 consent.google.com/m');
 // 넘겨준 곳을 적지 않던 때의 기록은 쉬지 않고 다시 묻는다.
 const old=store();old.rows.set('rest:dart',{until:NOW+600000,why:'REDIRECT'});const n3=net();assert.equal((await op({f:n3.f,storage:old})).disclosure.state,'ok');
});
test('연결 실패는 갈래 이름만, 안내 화면이 오면 HTML이라고 남기고, 지난 자료를 줄 때도 새로 받지 못한 까닭을 준다',async()=>{
 const url=' https://opendart.fss.or.kr/api/list.json?crtfc_key='+KEY;
 for(const [text,want] of [['TLS handshake failed'+url,'TLS'],['Network connection lost.'+url,'CONNECTION'],['DNS lookup failed'+url,'DNS'],['internal error'+url,undefined]]){const r=await op({f:net({'list.json':()=>{throw Error(text)}}).f});assert.equal(r.disclosure.state,'NETWORK');assert.equal(r.disclosure.detail,want);assert.ok(!JSON.stringify(r).includes(KEY))}
 const page='<!DOCTYPE html><html><body>'+KEY+'</body></html>',h=await op({f:net({'list.json':()=>new Response(page),'news.google.com':()=>new Response(page)}).f});assert.equal(h.disclosure.state,'FORMAT');assert.equal(h.disclosure.detail,'HTML');assert.equal(h.days[0].newsDetail,'HTML');assert.ok(!JSON.stringify(h).includes(KEY));
 const storage=store();await op({f:net().f,storage});const later=await op({f:net({'opendart':()=>new Response(null,{status:301,headers:{Location:'/x'}})}).f,storage,now:()=>NOW+3600000});assert.equal(later.disclosure.stale,true);assert.equal(later.disclosure.why,'REDIRECT');assert.equal(later.disclosure.detail,'301 opendart.fss.or.kr/x');
});
// ── 배당 캘린더 재료(2026-12-30 승인 묶음) ──
// 거래소 배당 결정 공시의 표 모양을 흉내 낸 글. 금액·날짜는 모두 지어낸 것.
const divDoc=({kind='분기배당',common='361',other='362',record='2026-12-31',pay='2027-01-20',before=''}={})=>'<?xml version="1.0" encoding="utf-8"?><DOCUMENT><BODY>'+before+'<TABLE><TR><TD>1. 배당구분</TD><TD><SPAN>'+kind+'</SPAN></TD></TR><TR><TD>2. 배당종류</TD><TD>현금배당</TD></TR><TR><TD>3. 1주당 배당금(원)</TD><TD>보통주식</TD><TD>'+common+'</TD></TR><TR><TD>종류주식</TD><TD>'+other+'</TD></TR><TR><TD>5. 배당금총액(원)</TD><TD>1,000,000</TD></TR><TR><TD>6. 배당기준일</TD><TD>'+record+'</TD></TR><TR><TD>7. 배당금지급 예정일자</TD><TD>'+pay+'</TD></TR></TABLE></BODY></DOCUMENT>';
const DIVS=(...a)=>({dividends:a.map(c=>({code:c,market:/^\d/.test(c)?'KR':'US'}))});
test('배당 공시 본문 읽기: 정정 표에 속지 않고, 못 읽은 칸은 비워 두며, 옛 글자 방식도 읽는다',async()=>{
 const {dividendText,dividendDoc,dividendTitle}=await import(RE);
 const amend='<TABLE><TR><TD>정정항목</TD><TD>정정전</TD><TD>정정후</TD></TR><TR><TD>3. 1주당 배당금(원)</TD><TD>보통주식</TD><TD>100</TD></TR><TR><TD>1. 배당구분</TD><TD>중간배당</TD></TR><TR><TD>배당기준일</TD><TD>2026-01-01</TD></TR></TABLE>';
 assert.deepEqual(dividendText(divDoc({common:'1,444',before:amend})),{kind:'분기배당',common:1444,other:362,record:'2026-12-31',pay:'2027-01-20'});
 assert.deepEqual(dividendText(divDoc({common:'-',other:'-',pay:'-',record:'2026-02-31'})),{kind:'분기배당',common:null,other:null,record:null,pay:null},'없는 날짜와 빈칸은 짐작하지 않음');
 assert.throws(()=>dividendText('<P>배당에 관한 안내</P>'),e=>e.code==='FORMAT');
 assert.equal((await dividendDoc(zip(divDoc()))).common,361);
 const euc=Buffer.concat([Buffer.from('<TD>'),Buffer.from([0xb9,0xe8,0xb4,0xe7,0xb1,0xb8,0xba,0xd0]),Buffer.from('</TD><TD>'),Buffer.from([0xb0,0xe1,0xbb,0xea,0xb9,0xe8,0xb4,0xe7]),Buffer.from('</TD>')]);assert.equal((await dividendDoc(zip(euc))).kind,'결산배당');
 for(const t of ['현금ㆍ현물배당결정','[기재정정]현금ㆍ현물배당결정','(기재정정)현금ㆍ현물배당결정','현금·현물 배당 결정'])assert.equal(dividendTitle(t),true,t);
 for(const t of ['현금ㆍ현물배당결정(자회사의 주요경영사항)','현금ㆍ현물배당을위한주주명부폐쇄(기준일)결정','주식배당결정','',null])assert.equal(dividendTitle(t),false,String(t));
});
test('배당 재료: 지난 배당락과 확정 공시를 종목별로 주고, 정정이 나오면 앞의 것을 버리며, 본문은 한 번만 읽는다',async()=>{
 const list=[dartItem('2026-12-20','[기재정정]현금ㆍ현물배당결정',9),dartItem('2026-12-15','현금ㆍ현물배당결정(자회사의 주요경영사항)',8),dartItem('2026-12-10','현금ㆍ현물배당결정',4),dartItem('2026-10-10','현금ㆍ현물배당결정',2)];
 const docs={'20261220000009':divDoc({common:'500'}),'20261210000004':divDoc(),'20261010000002':divDoc({record:'2026-09-30',pay:'2026-11-20'})};
 const n=net({'list.json':()=>Response.json({status:'000',total_page:1,list}),'document.xml':u=>new Response(zip(docs[new URL(u).searchParams.get('rcept_no')])),'finance.yahoo.com':u=>u.includes('AAPL')?yahoo({meta:{currency:'USD',gmtoffset:-18000}}):yahoo()}),storage=store();
 const r=await op({f:n.f,storage,input:DIVS('000010','AAPL','069990')});assert.equal(r.status,'ok');assert.deepEqual(r.stocks.map(x=>[x.code,x.past.state,x.decided.state]),[['000010','ok','ok'],['AAPL','ok','NOT_COVERED'],['069990','ok','NO_COMPANY']]);
 assert.deepEqual(r.stocks[0].decided.rows.map(x=>[x.no,x.amount,x.record,x.pay]),[['20261220000009',500,'2026-12-31','2027-01-20'],['20261010000002',361,'2026-09-30','2026-11-20']]);
 assert.deepEqual(r.stocks[0].past.rows,[{d:'2026-12-10',a:361,c:'KRW'}]);assert.ok(n.seen.some(x=>x.u.includes('range=2y')));
 assert.ok(!JSON.stringify([r,[...storage.rows]]).includes(KEY));assert.ok(n.seen.every(x=>x.opts.redirect==='manual'));assert.equal(n.seen.filter(x=>x.u.includes('corpCode')).length,1);
 const calls=n.seen.length;await op({f:n.f,storage,input:DIVS('000010','AAPL')});assert.equal(n.seen.length,calls,'저장본이 있으면 다시 부르지 않음');
});
test('배당 재료: 우선주는 종류주식 금액을 쓰고, 본문을 못 읽으면 금액을 비우고 12시간 쉬며, 원천이 막히면 까닭을 준다',async()=>{
 const list=[dartItem('2026-12-10','현금ㆍ현물배당결정',4)],doc=body=>({'list.json':()=>Response.json({status:'000',total_page:1,list}),'document.xml':body,'finance.yahoo.com':()=>yahoo()});
 const pref=await op({f:net(doc(()=>new Response(zip(divDoc())))).f,input:DIVS('000015')});assert.equal(pref.stocks[0].decided.rows[0].amount,362);assert.equal(pref.stocks[0].decided.base,'000010');
 const storage=store(),bad=net(doc(()=>new Response('<result><status>014</status></result>'))),b=await op({f:bad.f,storage,input:DIVS('000010')});assert.deepEqual(b.stocks[0].decided.rows,[{no:'20261210000004',filed:'2026-12-10',why:'SOURCE_014'}]);
 const n=net(doc(()=>new Response(zip(divDoc()))));await op({f:n.f,storage,input:DIVS('000010'),now:()=>NOW+3600000});assert.ok(!n.seen.some(x=>x.u.includes('document.xml')));await op({f:n.f,storage,input:DIVS('000010'),now:()=>NOW+13*3600000});assert.ok(n.seen.some(x=>x.u.includes('document.xml')));
 // 정정 공시를 읽지 못했으면 바로 앞의 옛 금액을 확정으로 보여 주지 않는다.
 const two=[dartItem('2026-12-20','[기재정정]현금ㆍ현물배당결정',9),...list],hide=await op({f:net({'list.json':()=>Response.json({status:'000',total_page:1,list:two}),'document.xml':u=>new Response(u.includes('0000009')?'x':zip(divDoc())),'finance.yahoo.com':()=>yahoo()}).f,input:DIVS('000010')});assert.deepEqual(hide.stocks[0].decided.rows.map(x=>[x.no,x.why]),[['20261220000009','FORMAT']]);
 const off=await op({f:net({'finance.yahoo.com':()=>new Response('',{status:429})}).f,env:{},input:DIVS('000010')});assert.equal(off.stocks[0].past.state,'HTTP_429');assert.equal(off.stocks[0].decided.state,'KEY_MISSING');
 // 시간이 모자라면 남은 종목은 비운 채 '아직'으로 준다.
 let t=NOW;const slow=net({'finance.yahoo.com':()=>{t+=6000;return yahoo()}}),w=await op({f:slow.f,env:{},input:DIVS('000010','000020','000030'),now:()=>t});assert.deepEqual(w.stocks.map(x=>x.past.state),['ok','ok','WAIT']);
});
test('배당 재료: 종목코드와 시장 말고는 받지 않고, 중계는 로그인한 요청만 넘긴다',async()=>{
 const {dividendsShape}=await import(RE);assert.ok(dividendsShape(DIVS('000010','BRK.B')));
 for(const v of [null,{},{dividends:[]},{dividends:[{code:'000010',market:'KR',qty:3}]},{dividends:[{code:'000010',market:'US'}]},{dividends:[{code:'../x',market:'KR'}]},DIVS('000010','000010'),DIVS('000010','000020','000030','000040','000050','000060'),{...DIVS('000010'),names:['x']}])assert.equal(dividendsShape(v),null,JSON.stringify(v));
 const orig=globalThis.fetch,n=net({'finance.yahoo.com':()=>yahoo({last:Date.now()})});globalThis.fetch=n.f;
 try{
  const h=await harness(),a=await h.send({action:'moveReasons',...DIVS('000010')});assert.equal(a.http,200,a.text);assert.equal(a.stocks[0].past.state,'ok');assert.ok(!a.text.includes(KEY));
  const calls=n.seen.length;for(const x of [{names:['x']},{symbol:'000010'},{force:true}])assert.ok((await h.send({action:'moveReasons',...DIVS('000010'),...x})).http>=400);
  assert.notEqual((await (await harness(undefined,{session:false})).send({action:'moveReasons',...DIVS('000010')})).status,'ok');assert.equal(n.seen.length,calls);
 }finally{globalThis.fetch=orig}
});
