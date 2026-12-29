'use strict';
// 개발 중계 후보: '내 종목 소식'(stockNews). DART·Google 뉴스·텔레그램은 모두 지어낸 응답이고 실제 접속은 하지 않는다. 종목도 모두 가짜다.
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const ROOT=path.join(__dirname,'../relay/worker/dev-relay-candidate/'),MOD=ROOT+'active-worker-1fd5de3a.mjs',SN=ROOT+'myinvest-index-close-worker-local/worker/my-stock-news.mjs',RE=ROOT+'myinvest-index-close-worker-local/worker/move-reasons.mjs';
const KEY='SYNTHETIC0'.repeat(4),MIN=60000,NOW=Date.parse('2026-12-28T01:00:00Z'); // 월요일 10시(한국)
const TG={TELEGRAM_BOT_TOKEN:'12345678:'+'S'.repeat(35),TELEGRAM_CHAT_ID:'10000001'};
const store=()=>{const rows=new Map(),st={rows,get:async k=>structuredClone(rows.get(k)),put:async(k,v)=>{rows.set(k,structuredClone(v))},delete:async k=>{for(const x of [k].flat())rows.delete(x)},list:async({prefix})=>structuredClone(new Map([...rows].filter(([k])=>k.startsWith(prefix))))};return st};
const stock=(code,name,x={})=>({code,name,market:'KR',etf:false,names:[name],...x});
const A=stock('000010','가상전자'),B=stock('000020','가상화학');
let seq=0;const disc=(code,t,d='2026-12-28',no=d.replace(/-/g,'')+String(++seq).padStart(6,'0'))=>({corp_name:'가상',stock_code:code,report_nm:t,rcept_no:no,rcept_dt:d.replace(/-/g,'')});
const item=(t,at)=>`<item><title>${t} - 가상일보</title><link>https://news.google.com/rss/articles/x${encodeURIComponent(t)}</link><pubDate>${new Date(at).toUTCString()}</pubDate><source url="https://a.example">가상일보</source></item>`;
const rss=(...x)=>new Response('<?xml version="1.0"?><rss version="2.0"><channel><title>q</title>'+x.join('')+'</channel></rss>');
// 날짜별 공시 목록을 쪽으로 나눠 주는 가짜 원천. telegram은 상태 번호를 돌려주거나 던진다.
function world(o={}){
 const w={list:{},news:()=>rss(),telegram:()=>200,dart:null,size:100,seen:[],sent:[],now:NOW,storage:store(),env:{DART_API_KEY:KEY,...TG},...o};
 w.fetch=async(url,opts)=>{const u=new URL(String(url));w.seen.push(u.href);
  if(u.host==='opendart.fss.or.kr'){const bad=w.dart?.(u);if(bad)return bad;const d=u.searchParams.get('bgn_de'),n=Number(u.searchParams.get('page_no')),all=w.list[d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6)]||[];assert.equal(d,u.searchParams.get('end_de'));assert.equal(u.searchParams.get('corp_code'),null);
   return Response.json(all.length?{status:'000',total_count:all.length,total_page:Math.ceil(all.length/w.size),list:all.slice((n-1)*w.size,n*w.size)}:{status:'013'})}
  if(u.host==='news.google.com')return w.news(u.searchParams.get('q'));
  if(u.host==='api.telegram.org'){const s=w.telegram();const t=JSON.parse(opts.body).text;w.sent.push(t);return new Response('{}',{status:s})}
  throw Error('예상 밖 주소 '+u.host)};
 w.op=async input=>{const m=await import(SN);return m.myNewsOp({storage:w.storage,env:w.env,input,lock:w.lock??={},fetchImpl:w.fetch,now:()=>w.now})};
 w.run=async(n=1)=>{let r;for(let i=0;i<n;i++){r=await w.op({op:'run'});w.now+=5*MIN}return r};
 w.on=(list=[A,B],alert=true)=>w.op({op:'save',alert,list});
 w.of=async code=>(await w.op({op:'one',code})).stocks[0];
 return w;
}

