(function(root){
'use strict';
/* 내 계좌관리 > 등록: 보유종목과 매매내역을 한 화면에서 등록한다.
 * 1) 계좌 고르기 → 2) 파일·캡처 넣기(보유/매매 자동 판별) → 3) 카드에서 확인·고치기 → 4) 저장 한 번.
 * - 파일·이미지는 브라우저 안에서만 읽는다. 서버에는 종목·수량·금액만 기존 저장 기능(외부계좌 저장·체결 원장 저장)으로 보낸다.
 * - 보유 저장은 기존 saveExternalAssets(리비전 확인·복구 기록)를, 매매 저장은 MYInvestTradeLedgerV1.save(묶음 저장·되돌리기)를 그대로 쓴다.
 * - 계좌번호·비밀번호는 받지도 저장하지도 않는다. 주문 기능 없음. */
const doc=root.document,PICK_KEY='myinvest_register_account_v1',TRADE_PAGE=30,MAX_IMAGES=10,MAX_IMAGE_BYTES=10*1024*1024,MAX_FILE_BYTES=8*1024*1024;
const CSS=`.reg{display:grid;gap:12px;min-width:0}.reg h2{margin:0}.reg h3{margin:0 0 6px;font-size:14px}.reg .reg-step{border:1px solid var(--line,#2c3a52);border-radius:10px;padding:10px;min-width:0}
.reg-chips{display:flex;flex-wrap:wrap;gap:6px}.reg-chips button{border-radius:999px;padding:6px 12px;min-height:36px}.reg-chips button[aria-pressed=true]{background:#203e5e;border-color:var(--blue,#4aa3ff);color:var(--text,#fff);font-weight:700}
.reg-drop{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;border:2px dashed #3a4d6b;border-radius:10px;padding:16px 10px;text-align:center;cursor:pointer;min-height:84px}.reg-drop input{position:absolute;opacity:0;width:1px;height:1px}.reg-drop b{font-size:15px}
.reg-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,250px),1fr));gap:8px}.reg-card{border:1px solid #2c3a52;border-radius:10px;padding:8px;display:grid;gap:6px;min-width:0}.reg-card.bad{border-color:#d06060}.reg-card.dup{opacity:.75;border-style:dashed}
.reg-scroll{overflow-x:auto;max-width:100%}.reg-table{border-collapse:collapse;font-size:12px;width:100%}.reg-table th,.reg-table td{border-bottom:1px solid #2c3a52;padding:3px 6px;text-align:right;white-space:nowrap}.reg-table th:first-child,.reg-table td:first-child{text-align:left;white-space:normal;min-width:110px}.reg-table td.ok{color:#7fdca6}.reg-table td.bad{color:#f08080;font-weight:700}
.reg-card .reg-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px}.reg-card label{display:grid;gap:2px;font-size:11px;color:var(--muted,#9fb0c8);min-width:0}.reg-card input,.reg-card select{width:100%;box-sizing:border-box;min-height:36px}
.reg-card .reg-head{display:flex;justify-content:space-between;gap:6px;align-items:center}.reg-tag{font-size:11px;border-radius:6px;padding:1px 6px;border:1px solid #3a4d6b;white-space:nowrap}.reg-tag.new{border-color:#3aa76d;color:#7fdca6}.reg-tag.chg{border-color:#c98a2b;color:#f0c070}.reg-tag.bad{border-color:#d06060;color:#ff9a9a}
.reg-msg{font-size:12px;margin:0;overflow-wrap:anywhere}.reg-add{display:grid;gap:6px;margin-top:8px;border-top:1px dashed #3a4d6b;padding-top:8px;min-width:0}.reg-add .reg-row input{flex:1 1 150px;min-width:0;min-height:36px}.reg-add button.primary{justify-self:start;min-height:40px;font-weight:700}.reg-msg.bad{color:#ff9a9a}.reg-bar{position:sticky;bottom:0;z-index:5;display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;justify-content:space-between;background:var(--card,#101a2b);border:1px solid var(--blue,#4aa3ff);border-radius:10px;padding:8px 10px}
.reg-bar p{margin:0;font-size:12px;flex:1 1 180px}.reg-bar button.primary{font-weight:700;min-width:96px;min-height:42px}.reg details summary{cursor:pointer;min-height:36px;display:flex;align-items:center}.reg .reg-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.reg-auto{flex-basis:100%;font-size:12px}.reg-auto summary{min-height:32px}
.reg-note{position:sticky;top:0;z-index:7;display:grid;gap:6px;background:var(--card,#101a2b);border:1px solid var(--blue,#4aa3ff);border-left-width:4px;border-radius:10px;padding:8px 10px;box-shadow:0 6px 10px -6px rgba(0,0,0,.75);min-width:0}.reg-note[hidden]{display:none}.reg-note.ok{border-color:#4cd08a}.reg-note.bad{border-color:#ff9a9a}.reg-note-text{margin:0;font-size:13px;line-height:1.5;white-space:pre-line;overflow-wrap:anywhere}.reg-note .reg-row button{min-height:36px}.reg-note .reg-row button.primary{font-weight:700}`;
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
 master:()=>typeof EXT_MASTER!=='undefined'?EXT_MASTER:null,
 prices:()=>typeof EXT_PRICES!=='undefined'&&EXT_PRICES?EXT_PRICES:{}});
