(function(root){
'use strict';
/* 내 계좌관리 > 등록: 보유종목과 매매내역을 한 화면에서 등록한다.
 * 1) 계좌 고르기 → 2) 파일·캡처 넣기(보유/매매 자동 판별) → 3) 카드에서 확인·고치기 → 4) 저장 한 번.
 * - 파일·이미지는 브라우저 안에서만 읽는다. 서버에는 종목·수량·금액만 기존 저장 기능(외부계좌 저장·체결 원장 저장)으로 보낸다.
 * - 보유 저장은 기존 saveExternalAssets(리비전 확인·복구 기록)를, 매매 저장은 MYInvestTradeLedgerV1.save(묶음 저장·되돌리기)를 그대로 쓴다.
 * - 계좌번호·비밀번호는 받지도 저장하지도 않는다. 주문 기능 없음. */
const doc=root.document,PICK_KEY='myinvest_register_account_v1',MAX_IMAGES=10,MAX_IMAGE_BYTES=10*1024*1024,MAX_FILE_BYTES=8*1024*1024;
const CSS=`.reg{display:grid;gap:12px;min-width:0}.reg h2{margin:0}.reg h3{margin:0 0 6px;font-size:14px}.reg .reg-step{border:1px solid var(--line,#2c3a52);border-radius:10px;padding:10px;min-width:0}
.reg-chips{display:flex;flex-wrap:wrap;gap:6px}.reg-chips button{border-radius:999px;padding:6px 12px;min-height:36px}.reg-chips button[aria-pressed=true]{background:#203e5e;border-color:var(--blue,#4aa3ff);color:var(--text,#fff);font-weight:700}
.reg-drop{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;border:2px dashed #3a4d6b;border-radius:10px;padding:16px 10px;text-align:center;cursor:pointer;min-height:84px}.reg-drop input{position:absolute;opacity:0;width:1px;height:1px}.reg-drop b{font-size:15px}
.reg-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:8px}.reg-card{border:1px solid #2c3a52;border-radius:10px;padding:8px;display:grid;gap:6px;min-width:0}.reg-card.bad{border-color:#d06060}.reg-card.dup{opacity:.75;border-style:dashed}
.reg-card .reg-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px}.reg-card label{display:grid;gap:2px;font-size:11px;color:var(--muted,#9fb0c8);min-width:0}.reg-card input,.reg-card select{width:100%;box-sizing:border-box;min-height:36px}
.reg-card .reg-head{display:flex;justify-content:space-between;gap:6px;align-items:center}.reg-tag{font-size:11px;border-radius:6px;padding:1px 6px;border:1px solid #3a4d6b;white-space:nowrap}.reg-tag.new{border-color:#3aa76d;color:#7fdca6}.reg-tag.chg{border-color:#c98a2b;color:#f0c070}.reg-tag.bad{border-color:#d06060;color:#ff9a9a}
.reg-msg{font-size:12px;margin:0;overflow-wrap:anywhere}.reg-msg.bad{color:#ff9a9a}.reg-bar{position:sticky;bottom:0;z-index:5;display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;justify-content:space-between;background:var(--card,#101a2b);border:1px solid var(--blue,#4aa3ff);border-radius:10px;padding:8px 10px}
.reg-bar p{margin:0;font-size:12px;flex:1 1 180px}.reg-bar button.primary{font-weight:700;min-width:96px;min-height:42px}.reg details summary{cursor:pointer;min-height:36px;display:flex;align-items:center}.reg .reg-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}`;
const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n};
const btn=(text,fn,cls)=>{const b=el('button',text,cls);b.type='button';b.addEventListener('click',fn);return b};
const kstToday=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
const norm=v=>String(v??'').normalize('NFKC').replace(/\s+/g,'').toUpperCase();
function fnv(s){let h=0x811c9dc5;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0}return h.toString(16).padStart(8,'0')}
// external_accounts.js의 전역 let 값은 window 속성이 아니라 전역 렉시컬 바인딩이라 typeof로 직접 읽는다(CSP상 eval 금지).
const G=Object.freeze({
 assets:()=>typeof EXT_ASSETS!=='undefined'?EXT_ASSETS:[],
 saved:()=>typeof EXT_SAVED_ROWS!=='undefined'?EXT_SAVED_ROWS:[],
 history:()=>typeof EXT_HISTORY!=='undefined'?EXT_HISTORY:[],
 master:()=>typeof EXT_MASTER!=='undefined'?EXT_MASTER:null});
