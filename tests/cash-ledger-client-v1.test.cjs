'use strict';
// 가짜 값만 쓴다. 실제 계좌 자료·이름을 넣지 않는다.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function load(){
 const store=new Map();
 const ctx={console,TextDecoder,Uint8Array,BigInt,Map,Set,Date,Promise,JSON,Math,Number,String,Object,Array,Error,
  localStorage:{getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)}};
 ctx.globalThis=ctx;ctx.window=ctx;vm.createContext(ctx);
 for(const f of ['broker-trade-file-v1.js','trade-ledger-v1.js','cash-ledger-v1.js','import-patterns-v1.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',f),'utf8'),ctx,{filename:f});
 return {ctx,C:ctx.MYInvestCashLedgerV1,P:ctx.MYInvestImportPatternsV1,B:ctx.MYInvestBrokerTradeFileV1,store};
}
const plain=x=>JSON.parse(JSON.stringify(x)),eq=(a,b)=>assert.deepEqual(plain(a),plain(b));
const T=(id,day,side,q,gross,fee='0',tax='0',listing='KR:900001')=>({id,at:Date.parse(day+'T00:00:00+09:00'),listingId:listing,currency:'KRW',side,quantity:q,grossMinor:gross,feeMinor:fee,taxMinor:tax});
const E=(id,day,kind,amt,listing=null)=>({id,at:Date.parse(day+'T00:00:00+09:00'),kind,amountMinor:amt,currency:'KRW',listingId:listing});

test('현금 줄 → 저장 행: 계좌 접두어, 같은 파일은 같은 id, 출금은 음수, 금액 없는 배당은 뺀다',()=>{
 const {C}=load();
 const ev=[{date:'2026-03-02',kind:'deposit',label:'이체입금',amount:1000000},{date:'2026-03-05',kind:'dividend',label:'배당금',code:'900001',name:'가짜종목',amount:3500},
  {date:'2026-03-05',kind:'dividend',label:'배당금',code:'900001',amount:3500},{date:'2026-03-06',kind:'withdraw',label:'이체출금',amount:200000},{date:'2026-03-07',kind:'interest',label:'이용료',amount:0}];
 const a=C.toRows(ev,'xf:ext-abc'),b=C.toRows(ev,'xf:ext-abc');
 assert.equal(a.rows.length,4);assert.equal(a.skipped.length,1);
 eq((a.rows.map(r=>r.id)),b.rows.map(r=>r.id));assert.equal(new Set(a.rows.map(r=>r.id)).size,4);
 assert.ok(a.rows.every(r=>r.id.startsWith('xf:ext-abc:c:')));
 assert.equal(a.rows[3].amountMinor,'-200000');assert.equal(a.rows[1].listingId,'KR:900001');assert.equal(a.rows[1].kind,'DIVIDEND');
 assert.throws(()=>C.toRows(ev,''),/계좌/);
});

test('이동평균 실현손익, 계좌별 합 = 전체, 기간 필터',()=>{
 const {C}=load();
 const trades=[T('xf:ext-a:1','2026-01-02','BUY',10,'100000','100'),T('xf:ext-a:2','2026-01-03','BUY',10,'120000','100'),T('xf:ext-a:3','2026-02-01','SELL',10,'150000','150','300'),
  T('nhf:isa:20260105:x:1','2026-01-05','BUY',5,'50000','0','0','KR:900002'),T('nhf:isa:20260301:x:1','2026-03-01','SELL',5,'40000','0','0','KR:900002'),T('nhf:isa:20260302:x:1','2026-03-02','SELL',3,'30000','0','0','KR:900003')];
 const events=[E('xf:ext-a:c:1','2026-01-01','DEPOSIT','500000'),E('xf:ext-a:c:2','2026-02-10','DIVIDEND','2000','KR:900001'),E('nhf:isa:c:3','2026-02-11','INTEREST','30'),E('nhf:isa:c:4','2026-03-10','WITHDRAW','-100000'),E('nhf:isa:c:5','2026-03-11','OTHER','777')];
 const f=C.flows({trades,events});
 const a=f.books.get('x-ext-a').KRW,i=f.books.get('nh-isa').KRW,t=f.total.KRW;
 // 평균 원가 (100100+120100)/20=11010 → 10주 원가 110100, 순매도 149550 → 39450
 assert.equal(Math.round(a.realized),39450);assert.equal(Math.round(i.realized),-10000);assert.equal(i.unknownSells,1);
 assert.equal(a.invested,500000);assert.equal(i.invested,-100000);assert.equal(a.income,2000);assert.equal(i.income,30);assert.equal(i.otherCount,1);
 for(const k of ['realized','invested','income','fee','tax','buy','sell'])assert.equal(Math.round(t[k]),Math.round(a[k]+i[k]),k);
 const feb=C.flows({trades,events},{from:Date.parse('2026-02-01T00:00:00+09:00'),to:Date.parse('2026-03-01T00:00:00+09:00')}).total.KRW;
 assert.equal(Math.round(feb.realized),39450);assert.equal(feb.income,2030);assert.equal(feb.invested,0);
 const r=C.stockReturns({trades,events});assert.equal(Math.round(r.get('x-ext-a|KR:900001').realized),39450);assert.equal(r.get('KR:900001').income,2000);assert.equal(r.get('KR:900003').unknownSells,1);
});

