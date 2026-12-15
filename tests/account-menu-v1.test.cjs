'use strict';
// 내 계좌관리 메뉴 개편(등록·매매내역 조회) 순수 함수 시험. 합성 자료만 쓴다.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function load(files,extra={}){
 const ctx={console,setTimeout,clearTimeout,Date,Map,Set,BigInt,Promise,...extra};ctx.globalThis=ctx;ctx.window=ctx;
 vm.createContext(ctx);for(const f of files)vm.runInContext(fs.readFileSync(f,'utf8'),ctx,{filename:f});return ctx;
}
const synthMaster={byCode:new Map([['900001',{code:'900001',name:'합성전자'}],['900002',{code:'900002',name:'합성 바이오'}]])};
test('등록: 계좌 → 매매 장부 접두어(NH ISA·IRP는 기존 NH 장부, 그 밖은 계좌 목록 id)',()=>{
 const c=load(['js/account-register-v1.js'],{document:{}});const R=c.MYInvestAccountRegisterV1;
 assert.deepEqual({...R.bookFor({id:'ext-abcdefgh',broker:'NH나무증권',accountType:'ISA'})},{nh:'isa'});
 assert.deepEqual({...R.bookFor({id:'legacy-IRP',broker:'',accountType:'IRP'})},{nh:'irp'});
 assert.deepEqual({...R.bookFor({id:'ext-abcdefgh',broker:'합성증권',accountType:'ISA'})},{x:'ext-abcdefgh'});
 assert.deepEqual({...R.bookFor({id:'legacy-PENSION',broker:'',accountType:'PENSION'})},{x:'legacy-PENSION'});
 assert.equal(R.rewrite('nhf:gen:20261201:abc:1',{x:'ext-abcdefgh'},'f'),'xf:ext-abcdefgh:20261201:abc:1');
 assert.equal(R.rewrite('nhi:isa:20261201:abc:1',{nh:'isa'},'i'),'nhi:isa:20261201:abc:1');
});
test('등록: 금액·종목·입력 검사',()=>{
 const c=load(['js/account-register-v1.js'],{document:{},EXT_MASTER:synthMaster});const R=c.MYInvestAccountRegisterV1;
 assert.equal(R.minor('1,234,000','KRW'),'1234000');assert.equal(R.minor('12.5','USD'),'1250');assert.equal(R.minor('1.234','USD'),undefined);assert.equal(R.minor('','KRW'),null);
 assert.deepEqual({...R.resolveStock('합성 전자')},{listing:'KR:900001',currency:'KRW'});
 assert.deepEqual({...R.resolveStock('A900002')},{listing:'KR:900002',currency:'KRW'});
 assert.equal(R.resolveStock('999999'),null);// 마스터에 없는 코드는 추측하지 않는다
 assert.deepEqual({...R.resolveStock('qqq')},{listing:'US:QQQ',currency:'USD'});
 const ok={date:'2026-12-01',listing:'KR:900001',currency:'KRW',side:'BUY',qty:'10',gross:'100000',fee:'',tax:''};
 assert.deepEqual([...R.tradeErrors(ok)],[]);
 assert.deepEqual([...R.tradeErrors({...ok,qty:'0',gross:'',listing:''})],['종목','수량','금액']);
 assert.deepEqual([...R.tradeErrors({...ok,date:'2999-01-01'})],['미래 날짜']);
 const row=R.toLedger({...ok,id:'nhm:gen:20261201:00000000:1'});
 assert.equal(row.at,Date.parse('2026-12-01T00:00:00+09:00'));assert.equal(row.quantity,10);assert.equal(row.grossMinor,'100000');assert.equal(row.feeMinor,null);
});
test('원장: 새 접두어 장부 판별과 다른 경로 중복 상태',()=>{
 const c=load(['js/trade-ledger-v1.js'],{document:{},localStorage:{getItem:()=>null}});const L=c.MYInvestTradeLedgerV1;
 assert.equal(L.bookOf('nhm:isa:20261201:x:1').book,'nh-isa');
 assert.equal(L.bookOf('xf:ext-abcdefgh:20261201:x:1').book,'x-ext-abcdefgh');
 const at=Date.parse('2026-12-01T10:00:00+09:00');
 const saved=[{id:'nhf:isa:1',at,listingId:'KR:900001',currency:'KRW',side:'BUY',quantity:10,grossMinor:'100000'}];
 const dup={id:'nhm:isa:20261201:a:1',at:Date.parse('2026-12-01T00:00:00+09:00'),listingId:'KR:900001',currency:'KRW',side:'BUY',quantity:10,grossMinor:'100500'};
 const conflict={...dup,id:'nhm:isa:20261201:b:1',quantity:7};
 const other={...dup,id:'xm:ext-abcdefgh:20261201:c:1'};// 다른 계좌 장부는 비교 대상이 아님
 const r=L.crossDedupe([dup,other],saved);
 assert.equal(r.status.get(dup).kind,'dup');assert.equal(r.status.has(other),false);assert.deepEqual([...r.rows.map(x=>x.id)],[other.id]);
 const q=L.crossDedupe([conflict],saved).status.get(conflict);
 assert.equal(q.kind,'conflict');assert.equal(q.existingQty,10);
});
test('매매내역 조회: 기간·계좌·매수매도·이름 필터와 단가',()=>{
 const c=load(['js/account-trades-view-v1.js'],{document:{},EXT_MASTER:synthMaster,MYInvestBrokerTradeFileV1:{accountOf:id=>id.startsWith('nhf:isa')?'ISA':'일반종합'}});
 const V=c.MYInvestAccountTradesViewV1,now=Date.parse('2026-12-14T12:00:00+09:00'),day=86400000;
 const t=(id,ago,side,listing,q,g)=>({id,at:now-ago*day,listingId:listing,currency:'KRW',side,quantity:q,grossMinor:g});
 const rows=[t('nh:1',2,'BUY','KR:900001',10,'100000'),t('nhf:isa:2',20,'SELL','KR:900002',3,'31000'),t('nh:3',200,'BUY','KR:900002',1,'9000')];
 assert.deepEqual([...V.filter(rows,{period:'1w'},now).map(x=>x.id)],['nh:1']);
 assert.deepEqual([...V.filter(rows,{period:'1m'},now).map(x=>x.id)],['nh:1','nhf:isa:2']);
 assert.deepEqual([...V.filter(rows,{period:'all',account:'ISA'},now).map(x=>x.id)],['nhf:isa:2']);
 assert.deepEqual([...V.filter(rows,{period:'all',side:'BUY',query:'합성바이오'},now).map(x=>x.id)],['nh:3']);
 assert.equal(V.unitPrice(rows[1]),31000/3);
 assert.equal(V.money('1250','USD'),12.5);assert.equal(V.stockName('KR:900001'),'합성전자');
 assert.equal(V.since('ytd',now),Date.parse('2026-01-01T00:00:00+09:00'));
});
test('메뉴: 새 하위 주소와 예전 주소가 모두 열린다',()=>{
 const src=fs.readFileSync('js/app-router.js','utf8'),c=load([],{});vm.runInContext(src,c);
 const R=c.MYInvestAppRouter||c.AppRouter||Object.values(c).find(v=>v&&v.accountTabs);
 for(const tab of ['overview','holdings','trades','register','settings','nh','special','ocr','analysis'])assert.ok(R.accountTabs.includes(tab),tab);
 const page=fs.readFileSync('js/page-accounts.js','utf8');
 assert.match(page,/\['overview','한눈에'\],\['holdings','보유종목'\],\['trades','매매내역'\],\['register','등록'\],\['settings','⚙ 설정'\]/);
});
// 작은 가짜 DOM: 브라우저 시험을 못 돌리는 환경에서 화면 생성·입력·저장 흐름이 예외 없이 도는지 확인한다.
class FakeEl{
 constructor(tag){this.nodeType=1;this.tagName=String(tag).toUpperCase();this.children=[];this.listeners={};this.attrs={};this.dataset={};this.style={};this.className='';this._text='';this.value='';this.hidden=false;this.disabled=false;this.checked=false;this.open=false}
 set textContent(v){this._text=String(v);this.children=[]}get textContent(){return this._text+this.children.map(c=>c.textContent).join('')}
 append(...xs){for(const x of xs)this.children.push(typeof x==='string'?Object.assign(new FakeEl('#text'),{_text:x}):x)}
 prepend(...xs){this.children.unshift(...xs)}replaceChildren(...xs){this.children=[];this.append(...xs)}
 setAttribute(k,v){this.attrs[k]=String(v)}getAttribute(k){return this.attrs[k]??null}removeAttribute(k){delete this.attrs[k]}
 addEventListener(t,f){(this.listeners[t]||=[]).push(f)}fire(t){for(const f of this.listeners[t]||[])f({target:this})}
 all(){return [this,...this.children.flatMap(c=>c.all?c.all():[])]}
 find(pred){return this.all().find(pred)}
}
const fakeDoc={createElement:t=>new FakeEl(t)};
const tick=()=>new Promise(r=>setTimeout(r,0));
test('등록 화면: 계좌 고르기 → 매매 한 줄 직접 입력 → 저장 한 번',async()=>{
 const saved=[];let savedOpts=null;
 const ledger={trades:async()=>({trades:saved.map(x=>({...x})),truncated:false}),crossDedupe:(rows)=>({rows,duplicates:0,conflicts:[],status:new Map()}),save:async(rows,progress,opts)=>{saved.push(...rows);savedOpts=opts;return {added:rows.length,skipped:0,crossSkipped:0,conflicts:[]}},mountPanel:()=>({refresh(){},destroy(){}})};
 const store={};
 const c=load(['js/external_core.js','js/account-register-v1.js'],{document:fakeDoc,EXT_MASTER:synthMaster,EXT_ASSETS:[],EXT_SAVED_ROWS:[],LS:()=>'synthetic-session',
  localStorage:{getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=v}},location:{hash:''},MYInvestTradeLedgerV1:ledger,
  ExternalAccountUI:{list:()=>[{id:'ext-synthacct1',broker:'합성증권',accountName:'합성 연금',accountType:'PENSION'}],setTarget(){}}});
 const host=new FakeEl('div'),ui=c.MYInvestAccountRegisterV1.create({host,context:{authenticated:()=>true}});
 const chip=host.find(n=>n.tagName==='BUTTON'&&n.textContent==='합성증권 · 합성 연금 · 연금저축');assert.ok(chip,'계좌 칩');chip.fire('click');
 assert.equal(store.myinvest_register_account_v1,'ext-synthacct1');
 host.find(n=>n.tagName==='BUTTON'&&n.textContent==='+ 매매 한 줄 직접 입력').fire('click');
 const field=label=>host.find(n=>n.tagName==='LABEL'&&n._text.startsWith(label)).children.find(x=>x.tagName==='INPUT');
 const set=(label,v)=>{const i=field(label);i.value=v;i.fire('change')};
 set('날짜','2026-12-01');set('종목','합성전자');set('수량','10');set('거래금액','100000');
 const bar=()=>host.find(n=>n.tagName==='P'&&/매매 1건|저장할 변경/.test(n.textContent));
 assert.match(bar().textContent,/매매 1건/);
 host.find(n=>n.tagName==='BUTTON'&&n.textContent==='저장').fire('click');await tick();await tick();
 assert.equal(saved.length,1);assert.match(saved[0].id,/^xm:ext-synthacct1:20261201:[0-9a-f]{8}:1$/);assert.equal(saved[0].listingId,'KR:900001');
 assert.deepEqual([...savedOpts.force],[]);
 assert.match(host.textContent,/저장 완료/);assert.match(host.textContent,/합계: 읽음 1건 · 저장 1건 · 건너뜀 0건 · 오류 0건/);assert.match(host.textContent,/· 매수: 읽음 1 · 저장 1 · 건너뜀 0 · 오류 0/);
 assert.match(host.textContent,/서버에서 다시 읽어 확인/);assert.ok(host.find(n=>n.tagName==='BUTTON'&&n.textContent==='매매내역 보기'),'조회 화면으로 가는 버튼');
 ui.destroy();
});
test('매매내역 화면: 불러온 뒤 필터를 바꿔도 다시 조회하지 않고 비우지 않는다',async()=>{
 let calls=0;const now=Date.parse('2026-12-14T12:00:00+09:00');
 const ledger={source:{subscribe:()=>()=>{}},trades:async()=>{calls++;return {trades:[{id:'nh:1',at:now-86400000,listingId:'KR:900001',currency:'KRW',side:'BUY',quantity:4,grossMinor:'40000',feeMinor:'10',taxMinor:null}],truncated:false}}};
 const c=load(['js/account-list-v1.js','js/account-trades-view-v1.js'],{document:fakeDoc,EXT_MASTER:synthMaster,LS:()=>'synthetic-session'});
 const host=new FakeEl('div'),v=c.MYInvestAccountTradesViewV1.create({host,context:{authenticated:()=>true},ledger,now:()=>now});
 await tick();await tick();
 assert.match(host.textContent,/합성전자/);assert.match(host.textContent,/4주/);assert.match(host.textContent,/10,000원/);
 host.find(n=>n.tagName==='BUTTON'&&n.textContent==='매도').fire('click');
 assert.doesNotMatch(host.textContent,/합성전자매수/);assert.equal(calls,1);
 host.find(n=>n.tagName==='BUTTON'&&n.textContent==='매수·매도').fire('click');assert.match(host.textContent,/합성전자/);
 v.destroy();
});
test('계좌 구분: NH 연금저축·토스 일반은 NH 일반 자동 수신분과 다른 장부로 저장된다',()=>{
 const c=load(['js/account-register-v1.js'],{document:{}});const R=c.MYInvestAccountRegisterV1;
 const pension=R.bookFor({id:'ext-nhpension1',broker:'NH투자증권',accountType:'PENSION'});
 assert.deepEqual({...pension},{x:'ext-nhpension1'});
 assert.deepEqual({...R.bookFor({id:'ext-nhisa0001',broker:'NH투자증권',accountType:'ISA'})},{nh:'isa'});
 assert.deepEqual({...R.bookFor({id:'ext-toss00001',broker:'토스증권',accountType:'GENERAL'})},{toss:true});
 assert.equal(R.rewrite('nhf:gen:20261201:abc:1',{toss:true},'f'),'tossf:20261201:abc:1');
 assert.equal(R.prefix({toss:true},'m'),'tossm');assert.equal(R.prefix(pension,'f'),'xf:ext-nhpension1');
 const L=load(['js/trade-ledger-v1.js'],{document:{},localStorage:{getItem:()=>null}}).MYInvestTradeLedgerV1;
 assert.equal(L.bookOf('tossf:20261201:abc:1').book,'toss');assert.equal(L.bookOf('toss:20261201:abc:1').book,'toss');
 const at=Date.parse('2026-12-01T10:00:00+09:00');
 const nhAuto={id:'nh:20261201:1',at,listingId:'KR:900001',currency:'KRW',side:'BUY',quantity:10,grossMinor:'100000'};
 const pensionRow={...nhAuto,id:'xf:ext-nhpension1:20261201:a:1'};// 같은 날·같은 종목이라도 연금저축 계좌는 따로 저장
 const r=L.crossDedupe([pensionRow],[nhAuto]);assert.equal(r.status.has(pensionRow),false);assert.equal(r.rows.length,1);
 const tossFile={...nhAuto,id:'tossf:20261201:b:1'},tossApi={...nhAuto,id:'toss:20261201:c:1'};// 토스 파일과 토스 자동 수신은 같은 거래로 본다
 assert.equal(L.crossDedupe([tossFile],[tossApi]).status.get(tossFile).kind,'dup');
 assert.equal(L.crossDedupe([tossFile],[nhAuto]).status.has(tossFile),false);
 const B=load(['js/broker-trade-file-v1.js'],{document:{},ExternalAccountUI:{list:()=>[{id:'ext-nhpension1',broker:'NH투자증권',accountName:'연금저축',accountType:'PENSION'}]}}).MYInvestBrokerTradeFileV1;
 assert.equal(B.accountOf(pensionRow.id),'NH투자증권 · 연금저축');assert.equal(B.accountOf(nhAuto.id),'NH 일반');assert.equal(B.accountOf(tossFile.id),'토스 일반');
});
test('등록 화면: 계좌 추가에서 NH·연금저축을 골라 바로 그 계좌로 저장한다(NH 일반은 고를 수 없음)',async()=>{
 const saved=[],accounts=[],added=[];
 const ledger={trades:async()=>({trades:[],truncated:false}),crossDedupe:(rows)=>({rows,duplicates:0,conflicts:[],status:new Map()}),save:async(rows)=>{saved.push(...rows);return {added:rows.length,skipped:0,crossSkipped:0,conflicts:[]}},mountPanel:()=>({refresh(){},destroy(){}})};
 const store={};
 const UI={list:()=>accounts.map(x=>({...x})),setTarget(){},addAccount:async a=>{added.push(a);const row={id:'ext-nhpension1',...a};accounts.push(row);return row}};
 const c=load(['js/external_core.js','js/account-register-v1.js'],{document:fakeDoc,EXT_MASTER:synthMaster,EXT_ASSETS:[],EXT_SAVED_ROWS:[],LS:()=>'synthetic-session',
  localStorage:{getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=v}},location:{hash:''},MYInvestTradeLedgerV1:ledger,ExternalAccountUI:UI});
 const host=new FakeEl('div'),ui=c.MYInvestAccountRegisterV1.create({host,context:{authenticated:()=>true}});
 const button=text=>host.find(n=>n.tagName==='BUTTON'&&n.textContent===text);
 button('+ 계좌 추가').fire('click');
 assert.ok(button('NH투자증권')&&button('토스증권')&&button('기타 증권사'),'증권사 선택');
 assert.equal(button('NH투자증권').getAttribute('aria-pressed'),'true');
 assert.equal(button('일반').disabled,true,'NH 일반은 자동 수신이라 고를 수 없음');
 button('연금저축').fire('click');assert.equal(button('연금저축').getAttribute('aria-pressed'),'true');
 button('이 계좌 추가').fire('click');await tick();await tick();
 assert.deepEqual(added.map(x=>({...x})),[{broker:'NH투자증권',accountName:'연금저축',accountType:'PENSION',allowSameType:false}]);
 assert.equal(store.myinvest_register_account_v1,'ext-nhpension1');
 assert.equal(button('NH투자증권 · 연금저축').getAttribute('aria-pressed'),'true');
 // 토스를 고르면 일반도 고를 수 있다.
 button('+ 계좌 추가').fire('click');button('토스증권').fire('click');assert.equal(button('일반').disabled,false);button('+ 계좌 추가')?.fire?.('click');
 button('계좌 추가 닫기')?.fire('click');
 host.find(n=>n.tagName==='BUTTON'&&n.textContent==='+ 매매 한 줄 직접 입력').fire('click');
 const field=label=>host.find(n=>n.tagName==='LABEL'&&n._text.startsWith(label)).children.find(x=>x.tagName==='INPUT');
 const set=(label,v)=>{const i=field(label);i.value=v;i.fire('change')};
 set('날짜','2026-12-01');set('종목','합성전자');set('수량','3');set('거래금액','30000');
 button('저장').fire('click');await tick();await tick();
 assert.equal(saved.length,1);assert.match(saved[0].id,/^xm:ext-nhpension1:20261201:[0-9a-f]{8}:1$/);
 ui.destroy();
});
test('등록 화면: 합성 거래내역 파일 → 위쪽 알림에 조회된 기간·유형별 건수, 저장 뒤 서버 재확인 결과', async()=>{
 // 가짜 값만 쓴다(실제 계좌 자료 아님).
 const H=['거래일자','종목한글명','종목코드','거래수량','거래단가','거래금액','정산금액','거래후예수금','거래후잔고수량','이자금액','거래발생수수료','세금합계','상대고객성명','적요코드한글약명','의뢰인성명','거래후외화예수금','실거래일자'];
 const row=o=>H.map(h=>o[h]??'').join(',');
 const csv=[H.join(','),row({'거래일자':'2026.03.02','종목한글명':'합성전자','종목코드':'900001','거래수량':'10','거래단가':'10000','거래금액':'100000','정산금액':'100015','거래발생수수료':'15','적요코드한글약명':'장내매수'}),
  row({'거래일자':'2026.03.09','종목한글명':'합성전자','종목코드':'900001','거래수량':'4','거래단가':'11000','거래금액':'44000','정산금액':'43990','거래발생수수료':'10','적요코드한글약명':'장내매도'}),
  row({'거래일자':'2026.03.05','종목한글명':'합성전자','종목코드':'A900001','거래금액':'3500','정산금액':'3000','적요코드한글약명':'배당금입금'}),
  row({'거래일자':'2026.03.06','적요코드한글약명':'이체입금','거래금액':'200000'})].join('\n');
 const bytes=new TextEncoder().encode(csv),file={name:'합성_거래내역.csv',type:'text/csv',size:bytes.length,arrayBuffer:async()=>bytes.buffer};
 const saved=[],cashSaved=[],store={};
 const ledger={trades:async()=>({trades:saved.map(x=>({...x})),truncated:false}),crossDedupe:(rows)=>({rows,duplicates:0,conflicts:[],status:new Map()}),save:async(rows)=>{saved.push(...rows);return {added:rows.length,skipped:0,crossSkipped:0,conflicts:[]}},mountPanel:()=>({refresh(){},destroy(){}}),bookOf:id=>{const m=/^x[fim]:([A-Za-z0-9-]+):/.exec(id);return m?{book:'x-'+m[1]}:null}};
 const post=async(action,body)=>{
  if(action==='cashLedgerState')return {success:true,revision:'r0'};
  if(action==='cashLedgerSave'){cashSaved.push(...body.events);return {success:true,added:body.events.length,skipped:0,revision:'r1',importId:'cim-1'}}
  if(action==='cashLedgerAll')return {success:true,events:cashSaved.map(x=>({...x}))};
  if(action==='importPatternsRead')return {success:true,revision:'none',patterns:[]};
  return {success:true}};
 const c=load(['js/external_core.js','js/broker-trade-file-v1.js','js/import-patterns-v1.js','js/cash-ledger-v1.js','js/account-register-v1.js'],{document:fakeDoc,EXT_MASTER:synthMaster,EXT_ASSETS:[],EXT_SAVED_ROWS:[],LS:()=>'synthetic-session',extPost:post,TextDecoder,TextEncoder,Uint8Array,
  localStorage:{getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=v}},location:{hash:''},MYInvestTradeLedgerV1:ledger,
  ExternalAccountUI:{list:()=>[{id:'ext-synthacct1',broker:'NH투자증권',accountName:'합성 연금',accountType:'PENSION'}],setTarget(){}}});
 const host=new FakeEl('div'),ui=c.MYInvestAccountRegisterV1.create({host,context:{authenticated:()=>true}});
 host.find(n=>n.tagName==='BUTTON'&&n.textContent==='NH투자증권 · 합성 연금 · 연금저축').fire('click');
 const input=host.find(n=>n.tagName==='INPUT'&&n.type==='file');input.files=[file];input.fire('change');
 for(let i=0;i<20;i++)await tick();
 const note=()=>host.find(n=>n.className&&/^reg-note/.test(n.className));
 const text=note().textContent;
 assert.match(text,/읽기 완료/);assert.match(text,/조회된 기간 2026-03-02 ~ 2026-03-09 \(파일 속 거래 날짜\)/);
 assert.match(text,/합계: 읽은 4건/);assert.match(text,/· 매수 1건/);assert.match(text,/· 매도 1건/);assert.match(text,/· 배당금 1건/);assert.match(text,/· 입금 1건/);
 assert.doesNotMatch(text,/· 출금|· 이자/,'0건 유형은 숨김');
 note().find(n=>n.tagName==='BUTTON'&&n.textContent==='지금 저장').fire('click');
 for(let i=0;i<20;i++)await tick();
 const done=note().textContent;
 assert.match(done,/저장 완료/);assert.match(done,/합계: 읽음 4건 · 저장 4건 · 건너뜀 0건 · 오류 0건/);
 assert.match(done,/· 매도: 읽음 1 · 저장 1 · 건너뜀 0 · 오류 0/);assert.match(done,/· 배당금: 읽음 1 · 저장 1/);
 assert.match(done,/서버에서 다시 읽어 확인: .*매매 총 2건.*입출금·배당 2건 확인/);
 assert.equal(saved.length,2);assert.equal(cashSaved.length,2);
 assert.ok(cashSaved.every(x=>!('name' in x)),'이름 값은 서버로 보내지 않음');
 ui.destroy();
});

