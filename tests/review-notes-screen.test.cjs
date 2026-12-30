'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const C=require('../js/review-calc-v1.js'),kst=s=>Date.parse(s+'+09:00');
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,a+' ≠ '+b);
// 중계가 넘기는 모양 그대로(칸 이름은 중계 모듈에서 읽는다). 종목·값은 지어낸 것이다.
let F;test.before(async()=>{const m=await import('../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/review-notes.mjs');F={pick:m.PICK_FIELDS,grade:m.GRADE_FIELDS}});
const pickRow=o=>F.pick.map(k=>({code:'100001',name:'가상전자',price:1000,rate:11,value:2e11,mult:3,gap20:-1,new60:1,gapDay:-1,hit:'gapDay,gap20',unknown:'',kind:1,themes:['로봇(산업용/협동로봇 등)'],...o})[k]);
const gradeRow=(step,o)=>F.grade[step].map(k=>o[k]??null);
function answer({market='KR',rule='leader-1',days,more=false}){
 const picks=[],grades=[];
 for(const x of days)for(const [slot,s] of Object.entries(x.slots)){picks.push([x.day,slot,s.rule||'leader-1',1,JSON.stringify({t:'1000',up:x.up??50,names:2000,passed:s.picks.length,themes:null,picks:s.picks.map(pickRow)})]);
  for(const [step,rows] of Object.entries(s.grades||{}))grades.push([x.day,slot,step,1,JSON.stringify({rows:rows.map(r=>gradeRow(step,r))})])}
 return {success:true,market,rule,days:days.map(x=>x.day),more,pickFields:F.pick,gradeFields:F.grade,picks,grades};
}
const d0=(code,close,o={})=>({code,close,high:close+2,highAt:'1035',low:close-3,lowAt:'1420',ruled:3,fills:1,pullClose:close+3,pullRuled:2,...o});