test('기간 범위: 이번 달·올해는 한국 시간 기준',()=>{
 const {C}=load();const now=Date.parse('2026-12-14T01:00:00+09:00');
 assert.equal(C.periodRange('month',now).from,Date.parse('2026-12-01T00:00:00+09:00'));
 assert.equal(C.periodRange('year',now).from,Date.parse('2026-01-01T00:00:00+09:00'));assert.equal(C.periodRange('all',now).from,null);
});

const NAMU_TRADE=['거래일자','종목한글명','종목코드','거래수량','거래단가','거래금액','정산금액','거래후예수금','거래후잔고수량','이자금액','거래발생수수료','세금합계','상대고객성명','적요코드한글약명','의뢰인성명','거래후외화예수금','실거래일자'];
const row=o=>NAMU_TRADE.map(h=>o[h]??'');
test('기본 패턴: 나무 거래내역 형식을 알아보고, 패턴으로 바꾼 결과가 자동 인식과 같다',()=>{
 const {P,B}=load();
 const rows=[NAMU_TRADE,row({'거래일자':'2026.03.02','종목한글명':'가짜종목','종목코드':'900001','거래수량':'10','거래금액':'100,000','정산금액':'100,015','거래발생수수료':'15','적요코드한글약명':'장내매수'}),
  row({'거래일자':'2026.03.05','종목한글명':'가짜종목','종목코드':'A900001','거래금액':'3,500','정산금액':'3,000','적요코드한글약명':'배당금입금'}),row({'거래일자':'2026.03.06','적요코드한글약명':'이체출금','거래금액':'200,000'})];
 const d=P.detect(rows);assert.equal(d[0].pattern.id,'b-nh-namu-trade');
 const auto=B.convert(rows,{account:'isa'}),viaPattern=B.convert(rows,{account:'isa',pattern:d[0].pattern});
 eq((viaPattern.table.rows),auto.table.rows);assert.equal(auto.stats.trades,1);
 const cash=B.cashEvents(rows,{pattern:d[0].pattern});eq((cash.events.map(e=>e.kind)),['dividend','withdraw']);assert.equal(cash.events[0].amount,3000);
});

test('처음 보는 형식: 열을 짝지은 패턴을 저장하면 다음부터 자동 인식, 적요 규칙도 적용',()=>{
 const {P,B,store}=load();
 const H=['일자','내용','코드','주수','금액'],rows=[['가짜증권 거래목록'],H,['2026-04-01','현금매수','900001','3','30000'],['2026-04-02','현금매도','900001','1','12000'],['2026-04-03','분배','900001','','500']];
 assert.equal(P.detect(rows).length,0);
 const g=P.guess(rows);assert.equal(g.at,1);assert.ok(g.sideLabels.includes('현금매수'));
 const saved=P.upsert({kind:'file',type:'trade',broker:'가짜증권',title:'가짜 거래목록',headers:g.headers,map:{date:'일자',side:'내용',code:'코드',qty:'주수',gross:'금액'},rules:{'현금매수':'BUY','현금매도':'SELL','분배':'distribution'},accountIds:['ext-1']});
 assert.match(saved.id,/^u-/);assert.ok(store.get(P.LOCAL_KEY).includes('현금매수'));assert.ok(!store.get(P.LOCAL_KEY).includes('30000'));
 const d=P.detect(rows);assert.equal(d[0].pattern.id,saved.id);
 const t=B.convert(rows,{account:'gen',pattern:d[0].pattern});assert.equal(t.stats.trades,2);eq((t.table.rows.map(r=>r[4])),['BUY','SELL']);
 eq((B.cashEvents(rows,{pattern:d[0].pattern}).events.map(e=>e.kind)),['distribution']);
 assert.throws(()=>P.upsert({kind:'file',type:'trade',headers:H,map:{date:'일자'}}),/빠졌/);
});

