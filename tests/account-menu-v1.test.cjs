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
 constructor(tag){this.tagName=String(tag).toUpperCase();this.children=[];this.listeners={};this.attrs={};this.dataset={};this.style={};this.className='';this._text='';this.value='';this.hidden=false;this.disabled=false;this.checked=false;this.open=false}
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
 const ledger={trades:async()=>({trades:[],truncated:false}),crossDedupe:(rows)=>({rows,duplicates:0,conflicts:[],status:new Map()}),save:async(rows,progress,opts)=>{saved.push(...rows);savedOpts=opts;return {added:rows.length,skipped:0,crossSkipped:0,conflicts:[]}},mountPanel:()=>({refresh(){},destroy(){}})};
 const store={};
 const c=load(['js/external_core.js','js/account-register-v1.js'],{document:fakeDoc,EXT_MASTER:synthMaster,EXT_ASSETS:[],EXT_SAVED_ROWS:[],LS:()=>'synthetic-session',
  localStorage:{getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=v}},location:{hash:''},MYInvestTradeLedgerV1:ledger,
  ExternalAccountUI:{list:()=>[{id:'ext-synthacct1',broker:'합성증권',accountName:'합성 연금',accountType:'PENSION'}],setTarget(){}}});
 const host=new FakeEl('div'),ui=c.MYInvestAccountRegisterV1.create({host,context:{authenticated:()=>true}});
 const chip=host.find(n=>n.tagName==='BUTTON'&&n.textContent==='합성증권 · 합성 연금');assert.ok(chip,'계좌 칩');chip.fire('click');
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
 assert.match(host.textContent,/매매 1건 저장/);
 ui.destroy();
});
test('매매내역 화면: 불러온 뒤 필터를 바꿔도 다시 조회하지 않고 비우지 않는다',async()=>{
 let calls=0;const now=Date.parse('2026-12-14T12:00:00+09:00');
 const ledger={source:{subscribe:()=>()=>{}},trades:async()=>{calls++;return {trades:[{id:'nh:1',at:now-86400000,listingId:'KR:900001',currency:'KRW',side:'BUY',quantity:4,grossMinor:'40000',feeMinor:'10',taxMinor:null}],truncated:false}}};
 const c=load(['js/account-trades-view-v1.js'],{document:fakeDoc,EXT_MASTER:synthMaster,LS:()=>'synthetic-session'});
 const host=new FakeEl('div'),v=c.MYInvestAccountTradesViewV1.create({host,context:{authenticated:()=>true},ledger,now:()=>now});
 await tick();await tick();
 assert.match(host.textContent,/합성전자/);assert.match(host.textContent,/4주 × 10,000원/);
 host.find(n=>n.tagName==='BUTTON'&&n.textContent==='매도').fire('click');
 assert.doesNotMatch(host.textContent,/합성전자매수/);assert.equal(calls,1);
 host.find(n=>n.tagName==='BUTTON'&&n.textContent==='매수·매도').fire('click');assert.match(host.textContent,/합성전자/);
 v.destroy();
});