test('기간: 월요일부터 한 주, 지난주, 이번 달과 지난달을 한국 날짜로 나눈다',()=>{
 const now=kst('2027-01-06T00:30:00');
 assert.deepEqual(C.range('week',now),{from:'2027-01-04',to:'2027-01-06'});assert.deepEqual(C.range('lastWeek',now),{from:'2026-12-28',to:'2027-01-03'});
 assert.deepEqual(C.range('month',now),{from:'2027-01-01',to:'2027-01-06'});assert.deepEqual(C.range('lastMonth',now),{from:'2026-12-01',to:'2026-12-31'});
 assert.deepEqual(C.range('week',kst('2027-01-10T12:00:00')),{from:'2027-01-04',to:'2027-01-10'},'일요일은 그 주에 든다');assert.equal(C.range('x',now),null);
});
test('기록 풀기와 방법 비교: 후보는 빼고, 눌림이 안 온 것은 0%로 채우지 않고 따로 센다',()=>{
 const codes=['100001','100002','100003','100004','100005'];
 const v=C.parse(answer({days:[{day:'2027-01-05',slots:{'10':{picks:[...codes.map((code,i)=>({code,kind:i?1:2})),{code:'100009',kind:0,hit:'gap20'}],grades:{d0:[...codes.map((c,i)=>d0(c,i-2,i===4?{fills:0,pullClose:null,pullRuled:null}:{})),d0('100009',20)]}},
  close:{picks:[{code:'100001',kind:1}],grades:{d1:[{code:'100001',open:1,high:3,low:-1,close:2}]}}}}]}));
 const L=C.leaders(v.days,'KR');assert.equal(L.picked,5);near(L.sameDay.mean,0);assert.equal(L.sameDay.win,.4);assert.deepEqual(L.kept,{n:5,share:.2});assert.equal(L.next.n,1);assert.equal(L.five.n,0);
 const r=C.compare(v.days,'KR'),get=k=>r.rows.find(x=>x.key===k);assert.equal(get('pull').n,4);assert.equal(get('pull').missed,1);near(get('hold').mean,0);near(get('ruled').mean,3);assert.equal(r.best,null,'표본이 적으면 어느 방법이 나았다고 말하지 않음');assert.equal(r.enough,false);
 assert.equal(v.days[0].slots['10'].picks[0].d0.highAt,'10:35');assert.deepEqual(C.peakTimes(v.days)[0],['10시대',5,5]);
 assert.deepEqual(C.compare(v.days,'US').rows.map(x=>x.key),['nextOpen','nextClose','five']);
 assert.equal(C.parse({}),null);assert.equal(C.parse({...answer({days:[]}),picks:[['2027-01-05','10','r',1,'{깨짐']]}).days.length,0);
});
test('방법 비교: 같은 종목끼리 견주고, 표본과 차이가 모자라면 나았다고 말하지 않는다',async()=>{
 const code=i=>String(100000+i),mk=(days,per,f)=>C.parse(answer({days:Array.from({length:days},(_,d)=>({day:C.shift('2027-01-04',d),slots:{'10':{picks:Array.from({length:per},(_,i)=>({code:code(i),kind:1})),grades:{d0:Array.from({length:per},(_,i)=>d0(code(i),...f(d,i)))}}}}))})).days;
 // 익절·손절이 같은 종목에서 늘 1%p 안팎 나음.
 const good=C.compare(mk(6,5,(d,i)=>[d-2,{ruled:d-1+(i%2?.2:-.2),fills:0,pullClose:null,pullRuled:null}]),'KR');assert.equal(good.best.key,'ruled');assert.equal(good.best.base,'hold');assert.equal(good.best.n,30);near(good.best.diff,.96);
 assert.match(C.feedback({rules:good}).good[0],/같은 종목 30건에서 ‘10시에 사서 3% 익절·5% 손절’ 방법이 ‘10시에 사서 마감까지’보다 평균 1\.0%p/);
 for(const [d,n] of [[4,10],[5,3]]){const r=C.compare(mk(d,n,()=>[0,{ruled:2}]),'KR');assert.equal(r.best,null,d+'일 '+n+'개');assert.equal(r.enough,false)}
 // 차이가 작거나, 하루만 크게 벌어진 것은 말하지 않는다.
 assert.equal(C.compare(mk(8,5,()=>[1,{ruled:1.3,fills:0}]),'KR').best,null);assert.equal(C.compare(mk(8,5,d=>[0,{ruled:d?0:9,fills:0}]),'KR').best,null);
 // 눌림이 안 온 종목은 빼지 않고 0%로 넣는다: 산 것만 보면 +3%로 좋아 보이지만, 못 산 종목이 크게 올라 전체로는 못하다.
 const pull=C.compare(mk(8,5,(d,i)=>i?[6,{ruled:6,fills:0,pullClose:null,pullRuled:null}]:[0,{ruled:0,fills:1,pullClose:3,pullRuled:0}]),'KR');assert.equal(pull.rows.find(x=>x.key==='pull').mean,3);assert.equal(pull.best,null);assert.equal(pull.enough,true);
 const m=await import('../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/review-notes.mjs');assert.equal(C.GRADE_DAYS,m.REVIEW.LOOK_BACK);
 // 방법 사이에 실제 차이가 없는 지어낸 시장 400번: 나았다고 잘못 말하는 일이 드물다.
 let seed=7,wrong=0;const rnd=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648,g=()=>rnd()+rnd()+rnd()+rnd()+rnd()+rnd()-3;
 for(let k=0;k<400;k++){const mood=Array.from({length:20},()=>[g()*2,g(),g(),g()]);if(C.compare(mk(k%2?20:5,k%2?3:8,d=>{const x=mood[d],b=x[0]+g()*4;return [b,{ruled:b+x[1]+g()*2,fills:1,pullClose:b+x[2]+g()*2,pullRuled:b+x[3]+g()*2}]}),'KR').best)wrong++}
 assert.ok(wrong<=12,'400번 중 '+wrong+'번');
});
test('20거래일 보고: 가장 새 기준으로 남긴 날만 견주고, 다 쌓이고 표본이 찼을 때만 살펴볼 점을 낸다',()=>{
 const day=i=>C.shift('2027-01-01',i),mk=(n,rule='leader-1')=>Array.from({length:n},(_,i)=>({day:day(n-i),up:i%2?70:30,slots:{'10':{rule,picks:[{code:'100001',hit:'gapDay',mult:1,new60:null},{code:'100002',hit:'gap20',mult:3,new60:null}],grades:{d0:[d0('100001',-2),d0('100002',3)]}}}}));
 const full=C.report(C.parse(answer({days:mk(20)})).days,'KR');assert.equal(full.ready,true);assert.equal(full.n,40);assert.deepEqual(full.keys.map(x=>[x.key,x.core,x.yes.n,x.no.n]),[['gapDay',true,20,20],['gap20',true,20,20],['mult',false,20,20]],'모르는 값만 있는 60일 신고가는 뺀다');
 assert.ok(full.ideas.some(x=>x.includes('오늘 고가 가까이')&&x.includes('빼거나')));assert.ok(full.ideas.some(x=>x.includes('20일 고점 가까이')&&x.includes('더 좁히는')));assert.ok(full.ideas.some(x=>x.includes('거래대금 평소의 2배')&&x.includes('기준에 더하는')));assert.equal(full.mood.length,2);assert.equal(full.themes[0].n,40);
 const mixed=C.report(C.parse(answer({days:[...mk(20).slice(0,3),...mk(20,'leader-0').slice(3)]})).days,'KR');assert.equal(mixed.ready,false);assert.equal(mixed.days,3);assert.equal(mixed.mixed,true);assert.deepEqual(mixed.ideas,[]);
 const early=C.report([], 'KR');assert.equal(early.days,0);assert.equal(early.ready,false);
});
test('아침 전망 채점: 방향이 분명한 줄만 세고, 조건이 붙거나 섞인 문장은 판단하지 않는다',()=>{
 const result={up:55,index:{KOSPI:.8,KOSDAQ:-.1},themes:[['로봇(산업용/협동로봇 등)',2.4],['반도체 장비',-1.2],['2차전지',.2],['HBM(고대역폭메모리)',1.1],['조선',3]]};
 const o={date:'2027-01-05',themes:['로봇 | 정책 기대로 강세','반도체 장비 | 투자 확대 수혜','2차전지 | 반등 기대','없는테마 | 강세'],points:['코스피는 상승 출발이 예상됩니다.','코스닥은 하락 압력이 큽니다.','조선은 유가가 오르면 강세가 예상됩니다.','로봇은 강세와 약세가 엇갈립니다.','HBM 수혜가 이어집니다.'],scenarios:['상승 시나리오']};
 const v=C.outlook(o,result),by=t=>v.items.find(x=>x.line.startsWith(t));
 assert.equal(by('로봇 |').verdict,'hit');assert.equal(by('반도체').verdict,'miss');assert.equal(by('2차전지').verdict,'flat');assert.equal(by('없는테마').verdict,'unknown');
 assert.equal(by('코스피').verdict,'hit');assert.equal(by('코스닥').verdict,'flat');assert.equal(by('조선').verdict,'unknown');assert.equal(by('로봇은').verdict,'unknown');assert.equal(by('HBM').verdict,'hit');
 assert.deepEqual([v.hit,v.miss,v.flat],[3,1,2]);near(v.rate,.5);assert.equal(v.items.length,9,'시나리오는 세지 않음');
 assert.deepEqual(C.matchThemes('AIDS 치료제',[['AI(인공지능)',1]]),[],'영문은 낱말이 같을 때만');
 assert.equal(C.outlook(o,null),null);assert.equal(C.parseResults([['2027-01-05',1,'{'],['2027-01-04',1,JSON.stringify(result)]]).size,1);
});
test('전망 방향: 뜻이 뒤집히거나 지난 일이거나 다른 것의 오르내림이면 판단하지 않는다',()=>{
 for(const s of ['반도체 상승세가 꺾였습니다','코스피 하락 우려가 줄었습니다','환율 상승이 코스피 수급에 걸림돌','유가 상승으로 항공사는 비용이 늡니다','어제 코스피는 1% 하락','전일 미국 반도체지수 강세','금리 상승 우려','코스피는 0.8% 상승했습니다','방산 수혜 기대가 주춤','원화 약세로 수출주에 관심','코스닥 상승 폭이 감소할 전망','지난주 급락한 2차전지','조선 강세로 기자재도 관심','하락 압력 완화'])assert.equal(C.direction(s,1),0,s);
 for(const [s,d] of [['코스피는 상승 출발이 예상됩니다.',1],['코스피는 강세로 출발할 전망',1],['정책 기대로 로봇 강세',1],['반등 가능성이 커졌습니다',1],['코스닥은 하락 압력이 큽니다.',-1],['하락 우려가 커졌습니다',-1],['바이오 약세 예상',-1],['줄기세포 관련주 강세',1],['로봇 | 정책',0]])assert.equal(C.direction(s,0),d,s);
});
test('내 투자: 기간 안의 매도와 매수만 세고, 주도주 기록과 그날 전망에 맞춰 본다',()=>{
 const box=vm.createContext({});vm.runInContext(read('js/trade-behavior-v1.js'),box);const match=box.MYInvestTradeBehaviorV1.match;
 const t=(id,code,side,quantity,at,price)=>({id,listingId:'KR:'+code,currency:'KRW',side,quantity,at:kst(at),priceMinor:price,grossMinor:price*quantity,feeMinor:0,taxMinor:0});
 const list=[t('1','100001','BUY',10,'2026-12-20T10:00:00',1000),t('2','100001','SELL',10,'2027-01-05T10:00:00',900),t('3','100002','BUY',5,'2027-01-05T10:30:00',1000),t('4','100002','BUY',5,'2027-01-05T11:00:00',950),t('5','100002','SELL',10,'2027-01-06T10:00:00',1100),
  ...['100003','100004','100005'].map((c,i)=>t('b'+i,c,'BUY',1,'2027-01-05T13:00:00',100)),t('9','100006','BUY',1,'2027-02-01T10:00:00',100)];
 const days=C.parse(answer({days:[{day:'2027-01-04',slots:{'10':{picks:[{code:'100002',kind:2}]}}}]})).days;
 const outlooks=new Map([['2027-01-05',{items:[{dir:1,names:['로봇(산업용/협동로봇 등)']}]}]]);
 const m=C.trades(list,{from:'2027-01-04',to:'2027-01-10'},{match,days,outlooks}).KRW;
 assert.equal(m.buys,4,'같은 날 나눠 산 것은 한 번');assert.equal(m.closed,2);assert.equal(m.late.length,1);near(m.late[0].ret,-10);assert.equal(m.adds,1);assert.equal(m.busy,1);assert.deepEqual({...m.leader},{known:4,hit:1});assert.deepEqual({...m.theme},{known:1,hit:1});assert.equal(m.realized,250);
 assert.deepEqual(C.trades(list,{from:'2025-01-01',to:'2025-01-02'},{match}),{});
 const f=C.feedback({mine:{KRW:m},held:{hit:2}});assert.equal(f.next.length,3);assert.match(f.next[0],/−7%/);assert.deepEqual(C.feedback({}),{good:[],next:[]});
});