const g=name=>({EXT_ASSETS:G.assets,EXT_SAVED_ROWS:G.saved,EXT_HISTORY:G.history,EXT_MASTER:G.master}[name]?.()??(typeof root[name]==='function'?root[name]:undefined));
const master=()=>G.master()||null;
function stockName(listing){const [m,code]=String(listing||'').split(':');if(m==='KR'){const x=master()?.byCode?.get?.(code);return x?x.name:code}return code||''}
// 계좌 → 매매 장부(체결 id 접두어). NH ISA·IRP·일반은 기존 NH 장부(nh), 그 밖의 계좌는 계좌 목록 id 장부(x).
function bookFor(a){
 const nh=/NH|나무|엔에이치|농협/i.test(a.broker||''),legacy=/^legacy-/.test(a.id)&&!a.broker;
 if((nh||legacy)&&a.accountType==='ISA')return {nh:'isa'};
 if((nh||legacy)&&a.accountType==='IRP')return {nh:'irp'};
 if(nh&&a.accountType==='GENERAL')return {nh:'gen'};
 return /^[A-Za-z0-9-]{1,64}$/.test(a.id)?{x:a.id}:null;
}
function accounts(){
 const out=[{id:'nh-gen',label:'NH 일반',type:'GENERAL',broker:'NH',ext:false,book:{nh:'gen'}}];
 for(const a of root.ExternalAccountUI?.list?.()||[])out.push({id:a.id,label:a.broker?a.broker+' · '+a.accountName:a.accountName,type:a.accountType,broker:a.broker||'',ext:true,book:bookFor(a)});
 return out;
}
const prefix=(book,kind)=>book.nh?'nh'+kind+':'+book.nh:'x'+kind+':'+book.x;
const rewrite=(id,book,kind)=>id.replace(/^nh[fi]:(gen|isa|irp)/,prefix(book,kind));
const convertAccount=book=>book.nh||'gen';
function minor(value,currency){
 const s=String(value??'').replace(/[,\s원$]/g,'');if(s==='')return null;
 const m=currency==='USD'?/^(\d{1,18})(?:\.(\d{1,2}))?$/.exec(s):/^(\d{1,20})$/.exec(s);if(!m)return undefined;
 return currency==='USD'?(BigInt(m[1])*100n+BigInt((m[2]||'').padEnd(2,'0'))).toString():BigInt(m[1]).toString();
}
function resolveStock(text){
 const s=String(text||'').trim();if(!s)return null;
 const code=/^A?([0-9][0-9A-Z]{5})$/i.exec(s);if(code){const c=code[1].toUpperCase(),m=master();if(!m||m.byCode?.has?.(c))return {listing:'KR:'+c,currency:'KRW'};return null}
 const m=master();if(m?.byCode){const key=norm(s);for(const x of m.byCode.values())if(norm(x.name)===key)return {listing:'KR:'+x.code,currency:'KRW'}}
 if(/^[A-Za-z][A-Za-z0-9.\-]{0,14}$/.test(s)&&!/^[0-9]/.test(s))return {listing:'US:'+s.toUpperCase(),currency:'USD'};
 return null;
}
function tradeErrors(r){
 const e=[];
 if(!/^\d{4}-\d\d-\d\d$/.test(r.date)||Number.isNaN(Date.parse(r.date+'T00:00:00+09:00')))e.push('날짜');else if(r.date>kstToday())e.push('미래 날짜');
 if(!r.listing)e.push('종목');
 if(!['BUY','SELL'].includes(r.side))e.push('매수·매도');
 if(!/^[1-9]\d{0,9}$/.test(String(r.qty).replace(/,/g,'')))e.push('수량');
 const gross=minor(r.gross,r.currency);if(!gross||gross==='0')e.push('금액');
 if(minor(r.fee,r.currency)===undefined)e.push('수수료');if(minor(r.tax,r.currency)===undefined)e.push('세금');
 return e;
}
function toLedger(r){return {id:r.id,at:Date.parse(r.date+'T00:00:00+09:00'),listingId:r.listing,currency:r.currency,side:r.side,quantity:Number(String(r.qty).replace(/,/g,'')),priceMinor:null,grossMinor:minor(r.gross,r.currency),feeMinor:minor(r.fee,r.currency),taxMinor:minor(r.tax,r.currency)}}
function fromTable(table,book,kind){
 // 표준 표(FIELDS 순서): id, at, listingId, currency, side, quantity, priceMinor, grossMinor, feeMinor, taxMinor, correctionId
 return table.rows.filter(x=>!x[10]).map(x=>({uid:Math.random().toString(36).slice(2),id:rewrite(String(x[0]),book,kind),kind,date:String(x[1]).slice(0,10),listing:x[2],currency:x[3],side:x[4],qty:x[5],gross:x[7],fee:x[8]||'',tax:x[9]||'',stock:stockName(x[2]),force:false}));
}

