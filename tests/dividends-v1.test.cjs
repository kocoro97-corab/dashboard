'use strict';
// 배당 캘린더·계좌별 예상·안 들어온 배당. 종목·수량·금액은 모두 지어낸 값이다.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const D=require('../js/dividends-v1.js'),TODAY='2026-12-30';
const src=(past=[],decided=[],o={})=>({code:o.code||'900001',market:o.market||'KR',past:{state:o.state||'ok',rows:past.map(([d,a,c='KRW'])=>({d,a,c}))},decided:{state:'ok',rows:decided}});
const dec=(o={})=>({no:'20261210000001',filed:'2026-12-10',kind:'분기배당',amount:400,record:'2026-12-31',pay:'2027-01-20',...o});
const brief=p=>p.map(i=>[i.type,i.date,i.amount]);
test('보유 줄 고르기: 초안·코드 미확인·수량 없음은 빼고 세며, 보낼 것은 코드와 시장뿐이다',()=>{
 const row=(o={})=>({code:'900001',name:'합성전자',market:'domestic',currency:'KRW',quantity:3,accountKey:'nh-0',broker:'합성증권',accountLabel:'일반계좌 1',draft:false,...o});
 const v=D.holdings({details:[row(),row({accountKey:'nh-1'}),row({code:'QQQ',market:'overseas',currency:'USD'}),row({code:null}),row({draft:true}),row({quantity:0}),row({market:'overseas',currency:'JPY',code:'7203'})]});
 assert.equal(v.rows.length,3);assert.equal(v.left,3);assert.deepEqual(D.stocksOf(v.rows),[{code:'900001',market:'KR'},{code:'QQQ',market:'US'}]);assert.equal(v.rows[0].account,'합성증권 · 일반계좌 1');
 assert.deepEqual(D.holdings(null),{rows:[],left:0});
});
test('캘린더: 확정 공시가 있으면 같은 때의 예상을 빼고, 나머지는 작년 금액으로 어림한다',()=>{
 const past=[['2026-03-30',300],['2026-06-29',300],['2026-09-29',300],['2025-12-29',500]];
 const p=D.plan(src(past,[dec()]),TODAY);
 assert.deepEqual(brief(p),[['sure','2027-01-20',400],['guess','2027-03-30',300],['guess','2027-06-29',300],['guess','2027-09-29',300]],'작년 12월 몫은 확정 공시로 바뀜');
 // 배당락이 이미 지났고 Yahoo에도 올라온 확정 배당: 그날에서 나온 내년 예상까지 겹쳐 세지 않는다.
 const q=D.plan(src([...past,['2026-12-29',400]],[dec()]),TODAY);assert.deepEqual(brief(q).map(x=>x[0]),['sure','guess','guess','guess']);assert.equal(q[0].ex,'2026-12-29');
 // 이미 준 배당은 캘린더에 없다.
 assert.deepEqual(brief(D.plan(src(past.slice(0,3),[dec({record:'2026-09-30',pay:'2026-11-20'})]),TODAY)).map(x=>x[0]),['guess','guess','guess']);
});
test('캘린더: 결산배당 기준일이 봄으로 옮겨 가도 겹치지 않고, 소식이 없으면 없다고 적는다',()=>{
 const past=[['2025-12-29',1000]];
 assert.deepEqual(brief(D.plan(src(past),TODAY)),[['late',null,1000]],'작년 이맘때 있었는데 아직 소식 없음');
 assert.deepEqual(brief(D.plan(src(past,[dec({kind:'결산배당',amount:1100,record:'2027-03-31',pay:null})]),TODAY)),[['sure','2027-03-31',1100]]);
 assert.deepEqual(brief(D.plan(src([['2025-08-01',10]]),TODAY)),[],'넉 달이 지나도록 없으면 예상에서 뺌');
 assert.deepEqual(brief(D.plan(src([],[dec({amount:null,record:null,pay:null})]),TODAY)),[['notice',null,null]],'못 읽은 금액은 짐작하지 않음');
 assert.deepEqual(brief(D.plan(src([],[dec({amount:null,record:null,pay:null,filed:'2026-05-01'})]),TODAY)),[]);
});
test('캘린더: ETF는 배당락이 막 지난 것을 따로 두고, 다른 통화 기록은 쓰지 않으며, 주말이면 앞 금요일로 어림한다',()=>{
 const etf=src([['2026-11-27',50],['2026-12-29',60]]);assert.deepEqual(brief(D.plan(etf,TODAY,true)),[['soon','2026-12-29',60],['guess','2027-11-26',50]]);
 assert.deepEqual(brief(D.plan(src([['2026-11-27',5,'USD']]),TODAY)),[]);
 assert.equal(D.nextYear('2026-05-08'),'2027-05-07');assert.equal(D.nextYear('2026-05-09'),'2027-05-07');assert.equal(D.nextYear('2028-02-29'),'2029-02-28');
});
test('계좌별 예상: 확정과 예상을 나누고, 통화를 섞지 않으며, 확인하지 못한 종목은 0이 아니라 따로 센다',()=>{
 const rows=[{code:'900001',market:'KR',name:'가',qty:10,accountKey:'a',account:'A'},{code:'QQQ',market:'US',name:'나',qty:2,accountKey:'a',account:'A'},{code:'900002',market:'KR',name:'다',qty:5,accountKey:'b',account:'B'},{code:'900003',market:'KR',name:'라',qty:5,accountKey:'b',account:'B'}];
 const data=new Map([['KR:900001',src([['2026-06-29',300]],[dec()])],['US:QQQ',src([['2026-09-21',0.5,'USD']],[],{code:'QQQ',market:'US'})],['KR:900002',src([],[],{code:'900002',state:'HTTP_429'})]]);
 const [a,b]=D.byAccount(rows,data,TODAY);assert.deepEqual(a,{key:'a',account:'A',KRW:{sure:4000,guess:3000},USD:{sure:0,guess:1},unknown:0});assert.deepEqual(b.KRW,{sure:0,guess:0});assert.equal(b.unknown,2);
});
const at=d=>Date.parse(d+'T00:00:00+09:00'),bookOf=id=>String(id||'').split(':')[0]||null,link={bookOf,bookOfKey:k=>k==='nolink'?null:k.replace(/-\d$/,''),isEtf:c=>c==='900009'};
const hold=(o={})=>({code:'900001',market:'KR',name:'합성전자',qty:10,accountKey:'nh-0',account:'일반',...o});
const ev=(d,o={})=>({id:'nh:e'+d,at:at(d),kind:'DIVIDEND',listingId:'KR:900001',label:'배당금입금',...o});
const miss=(rows,s,ledger)=>D.missing(rows,new Map([].concat(s).map(x=>['KR:'+x.code,x])),{trades:[],events:[],...ledger},TODAY,link).map(x=>[x.state,x.ex,x.amount]);
const PAID=src([['2026-09-29',300]],[dec({record:'2026-09-30',pay:'2026-11-20',amount:310})]);
test('안 들어온 배당: 지급일 뒤까지 저장된 장부에 없을 때만 안 보인다고 한다',()=>{
 assert.deepEqual(miss([hold()],PAID,{events:[ev('2026-11-20')]}),[]);
 assert.deepEqual(miss([hold()],PAID,{events:[ev('2026-12-01',{listingId:'KR:900002'})]}),[['missing','2026-09-29',3100]]);
 assert.deepEqual(miss([hold()],PAID,{events:[ev('2026-11-10',{kind:'DEPOSIT',listingId:null})]}),[['short','2026-09-29',3100]],'장부가 지급일 전에 끝남');
 assert.deepEqual(miss([hold()],PAID,{events:[]}),[['short','2026-09-29',3100]]);
 assert.deepEqual(miss([hold({accountKey:'nolink'})],PAID,{events:[ev('2026-12-01')]}),[['nobook','2026-09-29',null]]);
 // 이름만 적힌 줄도 그 종목으로 보고, 이름이 전혀 없는 배당금 줄이 있으면 단정하지 않는다.
 assert.deepEqual(miss([hold()],PAID,{events:[ev('2026-11-21',{listingId:null,label:'배당금 · 합성전자'})]}),[]);
 assert.deepEqual(miss([hold()],PAID,{events:[ev('2026-11-21',{listingId:null}),ev('2026-12-01',{kind:'DEPOSIT',listingId:null})]}),[['unsure','2026-09-29',3100]]);
 // 다른 계좌에 들어온 것은 이 계좌의 것이 아니다.
 assert.deepEqual(miss([hold()],PAID,{events:[ev('2026-11-20',{id:'isa:1'}),ev('2026-12-01',{kind:'DEPOSIT',listingId:null})]}),[['missing','2026-09-29',3100]]);
});
test('안 들어온 배당: 배당락 뒤에 샀으면 받을 것이 없고, 일부만 들고 있었으면 그만큼만 센다',()=>{
 const late=[ev('2026-12-01',{kind:'DEPOSIT',listingId:null})],t=(d,side,quantity)=>({id:'nh:t'+d,at:at(d),side,quantity,listingId:'KR:900001'});
 assert.deepEqual(miss([hold()],PAID,{events:late,trades:[t('2026-09-29','BUY',10)]}),[]);assert.deepEqual(miss([hold()],PAID,{events:late,trades:[t('2026-09-28','BUY',10)]}),[['missing','2026-09-29',3100]]);
 assert.deepEqual(miss([hold()],PAID,{events:late,trades:[t('2026-10-05','BUY',4),t('2026-10-06','SELL',1)]}),[['missing','2026-09-29',2170]]);
 // Yahoo에 배당락이 없으면 기준일 앞 한 주의 거래는 가릴 수 없다.
 const noEx=src([],PAID.decided.rows);assert.deepEqual(miss([hold()],noEx,{events:late,trades:[t('2026-09-29','BUY',4)]}),[['unsure','2026-09-30',null]]);assert.deepEqual(miss([hold()],noEx,{events:late}),[['missing','2026-09-30',3100]]);
 // 같은 장부를 쓰는 계좌 둘은 한 건으로 합친다.
 assert.deepEqual(miss([hold(),hold({accountKey:'nh-1',qty:5})],PAID,{events:late}),[['missing','2026-09-29',4650]]);
});
test('안 들어온 배당: 공시가 없는 종목은 넉 달을 기다리고, ETF는 열흘을 기다리며, 한 번 들어온 줄을 두 번 쓰지 않는다',()=>{
 const late=[ev('2026-12-29',{kind:'DEPOSIT',listingId:null})];
 assert.deepEqual(miss([hold()],src([['2026-10-01',100]]),{events:late}),[],'아직 기다리는 중');assert.deepEqual(miss([hold()],src([['2026-07-01',100]]),{events:late}),[['missing','2026-07-01',1000]]);
 const etf=src([['2026-10-29',50],['2026-11-27',50],['2026-12-29',50]],[],{code:'900009'}),h=hold({code:'900009',name:'합성ETF'});
 assert.deepEqual(miss([h],etf,{events:[...late,ev('2026-11-02',{kind:'DISTRIBUTION',listingId:'KR:900009'})]}),[['missing','2026-11-27',500]]);
 assert.deepEqual(miss([hold()],src([['2026-04-01',100]]),{events:late}),[],'200일이 지난 것은 묻지 않음');
});
const answer=b=>({status:'ok',at:1,stocks:b.dividends.map(x=>({...x,past:{state:'ok',rows:[{d:'2026-09-29',a:1,c:x.market==='US'?'USD':'KRW'}]},decided:{state:x.market==='US'?'NOT_COVERED':'ok',rows:[]}}))});
test('자료 받기: 다섯 종목씩 차례로, 코드와 시장만 보내고, 받은 것은 다시 묻지 않으며, 로그인이 바뀌면 버린다',async()=>{
 const seen=[];let live=0,peak=0,user='u1',t=0;const post=async(a,b)=>{seen.push([a,b]);live++;peak=Math.max(peak,live);await null;live--;return answer(b)};
 const s=D.create({post,now:()=>t,scope:()=>user,wait:async()=>{}}),stocks=Array.from({length:7},(_,i)=>({code:'90000'+i,market:'KR',name:'x',qty:9}));
 await s.load(stocks);assert.deepEqual(seen.map(x=>x[1].dividends.length),[5,2]);assert.equal(peak,1);assert.ok(seen.every(([a,b])=>a==='moveReasons'&&Object.keys(b).join()==='dividends'&&b.dividends.every(x=>Object.keys(x).sort().join()==='code,market')));
 assert.equal(s.data().size,7);assert.equal(s.pending(stocks),0);t+=3600000;assert.equal(await s.load(stocks),false);assert.equal(seen.length,2);t+=6*3600000;await s.load(stocks);assert.equal(seen.length,4);
 user='u2';assert.equal(s.data().size,0);user='';assert.equal(await s.load(stocks),false);
});
test('자료 받기: 시간이 모자란 종목만 다시 묻고, 옛 서버면 배포 전이라고 알리고 10분 쉰다',async()=>{
 let n=0,t=0;const s=D.create({now:()=>t,scope:()=>'u',wait:async()=>{},post:async(_,b)=>{n++;const v=answer(b);if(n===1)v.stocks[1]={...v.stocks[1],past:{state:'WAIT',rows:[]},decided:{state:'WAIT',rows:[]}};return v}});
 await s.load([{code:'900001',market:'KR'},{code:'900002',market:'KR'}]);assert.equal(n,2);assert.equal(s.data().size,2);
 let m=0;const old=D.create({now:()=>t,scope:()=>'u',post:async()=>{m++;const e=Error('x');e.code='RELAY_BAD_REQUEST';throw e}}),one=[{code:'900001',market:'KR'}];
 await old.load(one);assert.equal(old.state().error,'NOT_READY');assert.equal(await old.load(one),false);assert.equal(m,1);t+=600001;await old.load(one);assert.equal(m,2);await old.load(one,{force:true});assert.equal(m,3);
 assert.equal(D.clean({status:'ok',stocks:null}),null);assert.deepEqual(D.clean({status:'ok',stocks:[{code:'<b>',market:'KR'}]}),[]);
});
// ── 화면 ──
class El{
 constructor(tag){this.tagName=String(tag).toUpperCase();this.children=[];this._text='';this.dataset={};this.style={setProperty(){}};this.listeners={};this.attributes={};this.className='';this.hidden=false;this.nodeType=1}
 get textContent(){return this._text+this.children.map(x=>x.textContent??String(x)).join('')}set textContent(v){this._text=String(v);this.children=[]}
 append(...x){this.children.push(...x)}replaceChildren(...x){this.children=[...x];this._text=''}remove(){}setAttribute(k,v){this.attributes[k]=String(v)}getAttribute(k){return this.attributes[k]??null}addEventListener(k,f){this.listeners[k]=f}
 all(f,out=[]){for(const c of this.children)if(c instanceof El){if(f(c))out.push(c);c.all(f,out)}return out}
}
function screen({post,snap,ledger,store={},extra={}}){
 const doc={createElement:t=>new El(t),head:new El('head'),hidden:false},listeners={};
 const ctx={console,Date,Map,Set,Promise,Intl,document:doc,setTimeout:(f)=>{setImmediate(f);return 1},clearTimeout(){},LS:()=>'synthetic-session',extPost:post,location:{hash:''},addEventListener:(k,f)=>{listeners[k]=f},
  localStorage:{getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=v},removeItem:k=>{delete store[k]}},sessionStorage:{setItem:(k,v)=>{store['s:'+k]=v},getItem:k=>store['s:'+k]??null,removeItem:k=>{delete store['s:'+k]}},
  EXT_MASTER:{byCode:new Map([['900001',{code:'900001',name:'합성전자',type:'STOCK'}]])},
  MYInvestTradeLedgerV1:{bookOf:id=>({book:String(id).split(':')[0]}),trades:async()=>({trades:[]}),source:{subscribe:()=>()=>{}}},
  MYInvestCashLedgerV1:{ensure:()=>ledger,current:()=>ledger,bookOfAccountKey:()=>'nh',bookLabel:()=>'합성 일반',subscribe:()=>()=>{}},...extra};
 ctx.globalThis=ctx;ctx.window=ctx;vm.createContext(ctx);for(const f of ['account-list-v1.js','dividends-v1.js','account-trades-view-v1.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..','js',f),'utf8'),ctx,{filename:f});
 return {ctx,store,listeners,context:{authenticated:()=>true,snapshot:()=>snap}};
}
const flush=async()=>{for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r))};
const SNAP={complete:true,details:[{code:'900001',name:'합성전자',market:'domestic',currency:'KRW',quantity:10,accountKey:'nh-0',broker:'합성증권',accountLabel:'일반',draft:false}]};
const LED={cashReady:true,tradesReady:true,data:{trades:[],events:[ev('2026-12-05',{kind:'DEPOSIT',listingId:null})]}},NOW=()=>Date.parse('2026-12-30T10:00:00+09:00');
const paid=async(_,b)=>({status:'ok',stocks:b.dividends.map(x=>({...x,past:PAID.past,decided:PAID.decided}))});
test('배당 탭: 안 들어온 배당, 계좌별 합계, 캘린더를 그리고, 저장소에는 종목을 남기지 않는다',async()=>{
 const s=screen({post:paid,snap:SNAP,ledger:LED,store:{'s:myinvest_trades_tab_once':'dividend'}}),host=new El('div');
 const v=s.ctx.MYInvestAccountTradesViewV1.create({host,context:s.context,now:NOW,ledger:{trades:async()=>({trades:[]})}});await flush();
 const text=host.textContent;assert.match(text,/안 들어온 배당/);assert.match(text,/합성전자안 보임/);assert.match(text,/3,100원/);assert.match(text,/계좌별 앞으로 12개월 배당/);assert.match(text,/3,000원/);assert.match(text,/9\/29쯤/);assert.match(text,/세금 떼기 전/);
 assert.equal(s.store['s:myinvest_trades_tab_once'],undefined,'한 번만');assert.deepEqual(Object.keys(s.store),['s:myinvest_trades_tab_once'].filter(k=>s.store[k]));
 v.destroy();
});
test('배당 탭: 옛 서버면 배포 전이라고 적고, 자료가 없다고 0원이나 배당 없음으로 단정하지 않는다',async()=>{
 const s=screen({snap:SNAP,ledger:LED,post:async()=>{throw Object.assign(Error('x'),{code:'RELAY_BAD_REQUEST'})}}),host=new El('div');s.ctx.MYInvestDividendsV1.mount(host,{context:s.context,now:NOW});await flush();
 assert.match(host.textContent,/아직 배포되지 않았어요/);assert.match(host.textContent,/확인하지 못한 1종목은 빠져 있어요/);assert.match(host.textContent,/확인하지 못한 종목: 합성전자/);assert.doesNotMatch(host.textContent,/배당 기록이 없는 종목/);
});
test('홈 알림: 하루 한 번만 확인하고, 있을 때만 건수로 한 줄 보이며, 로그아웃하면 지운다',async()=>{
 let n=0;const s=screen({snap:SNAP,ledger:LED,post:async(a,b)=>{n++;return paid(a,b)}}),A=s.ctx.MYInvestDividendsV1,host=new El('div'),go=()=>A.homeLine(host,SNAP,{now:NOW,idle:f=>setImmediate(f),redraw:go});
 go();assert.equal(host.hidden,true);await flush();assert.equal(host.hidden,false);assert.match(host.textContent,/안 들어온 것 같은 배당 1건/);assert.equal(n,1);
 assert.deepEqual(JSON.parse(s.store.myinvest_dividend_check_v1),{day:'2026-12-30',n:1});go();await flush();assert.equal(n,1);
 host.children[0].listeners.click();assert.equal(s.ctx.location.hash,'#/accounts/trades');assert.equal(s.store['s:myinvest_trades_tab_once'],'dividend');
 s.listeners['myinvest:analysis-scope-cleared']();assert.equal(s.store.myinvest_dividend_check_v1,undefined);
 // 장부가 비었으면 알릴 것이 없고 오늘은 더 읽지 않는다. 계좌나 장부를 다 읽지 못했으면 기억하지 않고 나중에 다시 본다.
 const p=screen({snap:SNAP,ledger:{...LED,data:{trades:[],events:[]}},post:paid});await p.ctx.MYInvestDividendsV1.check(SNAP,{now:NOW});assert.deepEqual(JSON.parse(p.store.myinvest_dividend_check_v1),{day:'2026-12-30',n:0});
 const r=screen({snap:SNAP,ledger:{...LED,cashReady:false},post:paid});assert.equal(await r.ctx.MYInvestDividendsV1.check(SNAP,{now:NOW}),false);assert.equal(r.store.myinvest_dividend_check_v1,undefined);assert.equal(await p.ctx.MYInvestDividendsV1.check({...SNAP,complete:false},{now:NOW}),false);
});
test('홈 알림: 게시본처럼 장부 모듈이 아직 없으면 계좌 메뉴 파일을 불러온 뒤 확인하고, 못 받으면 확인했다고 적지 않는다',async()=>{
 const s=screen({snap:SNAP,ledger:LED,post:paid}),C=s.ctx.MYInvestCashLedgerV1,asked=[];delete s.ctx.MYInvestCashLedgerV1;
 s.ctx.MYInvestRouteAssetsV1={ensure:async p=>{asked.push(p);s.ctx.MYInvestCashLedgerV1=C;return true}};
 assert.equal(await s.ctx.MYInvestDividendsV1.check(SNAP,{now:NOW}),true);assert.deepEqual(asked,['accounts']);assert.equal(JSON.parse(s.store.myinvest_dividend_check_v1).n,1);
 const q=screen({snap:SNAP,ledger:LED,post:paid});delete q.ctx.MYInvestCashLedgerV1;assert.equal(await q.ctx.MYInvestDividendsV1.check(SNAP,{now:NOW}),false);assert.equal(q.store.myinvest_dividend_check_v1,undefined);
});
test('색인: 배당 모듈은 왜 움직였나 뒤, 화면 시작 전에 읽는다',()=>{const h=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');assert.match(h,/js\/move-reasons-v1\.js\?v=\d+"><\/script>\n<script defer src="js\/dividends-v1\.js\?v=1"><\/script>/)});