// ── 화면 ──
class Node{
 constructor(tag,doc){this.tag=tag;this.ownerDocument=doc;this.childNodes=[];this.dataset={};this.attrs={};this.h={};this._t='';}
 get children(){return this.childNodes.filter(x=>typeof x!=='string')}get lastChild(){return this.childNodes.at(-1)}
 get textContent(){return this.childNodes.length?this.childNodes.map(x=>typeof x==='string'?x:x.tag==='style'?'':x.textContent).join(' '):this._t}set textContent(v){this._t=String(v);this.childNodes=[]}
 append(...a){for(const x of a){if(typeof x!=='string')x.parent=this;this.childNodes.push(x)}}replaceChildren(...a){this.childNodes=[];this._t='';this.append(...a)}
 setAttribute(k,v){this.attrs[k]=String(v)}addEventListener(k,f){(this.h[k]??=[]).push(f)}fire(k){for(const f of this.h[k]||[])f()}
 all(f){return this.children.flatMap(c=>[...(f(c)?[c]:[]),...c.all(f)])}
 remove(){this.parent.childNodes=this.parent.childNodes.filter(x=>x!==this)}
 set innerHTML(_){throw Error('글자만 넣는다')}
}
const settle=async()=>{for(let i=0;i<30;i++)await new Promise(r=>setImmediate(r))};
function screen({auth=true,token='a'.repeat(64),post,news,trades=[],assets}={}){
 const calls=[],state={token,auth},doc={hidden:false};doc.createElement=t=>new Node(t,doc);
 const ctx=vm.createContext({console,document:doc,LS:k=>k==='invest_session_token'?state.token:null,addEventListener(){},queueMicrotask,
  extPost:async(a,b)=>{calls.push([a,b]);return post(a,b)},MYInvestPrivateBriefingHost:news&&{available:()=>true,readRegular:async day=>{calls.push(['news',day]);return news(day)}},MYInvestTradeLedgerV1:{trades:async()=>({trades,truncated:false})}});
 if(assets)ctx.MYInvestRouteAssetsV1=assets;
 for(const f of ['js/review-calc-v1.js','js/stock-store-v1.js','js/trade-behavior-v1.js','js/today-watch-v1.js','js/ai-market-brief-v1.js','js/review-notes-v1.js'])vm.runInContext(read(f),ctx);
 const host=new Node('div',doc),now=()=>kst('2027-01-06T18:00:00');
 const open=()=>ctx.MYInvestReviewNotesV1.mount(host,{authenticated:()=>state.auth,snapshot:()=>({complete:true,combined:[{code:'100001',name:'가상전자',market:'domestic',currency:'KRW',quantity:1,avgPrice:1000,currentPrice:900}]})},{now});
 const press=t=>{const b=host.all(x=>x.tag==='button'&&x.textContent.includes(t))[0];assert.ok(b,t+' 단추');b.fire('click')};
 return {ctx,host,open,calls,state,press,get text(){return host.textContent}};
}
const day5={day:'2027-01-05',up:62,slots:{'10':{picks:[{code:'100001',kind:2}],grades:{d0:[d0('100001',4)]}}}};
const okPost=(rule='leader-1',days=[day5])=>async(a,b)=>{assert.equal(a,'leaderReview');
 if(b.results)return {success:true,market:'KR',results:[['2027-01-05',1,JSON.stringify({up:62,names:2000,index:{KOSPI:1,KOSDAQ:1},themes:[['로봇(산업용/협동로봇 등)',2]]})]]};
 return answer({market:b.market,rule,days:b.market==='KR'?days:[]})};