const g=name=>({EXT_ASSETS:G.assets,EXT_SAVED_ROWS:G.saved,EXT_HISTORY:G.history,EXT_MASTER:G.master}[name]?.()??(typeof root[name]==='function'?root[name]:undefined));
const master=()=>G.master()||null;
function stockName(listing){const [m,code]=String(listing||'').split(':');if(m==='KR'){const x=master()?.byCode?.get?.(code);return x?x.name:code}return code||''}
// 계좌 → 매매 장부(체결 id 접두어). NH ISA·IRP·일반은 기존 NH 장부(nh), 그 밖의 계좌는 계좌 목록 id 장부(x).
// 매매 원장 묶음: NH ISA·IRP·일반은 NH 묶음(파일 가져오기·자동 수신과 중복 확인), 토스 일반은 토스 자동 수신 묶음, 나머지는 계좌별 묶음.
const isNh=broker=>/NH|나무|엔에이치|농협/i.test(String(broker||'')),isToss=broker=>/토스|toss/i.test(String(broker||''));
function bookFor(a){
 const nh=isNh(a.broker),legacy=/^legacy-/.test(a.id)&&!a.broker;
 if(isToss(a.broker)&&a.accountType==='GENERAL')return {toss:true};
 if((nh||legacy)&&a.accountType==='ISA')return {nh:'isa'};
 if((nh||legacy)&&a.accountType==='IRP')return {nh:'irp'};
 if(nh&&a.accountType==='GENERAL')return {nh:'gen'};
 return /^[A-Za-z0-9-]{1,64}$/.test(a.id)?{x:a.id}:null;
}
// 계좌 목록이 기준이다. auto: 증권사에서 자동으로 받아오는 계좌(NH 일반). 나머지는 파일·캡처로 직접 넣는 계좌.
function accounts(){
 const out=[{id:'nh-gen',label:'NH 일반',type:'GENERAL',broker:'NH',ext:false,auto:true,book:{nh:'gen'}}];
 for(const a of root.ExternalAccountUI?.list?.()||[])out.push({id:a.id,label:a.broker?a.broker+' · '+a.accountName:a.accountName,type:a.accountType,broker:a.broker||'',ext:true,auto:false,book:bookFor(a)});
 return out;
}
const TYPE_NAMES=Object.freeze({GENERAL:'일반',ISA:'ISA',PENSION:'연금저축',IRP:'IRP'});
const NH_GENERAL='NH 일반계좌는 자동으로 받아와요. 여기서는 ISA·연금저축·IRP를 추가하세요.';
const prefix=(book,kind)=>book.nh?'nh'+kind+':'+book.nh:book.toss?'toss'+kind:'x'+kind+':'+book.x;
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
 const box=el('section',null,'reg'),status=el('div',null,'reg-note'),noteText=el('p','','reg-note-text'),noteActs=el('div',null,'reg-row');
 // 결과 알림: 화면 위쪽(세부 메뉴 바로 아래)에 붙어 있어서 스크롤해도 보인다. 폰에서 저장 버튼을 누른 뒤 결과를 놓치지 않게.
 status.append(noteText,noteActs);status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.hidden=true;
 const ledger=root.MYInvestTradeLedgerV1,BF=root.MYInvestBrokerTradeFileV1,TI=root.MYInvestTradeImageV1;
 let target=null,kind='auto',trades=[],cash=[],pending=[],mapping=null,existing=null,existingAt=0,busy=false,closed=false,lastUser=null,lastHoldKeys=new Set(),histOpen=false,tradeShown=TRADE_PAGE,cashOpen=false;
 const CL=root.MYInvestCashLedgerV1,IP=root.MYInvestImportPatternsV1;
 const userKey=()=>{try{return context.authenticated()?(typeof LS==='function'?LS('invest_session_token'):null):null}catch{return null}};
 function place(){try{const nav=doc.querySelector?.('.page-content>.account-nav'),h=nav?.getBoundingClientRect?.().height;if(status.style)status.style.top=(h>0?Math.round(h):0)+'px'}catch{}}
 const say=(text,bad,opt={})=>{noteText.textContent=text||'';status.className='reg-note'+(bad?' bad':opt.ok?' ok':'');noteActs.replaceChildren();
  for(const [label,fn,primary] of opt.actions||[])noteActs.append(btn(label,fn,primary?'primary':undefined));
  if(text&&!opt.busy)noteActs.append(btn('알림 닫기',()=>{status.hidden=true}));status.hidden=!text;if(text)place()};
 const go=hash=>{try{root.location.hash=hash}catch{}};
 const goCash=()=>{try{root.sessionStorage?.setItem('myinvest_trades_tab_once','cash')}catch{}go('#/accounts/trades')};
 // 이번에 읽은 자료: 계좌별 조회된 기간과 읽은 건수. 저장 결과에 함께 보여 준다(값은 화면에만, 저장 안 함).
 let readLog=new Map();
 const dayOf=v=>{const m=/^(\d{4})[.\-/]?(\d{2})[.\-/]?(\d{2})/.exec(String(v||'').trim());return m?m[1]+'-'+m[2]+'-'+m[3]:null};
 // 잔고 파일의 기준일: 파일 이름의 날짜 하나(YYYYMMDD), 없으면 머리말의 '기준일·조회일' 뒤 날짜. 못 찾으면 null(저장한 날로 표시).
 function holdDayOf(name,head){
  const valid=d=>{const t=Date.parse(d+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===d?d:null};
  const ds=[...String(name||'').matchAll(/(?<!\d)(20\d{2})(\d{2})(\d{2})(?!\d)/g)].map(m=>valid(m[1]+'-'+m[2]+'-'+m[3])).filter(Boolean);
  if(ds.length===1)return ds[0];
  const m=/(기준|조회)\s*(일자|일)[^0-9]{0,6}(20\d{2})[.\-/]\s*(\d{1,2})[.\-/]\s*(\d{1,2})/.exec(String(head||''));
  return m?valid(m[3]+'-'+m[4].padStart(2,'0')+'-'+m[5].padStart(2,'0')):null;
 }
 function logRead(acct,{period=null,trades=0,cash=0,holdings=0,holdDay=null}={}){
  const x=readLog.get(acct.id)||{label:acct.label,from:null,to:null,src:'',trades:0,cash:0,holdings:0,holdDay:null};
  if(holdDay&&(!x.holdDay||holdDay>x.holdDay))x.holdDay=holdDay;
  if(period){if(!x.from||period.from<x.from)x.from=period.from;if(!x.to||period.to>x.to)x.to=period.to;x.src=x.src&&x.src!==period.src?'파일 기간·거래 날짜':period.src}
  x.trades+=trades;x.cash+=cash;x.holdings+=holdings;readLog.set(acct.id,x);
 }
 const periodLine=x=>x.from?'조회된 기간 '+x.from+' ~ '+x.to+' ('+x.src+')':'';
 // 유형별 건수: 매수·매도·배당금·분배금·이자·대여수수료·입금·출금·주식 입출고·기타. 0건인 유형은 숨긴다.
 const ORDER=['매수','매도','배당금','분배금','이자','대여수수료','입금','출금','주식 입출고','기타'];
 const sideName=r=>r.side==='SELL'?'매도':'매수',cashName=k=>CL?.KIND_NAMES?.[CL?.KINDS?.[k]||k]||'기타';
 function tally(){const m=new Map();return {m,add(t,k,n=1){const x=m.get(t)||{read:0,saved:0,skip:0,err:0};x[k]+=n;m.set(t,x)}}}
 function tallyText(T,saved){
  let r=0,sv=0,k=0,e=0;const out=[];for(const x of T.m.values()){r+=x.read;sv+=x.saved;k+=x.skip;e+=x.err}
  if(!r&&!sv&&!k&&!e)return [];
  out.push(saved?'합계: 읽음 '+r+'건 · 저장 '+sv+'건 · 건너뜀 '+k+'건 · 오류 '+e+'건':'합계: 읽은 '+r+'건'+(k?' · 이미 저장돼 건너뛸 '+k+'건':'')+(e?' · 고칠 칸 있음 '+e+'건':''));
  for(const t of ORDER){const x=T.m.get(t);if(!x||!(x.read||x.saved||x.skip||x.err))continue;
   out.push('· '+t+(saved?': 읽음 '+x.read+' · 저장 '+x.saved+' · 건너뜀 '+x.skip+' · 오류 '+x.err:' '+x.read+'건'+(x.skip?' (이미 저장 '+x.skip+')':'')+(x.err?' (고칠 칸 '+x.err+')':'')))}
  return out;
 }

 // 1. 계좌
 const s1=el('div',null,'reg-step'),chips=el('div',null,'reg-chips'),acctNote=el('p','','reg-msg'),addBox=el('div',null,'reg-add');
 s1.append(el('h3','1. 어느 계좌에 넣을까요?'),chips,acctNote,addBox);
 // 2. 자료 넣기
 const s2=el('div',null,'reg-step'),kindChips=el('div',null,'reg-chips'),drop=el('label',null,'reg-drop'),input=el('input');
 input.type='file';input.multiple=true;input.accept='image/*,.csv,.tsv,.xlsx,.xls,.htm,.html';input.setAttribute('aria-label','파일 또는 캡처 이미지');
 drop.append(el('b','파일·캡처 고르기'),el('span','증권사 잔고·거래내역 파일(CSV·엑셀) 또는 화면 캡처. 여러 개 한꺼번에 가능해요.','reg-msg'),input);
 const manualRow=el('div',null,'reg-row');
 const pull=el('details'),pullBody=el('div');pull.append(el('summary','증권사에서 체결내역 바로 불러오기(NH·토스)'),pullBody);
 s2.append(el('h3','2. 자료 넣기'),kindChips,drop,manualRow,pull);
 // 3. 확인·고치기
 const s3=el('div',null,'reg-step'),pendBox=el('div'),mapBox=el('div'),holdBox=el('div'),tradeBox=el('div'),cashBox=el('div');s3.append(el('h3','3. 확인하고 고치기'),pendBox,mapBox,holdBox,tradeBox,cashBox);
 // 저장 막대
 const bar=el('div',null,'reg-bar'),barText=el('p'),save=btn('저장',()=>void doSave(),'primary'),clear=btn('처음부터 다시',()=>void askReset());bar.append(barText,clear,save);
 // 처음부터 다시: 읽은 파일·캡처, 직접 입력, 저장 안 한 보유 수정까지 모두 지우고 서버에 저장된 상태로 돌아간다(두 번 눌러 확인).
 let resetArmed=0;
 function clearInputs(){trades=[];cash=[];pending=[];mapping=null;readLog=new Map();holdForm=null;ocrChecks=new Map();ocrCash=new Map();tradeShown=TRADE_PAGE;try{input.value=''}catch{}}
 async function askReset(){
  if(busy)return;
  if(Date.now()-resetArmed>5000){resetArmed=Date.now();clear.textContent='한 번 더 누르면 저장 안 한 내용을 지워요';setTimeout(()=>{if(Date.now()-resetArmed>=5000)clear.textContent='처음부터 다시'},5100);return}
  resetArmed=0;clear.textContent='처음부터 다시';const dirty=plan().h.dirty;clearInputs();
  if(dirty){busy=true;say('저장된 보유 현황으로 되돌리는 중…',false,{busy:true});render();let ok=false;try{ok=(await g('loadExternalAssets')?.())!==false}catch{}busy=false;let local=false;
   // 서버에서 다시 못 읽으면 이 화면이 마지막으로 받은 저장본으로 되돌린다(서버에는 아무것도 쓰지 않음).
   if(!ok){try{const a=g('EXT_ASSETS'),sv=g('EXT_SAVED_ROWS');if(Array.isArray(a)&&Array.isArray(sv)){a.splice(0,a.length,...sv.map(x=>({...x})));g('extResolveCodes')?.();g('renderExternalAssets')?.();local=true}}catch{}}
   say(ok?'저장 안 한 내용을 지웠어요. 다시 넣어 주세요.':local?'저장 안 한 내용을 지우고 마지막 저장본으로 되돌렸어요.':'읽은 내용은 지웠지만 보유 현황을 다시 읽지 못했어요. 새로고침해 주세요.',!ok&&!local)}
  else say('읽은 내용을 모두 지웠어요. 다시 넣어 주세요.');
  render();
 }
 // 4. 최근 등록 기록
 const s4=el('details',null,'reg-step'),histBody=el('div');s4.append(el('summary','최근 등록 기록·되돌리기'),histBody);
 box.append(style,el('h2','등록'),status,s1,s2,s3,bar,s4);host.replaceChildren(box);

 function pickAccount(id,{quiet=false}={}){const list=accounts();target=list.find(a=>a.id===id)||list.find(a=>!a.auto)||list[0];try{localStorage.setItem(PICK_KEY,target.id)}catch{}if(!target.ext&&kind==='hold')kind='auto';if(target.ext)root.ExternalAccountUI?.setTarget?.(target.id);if(!quiet)render()}
 function renderChips(){
  const list=accounts();if(!target||!list.some(a=>a.id===target.id)){let saved=null;try{saved=localStorage.getItem(PICK_KEY)}catch{}target=list.find(a=>a.id===saved)||list.find(a=>a.ext)||list[0];if(target.ext)root.ExternalAccountUI?.setTarget?.(target.id)}
  chips.replaceChildren();
  const manual=list.filter(a=>!a.auto),auto=list.filter(a=>a.auto);
  if(manual.length)chips.append(el('span','직접 입력 계좌','reg-msg'));
  for(const a of manual){const tn=TYPE_NAMES[a.type]||'',b=btn(tn&&!a.label.includes(tn)?a.label+' · '+tn:a.label,()=>pickAccount(a.id));b.setAttribute('aria-pressed',String(a.id===target.id));chips.append(b)}
  if(!manual.length)chips.append(el('span','직접 입력할 계좌가 아직 없어요. "+ 계좌 추가"로 ISA·연금저축·IRP나 다른 증권사 계좌를 만들어 주세요.','reg-msg'));
  const addToggle=btn(addOpen?'계좌 추가 닫기':'+ 계좌 추가',()=>{addOpen=!addOpen;render()});addToggle.setAttribute('aria-expanded',String(addOpen));chips.append(addToggle);
  // 자동 조회 계좌는 조회되지 않는 과거 거래내역 보충용으로만 고를 수 있다.
  const autoRow=el('details',null,'reg-auto');autoRow.open=!!target.auto;autoRow.append(el('summary','자동 조회 계좌('+auto.map(a=>a.label).join('·')+')에 과거 거래내역 보충'));
  const autoChips=el('div',null,'reg-chips');for(const a of auto){const b=btn(a.label+' · 자동 조회',()=>pickAccount(a.id));b.setAttribute('aria-pressed',String(a.id===target.id));autoChips.append(b)}
  autoRow.append(autoChips);chips.append(autoRow);
  renderAdd();
  acctNote.textContent=!target.ext?'NH 일반계좌 보유종목은 자동으로 불러와요. 여기서는 매매내역만 넣어요.':!target.book?'이 계좌는 매매내역을 넣을 수 없어요. 계좌 이름을 확인해 주세요.':'';
  kindChips.replaceChildren();
  for(const [k,t] of [['auto','자동 판별'],['hold','보유종목'],['trade','매매내역']]){const b=btn(t,()=>{kind=k;render()});b.setAttribute('aria-pressed',String(k===kind));if(k==='hold'&&!target.ext)b.disabled=true;kindChips.append(b)}
  manualRow.replaceChildren();
  if(target.ext)manualRow.append(btn('+ 보유 한 줄 직접 입력',()=>holdingForm()));
  if(target.book)manualRow.append(btn('+ 매매 한 줄 직접 입력',()=>{trades.push({uid:Math.random().toString(36).slice(2),id:null,kind:'m',date:kstToday(),listing:'',currency:'KRW',side:'BUY',qty:'',gross:'',fee:'',tax:'',stock:'',force:false,book:target.book});render()}));
 }
 // 계좌 추가: 증권사(NH·토스·기타)와 종류(일반·ISA·연금저축·IRP)를 함께 고른다.
 // NH 일반계좌는 자동으로 받아오므로 고를 수 없다(보유종목이 두 번 잡히지 않게). 저장된 뒤 바로 이 계좌를 고른다.
 let addOpen=false,addBusy=false;const add={broker:'NH',custom:'',type:'ISA',name:''};
 function renderAdd(){
  addBox.replaceChildren();if(!addOpen)return;
  const UI=root.ExternalAccountUI;
  const brokerName=()=>add.broker==='NH'?'NH투자증권':add.broker==='TOSS'?'토스증권':add.custom.trim();
  const nhGeneral=()=>add.broker==='NH'&&add.type==='GENERAL';
  const row1=el('div',null,'reg-chips'),row2=el('div',null,'reg-chips'),msg=el('p','','reg-msg');
  row1.setAttribute('role','group');row1.setAttribute('aria-label','증권사');row2.setAttribute('role','group');row2.setAttribute('aria-label','계좌 종류');
  for(const [k,t] of [['NH','NH투자증권'],['TOSS','토스증권'],['OTHER','기타 증권사']]){const b=btn(t,()=>{add.broker=k;if(k==='NH'&&add.type==='GENERAL')add.type='ISA';render()});b.setAttribute('aria-pressed',String(add.broker===k));row1.append(b)}
  for(const [k,t] of Object.entries(TYPE_NAMES)){const b=btn(t,()=>{add.type=k;render()});b.setAttribute('aria-pressed',String(add.type===k));if(k==='GENERAL'&&add.broker==='NH')b.disabled=true;row2.append(b)}
  const custom=el('input'),name=el('input');
  custom.placeholder='증권사 이름(예: 키움증권)';custom.setAttribute('aria-label','증권사 이름');custom.value=add.custom;custom.maxLength=30;custom.addEventListener('input',()=>{add.custom=custom.value});
  name.placeholder=TYPE_NAMES[add.type]+' (계좌 이름, 선택)';name.setAttribute('aria-label','계좌 이름');name.value=add.name;name.maxLength=60;name.addEventListener('input',()=>{add.name=name.value});
  const line=el('div',null,'reg-row');if(add.broker==='OTHER')line.append(custom);line.append(name);
  const go=btn(addBusy?'추가하는 중…':'이 계좌 추가',async()=>{
   if(addBusy)return;
   if(!UI?.addAccount){msg.textContent='계좌 목록 기능을 불러오지 못했어요. 새로고침해 주세요.';msg.className='reg-msg bad';return}
   if(nhGeneral()){msg.textContent=NH_GENERAL;msg.className='reg-msg bad';return}
   const broker=brokerName(),accountName=add.name.trim()||TYPE_NAMES[add.type];
   if(!broker){msg.textContent='증권사 이름을 적어 주세요.';msg.className='reg-msg bad';return}
   addBusy=true;render();
   try{const made=await UI.addAccount({broker,accountName,accountType:add.type,allowSameType:add.confirmSame===broker+'|'+add.type});add.confirmSame=null;if(closed)return;addOpen=false;add.name='';add.custom='';pickAccount(made.id);say(made.existed?broker+' · '+accountName+' 계좌가 이미 있어서 그 계좌를 골랐어요.':broker+' · '+accountName+' 계좌를 추가했어요. 이제 자료를 넣으면 이 계좌로 저장돼요.')}
   catch(e){if(closed)return;if(e?.code==='SAME_TYPE_EXISTS'){add.confirmSame=broker+'|'+add.type;say(e.message+' 같은 계좌라면 위 목록에서 그 계좌를 고르고, 정말 다른 계좌면 "이 계좌 추가"를 한 번 더 누르세요.',true)}else say(String(e?.message||'계좌를 추가하지 못했어요.').slice(0,160),true)}
   finally{addBusy=false;if(!closed)render()}
  },'primary');go.disabled=addBusy;
  addBox.append(el('p','증권사','reg-msg'),row1,el('p','계좌 종류','reg-msg'),row2,line,go,msg);
  if(add.broker==='NH')msg.textContent=NH_GENERAL;
 }
 // 보유 직접 입력 카드(작은 입력 줄)
 let holdForm=null;
 // 카드형 캡처(NH 퇴직연금 등)에서 읽은 숫자 확인 정보. 화면에만 두고 저장하지 않는다(값 저장 금지).
 // 계좌 id → [{meta, names:Set(이름), code, accepted}] / 계좌 id → [현금성자산 금액]
 let ocrChecks=new Map(),ocrCash=new Map(),ocrRow=new WeakMap();
 // ocrRow: 보유 줄(객체) → 확인 항목. 이름만 고쳐도 확인 대상에서 빠지지 않게 줄 자체에 묶는다.
 const ocrList=id=>ocrChecks.get(id)||[];
 const rowsOf=id=>(g('EXT_ASSETS')||[]).map((x,i)=>({x,i})).filter(({x})=>(x.accountId||'legacy-'+x.accountType)===id);
 function ocrFor(x,id){const list=ocrList(id),bound=x&&typeof x==='object'?ocrRow.get(x):null;if(bound&&list.includes(bound))return bound;const n=norm(x.name),c=String(x.code||'');return list.find(o=>c&&o.code===c||o.names.has(n))||null}
 // 숫자가 서로 안 맞거나 확인하지 못한 줄 중, 아직 고치거나 '맞아요'를 누르지 않은 것.
 function ocrOpen(id){const rows=rowsOf(id);return ocrList(id).filter(o=>o.meta.status!=='ok'&&!o.accepted&&rows.some(({x})=>ocrFor(x,id)===o))}
 function ocrOpenAll(){let n=0;for(const id of ocrChecks.keys())n+=ocrOpen(id).length;return n}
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
  renderOcrChecks(rows);
  const props=rows.filter(({x})=>x.match?.status==='proposal'&&!x.code).length;
  if(props)holdBox.append(btn('이름이 정확히 맞는 '+props+'종목 코드 붙이기',()=>{const n=applyNameCodes();say(n?n+'종목에 종목코드를 붙였어요. 저장을 누르면 반영돼요.':'붙일 코드가 없어요.');render()}));
  if(!rows.length){holdBox.append(el('p','아직 이 계좌에 보유종목이 없어요. 잔고 파일이나 잔고 화면 캡처를 넣어 보세요.','reg-msg'));return}
  const cards=el('div',null,'reg-cards');
  for(const {x,i} of rows){
   const k=C.key(x),tag=!saved.has(k)?['새로','new']:saved.get(k)!==C.comparable(x)?['바뀜','chg']:null,bad=x.match&&x.match.status!=='matched';
   const card=el('div',null,'reg-card'+(bad?' bad':'')),head=el('div',null,'reg-head'),grid=el('div',null,'reg-grid');
   head.append(el('b',x.name||'이름 없음'),tag?el('span',tag[0],'reg-tag '+tag[1]):el('span'));
   const o=ocrFor(x,target.id),seen=()=>{if(o)o.accepted=true};
   grid.append(input2('종목명',x.name,{},v=>{g('editExternalText')(i,'name',v);edited()}),input2('종목코드',x.code,{maxLength:20,placeholder:'코드 확인'},v=>{g('editExternalText')(i,'code',v);edited()}),
    input2('수량',x.quantity,{type:'number',min:'0',step:'any',inputMode:'decimal'},v=>{seen();g('editExternal')(i,'quantity',v);edited()}),input2('평균매입가',x.avgPrice,{type:'number',min:'0',step:'any',inputMode:'decimal'},v=>{seen();g('editExternal')(i,'avgPrice',v);edited()}));
   card.append(head,grid);
   // 캡처(카드형)에서 읽은 줄: 캡처 속 현재가·평가금액과 숫자 확인 결과, 화면 코드 후보.
   if(o){const m=o.meta;
    card.append(el('p','캡처: '+m.priceLabel+' '+(m.price==null?'못 읽음':fmtNum(m.price)+'원')+' · 평가금액 '+(m.value==null?'못 읽음':fmtNum(m.value)+'원')+(m.scale===1000?' · 1,000좌당 기준가라 1좌 값('+fmtNum(x.avgPrice)+'원)으로 넣었어요':''),'reg-msg'));
    if(m.status!=='ok'&&!o.accepted)card.append(el('p',m.reasons.join(' · ')+' — 캡처와 비교해 수량·평균매입가를 고치거나, 맞으면 "숫자 맞아요"를 눌러 주세요.','reg-msg bad'),btn('숫자 맞아요',()=>{o.accepted=true;render()}));
    if(m.hint&&!x.code)card.append(btn('화면 코드 '+m.hint.code+' · '+m.hint.name+'(으)로 맞추기',()=>applyHints([[o,x]])));
    else if(!x.code&&!m.inMaster&&!/^\d{6}$/.test(m.observedCode))card.append(el('p','상장 종목표에 없는 상품(펀드 등)이라 코드 없이 저장해요. 현재가는 자동으로 붙지 않아요.','reg-msg'));
   }
   // 저장된 시세와 연결: 코드가 확인된 종목은 지금 쓰는 현재가·출처를 함께 보여 준다.
   if(!bad&&x.code){const q=quoteOf(x.code),qty=Number(x.quantity),avg=Number(x.avgPrice);
    if(q){const pl=qty>0&&avg>0?(q.price-avg)*qty:null;card.append(el('p','현재가 '+fmtWon(q.price)+'원'+(pl===null?'':' · 평가손익 '+(pl>=0?'+':'')+fmtWon(pl)+'원')+' · '+(q.source||'시세')+(/T\d\d:\d\d/.test(String(q.observedAt||''))?' '+String(q.observedAt).slice(11,16):''),'reg-msg'))}
    else card.append(el('p','시세 받는 중 — 저장 후 보유종목 화면에서 자동으로 채워져요.','reg-msg'))}
   if(bad&&x.match?.reason)card.append(el('p',x.match.reason,'reg-msg bad'));
   card.append(btn('빼기',()=>{g('removeExternal')(i);render()}));cards.append(card);
  }
  holdBox.append(cards);
 }
 function fmtNum(n){const v=Number(n);return Number.isFinite(v)?v.toLocaleString('ko-KR',{maximumFractionDigits:5}):'-'}
 // 화면에 적힌 코드로 이름·코드 맞추기: 상장 종목표에서 그 코드의 이름으로 바꾼다. 사용자가 누를 때만.
 function applyHints(pairs){
  let n=0,merged=0,kept=0;
  for(const [o,x] of pairs){const h=o.meta.hint;if(!h||x.code)continue;
   // 같은 계좌에 그 종목코드 줄이 이미 있으면(저장된 종목) 새 줄을 만들지 않고, 사용자가 고르면 기존 줄을 캡처 값으로 바꾼다.
   const id=x.accountId||'legacy-'+x.accountType,same=rowsOf(id).map(r=>r.x).find(r=>r!==x&&String(r.code||'')===h.code);
   if(same){
    const ok=typeof root.confirm==='function'&&root.confirm(h.name+' 종목이 이미 있어요.\n지금 줄: 수량 '+fmtNum(same.quantity)+' · 매입가 '+fmtNum(same.avgPrice)+'\n캡처 값: 수량 '+fmtNum(x.quantity)+' · 매입가 '+fmtNum(x.avgPrice)+'\n캡처 값으로 바꿀까요? (취소하면 둘 다 그대로 둬요)');
    if(!ok){kept++;continue}
    g('extCheckpoint')?.();same.quantity=x.quantity;same.avgPrice=x.avgPrice;same.needsReview=false;
    const assets=g('EXT_ASSETS')||[],at=assets.indexOf(x);if(at>=0)assets.splice(at,1);
    ocrRow.set(same,o);o.code=h.code;o.names.add(norm(h.name));merged++;continue}
   x.code=h.code;x.name=h.name;o.code=h.code;o.names.add(norm(h.name));n++}
  if(merged){g('extResolveCodes')?.();g('showExternalSaveButton')?.();say(merged+'종목은 이미 있던 줄을 캡처 값으로 바꿨어요. 저장을 누르면 반영돼요.')}
  if(kept&&!n&&!merged)say('이미 있는 종목이라 화면 코드를 적용하지 않았어요. 두 줄 중 맞지 않는 줄을 빼 주세요.');
  if(n){g('extResolveCodes')?.();g('showExternalSaveButton')?.();say(n+'종목을 화면에 적힌 종목코드로 맞췄어요. 저장을 누르면 반영돼요.')}
  render();
 }
 function renderOcrChecks(rows){
  const id=target.id,checks=ocrList(id).map(o=>({o,row:rows.find(({x})=>ocrFor(x,id)===o)})).filter(c=>c.row),amounts=ocrCash.get(id)||[];
  if(!checks.length&&!amounts.length)return;
  const open=ocrOpen(id).length,box=el('div',null,'reg-card'+(open?' bad':''));
  box.append(el('b','캡처에서 읽은 값 확인'+(open?' · 확인 필요 '+open+'종목':' · 모두 맞음')),el('p','캡처 안의 숫자끼리(수량×현재가=평가금액, 매입가↔손익·수익률) 맞춰 봤어요. 틀린 칸은 아래 종목 카드에서 고치면 돼요.','reg-msg'));
  // 머리줄은 thead에, 좁은 화면에서도 카드로 바꾸지 않고 한 줄씩(keep-rows). 넓으면 틀에서 옆으로 밀어 본다.
  const t=el('table',null,'reg-table keep-rows'),thead=el('thead'),hr=el('tr');for(const h of ['종목','수량','매입가','현재가','평가금액','확인'])hr.append(el('th',h));thead.append(hr);t.append(thead);
  for(const {o,row} of checks){const m=o.meta,tr=el('tr'),good=m.status==='ok'||o.accepted;
   tr.append(el('td',row.x.name),el('td',fmtNum(m.quantity)+(m.unit||'')),el('td',fmtNum(m.shownAvg)),el('td',m.price==null?'-':fmtNum(m.price)),el('td',m.value==null?'-':fmtNum(m.value)),el('td',m.status==='ok'?'맞음':o.accepted?'확인함':'확인 필요',good?'ok':'bad'));t.append(tr)}
  for(const a of amounts){const tr=el('tr');tr.append(el('td','현금성자산'),el('td','-'),el('td','-'),el('td','-'),el('td',fmtNum(a)),el('td','보유종목 아님'));t.append(tr)}
  const wrap=el('div',null,'reg-scroll');wrap.tabIndex=0;wrap.setAttribute('role','region');wrap.setAttribute('aria-label','캡처 확인 표, 옆으로 밀어 더 보기');wrap.append(t);box.append(wrap);
  const hints=checks.filter(({o,row})=>o.meta.hint&&!row.x.code);
  if(hints.length>1)box.append(btn('화면에 적힌 코드로 '+hints.length+'종목 한 번에 맞추기',()=>applyHints(hints.map(({o,row})=>[o,row.x]))));
  for(const a of amounts)box.append(btn('현금성자산 '+fmtNum(a)+'원을 보유 한 줄로 넣기',()=>{
   try{const r={accountType:target.type,code:'',name:'현금성자산',quantity:1,avgPrice:a,source:'OCR'};root.ExternalCore.validate([r]);g('extImportQuiet')([r]);ocrCash.set(id,amounts.filter(x=>x!==a));g('showExternalSaveButton')?.();say('현금성자산을 수량 1, 평균매입가 '+fmtNum(a)+'원 한 줄로 넣었어요. 저장을 누르면 반영돼요.');render()}catch(e){say(String(e?.message||e),true)}
  }));
  if(amounts.length)box.append(el('p','현금성자산은 종목이 아니라 기본으로 저장하지 않아요. 계좌 평가금액에 넣고 싶을 때만 한 줄로 넣으세요.','reg-msg'));
  holdBox.append(box);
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
  for(const r of trades)if(!r.id)assignId(r);
  // 고칠 칸이 있거나 수량이 다른 거래를 먼저, 나머지는 날짜 최신순. 한 번에 TRADE_PAGE건씩만 그린다(1,500건 파일도 가볍게).
  const rank=r=>tradeErrors(r).length?0:st.get(r.uid)?.kind==='conflict'?1:st.get(r.uid)?2:3;
  const ordered=trades.slice().sort((a,b)=>rank(a)-rank(b)||String(b.date).localeCompare(String(a.date)));
  const bad=ordered.filter(r=>rank(r)<2).length,dup=ordered.filter(r=>rank(r)===2).length;
  tradeBox.append(el('h3','매매내역 ('+trades.length+'건)'+(existing?'':' · 기존 거래와 비교하지 못했어요')));
  if(trades.length>TRADE_PAGE)tradeBox.append(el('p',(bad?'확인이 필요한 '+bad+'건을 먼저 보여 줘요. ':'')+(dup?'이미 저장된 거래 '+dup+'건은 저장할 때 건너뛰어요. ':'')+'고칠 게 없으면 바로 저장해도 돼요.','reg-msg'));
  for(const r of ordered.slice(0,tradeShown)){
   const errs=tradeErrors(r),s=st.get(r.uid),card=el('div',null,'reg-card'+(errs.length?' bad':s&&!r.force?' dup':'')),head=el('div',null,'reg-head'),grid=el('div',null,'reg-grid');
   const tag=errs.length?['고칠 칸: '+errs.join('·'),'bad']:s?.kind==='same'?['이미 저장됨','chg']:s?.kind==='dup'?['이미 있는 거래','chg']:s?.kind==='conflict'?['기존 '+s.existingQty+'주와 수량 다름','chg']:['새로','new'];
   head.append(el('b',(r.stock||'종목 입력')+' · '+(r.side==='SELL'?'매도':'매수')),el('span',tag[0],'reg-tag '+tag[1]));
   const side=el('select');for(const [v,t] of [['BUY','매수'],['SELL','매도']]){const o=el('option',t);o.value=v;side.append(o)}side.value=r.side;side.addEventListener('change',()=>{r.side=side.value;render()});const sl=el('label','매수·매도');sl.append(side);
   grid.append(input2('날짜',r.date,{type:'date',max:kstToday()},v=>{r.date=v;edited()}),input2('종목(이름·코드·티커)',r.stock,{},v=>{const x=resolveStock(v);r.stock=v;if(x){r.listing=x.listing;r.currency=x.currency;r.stock=stockName(x.listing)}else r.listing='';edited()}),sl,
    input2('수량',r.qty,{inputMode:'numeric'},v=>{r.qty=v.trim();edited()}),input2('거래금액'+(r.currency==='USD'?'(달러)':'(원)'),r.gross,{inputMode:'decimal'},v=>{r.gross=v.trim();edited()}),input2('수수료(선택)',r.fee,{inputMode:'decimal'},v=>{r.fee=v.trim();edited()}));
   card.append(head,grid);
   const q=Number(String(r.qty).replace(/,/g,'')),gr=Number(String(r.gross).replace(/,/g,''));if(q>0&&gr>0)card.append(el('p','단가(금액÷수량) 약 '+(gr/q).toLocaleString('ko-KR',{maximumFractionDigits:2})+(r.currency==='USD'?'달러':'원'),'reg-msg'));
   const row=el('div',null,'reg-row');
   if(s&&s.kind!=='same'&&!errs.length){const l=el('label',' 그래도 저장'),c=el('input');c.type='checkbox';c.checked=r.force;c.addEventListener('change',()=>{r.force=c.checked;render()});l.prepend(c);row.append(l)}
   row.append(btn('빼기',()=>{trades=trades.filter(x=>x!==r);render()}));card.append(row);cards.append(card);
  }
  tradeBox.append(cards);
  if(trades.length>tradeShown)tradeBox.append(btn('더 보기 ('+(trades.length-tradeShown)+'건 남음)',()=>{tradeShown+=TRADE_PAGE;render()}));
 }
 function assignId(r){
  const book=r.book||target?.book;if(!book)return;r.book=book;
  const sig=[r.date,r.listing,r.side,r.qty,r.gross,r.uid].join('|');r.id=prefix(book,'m')+':'+String(r.date).replace(/-/g,'')+':'+fnv(sig)+':1';
 }

 // ---- 파일·캡처 읽기 ----------------------------------------------------
 // 형식 패턴(저장된 열 연결)을 먼저 찾고, 없으면 열 이름 자동 인식으로 읽는다. 둘 다 안 되면 열 짝짓기 화면을 띄운다.
 const manualAccounts=()=>accounts().filter(a=>!a.auto).map(a=>({id:a.id,type:a.type,broker:a.broker}));
 function suggest(info){
  if(!IP)return {id:null,candidates:[]};
  try{return IP.suggestAccount({...info,accounts:manualAccounts(),savedHoldings:[...(g('EXT_SAVED_ROWS')||[]),...(g('EXT_ASSETS')||[])]})}catch{return {id:null,candidates:[]}}
 }
 async function sheetsOf(file){
  if(!BF)throw Error('파일 읽기 모듈이 없습니다.');
  if(file.size>MAX_FILE_BYTES)throw Error(file.name+': 파일이 너무 커요(8MB까지).');
  const bytes=new Uint8Array(await file.arrayBuffer());let first;
  try{first=await BF.readRows(bytes,file.name)}catch(e){throw Error(file.name+': '+(BF.MESSAGES?.[e?.code]||'파일을 읽지 못했어요.'))}
  const out=[first];const n=first.sheetNames?Math.min(first.sheetNames.length,5):1;
  for(let i=1;i<n;i++){try{out.push(await BF.readRows(bytes,file.name,{sheetIndex:i}))}catch{}}
  return out;
 }
 // 한 시트 → {type,pattern,holdings|trades,cash}. book·계좌는 지금 고른 계좌(target) 기준.
 async function convertSheet(rows,want,acct){
  const found=IP?IP.detect(rows):[];
  const pick=type=>found.find(x=>x.pattern.type===type)?.pattern||null;
  if(want!=='hold'&&acct.book){
   const pattern=pick('trade');let t=null;
   try{const usMap=BF.hasForeignCode(rows)?await BF.loadUsMap():null;t=BF.convert(rows,{account:convertAccount(acct.book),usMap,pattern})}catch{}
   if(t?.table&&t.stats.trades>0){let c=null;try{c=BF.cashEvents(rows,{pattern})}catch{}return {type:'trade',pattern,stats:t.stats,trades:fromTable(t.table,acct.book,'f'),cash:c}}
   // 매매는 없고 배당·입출금만 있는 거래내역도 받는다.
   if(t?.table&&t.stats.nonTrade>0){let c=null;try{c=BF.cashEvents(rows,{pattern})}catch{}if(c?.events?.length)return {type:'trade',pattern,stats:t.stats,trades:[],cash:c}}
  }
  if(want!=='trade'){
   const pattern=pick('hold');let h=null;try{h=BF.convertHoldings(rows,{pattern})}catch{}
   if(h?.holdings?.length)return {type:'hold',pattern,stats:h.stats,holdings:h.holdings};
  }
  return null;
 }
 function rememberFile(res,rows,acct){
  if(!IP||!acct?.id||!/^[A-Za-z0-9-]{1,64}$/.test(acct.id))return;
  try{
   if(res.pattern){IP.remember(res.pattern,acct.id);return}
   // 자동 인식으로 읽은 새 형식은 열 연결을 패턴으로 남긴다(열 이름만).
   const at=res.stats?.headerRow?res.stats.headerRow-1:-1,headers=at>=0?BF.headersOf(rows[at]):null;if(!headers)return;
   const map=res.type==='hold'?Object.fromEntries(Object.entries(BF.holdingColumns(headers)).map(([k,v])=>[k,headers[v]])):res.stats.matched;
   IP.upsert({kind:'file',type:res.type,broker:acct.broker||'',title:(acct.broker||'')+' '+(res.type==='hold'?'잔고':'거래내역'),headers,map,rules:{},accountIds:[acct.id]});
  }catch{}
 }
 async function readFile(file,want,acct,{force=false}={}){
  const sheets=await sheetsOf(file);
  for(const r of sheets){
   const res=await convertSheet(r.rows,want,acct);if(!res)continue;
   if(!force){const sg=suggest({fileName:file.name,pattern:res.pattern,holdings:res.holdings||[],current:acct.id});if(sg.against)return {pending:{file,suggested:sg}}}
   if(res.type==='hold'&&!acct.ext)throw Error(file.name+': 잔고(보유종목) 파일이에요. NH 일반계좌 보유종목은 자동으로 받아와서 따로 넣지 않아요. ISA·연금저축·IRP 잔고라면 위에서 그 계좌를 고르거나 "+ 계좌 추가"로 만든 뒤 다시 넣어 주세요.');
   rememberFile(res,r.rows,acct);
   if(res.type==='hold')return {holdings:res.holdings.map(x=>({accountType:acct.type,code:x.code,name:x.name,quantity:x.quantity,avgPrice:x.avgPrice,source:'file'})),stats:res.stats,holdDay:holdDayOf(file.name,r.rows.slice(0,4).map(x=>(Array.isArray(x)?x:[x]).join(' ')).join(' | '))};
   return {trades:res.trades,stats:res.stats,cash:res.cash,prefix:prefix(acct.book,'f'),headText:r.rows.slice(0,3).map(x=>(Array.isArray(x)?x:[x]).join(' ')).join(' | ')};
  }
  // 처음 보는 형식: 열 짝짓기를 연다.
  const gu=IP?.guess?.(sheets[0].rows);
  if(gu&&gu.headers.length>=3){mapping={file,rows:sheets[0].rows,guess:gu,type:want==='hold'?'hold':want==='trade'?'trade':gu.type,map:{...gu.map[want==='hold'?'hold':want==='trade'?'trade':gu.type]},rules:{},broker:acct.broker||''};return {mapping:true}}
  throw Error(file.name+': 보유종목이나 매매내역을 찾지 못했어요. 증권사에서 받은 원본 잔고·거래내역 파일인지 확인해 주세요.');
 }
 async function readImage(file,want,acct,progress,{force=false}={}){
  const E=root.MYInvestOcrEngineV1;if(!E)throw Error('글자 인식 모듈이 없습니다.');
  const data=await E.recognize(file,{progress}),text=data?.text||'';
  const img=IP?IP.detectImage(text):[],imgPattern=img[0]?.score>=0.8?img[0].pattern:null;
  if(!force){const sg=suggest({fileName:file.name,text,pattern:imgPattern,current:acct.id});if(sg.against)return {pending:{file,suggested:sg}}}
  const holdHint=imgPattern?imgPattern.type==='hold':/평균|매입|평단/.test(text)&&/수량|잔고/.test(text);
  let tradeRows=[];
  if(want!=='hold'&&acct.book&&TI&&!(want==='auto'&&imgPattern?.type==='hold')){const m=await TI.master();const {table}=TI.parse(text,{account:convertAccount(acct.book),master:m,now:Date.now()});tradeRows=fromTable(table,acct.book,'i')}
  const useHold=want==='hold'||(want==='auto'&&acct.ext&&(holdHint||!tradeRows.length));
  const keep=type=>{if(!IP||!/^[A-Za-z0-9-]{1,64}$/.test(acct.id))return;try{if(imgPattern&&imgPattern.type===type)IP.remember(imgPattern,acct.id);else{const words=IP.imageWords(text);if(words.length>=3)IP.upsert({kind:'image',type,words,broker:acct.broker||'',title:(acct.broker||'')+' '+(type==='hold'?'잔고':'매매')+' 캡처',accountIds:[acct.id]})}}catch{}};
  if(useHold&&acct.ext){
   const d=await g('ocrImage')(file,{type:acct.type,firstPass:data,progress:t=>say(t)});
   const parsed=root.ExternalCore.parseAny(d,acct.type,master());
   // 카드형: 여러 장을 다 읽은 뒤 겹친 종목을 한 번만 남기려고 바로 넣지 않고 모아서 돌려준다.
   if(parsed.layout==='card'&&(parsed.holdings.length||parsed.cash.length)){keep('hold');return {cards:{items:parsed.holdings.map((h,k)=>({holding:h,meta:parsed.cards[k]})),cash:parsed.cash,skipped:parsed.skipped,warnings:parsed.warnings}}}
   if(parsed.layout==='card')throw Error(file.name+': 카드형 잔고 화면으로 보이지만 온전한 카드가 없어요. '+(parsed.warnings||[]).join(' ')+' 종목명·코드부터 매입가 줄까지 한 카드가 다 보이게 캡처해 주세요.');
   if(parsed.holdings.length){keep('hold');return {holdings:parsed.holdings,warnings:parsed.warnings}}
   if(want==='hold')throw Error(file.name+': 보유종목을 찾지 못했어요. 표 화면은 종목명·수량·평균매입가 머리글이, 카드 화면(NH 퇴직연금 등)은 종목명·코드·잔고·매입가가 보이게 캡처해 주세요.');
  }
  if(tradeRows.length){keep('trade');return {trades:tradeRows}}
  throw Error(file.name+': '+(acct.ext?'보유종목이나 ':'')+'매매내역을 찾지 못했어요. 날짜·종목·수량·금액이 보이게 다시 캡처해 주세요.');
 }
 // 이름만 있는 잔고 종목: 상장 종목표에서 이름이 정확히 하나만 맞는 경우(proposal)에만 그 코드를 붙인다. 추측하지 않는다.
 function quoteOf(code){try{const q=g('extValuationPrices')?.()?.[code];return q&&Number(q.price)>0?q:null}catch{return null}}
 function fmtWon(n){return Math.round(Number(n)).toLocaleString('ko-KR')}
 function applyNameCodes(filter=()=>true){
  g('extResolveCodes')?.();let n=0;
  for(const x of g('EXT_ASSETS')||[]){
   if((x.accountId||'legacy-'+x.accountType)!==target?.id||!filter(x))continue;
   if(x.match?.status==='proposal'&&/^[0-9A-Z]{6}$/.test(String(x.match.proposedCode||''))&&!x.code){x.code=x.match.proposedCode;if(x.match.canonicalName)x.name=x.match.canonicalName;n++}
  }
  if(n){g('extResolveCodes')?.();g('showExternalSaveButton')?.()}
  return n;
 }
 async function handle(files,{force=false,acctId=null}={}){
  if(busy||!files.length)return;if(!userKey()){say('로그인이 필요해요.',true);return}
  if(acctId)pickAccount(acctId,{quiet:true});
  const images=files.filter(f=>/^image\//.test(f.type)),data=files.filter(f=>!/^image\//.test(f.type));
  if(images.length>MAX_IMAGES||images.some(f=>f.size>MAX_IMAGE_BYTES)){say('캡처는 한 번에 '+MAX_IMAGES+'장, 한 장에 10MB까지 넣을 수 있어요.',true);return}
  if(target.ext)root.ExternalAccountUI?.setTarget?.(target.id);
  busy=true;renderBar();const user=userKey(),acct=target,errors=[],cardBatch=[],cardCash=[],cardNotes=[];let held=0,traded=0,changed=0,coded=0,cashCount=0,waiting=0,mapped=0,cardFiles=0;
  try{
   try{await g('loadExternalMaster')?.()}catch{}
   const all=[...data,...images];
   for(let n=0;n<all.length;n++){
    const f=all[n];if(closed||user!==userKey())return;
    say('읽는 중 '+(n+1)+'/'+all.length+' · '+f.name+'\n'+acct.label+' 계좌로 읽고 있어요.',false,{busy:true});
    try{
     const r=/^image\//.test(f.type)?await readImage(f,kind,acct,p=>say('읽는 중 '+(n+1)+'/'+all.length+' · 캡처 글자 인식 '+Math.round(p*100)+'%',false,{busy:true}),{force}):await readFile(f,kind,acct,{force});
     if(r.pending){pending=pending.filter(x=>x.file!==r.pending.file);pending.push({...r.pending,acctId:acct.id});waiting++;continue}
     if(r.mapping){mapped++;continue}
     if(r.cards){cardFiles++;cardBatch.push(...r.cards.items);cardCash.push(...r.cards.cash);cardNotes.push(...(r.cards.warnings||[]));continue}
     if(r.holdings){root.ExternalCore.validate(r.holdings);const res=g('extImportQuiet')(r.holdings);held+=res.added;changed+=res.changed;logRead(acct,{holdings:r.holdings.length,holdDay:r.holdDay||null});const got=new Set(r.holdings.map(x=>String(x.name||'').trim()));coded+=applyNameCodes(x=>got.has(String(x.name||'').trim()))}
     if(r.trades?.length){trades.push(...r.trades);traded+=r.trades.length;tradeShown=TRADE_PAGE}
     if(r.trades?.length||r.cash?.events?.length){
      // 조회된 기간: 파일 이름·설명 줄에 적힌 기간이 있으면 그것, 없으면 파일 속 거래 날짜 범위.
      const days=[...(r.trades||[]).map(t=>dayOf(t.date)),...(r.cash?.events||[]).map(e=>dayOf(e.date))].filter(Boolean).sort();
      const fromFile=CL?.periodFromName?.(f.name)||CL?.periodFromText?.(r.headText||'');
      logRead(acct,{period:fromFile?{...fromFile,src:'파일에 적힌 기간'}:days.length?{from:days[0],to:days[days.length-1],src:'파일 속 거래 날짜'}:null,trades:r.trades?.length||0,cash:r.cash?.events?.length||0});
     }
     if(r.cash?.events?.length){const seen=new Set(cash.map(c=>c.key));for(const e of r.cash.events){const key=r.prefix+'|'+e.date+'|'+e.kind+'|'+e.code+'|'+e.amount+'|'+e.label+'|'+f.name;if(seen.has(key))continue;seen.add(key);cash.push({...e,key,prefix:r.prefix,file:f.name,acctId:acct.id});cashCount++}}
    }catch(e){errors.push(String(e?.message||e).slice(0,200))}
   }
   if(traded)await loadExisting(false);
   const notes=[];
   if(cardBatch.length||cardCash.length){
    if(closed||user!==userKey())return;
    const C=root.ExternalCore,merged=C.mergeCards(cardBatch),ok=[];let badName=0;
    for(const it of merged.items){try{C.validate([it.holding]);ok.push(it)}catch{badName++}}
    if(ok.length){const res=g('extImportQuiet')(ok.map(x=>x.holding));held+=res.added;changed+=res.changed;
     const list=ocrList(acct.id).filter(o=>!ok.some(it=>o.names.has(norm(it.holding.name))||it.holding.code&&o.code===it.holding.code));
     const rowsNow=rowsOf(acct.id).map(({x})=>x);
     for(const it of ok){const o={meta:it.meta,names:new Set([norm(it.holding.name),norm(it.meta.ocrName)]),code:it.holding.code||'',accepted:false};list.push(o);
      const k=C.key({...it.holding,accountId:acct.id}),x=rowsNow.find(r=>C.key({...r,accountId:acct.id})===k)||rowsNow.find(r=>norm(r.name)===norm(it.holding.name));if(x)ocrRow.set(x,o)}
     ocrChecks.set(acct.id,list);coded+=applyNameCodes(x=>ok.some(it=>norm(it.holding.name)===norm(x.name)))}
    if(cardCash.length)ocrCash.set(acct.id,[...new Set(cardCash)]);
    logRead(acct,{holdings:ok.length});
    const open=ok.filter(x=>x.meta.status!=='ok').length,hints=ok.filter(x=>x.meta.hint&&!x.holding.code).length;
    notes.push('캡처 '+cardFiles+'장에서 카드 '+ok.length+'종목을 읽었어요'+(merged.duplicates.same+merged.duplicates.differ?'(겹친 종목 '+(merged.duplicates.same+merged.duplicates.differ)+'개는 한 번만 넣었어요)':''));
    if(open)notes.push('숫자가 서로 맞는지 확인하지 못한 '+open+'종목은 아래에서 고치거나 "숫자 맞아요"를 눌러야 저장돼요');
    if(hints)notes.push('이름이 흐리게 읽힌 '+hints+'종목은 화면에 적힌 종목코드로 맞출 수 있어요(아래 버튼)');
    if(badName)notes.push('이름을 읽지 못한 카드 '+badName+'개는 넣지 않았어요');
    const uniq=[...new Set(cardNotes)];if(uniq.length)notes.push(...uniq.map(x=>x.replace(/[.]$/,'')));
    const savedOnly=(g('EXT_SAVED_ROWS')||[]).filter(r=>(r.accountId||'legacy-'+r.accountType)===acct.id&&!ok.some(it=>C.key({...it.holding,accountId:acct.id})===C.key(r)||norm(it.holding.name)===norm(r.name)||it.meta.hint&&r.code===it.meta.hint.code));
    if(savedOnly.length&&ok.length)notes.push('이번 캡처에 없는 저장 종목 '+savedOnly.length+'개는 그대로 뒀어요. 판 종목이면 아래에서 빼기를 눌러 주세요');
   }
   if(coded)notes.push('잔고 종목 '+coded+'개는 이름이 정확히 맞는 종목코드를 붙였어요');
   if(waiting)notes.push('파일 '+waiting+'개는 다른 계좌 것으로 보여요. 아래에서 계좌를 골라 주세요');if(mapped)notes.push('처음 보는 형식이에요. 아래에서 열을 한 번 짝지어 주세요');
   render();
   const p=plan(),lines=[],acts=[],T=tally(),st=classify();
   for(const r of trades){const t=sideName(r);T.add(t,'read');if(tradeErrors(r).length)T.add(t,'err');else if(st.get(r.uid)&&!r.force)T.add(t,'skip')}
   for(const c of cash)T.add(cashName(c.kind),'read');
   for(const x of readLog.values())lines.push(x.label+' 계좌'+(x.from?' · '+periodLine(x):'')+(x.holdings?' · 보유 '+x.holdings+'종목 읽음':''));
   lines.push(...tallyText(T,false));
   if(errors.length)lines.push('읽지 못한 파일 '+errors.length+'개: '+errors.join(' / '));
   if(notes.length)lines.push(notes.join('. ')+'.');
   const canSave=!p.bad&&!p.ocr&&(p.h.dirty||p.ready.length||p.cash);
   if(canSave)acts.push(['지금 저장',()=>void doSave(),true]);
   if(p.bad)acts.push(['고칠 줄 보기',()=>{try{tradeBox.scrollIntoView?.({block:'start',behavior:'smooth'})}catch{}}]);
   if(p.ocr)acts.push(['확인할 종목 보기',()=>{try{holdBox.scrollIntoView?.({block:'start',behavior:'smooth'})}catch{}},true]);
   if(errors.length)acts.push(['다른 파일 고르기',()=>input.click()]);
   const head=held||changed||traded||cashCount?'읽기 완료 · 아직 저장 전이에요':waiting||mapped?'확인이 필요해요':errors.length?'읽지 못했어요':'새로 넣은 내용이 없어요';
   say(head+(lines.length?'\n'+lines.join('\n'):'')+(canSave?'\n아래에서 확인하고 저장을 눌러 주세요.':''),errors.length>0&&!(held||changed||traded||cashCount),{actions:acts});
  }finally{busy=false;input.value='';render()}
 }
 input.addEventListener('change',()=>void handle([...(input.files||[])]));
 // 다른 계좌로 보이는 파일: 추천 계좌 또는 지금 계좌를 고르게 한다.
 function renderPending(){
  pendBox.replaceChildren();if(!pending.length)return;
  const list=accounts(),name=id=>list.find(a=>a.id===id)?.label||'계좌';
  for(const p of pending){
   const card=el('div',null,'reg-card bad'),row=el('div',null,'reg-row'),sg=p.suggested,ids=sg.better?.length?sg.better.slice(0,3):sg.id?[sg.id]:sg.candidates;
   card.append(el('b',p.file.name),el('p','이 파일은 '+ids.map(name).join(' 또는 ')+' 계좌 것으로 보여요'+(sg.reasons?.length&&ids.length===1&&ids[0]===sg.id?'('+sg.reasons.join('·')+')':'')+'. 지금 고른 계좌는 '+name(p.acctId)+'예요. 어느 계좌에 넣을까요?','reg-msg'));
   for(const id of ids)row.append(btn(name(id)+'에 넣기',()=>{pending=pending.filter(x=>x!==p);void handle([p.file],{force:true,acctId:id})},'primary'));
   row.append(btn(name(p.acctId)+'에 그대로 넣기',()=>{pending=pending.filter(x=>x!==p);void handle([p.file],{force:true,acctId:p.acctId})}),btn('빼기',()=>{pending=pending.filter(x=>x!==p);render()}));
   card.append(row);pendBox.append(card);
  }
 }
 // 처음 보는 형식: 표준 항목마다 파일의 열을 고르고, 구분(적요) 글자를 분류한다. 저장하면 다음부터 자동으로 읽는다.
 function renderMapping(){
  mapBox.replaceChildren();if(!mapping||!IP)return;
  const m=mapping,card=el('div',null,'reg-card'),grid=el('div',null,'reg-grid'),fields=m.type==='hold'?IP.HOLD_FIELDS:IP.TRADE_FIELDS,need=IP.REQUIRED[m.type];
  card.append(el('b','처음 보는 형식이에요 · '+m.file.name),el('p','파일의 열을 아래 항목에 한 번만 짝지어 주세요. 열 이름과 분류 규칙만 저장되고, 금액·종목 같은 값은 저장되지 않아요.','reg-msg'));
  const typeSel=el('select');for(const [v,t] of [['trade','거래내역'],['hold','잔고(보유종목)']]){const o=el('option',t);o.value=v;typeSel.append(o)}typeSel.value=m.type;
  typeSel.addEventListener('change',()=>{m.type=typeSel.value;m.map={...m.guess.map[m.type]};render()});const tl=el('label','파일 종류');tl.append(typeSel);grid.append(tl);
  for(const f of fields){
   const sel=el('select'),none=el('option','(없음)');none.value='';sel.append(none);
   for(const h of m.guess.headers){const o=el('option',h);o.value=h;sel.append(o)}
   const cur=m.map[f];sel.value=Array.isArray(cur)?cur[0]||'':cur||'';
   sel.addEventListener('change',()=>{if(sel.value)m.map[f]=f==='tax'?[sel.value]:sel.value;else delete m.map[f];render()});
   const l=el('label',(IP.FIELD_NAMES[f]||f)+(need.includes(f)?' *':''));l.append(sel);grid.append(l);
  }
  card.append(grid);
  if(m.type==='trade'&&m.map.side){
   const col=m.guess.headers.indexOf(Array.isArray(m.map.side)?m.map.side[0]:m.map.side),labels=[...new Set(m.rows.slice(m.guess.at+1,m.guess.at+3001).map(r=>String(r?.[col]??'').replace(/\s+/g,'')).filter(Boolean))].slice(0,30);
   if(labels.length){
    const rg=el('div',null,'reg-grid');
    for(const lab of labels){const sel=el('select'),auto=el('option','자동');auto.value='';sel.append(auto);for(const [v,t] of IP.RULE_KINDS){const o=el('option',t);o.value=v;sel.append(o)}sel.value=m.rules[lab]||'';sel.addEventListener('change',()=>{if(sel.value)m.rules[lab]=sel.value;else delete m.rules[lab]});const l=el('label',lab);l.append(sel);rg.append(l)}
    card.append(el('p','구분(적요) 글자를 어떻게 볼지 고르세요. "자동"은 매수·매도·배당 같은 말로 알아서 나눠요.','reg-msg'),rg);
   }
  }
  const msg=el('p','','reg-msg'),row=el('div',null,'reg-row');
  row.append(btn('이 형식 저장하고 다시 읽기',()=>{
   const missing=need.filter(f=>!m.map[f]).concat(m.type==='hold'&&!m.map.avg&&!m.map.cost?['avg']:[]);
   if(missing.length){msg.textContent=missing.map(f=>IP.FIELD_NAMES[f]||f).join('·')+' 열을 골라 주세요.';msg.className='reg-msg bad';return}
   try{IP.upsert({kind:'file',type:m.type,broker:target?.broker||m.broker||'',title:(target?.broker||'')+' '+(m.type==='hold'?'잔고':'거래내역'),headers:m.guess.headers,map:m.map,rules:m.rules,accountIds:target?.id&&/^[A-Za-z0-9-]{1,64}$/.test(target.id)?[target.id]:[]});
    const file=m.file;mapping=null;void handle([file],{force:true})}catch(e){msg.textContent=String(e?.message||e);msg.className='reg-msg bad'}
  },'primary'),btn('취소',()=>{mapping=null;render()}));
  card.append(row,msg);mapBox.append(card);
 }
 // 매매가 아닌 돈(배당·분배금·이자·대여수수료·입출금): 종류별 합과 줄 목록. 저장은 아래 저장 버튼이 매매와 함께 한다.
 function renderCash(){
  cashBox.replaceChildren();if(!cash.length)return;
  const names=CL?.KIND_NAMES||{},byKind=new Map();for(const c of cash){const k=(CL?.KINDS?.[c.kind])||'OTHER',x=byKind.get(k)||{n:0,sum:0};x.n++;x.sum+=Number(c.amount)||0;byKind.set(k,x)}
  cashBox.append(el('h3','입출금·배당 ('+cash.length+'줄) · 매매와 따로 저장돼요'));
  const sum=el('div',null,'reg-row');for(const [k,x] of byKind)sum.append(el('span',(names[k]||'기타')+' '+x.n+'줄 '+Math.round(x.sum).toLocaleString('ko-KR')+'원','reg-tag'));cashBox.append(sum);
  if(byKind.has('OTHER'))cashBox.append(el('p','"기타"는 적요로 종류를 알 수 없는 줄이에요. 자산 증감 합계에는 넣지 않고 목록에만 보여 줘요.','reg-msg'));
  const more=el('details');more.open=cashOpen;more.addEventListener('toggle',()=>{cashOpen=more.open});more.append(el('summary','줄 보기'));
  const list=el('div',null,'reg-cards');
  for(const c of cash.slice(0,200)){const card=el('div',null,'reg-card'),head=el('div',null,'reg-head');head.append(el('b',(names[CL?.KINDS?.[c.kind]]||'기타')+(c.name?' · '+c.name:'')),el('span',Math.round(c.amount).toLocaleString('ko-KR')+'원','reg-tag'));card.append(head,el('p',c.date+' · '+(c.label||'')+' · '+(accounts().find(a=>a.id===c.acctId)?.label||''),'reg-msg'),btn('빼기',()=>{cash=cash.filter(x=>x!==c);render()}));list.append(card)}
  if(cash.length>200)list.append(el('p','처음 200줄만 보여요. 저장은 전부 돼요.','reg-msg'));
  more.append(list);cashBox.append(more);
 }
 function plan(){
  const h=holdingChanges(),st=classify();let ready=[],skip=0,bad=0;
  for(const r of trades){if(r.kind==='m'){assignId(r)}if(tradeErrors(r).length){bad++;continue}const s=st.get(r.uid);if(s&&!r.force){skip++;continue}if(s?.kind==='same'){skip++;continue}ready.push(r)}
  return {h,ready,skip,bad,cash:cash.length,ocr:ocrOpenAll()};
 }
 function renderBar(){
  const p=plan(),parts=[];
  if(p.h.dirty)parts.push('보유 '+[p.h.added&&'추가 '+p.h.added,p.h.changed&&'변경 '+p.h.changed,p.h.removed&&'삭제 '+p.h.removed].filter(Boolean).join('·'));
  if(p.ready.length)parts.push('매매 '+p.ready.length+'건');
  if(p.cash)parts.push('입출금·배당 '+p.cash+'줄');
  if(p.skip)parts.push('이미 있는 매매 '+p.skip+'건 제외');
  if(p.bad)parts.push('고칠 칸이 있는 매매 '+p.bad+'건');
  if(p.ocr)parts.push('캡처 숫자 확인이 필요한 보유 '+p.ocr+'종목');
  barText.textContent=parts.length?parts.join(' · '):'저장할 변경이 없어요.';
  save.disabled=busy||p.bad>0||p.ocr>0||!(p.h.dirty||p.ready.length||p.cash);clear.hidden=!trades.length&&!cash.length&&!pending.length&&!readLog.size&&!p.h.dirty;
 }
 // 폰 입력: 칸을 고칠 때마다 전체를 다시 그리면 다음 칸으로 옮길 때 그 칸이 사라져 키보드가 닫힌다.
 // 입력 칸에 커서가 있는 동안은 저장 줄만 고치고, 입력 칸 밖으로 나갔을 때 한 번 다시 그린다.
 let viewDirty=false;
 function isField(a){return !!a&&typeof a.matches==='function'&&host.contains?.(a)&&a.matches('input:not([type=file]):not([type=checkbox]):not([type=radio]),select,textarea')}
 function edited(){if(closed)return;renderBar();if(isField(root.document?.activeElement)){viewDirty=true;return}render()}
 host.addEventListener?.('focusout',()=>setTimeout(()=>{if(viewDirty&&!closed&&!isField(root.document?.activeElement))render()},0));
 function render(){if(closed)return;viewDirty=false;renderChips();renderPending();renderMapping();renderHoldings();renderTrades();renderCash();renderBar()}
 // 보유 변경이 걸린 계좌(저장 결과를 계좌별 '현황 저장 완료'로 보여 주려고).
 function holdAccounts(){
  const C=root.ExternalCore,saved=new Map((g('EXT_SAVED_ROWS')||[]).map(r=>[C.key(r),r])),now=new Set(),ids=new Map();
  const idOf=r=>r.accountId||('type:'+r.accountType);
  for(const r of (g('EXT_ASSETS')||[]).filter(x=>x.source!=='synthetic-test')){const k=C.key(r);now.add(k);const o=saved.get(k);if(!o||C.comparable(o)!==C.comparable(r))ids.set(idOf(r),r)}
  for(const [k,r] of saved)if(!now.has(k))ids.set(idOf(r),r);
  return [...ids.entries()].map(([id,r])=>({id,accountId:r.accountId||null,accountType:r.accountType,label:accounts().find(a=>a.id===r.accountId)?.label||((TYPE_NAMES[r.accountType]||'')+' 계좌')}));
 }
 function holdSummary(a){
  const rows=(g('EXT_SAVED_ROWS')||[]).filter(r=>a.accountId?r.accountId===a.accountId:!r.accountId&&r.accountType===a.accountType),prices=G.prices();
  let value=0,priced=0,cost=0;for(const r of rows){const q=Number(r.quantity)||0,pr=Number(prices[r.code]?.price);cost+=q*(Number(r.avgPrice)||0);if(r.code&&pr>0){value+=q*pr;priced++}}
  const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10),won=v=>Math.round(v).toLocaleString('ko-KR')+'원';
  const fileDay=(a.accountId&&readLog.get(a.accountId)?.holdDay)||null,day=fileDay?fileDay+'(파일 기준)':today+'(파일에 기준일이 없어 저장한 날)';
  const money=priced&&priced===rows.length?'평가금액 합계 '+won(value):priced?'평가금액 합계 '+won(value)+'(현재가 확인 '+priced+'/'+rows.length+'종목) · 매입금액 합계 '+won(cost):'매입금액 합계 '+won(cost)+'(평가금액은 현재가 확인 뒤 보유종목에서 보여요)';
  return {count:rows.length,line:a.label+' 보유 현황 저장 완료 · 기준일 '+day+' · '+rows.length+'종목 · '+money};
 }
 // 입출금·배당 되돌리기: 저장 묶음(서버 importId) 단위. 한 번 더 눌러야 지운다.
 function askUndoCash(ids){
  if(!CL||!ids.length)return;
  say('입출금·배당 저장 '+ids.length+'묶음을 되돌릴까요? 그 묶음으로 넣은 줄만 지워요.',false,{actions:[['되돌리기',()=>void undoCash(ids),true],['그대로 두기',()=>say('')]]});
 }
 async function undoCash(ids){
  if(busy||!CL)return;busy=true;renderBar();let removed=0;
  try{for(let i=0;i<ids.length;i++){say('되돌리는 중 · '+(i+1)+'/'+ids.length,false,{busy:true});const r=await CL.undo(ids[i]);if(r?.success===false)throw Error(r.message||r.code||'되돌리기 실패');removed+=Number(r?.removed)||0}
   say('되돌리기 완료 · 입출금·배당 '+removed+'건을 지웠어요',false,{ok:true,actions:[['입출금·배당 보기',goCash]]});cashHist?.();}
  catch(e){const m=String(e?.message||'');say(/ACTION|DISABLED|NOT_READY/.test(m)?'입출금·배당 되돌리기는 서버 반영 후 쓸 수 있어요':'되돌리지 못했어요 · '+m.slice(0,120)+(removed?' (먼저 '+removed+'건은 지웠어요)':''),true,{actions:[['다시 시도',()=>void undoCash(ids),true]]})}
  finally{busy=false;render()}
 }
 let cashHist=null;
 async function doSave(){
  if(busy)return;const p=plan();if(p.bad||p.ocr||!(p.h.dirty||p.ready.length||p.cash))return;
  busy=true;renderBar();const lines=[],check=[],acts=[],T=tally(),notes=[],cashImports=[];let failed=false,didTrades=false,didCash=false,didHold=false;
  for(const x of readLog.values())lines.push(x.label+' 계좌'+(x.from?' · '+periodLine(x):''));
  {const st=classify(),ready=new Set(p.ready);for(const r of trades){const t=sideName(r);T.add(t,'read');if(tradeErrors(r).length)T.add(t,'err');else if(!ready.has(r))T.add(t,'skip')}}
  for(const c of cash)T.add(cashName(c.kind),'read');
  try{
   if(p.h.dirty){
    const touched=holdAccounts();say('저장 중 · 보유 현황',false,{busy:true});
    try{const ok=await g('saveExternalAssets')({reviewed:true});
     if(ok){lastHoldKeys=new Set();didHold=true;
      say('저장 확인 중 · 서버에서 보유 현황을 다시 읽는 중',false,{busy:true});let reread=false;try{reread=(await g('loadExternalAssets')?.())!==false}catch{}
      for(const a of touched){const h=holdSummary(a);lines.push(h.line)}
      check.push('보유 '+touched.map(a=>holdSummary(a).count).reduce((x,y)=>x+y,0)+'종목'+(reread?'':'(다시 읽기 실패, 새로고침해 확인해 주세요)'));
     }else{failed=true;lines.push('보유 현황 저장 실패 · '+(doc.getElementById('externalStatus')?.textContent||'원인을 알 수 없어요'))}
    }catch(e){failed=true;lines.push('보유 현황 저장 실패 · '+(root.SafeDiagnostics?.message?.(e)||e?.message||''))}
   }
   if(p.ready.length){
    say('저장 중 · 매매내역',false,{busy:true});
    const rows=p.ready.map(toLedger),books=new Set(rows.map(r=>ledger.bookOf?.(r.id)?.book).filter(Boolean));
    const pre=new Set((existing?.trades||[]).map(t=>t.id)),byId=new Map(p.ready.map((x,k)=>[rows[k].id,x]));
    try{const r=await ledger.save(rows,(d,t)=>say('저장 중 · 매매내역 '+d+'/'+t,false,{busy:true}),{force:p.ready.filter(x=>x.force).map(x=>x.id)});
     const saved=new Set(p.ready);trades=trades.filter(x=>!saved.has(x));tradeShown=TRADE_PAGE;didTrades=true;
     if(r.conflicts?.length)notes.push('수량이 달라 보류한 매매 묶음 '+r.conflicts.length+'개는 매매내역에서 확인해 주세요');
     say('저장 확인 중 · 서버에서 매매내역을 다시 읽는 중',false,{busy:true});
     const v=await loadExisting(true);
     if(v){const ids=new Set(v.trades.map(t=>t.id)),mine=ledger.bookOf?v.trades.filter(t=>books.has(ledger.bookOf(t.id)?.book)):v.trades;let present=0;
      for(const row of rows){const t=sideName(byId.get(row.id)||row);if(pre.has(row.id))T.add(t,'skip');else if(ids.has(row.id)){T.add(t,'saved');present++}else if(r.crossSkipped)T.add(t,'skip');else T.add(t,'err')}
      const days=mine.map(t=>new Date(t.at+9*3600000).toISOString().slice(0,10)).sort();
      if(present<r.added){failed=true;check.push('매매: 저장했다는 '+r.added+'건 중 '+present+'건만 보여요')}
      else check.push('이 계좌 매매 총 '+mine.length+'건'+(days.length?'(거래 '+days[0]+' ~ '+days[days.length-1]+')':''));
     }else{for(const row of rows)T.add(sideName(byId.get(row.id)||row),'saved');check.push('매매: 다시 읽기 실패(서버 응답 기준 저장 '+r.added+'건), 매매내역에서 새로고침해 확인해 주세요')}
    }catch(e){failed=true;lines.push('매매 저장 실패 · '+String(e?.message||'').slice(0,120)+' · 일부만 저장됐을 수 있어요')}
   }
   if(p.cash&&CL){
    say('저장 중 · 입출금·배당',false,{busy:true});
    try{
     const groups=new Map();for(const c of cash){const x=groups.get(c.prefix)||[];x.push(c);groups.set(c.prefix,x)}
     let pre=null;try{pre=new Set(((await CL.events({force:true})).events||[]).map(e=>e.id))}catch(e){if(/NOT_READY/.test(String(e?.message||'')))throw e}
     const done=new Set(),all=[];
     for(const [pref,list] of groups){const {rows,skipped}=CL.toRows(list,pref);for(const x of skipped||[])T.add(cashName(x.event?.kind),x.reason==='금액 없음'?'skip':'err');if(rows.length){const r=await CL.save(rows,(d,t)=>say('저장 중 · 입출금·배당 '+d+'/'+t,false,{busy:true}));cashImports.push(...(r?.imports||[]));all.push(...rows)}list.forEach(x=>done.add(x))}
     cash=cash.filter(x=>!done.has(x));didCash=true;
     say('저장 확인 중 · 서버에서 입출금·배당을 다시 읽는 중',false,{busy:true});
     const nameOf=k=>CL.KIND_NAMES?.[k]||'기타';
     try{const v=await CL.events({force:true}),have=new Set((v.events||[]).map(e=>e.id));let present=0;
      for(const row of all){const t=nameOf(row.kind);if(pre?.has(row.id))T.add(t,'skip');else if(have.has(row.id)){T.add(t,'saved');present++}else T.add(t,'err')}
      if(all.some(row=>!have.has(row.id))){failed=true;check.push('입출금·배당: 서버에서 보이지 않는 줄이 있어요')}else check.push('입출금·배당 '+all.length+'건 확인')}
     catch{for(const row of all)T.add(nameOf(row.kind),'saved');check.push('입출금·배당: 다시 읽기 실패, 매매내역 › 입출금·배당에서 확인해 주세요')}
    }catch(e){failed=true;const m=String(e?.message||'');lines.push(/ACTION|DISABLED|NOT_READY|지원|없습니다/.test(m)?'입출금·배당은 저장 기능이 아직 서버에 반영되지 않아 저장하지 못했어요(읽은 목록은 남겨 뒀어요)':'입출금·배당 저장 실패 · '+m.slice(0,120))}
   }
   lines.splice(readLog.size,0,...tallyText(T,true));if(notes.length)lines.push(notes.join('. ')+'.');
   if(check.length)lines.push('서버에서 다시 읽어 확인: '+check.join(' · '));
   // 저장이 끝나면 입력 칸을 비워 다음 계좌·자료를 바로 넣을 수 있게 한다(실패하면 남겨 두고 다시 저장).
   if(!failed)clearInputs();
   if(failed)acts.push(['다시 저장',()=>void doSave(),true]);
   if(didTrades)acts.push(['매매내역 보기',()=>go('#/accounts/trades')]);
   if(didCash)acts.push(['입출금·배당 보기',goCash]);
   if(!failed&&cashImports.length)acts.push(['방금 넣은 입출금·배당 되돌리기',()=>askUndoCash(cashImports.slice())]);
   if(didHold)acts.push(['보유종목 보기',()=>go('#/accounts/holdings')]);
   say((failed?(didTrades||didCash||didHold?'일부만 저장됐어요':'저장하지 못했어요'):'저장 완료')+'\n'+lines.join('\n')+(failed?'':'\n입력 목록은 비웠어요. 다음 자료를 바로 넣을 수 있어요.\n잘못 넣었으면 아래 등록 기록에서 되돌릴 수 있어요.'),failed,{ok:!failed,actions:acts});
  }catch(e){say('저장하지 못했어요\n'+String(e?.message||e).slice(0,160),true,{actions:[['다시 저장',()=>void doSave(),true]]})}
  finally{busy=false;render()}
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
  holdHost.append(showHold,holdList);
  const cashHost=el('div'),cashList=el('div');
  cashHist=async()=>{
   if(!CL){cashList.replaceChildren(el('p','입출금·배당 모듈이 없어요.','reg-msg bad'));return}
   cashList.replaceChildren(el('p','불러오는 중…','reg-msg'));
   try{const st=await CL.state();if(!st||st.success===false||!Array.isArray(st.imports)){cashList.replaceChildren(el('p','입출금·배당 저장은 서버 반영 후 쓸 수 있어요.','reg-msg'));return}
    cashList.replaceChildren();if(!st.imports.length)cashList.append(el('p','입출금·배당 저장 기록이 없어요.','reg-msg'));
    for(const item of st.imports){const row=el('div',null,'reg-row');row.append(el('span',String(item.importedAt||'').slice(0,16).replace('T',' ')+' · '+item.count+'건','reg-msg'),btn('되돌리기',()=>askUndoCash([item.importId])));cashList.append(row)}
   }catch(e){cashList.replaceChildren(el('p',/로그인/.test(String(e?.message||''))?'로그인이 필요해요.':'기록을 불러오지 못했어요.','reg-msg bad'))}
  };
  cashHost.append(btn('입출금·배당 저장 기록 보기',()=>void cashHist()),cashList);
  histBody.append(tradeHost,holdHost,cashHost);
 });
 function check(){
  const u=userKey();
  if(u!==lastUser){lastUser=u;readLog=new Map();ocrChecks=new Map();ocrCash=new Map();trades=[];cash=[];pending=[];mapping=null;existing=null;holdForm=null;tradeShown=TRADE_PAGE;say(u?'':'로그인이 필요해요.',!u);if(u)void IP?.sync?.()}
  render();
 }
 check();
 // 자동 조회 계좌 고르는 목록도 다른 곳을 누르면 접는다. 지금 고른 계좌가 그 안에 있으면 펼친 채 둔다.
 const autoList=()=>chips.querySelector?.('.reg-auto')||null;
 const unwatch=root.MYInvestOutsideCloseV1?.watch({inline:true,inside:autoList,isOpen:()=>!closed&&!target?.auto&&autoList()?.open===true,close:()=>{autoList().open=false}});
 return Object.freeze({check,render,destroy(){closed=true;unwatch?.();nhPanel?.destroy?.();ledgerPanel?.destroy?.();host.replaceChildren()}});
}
root.MYInvestAccountRegisterV1=Object.freeze({create,accounts,bookFor,resolveStock,tradeErrors,toLedger,minor,rewrite,prefix});
})(globalThis);
