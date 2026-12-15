'use strict';
// 등록 화면에서 카드형 캡처(NH 퇴직연금) 여러 장을 넣는 흐름. 가짜 값만 쓴다(실제 계좌 자료 아님).
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {card,header,A,B,F,cash,instruments}=require('./fixtures/synthetic-pension-cards.cjs');
const core=require('../js/external_core.js');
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
const tick=()=>new Promise(r=>setTimeout(r,0));
function setup(pages){
 const ACCT='ext-irpsynth01',store={},saves=[];
 const ctx={console,setTimeout,clearTimeout,Date,Map,Set,BigInt,Promise,document:{createElement:t=>new FakeEl(t)},LS:()=>'synthetic-session',
  localStorage:{getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=v}},location:{hash:''},EXT_ASSETS:[],EXT_SAVED_ROWS:[],
  MYInvestTradeLedgerV1:{trades:async()=>({trades:[],truncated:false}),crossDedupe:rows=>({rows,duplicates:0,conflicts:[],status:new Map()}),save:async()=>({added:0}),mountPanel:()=>({refresh(){},destroy(){}})},
  ExternalAccountUI:{list:()=>[{id:ACCT,broker:'NH투자증권',accountName:'개인형IRP',accountType:'IRP'}],setTarget(){}},
  MYInvestOcrEngineV1:{recognize:async file=>pages[file.name]},
  ocrImage:async(file,opts)=>opts.firstPass,
  extResolveCodes(){for(const x of ctx.EXT_ASSETS)x.match=ctx.ExternalCore.match(x,ctx.EXT_MASTER)},
  extImportQuiet(rows){const plan=ctx.ExternalCore.merge(ctx.EXT_ASSETS,rows.map(r=>({accountType:r.accountType,code:r.code,name:r.name,quantity:r.quantity,avgPrice:r.avgPrice,source:r.source,accountId:ACCT})));ctx.EXT_ASSETS=plan.rows;ctx.extResolveCodes();return {added:plan.changes.filter(x=>x.kind==='add').length,changed:plan.conflicts.length}},
  editExternal(i,k,v){ctx.EXT_ASSETS[i][k]=ctx.ExternalCore.number(v)},editExternalText(i,k,v){ctx.EXT_ASSETS[i][k]=String(v).trim()},removeExternal(i){ctx.EXT_ASSETS.splice(i,1)},
  showExternalSaveButton(){},saveExternalAssets:async()=>{saves.push(ctx.EXT_ASSETS.map(x=>({...x})));ctx.EXT_SAVED_ROWS=ctx.EXT_ASSETS.map(x=>({...x}));return true},loadExternalAssets:async()=>true,loadExternalMaster:async()=>{}};
 ctx.globalThis=ctx;ctx.window=ctx;vm.createContext(ctx);
 for(const f of ['js/external_core.js','js/account-register-v1.js'])vm.runInContext(fs.readFileSync(f,'utf8'),ctx,{filename:f});
 ctx.EXT_MASTER=ctx.ExternalCore.master({schema:1,source:{name:'synthetic'},instruments});
 const host=new FakeEl('div'),ui=ctx.MYInvestAccountRegisterV1.create({host,context:{authenticated:()=>true}});
 const button=text=>host.find(n=>n.tagName==='BUTTON'&&(typeof text==='string'?n.textContent===text:text.test(n.textContent)));
 (button('NH투자증권 · 개인형IRP · IRP')||button(/개인형IRP/)).fire('click');
 const put=async names=>{const input=host.find(n=>n.tagName==='INPUT'&&n.type==='file');input.files=names.map(name=>({name,type:'image/png',size:1000}));input.fire('change');for(let i=0;i<30;i++)await tick()};
 return {ctx,host,ui,button,put,saves,note:()=>host.find(n=>n.className&&/^reg-note/.test(n.className)).textContent};
}
test('카드형 캡처 두 장: 겹친 종목은 한 번만, 펀드는 1좌 값, 현금성자산은 따로 보여 주고 저장 전 확인표를 띄운다',async()=>{
 const pages={
  'one.png':{text:'퇴직연금 잔고',words:[...header,...card(560,A),...card(1030,B),...card(1500,{...F,cut:'bottom'})]},
  'two.png':{text:'퇴직연금 잔고',words:[...header,...card(380,{...B,cut:'top'}),...card(700,B),...card(1170,F),...cash(1700)]}};
 const t=setup(pages);await t.put(['one.png','two.png']);
 const text=t.note();
 assert.match(text,/캡처 2장에서 카드 3종목을 읽었어요\(겹친 종목 1개는 한 번만 넣었어요\)/);
 assert.match(text,/아래가 잘린 카드 1개는 건너뛰었어요/);assert.match(text,/위가 잘린 카드 1개는 건너뛰었어요/);
 const rows=t.ctx.EXT_ASSETS;assert.equal(rows.length,3);
 assert.deepEqual(rows.map(x=>[x.name,x.code,x.quantity,x.avgPrice]),[['가상테스트 반도체ETF','900010',120,12000],['가상 배당 ETF','900020',3,7000],[F.name,'',2000000,1]]);
 const box=t.host.find(n=>n.tagName==='B'&&/캡처에서 읽은 값 확인/.test(n.textContent));assert.match(box.textContent,/모두 맞음/);
 assert.match(t.host.textContent,/1,000좌당 기준가라 1좌 값\(1원\)으로 넣었어요/);
 assert.match(t.host.textContent,/상장 종목표에 없는 상품\(펀드 등\)이라 코드 없이 저장해요/);
 assert.ok(!t.ctx.EXT_ASSETS.some(x=>x.name==='현금성자산'),'현금성자산은 기본으로 넣지 않음');
 t.button(/^현금성자산 123,456원을 보유 한 줄로 넣기$/).fire('click');
 assert.ok(t.ctx.EXT_ASSETS.some(x=>x.name==='현금성자산'&&x.quantity===1&&x.avgPrice===123456));
 assert.equal(t.button('저장').disabled,false);
 t.button('저장').fire('click');for(let i=0;i<20;i++)await tick();
 assert.equal(t.saves.length,1);assert.ok(t.saves[0].every(x=>!('meta' in x)&&!('observedCode' in x)),'확인용 값은 저장하지 않음');
 t.ui.destroy();
});
test('숫자가 안 맞는 카드는 고치거나 "숫자 맞아요"를 눌러야 저장되고, 흐린 이름은 화면 코드로 맞춘다',async()=>{
 const pages={'one.png':{text:'퇴직연금 잔고',words:[...header,...card(560,{...A,name:'가상데스트 반도체ETF',left:['120','1,260,000원','13,000원']}),...card(1030,B)]}};
 const t=setup(pages);await t.put(['one.png']);
 assert.match(t.note(),/숫자가 서로 맞는지 확인하지 못한 1종목은 아래에서 고치거나 "숫자 맞아요"를 눌러야 저장돼요/);
 assert.match(t.note(),/화면에 적힌 종목코드로 맞출 수 있어요/);
 assert.ok(!t.host.find(n=>n.tagName==='BUTTON'&&n.textContent==='지금 저장'),'확인 전에는 지금 저장 버튼 없음');
 assert.equal(t.button('저장').disabled,true);
 assert.match(t.host.textContent,/캡처 숫자 확인이 필요한 보유 1종목/);
 t.button('화면 코드 900010 · 가상테스트 반도체ETF(으)로 맞추기').fire('click');
 const a=t.ctx.EXT_ASSETS.find(x=>x.code==='900010');assert.ok(a);assert.equal(a.name,'가상테스트 반도체ETF');
 assert.equal(t.button('저장').disabled,true,'코드를 맞춰도 숫자 확인은 따로');
 t.button('숫자 맞아요').fire('click');
 assert.equal(t.button('저장').disabled,false);
 t.ui.destroy();
});
test('검토 지적: 화면 코드로 맞출 종목이 이미 있으면 새 줄을 만들지 않고, 고르면 기존 줄을 캡처 값으로 바꾼다',async()=>{
 const pages={'one.png':{text:'퇴직연금 잔고',words:[...header,...card(560,{...A,name:'가상데스트 반도체ETF'})]}};
 const t=setup(pages);
 t.ctx.EXT_ASSETS=[{accountType:'IRP',accountId:'ext-irpsynth01',code:'900010',name:'가상테스트 반도체ETF',quantity:100,avgPrice:11000,source:'MANUAL'}];t.ctx.extResolveCodes();
 t.ctx.EXT_SAVED_ROWS=t.ctx.EXT_ASSETS.map(x=>({...x}));
 await t.put(['one.png']);
 assert.doesNotMatch(t.note(),/이번 캡처에 없는 저장 종목/,'화면 코드가 같은 저장 종목은 캡처에 있는 것으로 센다');
 assert.equal(t.ctx.EXT_ASSETS.length,2);
 const asked=[];t.ctx.confirm=m=>{asked.push(m);return false};
 t.button('화면 코드 900010 · 가상테스트 반도체ETF(으)로 맞추기').fire('click');
 assert.equal(asked.length,1);assert.equal(t.ctx.EXT_ASSETS.length,2,'취소하면 그대로');assert.equal(t.ctx.EXT_ASSETS.filter(x=>x.code==='900010').length,1);
 t.ctx.confirm=m=>{asked.push(m);return true};
 t.button('화면 코드 900010 · 가상테스트 반도체ETF(으)로 맞추기').fire('click');
 assert.equal(t.ctx.EXT_ASSETS.length,1);assert.deepEqual([t.ctx.EXT_ASSETS[0].quantity,t.ctx.EXT_ASSETS[0].avgPrice],[120,12000]);
 assert.doesNotThrow(()=>t.ctx.ExternalCore.validate(t.ctx.EXT_ASSETS));
 t.ui.destroy();
});
test('검토 지적: 숫자 확인이 남은 줄은 이름만 고쳐서는 저장이 풀리지 않는다',async()=>{
 const pages={'one.png':{text:'퇴직연금 잔고',words:[...header,...card(560,{...A,left:['120','1,260,000원','13,000원']})]}};
 const t=setup(pages);await t.put(['one.png']);
 assert.equal(t.button('저장').disabled,true);
 const i=t.ctx.EXT_ASSETS.findIndex(x=>x.code==='900010');t.ctx.editExternalText(i,'name','다른 이름');
 t.ui.render();
 assert.equal(t.button('저장').disabled,true,'이름을 바꿔도 같은 줄이라 확인은 남는다');assert.match(t.host.textContent,/캡처 숫자 확인이 필요한 보유 1종목/);
 t.ui.destroy();
});