const NOTE='# 제목\n## 핵심 판단\n- 코스피는 상승 흐름입니다.\n- 내 계좌 평단은 비밀입니다.\n## 주도 테마\n- 로봇 강세가 이어집니다.\n## 뉴스\n본문\n## 일정\n없음\n';

test('화면: 기록과 내 투자는 바로, 아침 뉴스는 누를 때만 읽고 계좌가 나온 줄은 버린다',async()=>{
 const s=screen({post:okPost(),news:async()=>NOTE}),v=s.open();assert.equal((await v.refresh()).dataState,'ready');await settle();
 assert.match(s.text,/10시에 뽑힌 종목 1개/);assert.match(s.text,/대장주/);assert.match(s.text,/손절선 아래에 있어요/);assert.ok(!s.calls.some(x=>x[0]==='news'));
 assert.equal(s.host.all(x=>x.dataset.stock==='100001|가상전자').length,1);
 s.press('아침 전망 채점하기 (1일치)');await settle();assert.deepEqual(s.calls.filter(x=>x[0]==='news'),[['news','2027-01-05']]);assert.match(s.text,/맞음 2개/);assert.ok(!s.text.includes('비밀'));
 const n=s.calls.length;v.destroy();assert.equal(s.host.childNodes.length,0);const w=s.open();await w.refresh();await settle();assert.equal(s.calls.length,n,'다시 들어와도 10분 안에는 묻지 않음');assert.match(s.text,/맞음 2개/);
 await w.refresh(true);assert.equal(s.calls.length,n+3,'다시 조회는 기록만 새로 읽음');
 for(const [a,b] of s.calls)if(a==='leaderReview')assert.deepEqual(Object.keys(b).filter(k=>!['market','days','before','results'].includes(k)),[],'계좌 자료를 보내지 않음');
});
test('화면: 기준이 비어 있으면 안내하고, 못 읽은 것과 기록 없음을 가른다',async()=>{
 const s=screen({post:okPost(null,[])}),v=s.open();await v.refresh();await settle();assert.match(s.text,/기준을 정하시면 그날부터/);
 const f=screen({post:async()=>{throw Error('x')}}),w=f.open();assert.equal((await w.refresh()).dataState,'unavailable');await settle();assert.match(f.text,/기록을 읽지 못했어요/);assert.ok(!f.text.includes('기준을 정하시면'),'못 읽은 것을 기록 없음으로 말하지 않음');
 const out=screen({auth:false,post:okPost()}),x=out.open();await x.refresh();assert.equal(out.calls.length,0);assert.match(out.text,/로그인하면/);
});
test('화면: 채점할 수 없는 기록과 못 받은 날을 채점 전과 가르고, 눌림 설명은 그날 고점 기준이다',async()=>{
 const none=c=>({code:c,close:null}),day=(d,grades)=>({day:d,slots:{'10':{picks:[{code:'100001',kind:1}],...(grades?{grades}:{})}}}),base=okPost('leader-1',[day('2027-01-06'),day('2027-01-05',{d0:[none('100001')]})]);
 const s=screen({post:async(a,b)=>({...await base(a,b),...(b.results?{missing:['2027-01-04']}:{})})}),v=s.open();await v.refresh();await settle();
 const lead=s.host.all(x=>x.tag==='details').map(x=>x.textContent);assert.ok(lead.some(x=>x.includes('채점 전')));assert.ok(lead.some(x=>x.includes('채점 못 함')));
 assert.match(s.text,/1월 4일은 장 결과를 받지 못해 채점할 수 없어요/);assert.match(s.text,/그날 고점보다 3·6·9%/);assert.ok(!s.text.includes('10시 값보다'));assert.match(s.text,/같은 종목 20건, 5거래일부터/);
});
test('화면: 시장 단추 하나로 한국·미국을 바꾸고, 보완 보고는 열 때만 읽는다',async()=>{
 const s=screen({post:okPost()}),v=s.open();await v.refresh();await settle();const n=s.calls.length;
 s.press('한국');assert.match(s.text,/이 기간에는 남은 기록이 없어요/);assert.equal(s.calls.length,n);s.press('미국');assert.equal(s.calls.length,n);
 const det=s.host.all(x=>x.tag==='details'&&x.textContent.includes('보고 보기'))[0];det.open=true;det.fire('toggle');await settle();assert.match(s.text,/20거래일 가운데 1일이 쌓였어요/);
});
test('화면: 로그인이 바뀌면 늦게 온 답을 그리지 않고 채점한 전망도 넘겨주지 않는다',async()=>{
 let go;const gate=new Promise(r=>{go=r}),s=screen({post:okPost(),news:async()=>{await gate;return NOTE}}),v=s.open();await v.refresh();await settle();s.press('아침 전망 채점하기');await settle();
 s.state.token='b'.repeat(64);go();await settle();assert.ok(!/맞음 \d/.test(s.text));assert.equal(v.resume().dataState,'unavailable');v.destroy();
 const w=s.open();await w.refresh();await settle();assert.match(s.text,/아침 전망 채점하기 \(1일치\)/);
});
test('화면: 정기 뉴스 파일은 누를 때 받고, 볼 수 없는 로그인이면 까닭을 말한다',async()=>{
 const asked=[],s=screen({post:okPost(),assets:{ensure:async p=>{asked.push(p);return true}}}),v=s.open();await v.refresh();await settle();assert.deepEqual(asked,[]);s.press('아침 전망 채점하기');await settle();assert.deepEqual(asked,['news']);assert.match(s.text,/볼 수 있는 로그인에서만/);
});
test('투자코치: 복기 칸을 고르면 복기만 열고, 매매 습관은 예전 화면 그대로',()=>{
 let make;const opened=[],doc={hidden:false,addEventListener(){},removeEventListener(){}};doc.createElement=t=>new Node(t,doc);
 const ctx=vm.createContext({document:doc,addEventListener(){},removeEventListener(){},setTimeout,clearTimeout,DashboardPages:{register:(_,f)=>{make=f}},MYInvestReviewNotesV1:{mount:h=>{opened.push(h);return {refresh:()=>'R',resume:()=>'S',destroy:()=>opened.push('off')}}}});vm.runInContext(read('js/page-invest-coach-v1.js'),ctx);
 const p=make(),h=new Node('div',doc);p.setRoute({tab:'review'});p.mount(h,{authenticated:()=>true});assert.equal(opened.length,1);assert.equal(p.refresh({}),'R');assert.equal(p.resume(),'S');assert.equal(h.all(x=>x.attrs['aria-current']==='page')[0].textContent,'복기');p.unmount();assert.equal(opened.at(-1),'off');
 p.setRoute({tab:'overview'});p.mount(h,{authenticated:()=>true});assert.equal(opened.length,2);assert.match(h.textContent,/투자 전략으로 돌아가기/);p.unmount();
});
test('뉴스 전망 추리기: 보낼 글은 계좌가 나오면 통째로 막고, 이 화면 안 채점만 그 줄을 빼고 쓴다',()=>{
 const s=screen({post:okPost()}),x=s.ctx.MYInvestAiMarketBriefV1.extractOutlook;assert.equal(x(NOTE,'2027-01-05',[]).missing,'PRIVATE');
 const v=x(NOTE,'2027-01-05',[],{local:true});assert.equal(v.outlook.points.length,1);assert.ok(!JSON.stringify(v).includes('비밀'));
 assert.equal((read('js/ai-market-brief-v1.js').match(/local:true/g)||[]).length,0,'보낼 글을 만드는 쪽은 이 길을 쓰지 않음');
});
