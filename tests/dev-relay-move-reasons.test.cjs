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
const input=(x={})=>({symbol:'000010',market:'KR',name:'가상전자',days:[['2026-12-21','2026-12-22'],['2026-12-04','2026-12-07']],...x});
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
 const pref=await op({f:net().f,input:input({symbol:'000015',name:'가상전자우'})});assert.equal(pref.disclosure.base,'000010');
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
test('미국: 접속 연락처가 없으면 SEC를 부르지 않고, 있으면 공시를 종류 이름으로 바꿔 준다',async()=>{
 const us=input({symbol:'ZZZZ',market:'US',name:'Synthetic Motors',days:[['2026-12-21','2026-12-22']]}),news=()=>new Response(rss([item('Synthetic Motors shares jump',Date.parse('2026-12-22T15:00:00Z')),item('Synthetic Motorsport opens',Date.parse('2026-12-22T15:00:00Z')),item('Synthetic Motors old',Date.parse('2026-12-21T15:00:00Z'))]));
 const a=net({'news.google.com':news}),r=await op({f:a.f,input:us});assert.equal(r.disclosure.state,'CONTACT_MISSING');assert.deepEqual([...new Set(a.hosts())],['news.google.com']);assert.deepEqual(r.days[0].news.map(x=>x.t),['Synthetic Motors shares jump']);
 const recent={form:['8-K','4','SD','8-K/A'],filingDate:['2026-12-22','2026-12-22','2026-12-22','2026-12-01'],accessionNumber:['0000000001-26-000001','0000000001-26-000002','0000000001-26-000003','0000000001-26-000004'],items:['2.02,9.01','','',''],primaryDocument:['a.htm','../x','','b.htm']};
 const b=net({'news.google.com':news,'company_tickers':()=>Response.json({0:{cik_str:1234,ticker:'ZZZZ',title:'S'}}),'data.sec.gov':()=>Response.json({filings:{recent}})});
 const v=await op({f:b.f,input:us,env:{SEC_USER_AGENT:'synthetic-agent contact'}});assert.deepEqual(v.days[0].disclosures.map(x=>x.t),['주요 사건 보고(8-K) · 실적 발표','내부자 거래 신고(Form 4)']);
 assert.equal(v.days[0].disclosures[0].u,'https://www.sec.gov/Archives/edgar/data/1234/000000000126000001/a.htm');assert.ok(!v.days[0].disclosures[1].u.includes('..'));
 assert.ok(b.seen.filter(x=>/sec\.gov/.test(x.u)).every(x=>x.opts.headers['User-Agent']==='synthetic-agent contact'));assert.ok(b.seen.some(x=>x.u.endsWith('CIK0000001234.json')));
});
test('요청 형식: 종목·이름·날짜 짝만 받고 나머지는 거절한다',async()=>{
 const m=await import(RE),ok=x=>m.reasonsShape(input(x),NOW);assert.ok(ok());
 for(const bad of [{extra:1},{symbol:'../x'},{market:'JP'},{name:'가'},{name:'가상"전자'},{name:' 가상전자'},{name:'가'.repeat(41)},{days:[]},{days:[['2026-12-22','2026-12-21']]},{days:[['2026-02-30','2026-03-02']]},{days:[['2026-12-24','2026-12-26']]},{days:[['2026-01-05','2026-01-06']]},{days:[['2026-12-21','2026-12-22'],['2026-12-18','2026-12-22']]},{days:Array.from({length:7},(_,i)=>['2026-12-0'+(i+1),'2026-12-0'+(i+2)])},{symbol:'AAPL'}])assert.equal(ok(bad),null,JSON.stringify(bad));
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
// ── 중계 동작 ──
const HOST='relay-test.synthetic.workers.dev',GAS='https://script.google.com/macros/s/SYNTHETIC_TEST_DEPLOYMENT/exec';
const expected={freshTestEnvironment:true,testEnvironment:'nh-staging',gatewayVersion:2,storeEngine:'account-store-v2',scriptHash:'1'.repeat(64),sheetHash:'2'.repeat(64),sourceDigest:'3'.repeat(64)};
async function harness(actorEnv={DART_API_KEY:KEY},{session=true}={}){
 const mod=await import(MOD),st=store();st.transaction=async fn=>fn(st);const actors=new Map(),names=[];
 const gate={idFromName:n=>n,get:n=>{names.push(n);if(!actors.has(n))actors.set(n,new mod.RelayGate({storage:st},actorEnv));return {fetch:async(u,o)=>actors.get(n).fetch(new Request(u,o))}}};
 const fetcher=async(u,o)=>{const b=JSON.parse(o.body),v=b.action==='appVersion'?{success:true,...expected}:session?{success:true,mustChangePassword:false}:{success:false,message:'로그인이 필요합니다.'};return Response.json(v)};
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