function create({host,context}){
 const style=el('style');style.textContent=CSS;
 const box=el('section',null,'reg'),status=el('p','','reg-msg');status.setAttribute('role','status');
 const ledger=root.MYInvestTradeLedgerV1,BF=root.MYInvestBrokerTradeFileV1,TI=root.MYInvestTradeImageV1;
 let target=null,kind='auto',trades=[],existing=null,existingAt=0,busy=false,closed=false,lastUser=null,lastHoldKeys=new Set(),histOpen=false;
 const userKey=()=>{try{return context.authenticated()?(typeof LS==='function'?LS('invest_session_token'):null):null}catch{return null}};
 const say=(text,bad)=>{status.textContent=text;status.className='reg-msg'+(bad?' bad':'')};

 // 1. 계좌
 const s1=el('div',null,'reg-step'),chips=el('div',null,'reg-chips'),acctNote=el('p','','reg-msg');
 s1.append(el('h3','1. 어느 계좌에 넣을까요?'),chips,acctNote);
 // 2. 자료 넣기
 const s2=el('div',null,'reg-step'),kindChips=el('div',null,'reg-chips'),drop=el('label',null,'reg-drop'),input=el('input');
 input.type='file';input.multiple=true;input.accept='image/*,.csv,.tsv,.xlsx,.xls,.htm,.html';input.setAttribute('aria-label','파일 또는 캡처 이미지');
 drop.append(el('b','파일·캡처 고르기'),el('span','증권사 잔고·거래내역 파일(CSV·엑셀) 또는 화면 캡처. 여러 개 한꺼번에 가능해요.','reg-msg'),input);
 const manualRow=el('div',null,'reg-row');
 const pull=el('details'),pullBody=el('div');pull.append(el('summary','증권사에서 체결내역 바로 불러오기(NH·토스)'),pullBody);
 s2.append(el('h3','2. 자료 넣기'),kindChips,drop,manualRow,pull);
 // 3. 확인·고치기
 const s3=el('div',null,'reg-step'),holdBox=el('div'),tradeBox=el('div');s3.append(el('h3','3. 확인하고 고치기'),holdBox,tradeBox);
 // 저장 막대
 const bar=el('div',null,'reg-bar'),barText=el('p'),save=btn('저장',()=>void doSave(),'primary'),clear=btn('매매 비우기',()=>{trades=[];render()});bar.append(barText,clear,save);
 // 4. 최근 등록 기록
 const s4=el('details',null,'reg-step'),histBody=el('div');s4.append(el('summary','최근 등록 기록·되돌리기'),histBody);
 box.append(style,el('h2','등록'),status,s1,s2,s3,bar,s4);host.replaceChildren(box);

 function pickAccount(id){const list=accounts();target=list.find(a=>a.id===id)||list.find(a=>a.ext)||list[0];try{localStorage.setItem(PICK_KEY,target.id)}catch{}if(!target.ext&&kind==='hold')kind='auto';if(target.ext)root.ExternalAccountUI?.setTarget?.(target.id);render()}
 function renderChips(){
  const list=accounts();if(!target||!list.some(a=>a.id===target.id)){let saved=null;try{saved=localStorage.getItem(PICK_KEY)}catch{}target=list.find(a=>a.id===saved)||list.find(a=>a.ext)||list[0];if(target.ext)root.ExternalAccountUI?.setTarget?.(target.id)}
  chips.replaceChildren();
  for(const a of list){const b=btn(a.label,()=>pickAccount(a.id));b.setAttribute('aria-pressed',String(a.id===target.id));chips.append(b)}
  chips.append(btn('+ 새 계좌',()=>{root.location.hash='#/accounts/settings'}));
  acctNote.textContent=!target.ext?'NH 일반계좌 보유종목은 자동으로 불러와요. 여기서는 매매내역만 넣어요.':!target.book?'이 계좌는 매매내역을 넣을 수 없어요. 계좌 이름을 확인해 주세요.':'';
  kindChips.replaceChildren();
  for(const [k,t] of [['auto','자동 판별'],['hold','보유종목'],['trade','매매내역']]){const b=btn(t,()=>{kind=k;render()});b.setAttribute('aria-pressed',String(k===kind));if(k==='hold'&&!target.ext)b.disabled=true;kindChips.append(b)}
  manualRow.replaceChildren();
  if(target.ext)manualRow.append(btn('+ 보유 한 줄 직접 입력',()=>holdingForm()));
  if(target.book)manualRow.append(btn('+ 매매 한 줄 직접 입력',()=>{trades.push({uid:Math.random().toString(36).slice(2),id:null,kind:'m',date:kstToday(),listing:'',currency:'KRW',side:'BUY',qty:'',gross:'',fee:'',tax:'',stock:'',force:false,book:target.book});render()}));
 }
 // 보유 직접 입력 카드(작은 입력 줄)
 let holdForm=null;
 function holdingForm(){holdForm={name:'',code:'',qty:'',avg:''};render()}
 function holdingRows(){
  const assets=g('EXT_ASSETS')||[];if(!target?.ext)return [];
  return assets.map((x,i)=>({x,i})).filter(({x})=>(x.accountId||'legacy-'+x.accountType)===target.id);
 }
 function savedIndex(){const m=new Map(),C=root.ExternalCore;for(const r of g('EXT_SAVED_ROWS')||[])m.set(C.key(r),C.comparable(r));return m}
 function holdingChanges(){
  const C=root.ExternalCore,saved=savedIndex(),now=new Map();let added=0,changed=0;
  for(const r of (g('EXT_ASSETS')||[]).filter(x=>x.source!=='synthetic-test')){const k=C.key(r);now.set(k,1);if(!saved.has(k))added++;else if(saved.get(k)!==C.comparable(r))changed++}
  let removed=0;for(const k of saved.keys())if(!now.has(k))removed++;
  return {added,changed,removed,dirty:added+changed+removed>0};
 }
 function input2(label,value,attrs,onchange){const l=el('label',label),i=el('input');i.value=value??'';Object.assign(i,attrs||{});i.addEventListener('change',()=>onchange(i.value));l.append(i);return l}
 function renderHoldings(){
  holdBox.replaceChildren();if(!target?.ext)return;
  const C=root.ExternalCore,saved=savedIndex(),rows=holdingRows();
  holdBox.append(el('h3','보유종목 · '+target.label+' ('+rows.length+'종목)'));
  if(holdForm){
   const card=el('div',null,'reg-card'),grid=el('div',null,'reg-grid'),f=holdForm;
   grid.append(input2('종목명',f.name,{placeholder:'이름 또는 코드'},v=>{f.name=v}),input2('종목코드(선택)',f.code,{maxLength:6,inputMode:'numeric'},v=>{f.code=v}),input2('수량',f.qty,{type:'number',min:'0',step:'any',inputMode:'decimal'},v=>{f.qty=v}),input2('평균매입가',f.avg,{type:'number',min:'0',step:'any',inputMode:'decimal'},v=>{f.avg=v}));
   const row=el('div',null,'reg-row');row.append(btn('추가',()=>{
    try{const r={accountType:target.type,code:String(f.code||'').trim(),name:String(f.name||'').trim(),quantity:C.number(f.qty),avgPrice:C.number(f.avg),source:'manual'};C.validate([r]);const res=g('extImportQuiet')(r?[r]:[]);holdForm=null;say(res.added?'보유 한 줄을 넣었어요. 아래 저장을 누르면 저장돼요.':'같은 종목이 이미 있어서 값만 바꿨어요.');render()}catch(e){say(root.SafeDiagnostics?.message?.(e)||String(e?.message||e),true)}
   }),btn('취소',()=>{holdForm=null;render()}));card.append(el('b','보유 한 줄 직접 입력'),grid,row);holdBox.append(card);
  }
  if(!rows.length){holdBox.append(el('p','아직 이 계좌에 보유종목이 없어요. 잔고 파일이나 잔고 화면 캡처를 넣어 보세요.','reg-msg'));return}
  const cards=el('div',null,'reg-cards');
  for(const {x,i} of rows){
   const k=C.key(x),tag=!saved.has(k)?['새로','new']:saved.get(k)!==C.comparable(x)?['바뀜','chg']:null,bad=x.match&&x.match.status!=='matched';
   const card=el('div',null,'reg-card'+(bad?' bad':'')),head=el('div',null,'reg-head'),grid=el('div',null,'reg-grid');
   head.append(el('b',x.name||'이름 없음'),tag?el('span',tag[0],'reg-tag '+tag[1]):el('span'));
   grid.append(input2('종목명',x.name,{},v=>{g('editExternalText')(i,'name',v);render()}),input2('종목코드',x.code,{maxLength:20,placeholder:'코드 확인'},v=>{g('editExternalText')(i,'code',v);render()}),
    input2('수량',x.quantity,{type:'number',min:'0',step:'any',inputMode:'decimal'},v=>{g('editExternal')(i,'quantity',v);render()}),input2('평균매입가',x.avgPrice,{type:'number',min:'0',step:'any',inputMode:'decimal'},v=>{g('editExternal')(i,'avgPrice',v);render()}));
   card.append(head,grid);if(bad&&x.match?.reason)card.append(el('p',x.match.reason,'reg-msg bad'));
   card.append(btn('빼기',()=>{g('removeExternal')(i);render()}));cards.append(card);
  }
  holdBox.append(cards);
 }
 async function loadExisting(force){
  if(!ledger)return null;if(!force&&existing&&Date.now()-existingAt<60000)return existing;
  try{const v=await ledger.trades({force});existing=v;existingAt=Date.now();return v}catch{existing=null;return null}
 }
 function classify(){
  const out=new Map();if(!trades.length)return out;
  const valid=trades.filter(r=>!tradeErrors(r).length&&r.id),rows=valid.map(toLedger),byRow=new Map(rows.map((r,i)=>[r,valid[i]]));
  const ids=new Set((existing?.trades||[]).map(t=>t.id));
  for(const r of valid)if(ids.has(r.id))out.set(r.uid,{kind:'same'});
  if(existing&&ledger?.crossDedupe){const res=ledger.crossDedupe(rows.filter(r=>!ids.has(r.id)),existing.trades);for(const [row,st] of res.status||[])out.set(byRow.get(row).uid,st)}
  return out;
 }
 function renderTrades(){
  tradeBox.replaceChildren();if(!trades.length)return;
  const st=classify(),cards=el('div',null,'reg-cards');
  tradeBox.append(el('h3','매매내역 ('+trades.length+'건)'+(existing?'':' · 기존 거래와 비교하지 못했어요')));
  for(const r of trades){
   if(!r.id)assignId(r);
   const errs=tradeErrors(r),s=st.get(r.uid),card=el('div',null,'reg-card'+(errs.length?' bad':s&&!r.force?' dup':'')),head=el('div',null,'reg-head'),grid=el('div',null,'reg-grid');
   const tag=errs.length?['고칠 칸: '+errs.join('·'),'bad']:s?.kind==='same'?['이미 저장됨','chg']:s?.kind==='dup'?['이미 있는 거래','chg']:s?.kind==='conflict'?['기존 '+s.existingQty+'주와 수량 다름','chg']:['새로','new'];
   head.append(el('b',(r.stock||'종목 입력')+' · '+(r.side==='SELL'?'매도':'매수')),el('span',tag[0],'reg-tag '+tag[1]));
   const side=el('select');for(const [v,t] of [['BUY','매수'],['SELL','매도']]){const o=el('option',t);o.value=v;side.append(o)}side.value=r.side;side.addEventListener('change',()=>{r.side=side.value;render()});const sl=el('label','매수·매도');sl.append(side);
   grid.append(input2('날짜',r.date,{type:'date',max:kstToday()},v=>{r.date=v;render()}),input2('종목(이름·코드·티커)',r.stock,{},v=>{const x=resolveStock(v);r.stock=v;if(x){r.listing=x.listing;r.currency=x.currency;r.stock=stockName(x.listing)}else r.listing='';render()}),sl,
    input2('수량',r.qty,{inputMode:'numeric'},v=>{r.qty=v.trim();render()}),input2('거래금액'+(r.currency==='USD'?'(달러)':'(원)'),r.gross,{inputMode:'decimal'},v=>{r.gross=v.trim();render()}),input2('수수료(선택)',r.fee,{inputMode:'decimal'},v=>{r.fee=v.trim();render()}));
   card.append(head,grid);
   const q=Number(String(r.qty).replace(/,/g,'')),gr=Number(String(r.gross).replace(/,/g,''));if(q>0&&gr>0)card.append(el('p','단가(금액÷수량) 약 '+(gr/q).toLocaleString('ko-KR',{maximumFractionDigits:2})+(r.currency==='USD'?'달러':'원'),'reg-msg'));
   const row=el('div',null,'reg-row');
   if(s&&s.kind!=='same'&&!errs.length){const l=el('label',' 그래도 저장'),c=el('input');c.type='checkbox';c.checked=r.force;c.addEventListener('change',()=>{r.force=c.checked;render()});l.prepend(c);row.append(l)}
   row.append(btn('빼기',()=>{trades=trades.filter(x=>x!==r);render()}));card.append(row);cards.append(card);
  }
  tradeBox.append(cards);
 }
 function assignId(r){
  const book=r.book||target?.book;if(!book)return;r.book=book;
  const sig=[r.date,r.listing,r.side,r.qty,r.gross,r.uid].join('|');r.id=prefix(book,'m')+':'+String(r.date).replace(/-/g,'')+':'+fnv(sig)+':1';
 }
 function plan(){
  const h=holdingChanges(),st=classify();let ready=[],skip=0,bad=0;
  for(const r of trades){if(r.kind==='m'){assignId(r)}if(tradeErrors(r).length){bad++;continue}const s=st.get(r.uid);if(s&&!r.force){skip++;continue}if(s?.kind==='same'){skip++;continue}ready.push(r)}
  return {h,ready,skip,bad};
 }
 function renderBar(){
  const p=plan(),parts=[];
  if(p.h.dirty)parts.push('보유 '+[p.h.added&&'추가 '+p.h.added,p.h.changed&&'변경 '+p.h.changed,p.h.removed&&'삭제 '+p.h.removed].filter(Boolean).join('·'));
  if(p.ready.length)parts.push('매매 '+p.ready.length+'건');
  if(p.skip)parts.push('이미 있는 매매 '+p.skip+'건 제외');
  if(p.bad)parts.push('고칠 칸이 있는 매매 '+p.bad+'건');
  barText.textContent=parts.length?parts.join(' · '):'저장할 변경이 없어요.';
  save.disabled=busy||p.bad>0||!(p.h.dirty||p.ready.length);clear.hidden=!trades.length;
 }
 function render(){if(closed)return;renderChips();renderHoldings();renderTrades();renderBar()}

 async function readFile(file,want){
  if(!BF)throw Error('파일 읽기 모듈이 없습니다.');
  if(file.size>MAX_FILE_BYTES)throw Error(file.name+': 파일이 너무 커요(8MB까지).');
  const bytes=new Uint8Array(await file.arrayBuffer());let r=await BF.readRows(bytes,file.name);
  const sheets=r.sheetNames?Math.min(r.sheetNames.length,5):1;
  for(let s=0;s<sheets;s++){
   if(s>0)r=await BF.readRows(bytes,file.name,{sheetIndex:s});
   if(want!=='hold'&&target.book){
    let t=null;try{const usMap=BF.hasForeignCode(r.rows)?await BF.loadUsMap():null;t=BF.convert(r.rows,{account:convertAccount(target.book),usMap})}catch{}
    if(t?.table&&t.stats.trades>0)return {trades:fromTable(t.table,target.book,'f'),stats:t.stats};
    if(want==='trade'&&t?.stats?.missing?.length&&s===sheets-1)throw Error(file.name+': '+t.stats.missing.map(k=>BF.FIELD_LABEL?.[k]||k).join('·')+' 열을 찾지 못했어요.');
   }
   if(want!=='trade'&&target.ext){
    let h=null;try{h=BF.convertHoldings(r.rows)}catch{}
    if(h?.holdings?.length)return {holdings:h.holdings.map(x=>({accountType:target.type,code:x.code,name:x.name,quantity:x.quantity,avgPrice:x.avgPrice,source:'file'})),stats:h.stats};
   }
  }
  throw Error(file.name+': 보유종목이나 매매내역을 찾지 못했어요. 증권사에서 받은 원본 잔고·거래내역 파일인지 확인해 주세요.');
 }
 async function readImage(file,want,progress){
  const E=root.MYInvestOcrEngineV1;if(!E)throw Error('글자 인식 모듈이 없습니다.');
  const data=await E.recognize(file,{progress}),text=data?.text||'';
  const holdHint=/평균|매입|평단/.test(text)&&/수량|잔고/.test(text);
  let tradeRows=[];
  if(want!=='hold'&&target.book&&TI){const m=await TI.master();const {table}=TI.parse(text,{account:convertAccount(target.book),master:m,now:Date.now()});tradeRows=fromTable(table,target.book,'i')}
  const useHold=want==='hold'||(want==='auto'&&target.ext&&(holdHint||!tradeRows.length));
  if(useHold&&target.ext){
   const d=await g('ocrImage')(file,{type:target.type,firstPass:data,progress:t=>say(t)});
   const parsed=root.ExternalCore.parse(d,target.type,master());
   if(parsed.holdings.length)return {holdings:parsed.holdings,warnings:parsed.warnings};
   if(want==='hold')throw Error(file.name+': 보유종목을 찾지 못했어요. 종목명·수량·평균매입가 머리글이 보이게 캡처해 주세요.');
  }
  if(tradeRows.length)return {trades:tradeRows};
  throw Error(file.name+': '+(target.ext?'보유종목이나 ':'')+'매매내역을 찾지 못했어요. 날짜·종목·수량·금액이 보이게 다시 캡처해 주세요.');
 }
 async function handle(files){
  if(busy||!files.length)return;if(!userKey()){say('로그인이 필요해요.',true);return}
  const images=files.filter(f=>/^image\//.test(f.type)),data=files.filter(f=>!/^image\//.test(f.type));
  if(images.length>MAX_IMAGES||images.some(f=>f.size>MAX_IMAGE_BYTES)){say('캡처는 한 번에 '+MAX_IMAGES+'장, 한 장에 10MB까지 넣을 수 있어요.',true);return}
  if(target.ext)root.ExternalAccountUI?.setTarget?.(target.id);
  busy=true;renderBar();const user=userKey(),errors=[];let held=0,traded=0,changed=0;
  try{
   try{await g('loadExternalMaster')?.()}catch{}
   const all=[...data,...images];
   for(let n=0;n<all.length;n++){
    const f=all[n];if(closed||user!==userKey())return;
    say((n+1)+'/'+all.length+' '+f.name+' 읽는 중…');
    try{
     const r=/^image\//.test(f.type)?await readImage(f,kind,p=>say((n+1)+'/'+all.length+' 캡처 글자 인식 중 '+Math.round(p*100)+'%')):await readFile(f,kind);
     if(r.holdings){root.ExternalCore.validate(r.holdings);const res=g('extImportQuiet')(r.holdings);held+=res.added;changed+=res.changed}
     if(r.trades){trades.push(...r.trades);traded+=r.trades.length}
    }catch(e){errors.push(String(e?.message||e).slice(0,200))}
   }
   if(traded)await loadExisting(false);
   const parts=[];if(held||changed)parts.push('보유 '+(held?'새로 '+held+'종목':'')+(held&&changed?', ':'')+(changed?'값 바뀜 '+changed+'종목':''));if(traded)parts.push('매매 '+traded+'건');
   say((parts.length?parts.join(' · ')+'을 읽었어요. 아래에서 확인하고 저장을 누르세요.':'새로 넣은 내용이 없어요.')+(errors.length?' · '+errors.join(' / '):''),!parts.length&&errors.length>0);
  }finally{busy=false;input.value='';render()}
 }
 input.addEventListener('change',()=>void handle([...(input.files||[])]));
 async function doSave(){
  if(busy)return;const p=plan();if(p.bad||!(p.h.dirty||p.ready.length))return;
  busy=true;renderBar();const msgs=[];let failed=false;
  try{
   if(p.h.dirty){say('보유종목 저장 중…');try{const ok=await g('saveExternalAssets')({reviewed:true});if(ok){msgs.push('보유종목을 저장했어요');lastHoldKeys=new Set()}else{failed=true;msgs.push('보유 저장 실패 · '+(doc.getElementById('externalStatus')?.textContent||''))}}catch(e){failed=true;msgs.push('보유 저장 실패 · '+(root.SafeDiagnostics?.message?.(e)||e?.message||''))}}
   if(p.ready.length){
    say('매매내역 저장 중…');
    try{const rows=p.ready.map(toLedger),r=await ledger.save(rows,(d,t)=>say('매매내역 저장 중… '+d+'/'+t),{force:p.ready.filter(x=>x.force).map(x=>x.id)});
     const saved=new Set(p.ready);trades=trades.filter(x=>!saved.has(x));
     msgs.push('매매 '+r.added+'건 저장'+(r.skipped?' · 같은 거래 '+r.skipped+'건 건너뜀':'')+(r.crossSkipped?' · 다른 경로에 이미 있는 거래 '+r.crossSkipped+'건 건너뜀':'')+(r.conflicts?.length?' · 수량이 달라 저장하지 않은 묶음 '+r.conflicts.length+'개':''));
     await loadExisting(true);
    }catch(e){failed=true;msgs.push('매매 저장 실패 · '+String(e?.message||'').slice(0,120)+' · 일부만 저장됐을 수 있으니 아래 등록 기록을 확인하세요')}
   }
   say(msgs.join(' · ')+(failed?'':'. 잘못 넣었으면 아래 등록 기록에서 되돌릴 수 있어요.'),failed);
  }finally{busy=false;render()}
 }
 // 증권사에서 바로 불러오기: 펼칠 때만 붙인다(조회 화면 비용 절약).
 let nhPanel=null;
 pull.addEventListener('toggle',()=>{
  if(!pull.open||nhPanel)return;
  const nhHost=el('div');pullBody.append(el('p','NH 일반계좌 보유종목은 따로 등록하지 않아도 자동으로 불러와요.','reg-msg'),nhHost);
  if(root.MYInvestNhTradeExecutionsV1&&ledger)nhPanel=root.MYInvestNhTradeExecutionsV1.mount(nhHost,{userKey,ledger});
 });
 // 최근 등록 기록
 let ledgerPanel=null;
 s4.addEventListener('toggle',()=>{
  if(!s4.open||histOpen)return;histOpen=true;
  const tradeHost=el('div'),holdHost=el('div'),holdList=el('div');
  if(ledger)ledgerPanel=ledger.mountPanel(tradeHost,{enabled:()=>!!userKey()});
  ledgerPanel?.refresh?.();
  const showHold=btn('보유종목 저장 기록 보기',async()=>{
   holdList.replaceChildren(el('p','불러오는 중…','reg-msg'));
   try{await g('showExternalHistory')?.();const list=g('EXT_HISTORY')||[];holdList.replaceChildren();
    if(!list.length)holdList.append(el('p','저장 기록이 없어요.','reg-msg'));
    for(const item of list.slice(0,10)){const row=el('div',null,'reg-row');row.append(el('span',String(item.createdAt||'').slice(0,16).replace('T',' ')+' · '+item.holdings.length+'종목','reg-msg'),btn('이 상태로 되돌리기',()=>void g('restoreExternalSnapshot')?.(item.snapshotId).then(()=>render())));holdList.append(row)}
   }catch{holdList.replaceChildren(el('p','기록을 불러오지 못했어요.','reg-msg bad'))}
  });
  holdHost.append(showHold,holdList);histBody.append(tradeHost,holdHost);
 });
 function check(){
  const u=userKey();
  if(u!==lastUser){lastUser=u;trades=[];existing=null;holdForm=null;say(u?'':'로그인이 필요해요.',!u)}
  render();
 }
 check();
 return Object.freeze({check,render,destroy(){closed=true;nhPanel?.destroy?.();ledgerPanel?.destroy?.();host.replaceChildren()}});
}
root.MYInvestAccountRegisterV1=Object.freeze({create,accounts,bookFor,resolveStock,tradeErrors,toLedger,minor,rewrite,prefix});
})(globalThis);