test('켜기 전에는 아무것도 부르지 않고, 끄면 저장한 것을 모두 지운다',async()=>{
 const w=world();assert.deepEqual(await w.run(),{status:'off'});assert.equal(w.seen.length,0);assert.equal((await w.op({op:'read'})).on,false);
 await w.on();await w.run();assert.ok(w.storage.rows.size>1);const off=await w.op({op:'off'});assert.equal(off.on,false);assert.equal(w.storage.rows.size,0);
 const n=w.seen.length;await w.run();assert.equal(w.seen.length,n);
});
test('요청 형식: 종목코드와 이름만 받고, 수량·평단·금액이 섞이거나 빈 목록이면 거절한다',async()=>{
 const {newsShape}=await import(SN),ok=(list=[A],x={})=>newsShape({op:'save',alert:true,list,...x});assert.ok(ok());assert.ok(ok([stock('ZZZZ','가상모터스',{market:'US'})]));
 for(const bad of [[],[{...A,quantity:3}],[{...A,avgPrice:100}],[A,A],[{...A,code:'../x'}],[{...A,code:'AAPL'}],[{...A,names:[]}],[{...A,names:['가"나']}],[{...A,etf:1}],[{...A,name:' 가상'}],Array.from({length:81},(_,i)=>stock(String(100000+i),'가상'+i))])assert.equal(ok(bad),null,JSON.stringify(bad).slice(0,80));
 assert.equal(ok([A],{memo:1}),null);assert.equal(newsShape({op:'run'}),null,'예약 실행은 바깥에서 부를 수 없음');assert.equal(newsShape({op:'read',code:'000010'}),null);assert.equal(newsShape({op:'one',code:'a'}),null);
 const w=world();await w.on();assert.deepEqual(await w.op({op:'save',alert:true,list:[]}),{status:'invalid'});assert.equal((await w.op({op:'read'})).stocks.length,2,'빈 목록이 저장된 목록을 지우지 않음');
});
test('시장 전체 목록에서 보유 종목만 남기고, 어떤 종목을 가졌는지 DART에 보내지 않는다',async()=>{
 const w=world();w.list['2026-12-28']=[disc('000010','단일판매ㆍ공급계약체결'),disc('999990','유상증자결정'),disc('','투자설명서'),disc('000020','기업설명회(IR)개최')];
 await w.on();await w.run();const v=await w.op({op:'read'}),a=v.stocks[0];
 assert.deepEqual(v.stocks.map(x=>x.d.map(r=>r.t)),[['단일판매ㆍ공급계약체결'],['기업설명회(IR)개최']]);assert.equal(a.d[0].r,0);assert.equal(v.stocks[1].d[0].r,2);assert.equal(v.disclosure.state,'ok');
 const dart=w.seen.filter(u=>u.includes('opendart'));assert.ok(dart.length);assert.ok(dart.every(u=>!/0000[12]0|%EA/.test(u.replace(/bgn_de.*?&/,''))));assert.ok(!JSON.stringify(v).includes(KEY));assert.ok(!JSON.stringify([...w.storage.rows]).includes(KEY));
});
test("확인하지 못한 것은 '없음'이 아니다: 키 없음·키 틀림·원천 오류·아직 안 읽음을 따로 적는다",async()=>{
 const w=world();await w.on();assert.equal((await w.op({op:'read'})).disclosure.state,'WAIT');assert.equal((await w.op({op:'read'})).stocks[0].news.state,'WAIT');
 for(const [env,want] of [[{...TG},'KEY_MISSING'],[{...TG,DART_API_KEY:'x'},'KEY_INVALID']]){const k=world({env});await k.on();await k.run();const v=await k.op({op:'read'});assert.equal(v.disclosure.state,want);assert.ok(k.seen.every(u=>!u.includes('opendart')));assert.ok(k.seen.some(u=>u.includes('news.google')),'키가 없어도 뉴스는 모음')}
 for(const [res,want] of [[()=>new Response('',{status:500}),'HTTP_500'],[()=>Response.json({status:'020'}),'QUOTA'],[()=>Response.json({status:'000',list:[{x:1}],total_count:1,total_page:1}),'FORMAT'],[()=>new Response('<html>'),'FORMAT'],[()=>new Response(null,{status:302,headers:{Location:'https://x.example'}}),'REDIRECT']]){const e=world({dart:res});await e.on();await e.run();assert.equal((await e.op({op:'read'})).disclosure.state,want)}
 const n=world({news:()=>new Response('',{status:429})});await n.on();await n.run();const v=await n.op({op:'read'});assert.equal(v.news.state,'HTTP_429');assert.equal(v.stocks[0].news.state,'HTTP_429');assert.equal(v.stocks[0].news.at,null);
 const c=n.seen.filter(u=>u.includes('news.google')).length;await n.run();assert.equal(n.seen.filter(u=>u.includes('news.google')).length,c,'막히면 10분 쉼');
});
test('원천이 막혔다 풀리면 그 사이 공시를 찾아 알린다(며칠 쉬었어도)',async()=>{
 const w=world();await w.on();await w.run(3);w.dart=()=>new Response('',{status:503});await w.run(2);
 w.now=Date.parse('2026-12-31T01:00:00Z');w.list['2026-12-29']=[disc('000010','횡령ㆍ배임혐의발생','2026-12-29')];w.dart=null;await w.run(4);
 assert.equal(w.sent.length,1);assert.match(w.sent[0],/횡령·배임.*가상전자\(000010\) · 12\/29 접수/);assert.equal((await w.op({op:'read'})).disclosure.state,'ok');
});
test("읽지 않은 날은 '없음'에 넣지 않는다: 인증키가 늦게 통했을 때와 중간에 오래 막혔을 때",async()=>{
 const N=require('../js/my-stock-news-v1.js'),say=async(w,sort)=>{const now=w.now,v=N.clean(await w.op({op:'read'}));return N.emptyText(v.stocks[0],v,sort,now)},at=d=>Date.parse(d+'T01:00:00Z');
 // 12/28에 켰지만 키는 1/5에야 통했다. 12/16의 유상증자는 읽을 수 없었으므로 12/22부터만 말한다.
 const late=world({env:{...TG}});late.list['2026-12-16']=[disc('000010','주요사항보고서(유상증자결정)','2026-12-16')];
 await late.on([A]);await late.run(2);assert.match(await say(late,'disc'),/공시 확인 못 함/);
 late.now=at('2027-01-05');late.env.DART_API_KEY=KEY;await late.run();assert.match(await say(late,'disc'),/공시 읽는 중/);await late.run(20);
 assert.equal((await late.of('000010')).d.length,0);assert.equal(await say(late,'disc'),'12/22부터 공시 없음');
 // 끝까지 읽은 뒤 20일 막혔다. 막힌 사이의 감자 공시는 놓쳤으므로 1/3부터만 말한다.
 const gap=world();await gap.on([A]);await gap.run(20);assert.equal(await say(gap,'disc'),'12/14부터 공시 없음');
 gap.list['2026-12-30']=[disc('000010','감자결정','2026-12-30')];gap.now=at('2027-01-17');await gap.run(20);
 assert.equal((await gap.of('000010')).d.length,0);assert.equal(await say(gap,'disc'),'1/3부터 공시 없음');
 // 뉴스도 늦게 통하면 그때부터 2주 전까지만 읽는다.
 const news=world({news:()=>new Response('',{status:429})});await news.on([A]);await news.run();news.now=at('2027-01-05');news.news=()=>rss();await news.run();
 assert.ok(news.seen.some(u=>decodeURIComponent(u).includes('after:2026-12-2')));assert.equal(await say(news,'news'),'12/22부터 뉴스 없음');
});
test('위험 공시는 한 번만 알리고, 켜기 전 날짜의 것은 카드에만 쌓는다',async()=>{
 const w=world();w.list['2026-12-21']=[disc('000010','주권매매거래정지','2026-12-21')];w.list['2026-12-28']=[disc('000010','주요사항보고서(유상증자결정)'),disc('000010','단일판매ㆍ공급계약체결'),disc('000020','소송등의제기ㆍ신청')];
 await w.on();await w.run(20);assert.equal(w.sent.length,1);assert.match(w.sent[0],/위험 공시 2건/);assert.ok(!w.sent[0].includes('거래정지'));assert.ok(w.sent[0].includes('https://dart.fss.or.kr/dsaf001/main.do?rcpNo='));
 const a=await w.of('000010');assert.deepEqual(a.d.filter(r=>r.z).map(r=>[r.z,r.a]),[['유상증자','sent'],['거래정지',undefined]]);
 // 새 공시가 늘면 그것만
 w.list['2026-12-28'].unshift(disc('000020','감자결정'));await w.run(3);assert.equal(w.sent.length,2);assert.match(w.sent[1],/위험 공시 1건[\s\S]*감자/);
 // 이미 알린 공시의 정정은 카드에만
 w.list['2026-12-28'].unshift(disc('000010','[기재정정]주요사항보고서(유상증자결정)'));await w.run(3);assert.equal(w.sent.length,2);assert.equal((await w.of('000010')).d.find(r=>r.t.includes('기재정정')).a,'skip');
 // 종목을 뺐다가 다시 넣어도 같은 공시를 또 알리지 않음
 await w.on([B]);await w.on();await w.run(4);assert.equal(w.sent.length,2);
});
test('보내지 못하면 다시 보내고, 갔는지 알 수 없으면 표시를 붙여 한 번만 더 보낸다',async()=>{
 const w=world({list:{'2026-12-28':[disc('000010','상장폐지결정')]}});let code=500;w.telegram=()=>code;await w.on();await w.run();assert.equal((await w.op({op:'read'})).alerts.pending,1);await w.run();code=200;await w.run(4);assert.equal((await w.op({op:'read'})).alerts.pending,0);
 const n=w.sent.length;await w.run(10);assert.equal(w.sent.length,n,'성공 뒤에는 더 보내지 않음');assert.ok(!w.sent.at(-1).startsWith('[다시'));
 const t=world({list:{'2026-12-28':[disc('000010','상장폐지결정')]},telegram:()=>{throw Error('끊김')}});const tries=[];const f=t.fetch;t.fetch=async(u,o)=>{if(String(u).includes('telegram'))tries.push(JSON.parse(o.body).text);return f(u,o)};
 await t.on();await t.run(10);assert.equal(tries.length,2);assert.match(tries[1],/^\[다시 보냄\]/);assert.equal((await t.op({op:'read'})).alerts.failed,1,'끝내 못 보낸 것은 화면에 드러남');
 // 보내는 도중 서버가 끊긴 흔적(sending)도 한 번 더
 const s=world({list:{'2026-12-28':[disc('000010','상장폐지결정')]}});await s.on();await s.run();const o=s.storage.rows.get('out');for(const x of Object.values(o))x.st='sending';await s.run(5);assert.equal(s.sent.length,2);
});
test('텔레그램이 없거나 알림을 끄면 보내지 않고, 나중에 켜면 켠 날부터 알린다. 하루 상한을 넘으면 다음 날 보낸다',async()=>{
 const w=world({env:{DART_API_KEY:KEY},list:{'2026-12-28':[disc('000010','감자결정')]}});await w.on();await w.run(3);const v=await w.op({op:'read'});assert.equal(v.telegram,false);assert.equal(v.alerts.pending,1);w.env={DART_API_KEY:KEY,...TG};await w.run(2);assert.equal(w.sent.length,1,'연결되면 밀린 것을 보냄');
 const q=world({list:{'2026-12-28':[disc('000010','감자결정')]}});await q.on([A],false);await q.run(3);assert.equal(q.sent.length,0);q.now+=2*86400000;await q.on([A],true);await q.run(3);assert.equal(q.sent.length,0,'켜기 전 것은 알리지 않음');
 const c=world({list:{'2026-12-28':[disc('000010','감자결정')]}});await c.on();await c.storage.put('sent',{day:'2026-12-28',n:30});await c.run(2);assert.equal(c.sent.length,0);c.now+=86400000;await c.run(2);assert.equal(c.sent.length,1);
});
// 밤 11시~아침 7시(한국): 찾아서 적어 두기만 하고 7시 뒤 첫 실행부터 보낸다.
const kst=t=>Date.parse(t+'+09:00'),at=async(w,t,n=1)=>{w.now=kst(t);return w.run(n)},alertsOf=async w=>(await w.op({op:'read'})).alerts;
test('밤 경계: 22:59까지와 07:00부터 보내고 23:00~06:59에는 모아 둔다. 월말·연말을 넘어도 같다',async()=>{
 const {nightEnd}=await import(SN);
 for(const [t,want] of [['2026-12-28T22:59:59.999',null],['2026-12-28T23:00:00','2026-12-29T07:00:00'],['2026-12-28T23:59:59.999','2026-12-29T07:00:00'],['2026-12-29T00:00:00','2026-12-29T07:00:00'],['2026-12-29T06:59:59.999','2026-12-29T07:00:00'],['2026-12-29T07:00:00',null],['2026-12-31T23:30:00','2027-01-01T07:00:00'],['2027-02-28T23:00:00','2027-03-01T07:00:00']])assert.equal(nightEnd(kst(t)),want&&kst(want),t);
 for(const [t,sent] of [['2026-12-28T22:59:00',1],['2026-12-28T23:00:00',0],['2026-12-29T00:00:00',0],['2026-12-29T06:59:00',0],['2026-12-29T07:00:00',1]]){const w=world({now:kst('2026-12-28T22:00:00'),list:{'2026-12-28':[disc('000010','감자결정')]}});await w.on();await at(w,t);assert.equal(w.sent.length,sent,t);assert.equal((await alertsOf(w)).pending,1-sent,t)}
});
test('밤에도 공시와 뉴스는 모으고, 알림은 보낸 횟수·하루 상한을 쓰지 않은 채 아침에 한 번씩만 보낸다',async()=>{
 const w=world({now:kst('2026-12-28T22:30:00'),list:{'2026-12-28':[]},news:()=>rss(item('가상전자 급등','2026-12-28T14:30:00Z'))});await w.on();await w.run();
 w.list['2026-12-28']=[disc('000010','감자결정')];w.list['2026-12-29']=[];const r=await at(w,'2026-12-28T23:00:00',96);assert.equal(r.alert,'night');assert.equal(w.now,kst('2026-12-29T07:00:00'));assert.equal(w.sent.length,0);
 const v=await w.op({op:'read'});assert.equal(v.stocks[0].d[0].a,'pending');assert.ok(v.stocks[0].n.length);const o=Object.values(w.storage.rows.get('out'));assert.deepEqual([o.length,o[0].tries,w.storage.rows.get('sent')],[1,0,undefined]);
 w.now=kst('2026-12-29T06:59:00');const n=await alertsOf(w);assert.deepEqual([n.pending,n.until],[1,kst('2026-12-29T07:00:00')]);
 await at(w,'2026-12-29T07:00:00',12);assert.equal(w.sent.length,1);assert.match(w.sent[0],/^MY INVEST 위험 공시 1건[\s\S]*12\/28 접수/);assert.deepEqual([(await alertsOf(w)).pending,(await alertsOf(w)).until],[0,null]);
 // 그날 상한을 다 썼어도 밤을 지나면 새 날로 센다
 const c=world({now:kst('2026-12-28T22:50:00'),list:{'2026-12-28':[disc('000010','감자결정')]}});await c.on();await c.storage.put('sent',{day:'2026-12-28',n:30});await c.run(98);assert.equal(c.sent.length,0);await at(c,'2026-12-29T07:00:00',3);assert.equal(c.sent.length,1);assert.deepEqual(c.storage.rows.get('sent'),{day:'2026-12-29',n:1});
});
test('밤 직전에 거절·끊김이 있었던 알림도 아침에 이어서 다시 보낸다',async()=>{
 const make=telegram=>world({now:kst('2026-12-28T22:59:00'),list:{'2026-12-28':[disc('000010','상장폐지결정')]},telegram});
 let code=500;const a=make(()=>code);await a.on();await a.run();assert.equal(a.sent.length,1);code=200;await at(a,'2026-12-28T23:04:00',95);assert.equal(a.sent.length,1);await at(a,'2026-12-29T07:00:00',5);assert.equal(a.sent.length,2);assert.ok(!a.sent[1].startsWith('[다시'));
 // 응답을 못 받았거나 보내는 도중 끊긴 것은 '다시 보냄'을 붙여 한 번만
 let cut=true;const b=make(()=>{if(cut)throw Error('끊김');return 200});await b.on();await b.run();cut=false;await at(b,'2026-12-28T23:04:00',95);assert.equal(b.sent.length,0);await at(b,'2026-12-29T07:00:00',5);assert.equal(b.sent.length,1);assert.match(b.sent[0],/^\[다시 보냄\]/);
 const s=make(()=>200);await s.on();await s.run();for(const x of Object.values(s.storage.rows.get('out')))x.st='sending';await at(s,'2026-12-28T23:04:00',95);assert.equal(s.sent.length,1);assert.equal((await alertsOf(s)).failed,0);await at(s,'2026-12-29T07:00:00',5);assert.equal(s.sent.length,2);assert.match(s.sent[1],/^\[다시 보냄\]/);
 // 거절이 하루를 넘겨도 밤사이에 포기하지 않고, 아침에 한 번은 보내 본다. 그래도 안 되면 화면에 드러낸다
 for(const [last,want] of [[200,['sent',0]],[500,['failed',1]]]){code=500;const d=make(()=>code);d.now=kst('2026-12-28T06:00:00');await d.on();await at(d,'2026-12-28T06:00:00',300);assert.equal((await alertsOf(d)).pending,1,'밤에는 포기하지 않음');const n=d.sent.length;code=last;await at(d,'2026-12-29T07:00:00',20);assert.equal(d.sent.length,n+1);assert.equal(Object.values(d.storage.rows.get('out'))[0].st,want[0]);assert.equal((await alertsOf(d)).failed,want[1])}
});
test('밤새 많이 쌓이면 아침에 5분마다 8건씩 나눠, 빠짐과 겹침 없이 보낸다',async()=>{
 const day='2026-12-28',w=world({now:kst('2026-12-28T22:00:00'),list:{[day]:[],'2026-12-29':[]}});await w.on();await w.run();
 w.list[day]=Array.from({length:21},(_,i)=>disc(i%2?'000010':'000020','감자결정 '+i));await at(w,'2026-12-28T23:00:00',96);assert.equal((await alertsOf(w)).pending,21);w.list['2026-12-29']=[disc('000010','거래정지','2026-12-29')];
 await at(w,'2026-12-29T07:00:00');assert.equal(w.sent.length,1);assert.match(w.sent[0],/위험 공시 8건[\s\S]*그 밖에 14건은 이어서/);await w.run(5);assert.deepEqual(w.sent.map(t=>(t.match(/rcpNo=/g)||[]).length),[8,8,6]);
 const nos=w.sent.flatMap(t=>[...t.matchAll(/rcpNo=(\d{14})/g)].map(m=>m[1])),all=[...w.list[day],...w.list['2026-12-29']].map(x=>x.rcept_no);assert.deepEqual(nos.slice().sort(),all.sort());
});
test('밤사이 뺀 종목과 끈 알림은 아침에 보내지 않고, 그대로 되돌리면 다시 보낸다',async()=>{
 const make=async()=>{const w=world({now:kst('2026-12-28T22:00:00'),list:{'2026-12-28':[disc('000010','감자결정')],'2026-12-29':[]}});w.now=kst('2026-12-28T23:05:00');await w.on();await w.run();assert.equal((await alertsOf(w)).pending,1);return w};
 const a=await make();await a.on([B]);await a.run();assert.equal((await alertsOf(a)).pending,0,'빠진 종목의 것은 세지 않음');await at(a,'2026-12-29T07:00:00',5);assert.equal(a.sent.length,0);
 const b=await make();await b.on([B]);await b.run();await b.on();await b.run(3);await at(b,'2026-12-29T07:00:00',5);assert.equal(b.sent.length,1);
 const c=await make();await c.on([A,B],false);assert.equal((await alertsOf(c)).until,null);await at(c,'2026-12-29T07:00:00',3);assert.equal(c.sent.length,0);await at(c,'2026-12-30T09:00:00');await c.on();await c.run(3);assert.equal(c.sent.length,0,'다시 켠 날보다 앞의 것은 보내지 않음');assert.equal((await alertsOf(c)).pending,0);
 const d=await make();await d.on([A,B],false);await d.on();await at(d,'2026-12-29T07:00:00',3);assert.equal(d.sent.length,1,'같은 날 껐다 켠 것은 이어서 보냄');
 const e=await make();await e.op({op:'off'});await at(e,'2026-12-29T07:00:00',3);assert.equal(e.sent.length,0);
});
const hits=(w,t)=>w.sent.filter(x=>x.includes(t)).length;
test('계좌를 못 읽어 잠깐 빠진 종목: 빠지기 전 공시와 빠진 사이 공시를 돌아온 뒤 한 번씩 알린다(자정을 넘어도)',async()=>{
 // 23:05 공시 → 23:30 화면이 종목을 뺌 → 다음 날 08:00 화면이 다시 넣음
 const a=world({now:kst('2026-12-28T22:00:00'),list:{'2026-12-28':[disc('000010','감자결정')],'2026-12-29':[]}});await at(a,'2026-12-28T23:05:00');await a.on();await a.run(2);a.now=kst('2026-12-28T23:30:00');await a.on([B]);await at(a,'2026-12-29T07:00:00',6);assert.equal(a.sent.length,0);
 a.now=kst('2026-12-29T08:00:00');await a.on();await a.run(20);assert.equal(a.sent.length,1);assert.equal(hits(a,'감자결정'),1);assert.doesNotMatch(a.sent[0],/다시 보냄/);
 // 22:20 화면이 종목을 뺌 → 22:40 공시 → 다음 날 08:00 다시 넣음
 const b=world({now:kst('2026-12-28T10:00:00')});await b.on();await b.run();b.now=kst('2026-12-28T22:20:00');await b.on([B]);b.list['2026-12-28']=[disc('000010','거래정지')];await at(b,'2026-12-28T22:40:00',3);await at(b,'2026-12-29T07:00:00',6);assert.equal(b.sent.length,0);
 b.now=kst('2026-12-29T08:00:00');await b.on();await b.run(20);assert.equal(b.sent.length,1);assert.equal(hits(b,'거래정지'),1);
 // 이미 보낸 것은 돌아와도 다시 보내지 않는다. 여러 번 빠졌다 돌아와도 같다.
 const c=world({list:{'2026-12-28':[disc('000010','감자결정')]}});await c.on();await c.run();assert.equal(c.sent.length,1);for(let i=0;i<4;i++){c.now+=12*3600000;await c.on(i%2?[A,B]:[B]);await c.run(3)}assert.equal(c.sent.length,1);
});
test('정말 판 종목은 알리지 않고, 7일이 지나면 남긴 날짜와 밀린 알림을 지운다. 새로 넣은 종목은 넣은 날부터 알린다',async()=>{
 const w=world({now:kst('2026-12-28T23:05:00'),list:{'2026-12-28':[disc('000010','감자결정')]}});await w.on();await w.run();await w.on([B]);
 w.list['2026-12-29']=[disc('000010','거래정지','2026-12-29'),disc('000020','유상증자결정','2026-12-29')];await at(w,'2026-12-29T09:00:00',30);assert.equal(w.sent.length,1);assert.match(w.sent[0],/유상증자결정/);assert.equal(hits(w,'000010'),0);
 assert.deepEqual(w.storage.rows.get('hold').left,{'000010':{since:'2026-12-28',d:'2026-12-28'}},'코드와 날짜만 남김');assert.equal(w.storage.rows.has('feed:000010'),false);assert.ok(!JSON.stringify(await w.op({op:'read'})).includes('000010'));
 await at(w,'2027-01-04T23:50:00');assert.ok(w.storage.rows.get('hold').left['000010']);await at(w,'2027-01-05T00:10:00');assert.deepEqual(w.storage.rows.get('hold').left,{});assert.equal(Object.values(w.storage.rows.get('out')).some(x=>x.st==='pending'),false);
 await at(w,'2027-01-05T09:00:00');await w.on();await w.run(30);assert.equal(hits(w,'000010'),0,'7일이 지나 다시 산 종목은 다시 산 날부터');
 const n=world({list:{'2026-12-27':[disc('000010','감자결정','2026-12-27')]}});await n.on([B]);await n.on();await n.run(20);assert.equal(n.sent.length,0,'처음 넣은 종목의 앞 날짜 공시는 카드에만');assert.equal(n.storage.rows.get('hold').left,undefined);
 const e=world(),E=stock('000030','가상ETF',{etf:true}),U=stock('ZZZZ','가상모터스',{market:'US'});await e.on([A,E,U]);await e.on([A]);assert.equal(e.storage.rows.get('hold').left,undefined,'공시를 찾지 않는 종목은 남기지 않음');await e.op({op:'off'});assert.equal(e.storage.rows.size,0);
});
test('갔는지 알 수 없던 알림은 종목이 빠졌다 돌아와도 다시 보냄 표시를 붙인다',async()=>{
 const w=world({list:{'2026-12-28':[disc('000010','감자결정')]},telegram:()=>{throw Error('끊김')}});await w.on();await w.run();assert.equal(w.sent.length,0);await w.on([B]);await w.run(2);w.telegram=()=>200;await w.on();await w.run(3);assert.equal(w.sent.length,1);assert.match(w.sent[0],/^\[다시 보냄\]/);
});
test('밤에 껐다가 그 밤 안에 다시 켜면 자정을 넘어도 이어서 보내고, 아침에 켜면 켠 날부터 보낸다',async()=>{
 const make=async()=>{const w=world({now:kst('2026-12-28T23:05:00'),list:{'2026-12-28':[disc('000010','감자결정')],'2026-12-29':[]}});await w.on();await w.run();return w};
 const a=await make();await at(a,'2026-12-29T00:20:00');await a.on([A,B],false);await a.run();await a.on([A,B],false);await a.on();await at(a,'2026-12-29T07:00:00',4);assert.equal(a.sent.length,1);assert.equal(a.storage.rows.get('hold').paused,undefined);
 const b=await make();await b.on([A,B],false);await at(b,'2026-12-29T07:10:00');await b.on();await b.run(4);assert.equal(b.sent.length,0);assert.equal((await alertsOf(b)).pending,0);
 const c=await make();await c.on([A,B],false);await at(c,'2026-12-29T23:30:00');await c.on();await at(c,'2026-12-30T07:00:00',4);assert.equal(c.sent.length,0,'다음 날 밤은 다른 밤');
});
test('원문을 지우게 되면 알리지 않기로 했던 기재정정을 대신 알리고, 원문을 알렸으면 정정은 울리지 않는다',async()=>{
 const fix='[기재정정]감자결정',make=async()=>{const w=world({now:kst('2026-12-28T23:05:00'),list:{'2026-12-28':[disc('000010','감자결정')],'2026-12-29':[disc('000010',fix,'2026-12-29'),disc('000010',fix,'2026-12-29')]}});await w.on();await w.run();await at(w,'2026-12-29T00:10:00',8);return w};
 const a=await make();await at(a,'2026-12-29T07:00:00',4);assert.equal(a.sent.length,1);assert.ok(!/정정/.test(a.sent[0]));
 const b=await make();await b.on([A,B],false);b.now=kst('2026-12-29T07:10:00');await b.on();await b.run(4);assert.equal(b.sent.length,1,'정정이 여럿이어도 하나만');assert.match(b.sent[0],/위험 공시 1건/);assert.match(b.sent[0],/정정/);
});
test('알림에는 지금 목록에 있는 종목만 적고, 나중에 넣은 우선주도 밀린 알림에 함께 적는다',async()=>{
 const P=stock('000015','가상전자우',{names:['가상전자']}),make=async list=>{const w=world({now:kst('2026-12-28T23:05:00'),list:{'2026-12-28':[disc('000010','감자결정')]}});await w.on(list);await w.run();return w};
 const a=await make([A,P]);await a.on([P]);await at(a,'2026-12-29T07:00:00',3);assert.equal(a.sent.length,1);assert.match(a.sent[0],/\] 가상전자우\(000015\) ·/);
 const b=await make([A]);await b.on([P]);await b.run(2);await at(b,'2026-12-29T07:00:00',3);assert.equal(b.sent.length,1);assert.match(b.sent[0],/\] 가상전자우\(000015\) ·/);
});
test('쪽이 많은 날은 나눠 끝까지 읽고, 읽는 사이 늘어난 공시도 놓치지 않는다',async()=>{
 const w=world({size:10});const day=w.list['2026-12-28']=Array.from({length:400},(_,i)=>disc('999990','보고서'+i));day[395]=disc('000010','거래정지');await w.on([A]);await w.run();assert.equal(w.sent.length,0);assert.notEqual((await w.op({op:'read'})).disclosure.state,'ok','다 읽기 전에는 확인했다고 하지 않음');
 day.unshift(...Array.from({length:15},()=>disc('999990','새 보고서')),disc('000020','감자결정'));await w.run(4);assert.equal(w.sent.length,1);assert.equal((await w.op({op:'read'})).disclosure.state,'ok');
 const per=new Map();let k=0;for(const u of w.seen)if(u.includes('opendart'))k++;assert.ok(k<=18*5,'한 번에 18쪽까지');
});
test('건수가 그대로면 첫 쪽만 읽고, 밤에는 30분에 한 번만 본다. 지난 두 주는 하루씩 채운다',async()=>{
 const w=world({size:10});for(let i=0;i<=14;i++){const d=new Date(NOW-i*86400000).toISOString().slice(0,10);w.list[d]=Array.from({length:30},(_,j)=>disc('999990','보고서'+j,d))}
 await w.on([A]);assert.equal((await w.op({op:'read'})).disclosure.wait,14);await w.run(15);assert.equal((await w.op({op:'read'})).disclosure.wait,0);
 let n=w.seen.filter(u=>u.includes('opendart')).length;await w.run();assert.equal(w.seen.filter(u=>u.includes('opendart')).length,n+1);
 w.now=Date.parse('2026-12-28T14:00:00Z');await w.run();n=w.seen.filter(u=>u.includes('opendart')).length;await w.run(4);assert.equal(w.seen.filter(u=>u.includes('opendart')).length,n);await w.run(2);assert.ok(w.seen.filter(u=>u.includes('opendart')).length>n);
});
test('우선주는 보통주 회사의 공시로 모으고, ETF와 해외 종목은 공시를 찾지 않는다. 같은 회사면 한 줄로 알린다',async()=>{
 const P=stock('000015','가상전자우',{names:['가상전자']}),E=stock('000030','가상ETF',{etf:true}),U=stock('ZZZZ','가상모터스',{market:'US'}),w=world({list:{'2026-12-28':[disc('000010','감자결정'),disc('000030','감자결정')]}});
 await w.on([A,P,E,U]);await w.run(3);assert.equal(w.sent.length,1);assert.match(w.sent[0],/위험 공시 1건/);assert.match(w.sent[0],/가상전자\(000010\), 가상전자우\(000015\)/);assert.equal((await w.of('000030')).d.length,0);
 const only=world();await only.on([U]);assert.equal((await only.run()).disc,'none');
});
test('알림 글: 직접 정한 손절가와 현재가를 붙이고, 읽지 못하면 그렇게 적는다',async()=>{
 const {alertText}=await import(SN),x={no:'20261228000001',d:'2026-12-28',t:'감자결정',z:'감자',names:['가상전자(000010)']};
 assert.match(alertText([{...x,stop:9000,price:10000}]),/현재 10,000원 · 손절가 9,000원까지 10\.0%/);assert.match(alertText([{...x,stop:9000,price:8900}]),/손절가 9,000원 아래/);assert.match(alertText([{...x,stop:9000}]),/현재가 확인 못 함/);assert.match(alertText([{...x,price:10000}]),/정한 손절가 없음/);assert.match(alertText([x],{more:3}),/그 밖에 3건/);
 const db={prepare:q=>({bind(){return this},all:async()=>({results:/alert_cfg/.test(q)?[{key:'rules',value:JSON.stringify([{code:'000010',name:'가상전자',target:null,stop:9000}])}]:[{code:'000010',price:9500,t:'1000'}]})}),batch:async()=>{throw Error('쓰기 금지')}};
 const w=world({env:{DART_API_KEY:KEY,...TG,MARKET_D1:db},list:{'2026-12-28':[disc('000010','감자결정')]}});await w.on();await w.run();assert.match(w.sent[0],/현재 9,500원 · 손절가 9,000원까지 5\.3%/);
});
test('뉴스: 한 번에 두 종목씩 돌아가며 찾고, 같은 기사는 다시 쌓지 않으며 같은 사건은 건수로 묶는다',async()=>{
 const {mergeNews}=await import(SN),at=NOW-3600000,m=mergeNews([],[{t:'가상전자, 미국에 반도체 공장 증설 추진',s:'가',at,u:'1'},{t:'가상전자 미국 반도체 공장 증설 확정',s:'나',at:at+1,u:'2'},{t:'가상전자 3분기 실적 발표',s:'다',at:at+2,u:'3'}],['가상전자']);
 assert.equal(m.rows.length,2);assert.equal(m.rows[1].n,2);assert.equal(mergeNews(m.rows,[{t:'가상전자 미국 반도체 공장 증설 확정',s:'나',at:at+1,u:'9'}],['가상전자']).changed,false,'묶인 기사도 또 세지 않음');
 const list=[A,B,stock('000030','가상제약')],w=world({news:q=>rss(item((/"([^"]+)"/.exec(q)[1])+' 급등',NOW-7200000),item('다른회사 급등',NOW-7200000))});await w.on(list);await w.run();assert.equal(w.seen.filter(u=>u.includes('news.google')).length,2);await w.run();assert.equal(w.seen.filter(u=>u.includes('news.google')).length,3);await w.run(5);assert.equal(w.seen.filter(u=>u.includes('news.google')).length,3,'45분 간격');await w.run(6);assert.ok(w.seen.filter(u=>u.includes('news.google')).length>3);
 const v=await w.op({op:'read'});assert.deepEqual(v.stocks.map(x=>x.n.map(r=>r.t)),[['가상전자 급등'],['가상화학 급등'],['가상제약 급등']]);assert.equal(v.stocks[0].n[0].m,1);
});
test('뉴스가 막히면 화면이 부를 때 구글 스크립트로 한 번에 3종목씩 채우고, 45분 안에 받은 종목은 묻지 않는다',async()=>{
 const m=await import(SN),list=[A,B,stock('000030','가상제약'),stock('000040','가상건설')],w=world({news:()=>new Response('',{status:429})}),asked=[];await w.on(list);await w.run();
 const good=async a=>{asked.push(a);return {success:true,body:await rss(item((/"([^"]+)"/.exec(a.q)[1])+' 급등',NOW-7200000)).text()}},fill=readGas=>m.fillNews({call:w.op,readGas,left:()=>20000});
 const a=await fill(good);assert.equal(asked.length,3);assert.equal(a.more,true);assert.equal(a.stocks.filter(x=>x.news.state==='ok').length,3);assert.ok(!('ask' in a));
 const b=await fill(good);assert.equal(asked.length,4);assert.equal(b.more,false);assert.ok(b.stocks.every(x=>x.news.state==='ok'&&x.n.length===1));await fill(good);assert.equal(asked.length,4);
 assert.equal(new Set(asked.map(x=>x.q)).size,4);assert.ok(asked.every(x=>x.lang==='ko'));
});
test('채우기: 구글 스크립트도 막히면 10분 쉬고, 막히지 않았거나 꺼 두었거나 옛 TEST GAS면 부르지 않는다',async()=>{
 const m=await import(SN),w=world({news:()=>new Response('',{status:429})});let n=0;const bad=async()=>{n++;return {success:false,code:'DEV_NEWS_UPSTREAM_HTTP',upstreamHttp:429}},fill=(g=bad)=>m.fillNews({call:w.op,readGas:g,left:()=>20000});
 assert.equal((await fill()).on,false);await w.on();await w.run();const v=await fill();assert.equal(n,2);assert.equal(v.more,false);assert.equal(v.news.state,'HTTP_429');await fill();assert.equal(n,2);w.now+=11*MIN;await fill();assert.equal(n,3,'쉬는 시간이 끝나면 지난번에 실패한 종목만');
 assert.equal((await fill(null)).on,true);const ok=world();await ok.on();await ok.run();let k=0;await m.fillNews({call:ok.op,readGas:async()=>{k++},left:()=>20000});assert.equal(k,0);
 for(const op of ['fill','ask','feed'])assert.equal(m.newsShape({op,list:[]}),null);assert.deepEqual(m.newsShape({op:'fill'}),{op:'fill'});
});
test('도는 사이에 끄면 옛 목록으로 저장하거나 보내지 않고, 겹친 실행은 한 번만 돈다',async()=>{
 const w=world({list:{'2026-12-28':[disc('000010','감자결정')]}});await w.on();const f=w.fetch;let once=true;w.fetch=async(u,o)=>{const r=await f(u,o);if(once&&String(u).includes('opendart')){once=false;await w.op({op:'off'})}return r};
 await w.run();assert.equal(w.sent.length,0);assert.equal(w.storage.rows.size,0,'지운 자료가 되살아나지 않음');
 const d=world({list:{'2026-12-28':[disc('000010','감자결정')]}});await d.on();await Promise.all([d.op({op:'run'}),d.op({op:'run'})]);assert.equal(d.sent.length,1);
});
test('뜻이 갈리거나 금액이 다른 기사는 묶지 않고, 묶인 줄에는 가장 나중 기사를 남긴다',async()=>{
 const {mergeNews,amountsOf,LIMITS}=await import(SN),at=NOW-3600000,go=(...t)=>mergeNews([],t.map((x,i)=>({t:'가상전자, '+x,s:'가',at:at+i*60000,u:'u'+i})),['가상전자']).rows;
 for(const [a,b] of [['A사와 1200억 규모 공급계약 체결','A사와 1200억 규모 공급계약 해지'],['1분기 영업이익 급증','1분기 영업이익 급감'],['임상 3상 성공 발표','임상 3상 실패 발표'],['300억 규모 공급계약 체결','500억 규모 공급계약 체결'],['1분기 영업이익 흑자 전환','1분기 영업이익 적자 전환'],['미국 공장 인수 추진','미국 공장 인수 추진 사실무근'],['지분 5% 취득 공시','지분 7% 취득 공시'],['미국 반도체 공장 가동 중단','미국 반도체 공장 가동 재개']])assert.equal(go(a,b).length,2,a+' / '+b);
 const same=go('A사와 1200억 규모 공급계약 체결','A사와 1,198억원 규모 공급계약 체결','A사와 1200억 규모 공급계약 체결 공시');assert.equal(same.length,1);assert.equal(same[0].n,3);assert.equal(same[0].t,'가상전자, A사와 1200억 규모 공급계약 체결');assert.deepEqual(same[0].l,{t:'가상전자, A사와 1200억 규모 공급계약 체결 공시',s:'가',at:at+120000,u:'u2'});
 const three=go('A사와 1200억 규모 공급계약 체결','A사와 1200억 규모 공급계약 해지','A사와 1200억 규모 공급계약 해지 공시');assert.deepEqual(three.map(x=>x.n||1),[2,1],'나중 해지 기사는 해지 줄에 묶임');
 const won=t=>amountsOf(t).get('원');assert.deepEqual(won('1조2000억원 투자'),won('1.2조 투자'));assert.deepEqual(won('300억 500억'),[3e10,5e10]);assert.deepEqual(won('목표가 8만5000원'),[85000]);assert.equal(amountsOf('7만전자 돌파').size,0);
 for(const [t,v] of [['1천200억 규모',12e10],['1천2백억원 투자',12e10],['3백50억 투자',35e9],['2조1천200억원',212e10],['1조2천억원',12e11],['5천500원 배당',5500],['1만2천500원',12500],['5천만원',5e7],['1천억 투자',1e11]])assert.deepEqual(won(t),[v],t);assert.deepEqual(amountsOf('1천200주 취득').get('주'),[1200]);
 assert.equal(go('A사와 1200억 규모 공급계약 체결','A사와 1천200억 규모 공급계약 체결 공시').length,1);assert.equal(go('A사와 1천200억 규모 공급계약 체결','A사와 2천200억 규모 공급계약 체결').length,2);
 // 같은 날 같은 방향의 등락률만 다른 기사는 한 줄. 방향·날짜가 다르거나 주가 이야기가 아니면 그대로 나눈다.
 const day=go('장중 5% 급등','장중 7% 급등','장중 12%대 급등');assert.equal(day.length,1);assert.equal(day[0].n,3);assert.equal(day[0].l.t,'가상전자, 장중 12%대 급등');
 assert.equal(go('장중 5% 급등','외국인 매수에 장중 7% 급등').length,2,'까닭이 적힌 제목은 따로 남김');assert.equal(go('로봇 신사업 기대에 장중 5% 급등','로봇 신사업 기대에 장중 7% 급등 출발').length,1);
 for(const [a,b] of [['장중 5% 급등','장중 5% 급락'],['장중 5% 급등','장중 7% 급락'],['영업이익 30% 증가에 급등','영업이익 50% 증가에 급등'],['목표가 10% 상승','목표가 30% 상승'],['미국 관세 10% 부과','미국 관세 25% 부과'],['8만원 돌파 장중 5% 급등','9만원 돌파 장중 7% 급등'],['영업익 30% 상승','영업익 50% 상승'],['순익 30% 상승','순익 50% 상승'],['EPS 10% 상승','EPS 20% 상승'],['반도체값 5% 상승','반도체값 9% 상승'],['D램 고정가 5% 상승','D램 고정가 9% 상승'],['판가 5% 상승','판가 9% 상승'],['운임 5% 상승','운임 9% 상승'],['코스피 1% 상승','코스피 3% 상승'],['3일간 12% 급등','3일간 15% 급등']])assert.equal(go(a,b).length,2,a+' / '+b);
 const two=(gap)=>mergeNews([],[['5',at-gap],['7',at]].map(([p,t],i)=>({t:'가상전자, 반도체 기대에 장중 '+p+'% 급등',s:'가',at:t,u:'d'+i})),['가상전자']).rows.length;assert.equal(two(60000),1);assert.equal(two(86400000),2,'다른 날의 움직임은 다른 소식');
 // 묶음이 가득 차면 같은 기사를 다시 받아도 또 세지 않는다.
 const many=Array.from({length:LIMITS.NEWS_GROUP+5},(_,i)=>({t:'가상전자 미국 반도체 공장 증설 확정 '+'가나다라마바사'[i%7]+'강산들숲별달해'[Math.floor(i/7)],s:'가',at:at+i,u:'m'+i})),m=mergeNews([],many,['가상전자']);assert.equal(m.rows.length,1);assert.equal(mergeNews(m.rows,many.map(x=>({...x,u:x.u+'b'})),['가상전자']).changed,false);assert.equal(m.rows[0].n,LIMITS.NEWS_GROUP+1);assert.equal(m.rows[0].l.u,'m44');
 const w=world({news:()=>rss(item('가상전자 A사 공급계약 새로 체결',NOW-7200000),item('가상전자 A사 공급계약 새로 체결 공시',NOW-3600000))});await w.on([A]);await w.run();const n=(await w.op({op:'read'})).stocks[0].n;assert.equal(n.length,1);assert.equal(n[0].n,2);assert.equal(n[0].l.t,'가상전자 A사 공급계약 새로 체결 공시');assert.equal(n[0].l.k,undefined);
});
test('위험 공시 고르기: 이름에 드러난 위험만, 풀린 것·결과·권리 행사는 뺀다',async()=>{
 const {riskOf}=await import(RE);
 for(const [t,z] of [['주요사항보고서(유상증자결정)','유상증자'],['[기재정정]주요사항보고서(전환사채권발행결정)','전환사채 등'],['주권매매거래정지및정지해제(중요내용공시)','거래정지'],['불성실공시법인지정예고','불성실공시'],['최대주주변경을수반하는주식양수도계약체결','최대주주 변경'],['단일판매ㆍ공급계약해지','계약 해지'],['회생절차개시신청','회생·파산'],['영업정지','영업정지'],['감사보고서제출지연공시','감사의견'],['당좌거래정지','회생·파산'],['파산신청','회생·파산'],['회생절차개시신청기각','회생·파산'],['불성실공시법인지정','불성실공시'],['기타시장안내(상장적격성 실질심사 대상 결정)','상장폐지'],['자본잠식50%이상또는매출액50억원미만사실발생','자본잠식·매출 미달'],['자본잠식 50% 이상 또는 매출액 50억원 미만 사실발생','자본잠식·매출 미달'],['회계처리기준위반(검찰고발)','회계처리 위반'],['파생상품거래손실발생','파생상품 손실'],['기한이익상실','기한이익 상실'],['회생절차개시신청각하','회생·파산'],['횡령ㆍ배임사실확인(일부 무혐의)','횡령·배임'],['횡령 무혐의, 배임 혐의 기소','횡령·배임'],['횡령ㆍ배임 혐의 중 배임 무혐의','횡령·배임'],['횡령ㆍ배임혐의 대표이사 무혐의, 전 대표 유죄','횡령·배임'],['횡령 무혐의처분에 대한 항고','횡령·배임'],['전 임원 무혐의, 신규 횡령혐의발생','횡령·배임'],['횡령ㆍ배임혐의(기소유예)','횡령·배임'],['회계처리기준위반 무혐의, 횡령혐의 진행','횡령·배임'],['주권매매거래정지(횡령혐의 무혐의)','거래정지'],...['임원 송치','임원 징역형','임원 벌금형','임원 재판 중','임원 약식명령','임원 입건','임원 조사 중','임원 공소제기','임원 집행유예','임원 실형','임원 압수수색'].flatMap(x=>[['횡령ㆍ배임혐의진행사항(대표이사 무혐의, '+x+')','횡령·배임'],['횡령ㆍ배임혐의진행사항('+x+', 대표이사 무혐의)','횡령·배임']]),['횡령혐의발생(전 대표이사 혐의없음)','횡령·배임'],['횡령ㆍ배임혐의발생(무혐의)','횡령·배임'],['회계처리기준위반 무혐의, 임원 송치','회계처리 위반']])assert.equal(riskOf(t),z,t);
 for(const t of ['주권매매거래정지해제','관리종목지정해제','전환청구권행사','전환가액의조정','무상증자결정','단일판매ㆍ공급계약체결','감사보고서제출','유상증자결정취소','유상증자또는주식관련사채등의발행결과(자율공시)','자기주식취득신탁계약해지결정','기타시장안내(상장적격성 실질심사 대상 제외 결정)','불성실공시법인미지정','파산신청기각','파산신청각하','파산선고신청 각하','횡령ㆍ배임사실확인(무혐의)','횡령ㆍ배임혐의진행사항(혐의없음)','횡령혐의 불기소(혐의없음)','회계처리기준위반 무혐의','횡령 및 배임 혐의가 없음','[기재정정]횡령ㆍ배임사실확인(무혐의)','회생절차개시신청취하','파생상품거래이익발생','매출액또는손익구조30%(대규모법인은15%)이상변동'])assert.equal(riskOf(t),null,t);
});

// ── 중계 동작 ──
const HOST='relay-test.synthetic.workers.dev',GAS='https://script.google.com/macros/s/SYNTHETIC_TEST_DEPLOYMENT/exec';
const expected={freshTestEnvironment:true,testEnvironment:'nh-staging',gatewayVersion:2,storeEngine:'account-store-v2',scriptHash:'1'.repeat(64),sheetHash:'2'.repeat(64),sourceDigest:'3'.repeat(64)};
async function harness(actorEnv={DART_API_KEY:KEY,...TG},{session=true,admin=true,gas=null}={}){
 const mod=await import(MOD),stores={},actors=new Map(),names=[];const open=n=>stores[n]??=(()=>{const st=store();st.transaction=async fn=>fn(st);return st})();
 const gate={idFromName:n=>n,get:n=>{names.push(n);if(!actors.has(n))actors.set(n,new mod.RelayGate({storage:open(n)},actorEnv));return {fetch:async(u,o)=>actors.get(n).fetch(new Request(u,o))}}};
 const fetcher=async(u,o)=>{const b=JSON.parse(o.body),v=b.action==='appVersion'?{success:true,...expected,...(gas?{developmentStockNews:1}:{})}:b.action==='devNewsRss'&&gas?gas(b):session?{success:true,mustChangePassword:false,isAdmin:admin}:{success:false,message:'로그인이 필요합니다.'};return Response.json(v)};
 const env={MYINVEST_ENABLED:'true',MYINVEST_EXPECTED_METADATA:JSON.stringify(expected),MYINVEST_GAS_URL:GAS,MYINVEST_PUBLIC_HOST:HOST,MYINVEST_PUBLIC_MARKET:'true',MYINVEST_PUBLIC_FUTURES:'true',MYINVEST_ACCOUNT_READS:'false',MYINVEST_EXTERNAL_STORE:'false',MYINVEST_KRX_DISPLAY_ENABLED:'true',GATE:gate,
  get MARKET_DB(){throw Error('D1을 쓰면 안 됨')},get MARKET_D1(){throw Error('D1을 쓰면 안 됨')}};
 const handler=mod.createHandler({fetcher});
 return {names,stores,env,send:async b=>{const r=await handler(new Request('https://'+HOST+'/api',{method:'POST',headers:{Origin:'https://kocoro97-corab.github.io','X-MyInvest-Dev-Client':'dashboard-v2-dev','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1',Authorization:'Bearer '+'c'.repeat(64)},body:JSON.stringify(b)}),env),text=await r.text();let j={};try{j=JSON.parse(text)}catch{}return {http:r.status,text,...j}}};
}
test('중계: 주인만 켜고 읽고 끌 수 있다. 다른 계정에는 켰는지도 알려 주지 않고, 예약 실행은 바깥에서 부를 수 없다',async()=>{
 const save={action:'stockNews',op:'save',alert:true,list:[A]},h=await harness(),a=await h.send(save);assert.equal(a.http,200,a.text);assert.equal(a.on,true,a.text);assert.equal(a.stocks.length,1);
 assert.deepEqual([...h.stores['my-stock-news-v1'].rows.keys()],['hold'],'보유 종목은 이 기능의 저장소에만 있음');assert.ok(!JSON.stringify([...Object.entries(h.stores).filter(([k])=>k!=='my-stock-news-v1').map(([,s])=>[...s.rows])]).includes('가상전자'));
 assert.equal((await h.send({action:'stockNews',op:'read'})).stocks[0].name,'가상전자');assert.equal((await h.send({action:'stockNews',op:'one',code:'000010'})).stocks.length,1);
 for(const bad of [{op:'run'},{op:'ask'},{op:'feed',list:[]},{op:'fill',list:[]},{op:'read',memo:1},{...save,list:[{...A,quantity:1}]},{}])assert.ok((await h.send({action:'stockNews',...bad})).http>=400,JSON.stringify(bad));
 assert.equal((await h.send({action:'stockNews',op:'off'})).on,false);assert.equal(h.stores['my-stock-news-v1'].rows.size,0);
 const n=await harness(undefined,{admin:false}),d=await n.send({action:'stockNews',op:'read'});assert.deepEqual([d.status,d.reason,d.on],['failed','OWNER_ONLY',undefined]);await n.send(save);assert.ok(!n.names.includes('my-stock-news-v1'));
 const o=await harness(undefined,{session:false}),e=await o.send({action:'stockNews',op:'read'});assert.notEqual(e.status,'ok');assert.ok(!o.names.includes('my-stock-news-v1'));
});
test('중계: 알림 설정(종목·목표가·손절가)도 주인만 읽고 바꾼다. 다른 계정이면 저장소에 닿지 않고 설정 여부도 주지 않는다',async()=>{
 const {sqliteD1}=await import('./helpers/sqlite-d1.mjs'),db=sqliteD1(),rule={code:'000010',name:'가상전자',target:200,stop:90,move:true,surge:true};let reads=0;
 const on=async o=>{const h=await harness(undefined,o);Object.defineProperty(h.env,'MARKET_D1',{get(){reads++;return db}});return h};
 const h=await on({}),a=await h.send({action:'alertRules',rules:[rule],cfg:{movePct:5,surgeMult:3,repeatMin:60}});assert.equal(a.http,200,a.text);assert.equal(a.rules[0].stop,90);
 assert.equal((await h.send({action:'alertRules'})).rules[0].target,200);
 const before=reads,n=await on({admin:false});
 for(const b of [{action:'alertRules'},{action:'alertRules',rules:[],cfg:{movePct:5,surgeMult:3,repeatMin:60}},{action:'alertTest'}]){const r=await n.send(b);assert.equal(r.http,200,r.text);assert.deepEqual(JSON.parse(r.text),{success:true,status:'failed',sent:false,reason:'OWNER_ONLY'})}
 const o=await on({session:false});assert.equal((await o.send({action:'alertRules'})).http,401);assert.equal(reads,before);
 assert.equal((await h.send({action:'alertRules'})).rules.length,1,'다른 계정이 지우지 못함');
});
test('중계: 채우기도 주인만 할 수 있고, 다른 계정이면 구글 스크립트를 부르지 않는다',async()=>{
 const orig=globalThis.fetch;globalThis.fetch=async u=>String(u).includes('news.google')?new Response('',{status:429}):Response.json({status:'013'});
 try{
  const m=await import(SN),asked=[],gas=b=>{asked.push(b);return {success:true,body:'<rss version="2.0"><channel><title>q</title></channel></rss>'}};
  const h=await harness(undefined,{gas});await h.send({action:'stockNews',op:'save',alert:false,list:[A]});await m.runStockNews({cron:'*/5 * * * *',scheduledTime:NOW},h.env);
  const v=await h.send({action:'stockNews',op:'fill'});assert.equal(v.http,200,v.text);assert.equal(asked.length,1);assert.equal(v.stocks[0].news.state,'ok');assert.equal(v.more,false);
  const n=await harness(undefined,{gas,admin:false}),d=await n.send({action:'stockNews',op:'fill'});assert.equal(d.reason,'OWNER_ONLY');assert.equal(asked.length,1);
 }finally{globalThis.fetch=orig}
});
test('예약 실행: 정해 둔 5분 예약에서만 돌고, 객체가 고장 나도 던지지 않는다',async()=>{
 const m=await import(SN),h=await harness(),ev={cron:'*/5 * * * *',scheduledTime:NOW};assert.deepEqual(await m.runStockNews(ev,h.env),{status:'off'});
 assert.equal((await m.runStockNews({...ev,cron:'0 0 * * *'},h.env)).status,'held');assert.equal((await m.runStockNews(ev,{MYINVEST_KRX_DISPLAY_ENABLED:'true'})).status,'held');
 assert.deepEqual(await m.runStockNews(ev,{MYINVEST_KRX_DISPLAY_ENABLED:'true',GATE:{idFromName:n=>n,get:()=>({fetch:async()=>{throw Error('x')}})}}),{status:'failed',reason:'READER'});
});
test('공시·뉴스가 다른 주소로 넘겨지면 어디로 넘겼는지(호스트·경로)만 남기고 따라가지 않으며, 풀리면 지운다',async()=>{
 const w=world({dart:()=>new Response(null,{status:302,headers:{Location:'/error1.html?crtfc_key='+KEY}}),news:()=>new Response(null,{status:302,headers:{Location:'https://www.google.com/sorry/index?continue=x'}})}),heads=[],go=w.fetch;w.fetch=async(u,o)=>{heads.push(o?.headers?.['User-Agent']);return go(u,o)};
 await w.on();await w.run();let v=await w.op({op:'read'});assert.equal(v.disclosure.state,'REDIRECT');assert.equal(v.disclosure.detail,'302 opendart.fss.or.kr/error1.html');assert.equal(v.news.state,'REDIRECT');assert.equal(v.news.detail,'302 www.google.com/sorry/index');
 assert.ok(!JSON.stringify([v,[...w.storage.rows]]).includes(KEY));assert.ok(heads.length&&heads.every(h=>/personal-dashboard/.test(h)));assert.ok(w.seen.every(u=>/^https:\/\/(?:opendart\.fss\.or\.kr\/api|news\.google\.com\/rss)\//.test(u)));
 const n=w.seen.length;await w.run();assert.equal(w.seen.length,n,'막힌 뒤 10분은 쉼');
 w.dart=null;w.news=()=>rss();w.now+=10*MIN;await w.run();v=await w.op({op:'read'});assert.equal(v.disclosure.state,'ok');assert.equal(v.disclosure.detail,undefined);assert.equal(v.news.state,'ok');assert.equal(v.news.detail,undefined);
});
test('넘겨준 곳을 적지 않던 때의 기록이 남아 있으면 쉬지 않고 바로 다시 묻는다',async()=>{
 const w=world();await w.on();w.storage.rows.set('disc',{okAt:null,why:'REDIRECT',until:w.now+10*MIN});await w.run();assert.equal((await w.op({op:'read'})).disclosure.state,'ok');
});