test('폰 입력: 칸에 커서가 있는 동안은 다시 그리지 않아 다음 칸이 사라지지 않고, 칸 밖으로 나가면 한 번 다시 그린다',async()=>{
 class El extends FakeEl{contains(x){return this.all().includes(x)}matches(){return this.tagName==='INPUT'&&this.type!=='file'&&this.type!=='checkbox'||this.tagName==='SELECT'}}
 const doc={createElement:t=>new El(t),activeElement:null};
 const ledger={trades:async()=>({trades:[],truncated:false}),crossDedupe:(rows)=>({rows,duplicates:0,conflicts:[],status:new Map()}),save:async()=>({added:0,skipped:0})};
 const c=load(['js/external_core.js','js/account-register-v1.js'],{document:doc,EXT_MASTER:synthMaster,EXT_ASSETS:[],EXT_SAVED_ROWS:[],LS:()=>'synthetic-session',
  localStorage:{getItem:()=>null,setItem(){}},location:{hash:''},MYInvestTradeLedgerV1:ledger,
  ExternalAccountUI:{list:()=>[{id:'ext-synthacct1',broker:'합성증권',accountName:'합성 연금',accountType:'PENSION'}],setTarget(){}}});
 const host=new El('div'),ui=c.MYInvestAccountRegisterV1.create({host,context:{authenticated:()=>true}});
 host.find(n=>n.tagName==='BUTTON'&&n.textContent==='합성증권 · 합성 연금 · 연금저축').fire('click');
 host.find(n=>n.tagName==='BUTTON'&&n.textContent==='+ 매매 한 줄 직접 입력').fire('click');
 const field=label=>host.find(n=>n.tagName==='LABEL'&&n._text.startsWith(label)).children.find(x=>x.tagName==='INPUT');
 const qty=field('수량'),gross=field('거래금액');
 doc.activeElement=qty;qty.value='10';qty.fire('change');
 doc.activeElement=gross;assert.equal(field('거래금액'),gross,'다음 칸이 그대로 남아 있어야 해요');
 gross.value='100000';gross.fire('change');assert.equal(field('수량'),qty);
 doc.activeElement=null;host.fire('focusout');await tick();
 assert.notEqual(field('수량'),qty,'칸 밖으로 나가면 다시 그려요');assert.equal(field('수량').value,'10');
 ui.destroy();
});