test('패턴 정리: 실제 값처럼 보이는 것과 수식은 버리고, 이미지는 정해진 머리글 단어만 남긴다',()=>{
 const {P}=load();
 const c=P.clean({kind:'file',type:'trade',headers:['일자','=SUM(1)','12345','구분','수량','금액'],map:{date:'일자',side:'구분',qty:'수량',gross:'금액'},rules:{'=x':'BUY','매수':'PAY','현금매수':'BUY'}});
 eq((c.headers),['일자','구분','수량','금액']);eq((JSON.parse(JSON.stringify(c.rules))),{'현금매수':'BUY'});
 const img=P.clean({kind:'image',type:'hold',words:['종목명','수량','삼성전자우','010-1234','ISA']});eq((img.words),['종목명','수량','ISA']);
 eq((P.imageWords('나무 ISA 종목명 보유수량 평균단가 가짜종목 1,000')),['종목명','종목','수량','보유수량','평균단가','ISA','나무']);
});

test('계좌 자동 매칭: 하나로 좁혀질 때만 고르고, 여럿이면 후보만 준다',()=>{
 const {P}=load();
 const accounts=[{id:'ext-isa',type:'ISA',broker:'NH투자증권'},{id:'ext-pen',type:'PENSION',broker:'NH투자증권'},{id:'ext-irp',type:'IRP',broker:'NH투자증권'},{id:'ext-toss',type:'GENERAL',broker:'토스증권'}];
 assert.equal(P.suggestAccount({fileName:'나무_ISA_잔고.csv',accounts}).id,'ext-isa');
 assert.equal(P.suggestAccount({fileName:'퇴직연금 거래.csv',accounts}).id,'ext-irp');
 assert.equal(P.suggestAccount({fileName:'연금저축.csv',accounts}).id,'ext-pen');
 const saved=[{accountId:'ext-pen',code:'900001'},{accountId:'ext-pen',code:'900002'},{accountId:'ext-isa',code:'900009'}];
 assert.equal(P.suggestAccount({fileName:'잔고.csv',holdings:[{code:'900001'},{code:'900002'}],savedHoldings:saved,accounts}).id,'ext-pen');
 const tie=P.suggestAccount({fileName:'a.csv',pattern:{accountIds:['ext-isa','ext-irp']},accounts});assert.equal(tie.id,null);
 assert.equal(P.suggestAccount({fileName:'x.csv',accounts}).id,null);
});

test('기본 패턴을 여러 계좌에서 쓰면 사본 하나에 계좌가 모이고, 형식만으로는 한 계좌를 고르지 않는다',()=>{
 const {P}=load();const base=P.BUILTIN[0];
 const a=P.remember(base,'ext-isa'),b=P.remember(base,'ext-irp');
 assert.equal(a.id,b.id);eq(b.accountIds,['ext-irp','ext-isa']);
 assert.equal(P.list().filter(x=>!x.builtin).length,1);
 const accounts=[{id:'ext-isa',type:'ISA',broker:'NH'},{id:'ext-irp',type:'IRP',broker:'NH'}];
 assert.equal(P.suggestAccount({fileName:'거래.csv',pattern:b,accounts}).id,null);
});

test('같은 날 사고판 거래: 시각이 없으면 매수를 먼저 계산해 손익이 0이 되거나 판 주식이 남지 않는다',()=>{
 const {C}=load();
 // 매도를 먼저 받아도(파일이 최신순인 경우) 같은 날 매수를 먼저 계산한다. id 순서도 매도가 앞서게 만든다.
 const trades=[T('xf:ext-a:0sell','2026-04-01','SELL',10,'110000','100','200'),T('xf:ext-a:9buy','2026-04-01','BUY',10,'100000','100')];
 const r=C.realize(trades);
 eq(r.map(x=>x.t.side),['BUY','SELL']);
 assert.equal(r[1].unknown,0);assert.equal(Math.round(r[1].realized),110000-100-200-100000-100);
 // 다음 날 다시 사고팔아도 앞의 단타가 남긴 수량이 없어 원가가 섞이지 않는다.
 const more=C.realize([...trades,T('xf:ext-a:5','2026-04-02','BUY',1,'10000'),T('xf:ext-a:6','2026-04-02','SELL',1,'12000')]);
 assert.equal(Math.round(more[3].realized),2000);
 // 체결 시각이 있으면 시각 순서를 지킨다(먼저 판 뒤 다시 산 경우).
 const timed=C.realize([T('xf:ext-a:b0','2026-04-01','BUY',5,'50000'),Object.assign(T('xf:ext-a:b1','2026-04-03','BUY',5,'60000'),{time:2}),Object.assign(T('xf:ext-a:s1','2026-04-03','SELL',5,'70000'),{time:1})]);
 eq(timed.map(x=>x.t.side),['BUY','SELL','BUY']);assert.equal(Math.round(timed[1].realized),20000);
 const f=C.flows({trades,events:[]});assert.equal(Math.round(f.total.KRW.realized),110000-100-200-100000-100);assert.equal(f.total.KRW.unknownSells,0);
});

test('대체입금·대체출금·정산 줄은 입출금으로, 취소·정정만 취소로 본다',()=>{
 const {B}=load();
 const rows=[['거래일자','거래종류','종목코드','종목명','거래수량','거래단가','거래금액','수수료','제세금','정산금액'],
  ['2026.05.01','대체입금','','','','','300,000','','','300,000'],['2026.05.02','대체출금','','','','','50,000','','','50,000'],
  ['2026.05.03','장내매수','A900001','합성종목','1','10,000','10,000','0','0','10,000'],['2026.05.04','매수취소','A900001','합성종목','1','10,000','10,000','0','0','0'],
  ['2026.05.05','입금정정','','','','','1,000','','','1,000']];
 const t=B.convert(rows,{account:'gen',now:Date.UTC(2027,0,1)});
 assert.equal(t.stats.trades,1);assert.equal(t.stats.cancel,2);assert.equal(t.stats.nonTrade,2);
 const c=B.cashEvents(rows);eq(c.events.map(e=>[e.kind,e.amount]),[['deposit',300000],['withdraw',50000]]);
});

test('같은 증권사 파일을 새 계좌에 처음 넣을 때: 형식만 같다고 다른 계좌 경고를 띄우지 않는다',()=>{
 const {P}=load();const base=P.BUILTIN[0];
 const used=P.remember(base,'ext-old');
 const accounts=[{id:'ext-old',type:'PENSION',broker:'NH'},{id:'ext-new',type:'ISA',broker:'NH'}];
 const s=P.suggestAccount({fileName:'거래내역.csv',pattern:used,accounts,current:'ext-new'});
 assert.equal(s.against,false);
 // 파일 이름이 다른 계좌 종류를 가리키면 그때는 알려 준다.
 const t=P.suggestAccount({fileName:'연금저축_거래내역.csv',pattern:used,accounts,current:'ext-new'});
 assert.equal(t.against,true);eq(t.better,['ext-old']);
 // 지금 계좌도 같은 근거가 있으면(같은 종류) 경고하지 않는다.
 const same=[{id:'ext-old',type:'PENSION',broker:'NH'},{id:'ext-new2',type:'PENSION',broker:'NH'}];
 assert.equal(P.suggestAccount({fileName:'연금저축.csv',pattern:used,accounts:same,current:'ext-new2'}).against,false);
});

test('종목코드가 없는 배당 줄은 적요에 종목명을 붙이고 id는 그대로다',()=>{
 const {C}=load();
 const ev=[{date:'2026-06-01',kind:'dividend',label:'배당금',name:'합성배당주',amount:1200}];
 const a=C.toRows(ev,'xf:ext-abc').rows[0],b=C.toRows([{...ev[0],name:''}],'xf:ext-abc').rows[0];
 assert.equal(a.label,'배당금 · 합성배당주');assert.equal(a.id,b.id);
 assert.equal(C.toRows([{...ev[0],code:'900001'}],'xf:ext-abc').rows[0].label,'배당금');
});
