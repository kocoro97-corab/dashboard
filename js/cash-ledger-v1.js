(function(root){
'use strict';
/* 내 계좌관리 현금 장부: 입금·출금·배당·분배금·이자·대여수수료(매매가 아닌 돈의 흐름).
 * - 서버(TEST GAS CashLedger)에 사용자별로 저장하고, 업로드 단위로 되돌린다. 계좌번호는 저장하지 않는다.
 * - 어느 계좌 것인지는 매매 장부와 같은 id 접두어(nh{f|i|m}:{gen|isa|irp}: / x{f|i|m}:{계좌id}: / toss{f|i|m}:)로 나눈다.
 * - 매매 장부와 합쳐 계좌별·전체 원금 투입, 실현 매매손익(이동평균), 현금 수익을 같은 기준으로 계산한다.
 *   계좌별 합은 항상 전체와 같다(같은 기록을 계좌별로 나눠 더할 뿐이다). 서로 다른 통화는 환산하지 않는다. */
const CHUNK=200,ALL_TTL=60000,DAY=86400000;
const KINDS=Object.freeze({deposit:'DEPOSIT',withdraw:'WITHDRAW',dividend:'DIVIDEND',distribution:'DISTRIBUTION',interest:'INTEREST',lending:'LENDING',transfer:'TRANSFER',other:'OTHER'});
const KIND_NAMES=Object.freeze({DEPOSIT:'입금',WITHDRAW:'출금',DIVIDEND:'배당금',DISTRIBUTION:'분배금',INTEREST:'이자',LENDING:'대여수수료',TRANSFER:'주식 입출고',OTHER:'기타'});
const INCOME=Object.freeze(['DIVIDEND','DISTRIBUTION','INTEREST','LENDING']);
const listeners=new Set();
let cache=null,stampN=0,pending=null,computed=null;
const token=()=>{try{return typeof LS==='function'?LS('invest_session_token'):typeof root.LS==='function'?root.LS('invest_session_token'):null}catch{return null}};
async function call(action,extra){
 if(!token())throw Error('로그인이 필요합니다.');
 const post=typeof extPost==='function'?extPost:root.extPost;
 if(typeof post!=='function')throw Error('입출금 기록 연결 모듈이 없습니다.');
 return post(action,extra||{});
}
function notify(){cache=null;computed=null;stampN++;for(const f of [...listeners]){try{f()}catch{}}}
function subscribe(f){if(typeof f!=='function')return()=>{};listeners.add(f);return()=>listeners.delete(f)}
function fnv(s){let h=0x811c9dc5;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0}return h.toString(16).padStart(8,'0')}

// 파일에서 읽은 현금 줄 → 저장 행. prefix는 매매와 같은 계좌 접두어(예: 'xf:ext-…', 'nhf:isa').
// 같은 파일을 다시 넣어도 같은 id가 나와 서버가 건너뛴다. 같은 날 같은 금액이 두 번이면 순번으로 나눈다.
// 적요. 종목코드가 없는 배당·분배금 줄은 목록에서 어느 종목인지 알 수 있게 종목명을 붙인다(서버는 이름 칸이 따로 없다).
function labelOf(e,code,kind){
 const clean=v=>String(v||'').replace(/[\u0000-\u001f]/g,'').trim(),label=clean(e.label),name=clean(e.name);
 return ((!code&&name&&INCOME.includes(kind)&&!label.includes(name))?label+' · '+name:label).slice(0,30);
}
function toRows(events,prefix){
 const rows=[],skipped=[],seen=new Map();
 if(typeof prefix!=='string'||!/^[A-Za-z0-9._:-]{2,90}$/.test(prefix))throw Error('계좌를 먼저 고르세요.');
 for(const e of Array.isArray(events)?events:[]){
  const kind=KINDS[e?.kind]||'OTHER',day=String(e?.date||'');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)){skipped.push({event:e,reason:'날짜 없음'});continue}
  const amount=Math.round(Math.abs(Number(e.amount)||0));
  if(INCOME.includes(kind)||kind==='DEPOSIT'||kind==='WITHDRAW'){if(!amount){skipped.push({event:e,reason:'금액 없음'});continue}}
  const code=/^[0-9A-Z]{6}$/.test(String(e.code||''))?String(e.code):'';
  const sig=[day,kind,code,amount,String(e.label||'')].join('|'),n=(seen.get(sig)||0)+1;seen.set(sig,n);
  rows.push({id:prefix+':c:'+day.replace(/-/g,'')+':'+fnv(sig)+':'+n,at:Date.parse(day+'T00:00:00+09:00'),kind,listingId:code?'KR:'+code:null,currency:'KRW',
   amountMinor:kind==='WITHDRAW'?(amount?'-'+amount:'0'):String(amount),label:labelOf(e,code,kind),name:String(e.name||'').slice(0,60)});
 }
 return {rows,skipped};
}
async function state(){return call('cashLedgerState')}
async function save(rows,progress){
 if(!Array.isArray(rows)||!rows.length)throw Error('저장할 줄이 없습니다.');
 const clean=rows.map(({name,...r})=>r);
 const result={added:0,skipped:0,imports:[]};
 let rev=(await state()).revision;
 try{
  for(let i=0;i<clean.length;i+=CHUNK){
   const r=await call('cashLedgerSave',{events:clean.slice(i,i+CHUNK),expectedRevision:rev,confirmReplace:true});
   if(r?.success===false)throw Error(r.message||'입출금 저장 실패');
   rev=r.revision;result.added+=r.added;result.skipped+=r.skipped;if(r.importId)result.imports.push(r.importId);
   if(typeof progress==='function')progress(Math.min(clean.length,i+CHUNK),clean.length);
  }
 }finally{notify()}
 return result;
}
async function undo(importId){
 const rev=(await state()).revision;
 try{return await call('cashLedgerUndo',{importId,expectedRevision:rev,confirmReplace:true})}finally{notify()}
}
async function events({force=false}={}){
 const t=token();if(!force&&cache&&cache.token===t&&cache.until>Date.now())return cache.value;
 const v=await call('cashLedgerAll');
 if(v?.success===false)throw Error(v.code==='CASH_DISABLED'||/ACTION/.test(String(v.code||''))?'CASH_NOT_READY':(v.message||'입출금 기록을 불러오지 못했습니다.'));
 if(!Array.isArray(v?.events))throw Error('입출금 기록 형식 오류');
 if(token()!==t)throw Error('세션이 변경됐습니다.');
 cache={token:t,until:Date.now()+ALL_TTL,value:v};return v;
}

// ---- 계산 -------------------------------------------------------------
const bookOf=id=>root.MYInvestTradeLedgerV1?.bookOf?.(id)?.book||null;
const num=v=>{const n=Number(v);return Number.isFinite(n)?n:0};
function blank(){return {deposit:0,withdraw:0,invested:0,dividend:0,distribution:0,interest:0,lending:0,income:0,other:0,otherCount:0,realized:0,fee:0,tax:0,buy:0,sell:0,unknownSells:0,trades:0,events:0}}
const INCOME_KEY={DIVIDEND:'dividend',DISTRIBUTION:'distribution',INTEREST:'interest',LENDING:'lending'};
// 이동평균 원가로 매도 손익을 낸다. 매수 기록이 모자란 매도는 모르는 원가라 손익에 넣지 않고 따로 센다.
// 같은 날 거래: 체결 시각이 있으면 시각 순, 없으면 매수를 먼저 계산한다(같은 날 사고판 단타의 손익이 0이 되거나 판 주식이 남지 않게).
// 같은 쪽끼리는 받은 순서(원본 순서)를 지킨다(정렬은 안정 정렬).
const sideRank=t=>t.side==='BUY'?0:1,timeOf=t=>Number.isSafeInteger(t.time)?t.time:null;
function tradeOrder(a,b){if(a.at!==b.at)return a.at-b.at;const x=timeOf(a),y=timeOf(b);if(x!==null&&y!==null&&x!==y)return x-y;return sideRank(a)-sideRank(b)}
function realize(trades){
 const pos=new Map(),out=[];
 const list=(Array.isArray(trades)?trades:[]).filter(t=>t&&Number.isSafeInteger(t.at)&&t.quantity>0).slice().sort(tradeOrder);
 for(const t of list){
  const book=bookOf(t.id)||'unknown',key=book+'|'+t.listingId+'|'+t.currency,p=pos.get(key)||{qty:0,cost:0};
  const gross=num(t.grossMinor),fee=num(t.feeMinor),tax=num(t.taxMinor);
  if(t.side==='BUY'){p.qty+=t.quantity;p.cost+=gross+fee;out.push({t,book,realized:0,unknown:0,fee,tax});}
  else if(t.side==='SELL'){
   const proceeds=gross-fee-tax,matched=Math.min(p.qty,t.quantity);let realized=0;
   if(matched>0){const basis=p.cost*matched/p.qty;realized=proceeds*matched/t.quantity-basis;p.cost-=basis;p.qty-=matched;if(p.qty<=0){p.qty=0;p.cost=0}}
   out.push({t,book,realized,unknown:t.quantity-matched,fee,tax});
  }
  pos.set(key,p);
 }
 return out;
}
function inPeriod(at,from,to){return at>=(from??-Infinity)&&at<(to??Infinity)}
// 기간 안의 흐름을 계좌(장부)·통화별로 모은다. total은 계좌별 합과 같다.
function flows({trades=[],events:evs=[]}={},{from=null,to=null}={}){
 const books=new Map(),total={};
 const slot=(book,cur)=>{if(!books.has(book))books.set(book,{});const b=books.get(book);return [b[cur]||(b[cur]=blank()),total[cur]||(total[cur]=blank())]};
 for(const r of realize(trades)){
  if(!inPeriod(r.t.at,from,to))continue;const amt=num(r.t.grossMinor);
  for(const s of slot(r.book,r.t.currency)){s.trades++;s.fee+=r.fee;s.tax+=r.tax;if(r.t.side==='BUY')s.buy+=amt;else{s.sell+=amt;s.realized+=r.realized;if(r.unknown)s.unknownSells++}}
 }
 for(const e of Array.isArray(evs)?evs:[]){
  if(!e||!inPeriod(e.at,from,to))continue;const book=bookOf(e.id)||'unknown',amt=num(e.amountMinor);
  for(const s of slot(book,e.currency||'KRW')){
   s.events++;
   if(e.kind==='DEPOSIT'){s.deposit+=amt;s.invested+=amt}
   else if(e.kind==='WITHDRAW'){s.withdraw+=-amt;s.invested+=amt}
   else if(INCOME_KEY[e.kind]){s[INCOME_KEY[e.kind]]+=amt;s.income+=amt}
   else if(e.kind==='OTHER'){s.other+=amt;s.otherCount++}
  }
 }
 return {books,total};
}
// 종목별 실현손익·배당(분배금 포함). 계좌별 키 'book|listing'과 계좌를 합친 키 'listing'을 함께 둔다.
function stockReturns({trades=[],events:evs=[]}={}){
 const map=new Map();
 const add=(key,f)=>{const x=map.get(key)||{realized:0,income:0,unknownSells:0,currency:null};f(x);map.set(key,x)};
 for(const r of realize(trades)){if(r.t.side!=='SELL')continue;for(const k of [r.book+'|'+r.t.listingId,r.t.listingId])add(k,x=>{x.realized+=r.realized;x.currency=r.t.currency;if(r.unknown)x.unknownSells++})}
 for(const e of Array.isArray(evs)?evs:[]){if(!e?.listingId||!['DIVIDEND','DISTRIBUTION'].includes(e.kind))continue;const book=bookOf(e.id)||'unknown';for(const k of [book+'|'+e.listingId,e.listingId])add(k,x=>{x.income+=num(e.amountMinor);x.currency=x.currency||e.currency})}
 return map;
}
function periodRange(period,now=Date.now()){
 const kst=new Date(now+9*3600000),y=kst.getUTCFullYear(),m=kst.getUTCMonth();
 if(period==='month')return {from:Date.UTC(y,m,1)-9*3600000,to:null};
 if(period==='year')return {from:Date.UTC(y,0,1)-9*3600000,to:null};
 if(period==='3m')return {from:now-92*DAY,to:null};
 return {from:null,to:null};
}
// 보유 현황(계좌 화면 snapshot)의 계좌 키 → 장부. NH 조회 계좌는 NH 일반, 외부 계좌는 계좌 목록 id로 찾는다.
function bookOfAccountKey(key){
 const k=String(key||'');if(/^nh-/.test(k))return 'nh-gen';
 const id=/^external-(\w+)$/.test(k)?'legacy-'+k.slice(9):k;
 const a=root.ExternalAccountUI?.list?.()?.find?.(x=>x.id===id)||(/^legacy-/.test(id)?{id,accountType:id.slice(7),broker:''}:null);
 const b=a&&root.MYInvestAccountRegisterV1?.bookFor?.(a);
 return b?b.nh?'nh-'+b.nh:b.toss?'toss':'x-'+b.x:null;
}
const NH_BOOKS={'nh-gen':'NH 일반','nh-isa':'NH ISA','nh-irp':'NH IRP',toss:'토스 일반',unknown:'계좌 미확인'};
function bookLabel(book){
 if(NH_BOOKS[book])return NH_BOOKS[book];
 const id=String(book||'').replace(/^x-/,''),a=root.ExternalAccountUI?.list?.()?.find?.(x=>x.id===id);
 return a?(a.broker?a.broker+' · ':'')+a.accountName:'기타 계좌';
}
// 화면 공용: 매매·현금 장부를 한 번 받아 계산해 둔다(메모리만). 준비되면 onReady를 부른다.
// 장부는 저장·되돌리기 때만 바뀌므로 그때(알림) 버리고, 그 밖에는 10분까지 다시 쓴다(시세 갱신마다 전체를 다시 받지 않게).
// 화면이 가려져 있으면(다른 앱·탭) 오래된 값이라도 그대로 두고 받지 않는다.
const VIEW_TTL=10*60000;let tradeHook=false;
function stamp(){return stampN+':'+(computed?computed.token===token()?'ready':'old':'none')}
function ensure(onReady){
 const t=token();if(!t){computed=null;return null}
 if(!tradeHook){const sub=root.MYInvestTradeLedgerV1?.source?.subscribe;if(typeof sub==='function'){tradeHook=true;sub(()=>{computed=null;stampN++})}}
 if(computed&&computed.token===t&&(computed.until>Date.now()||root.document?.hidden===true))return computed;
 if(!pending){
  const ledger=root.MYInvestTradeLedgerV1;
  pending=Promise.all([ledger?.trades?ledger.trades({}).catch(()=>null):null,events({}).catch(e=>({error:String(e?.message||e)}))]).then(([tr,ev])=>{
   if(token()!==t)return;
   const data={trades:tr?.trades||[],events:Array.isArray(ev?.events)?ev.events:[]};
   computed={token:t,until:Date.now()+VIEW_TTL,data,returns:stockReturns(data),tradesReady:!!tr,cashReady:Array.isArray(ev?.events),cashError:ev?.error||null,truncated:!!(tr?.truncated||ev?.truncated)};stampN++;
  }).finally(()=>{pending=null;try{onReady?.()}catch{}});
 }else if(onReady)pending.then(()=>{try{onReady()}catch{}});
 return computed&&computed.token===t?computed:null;
}
function current(){return computed&&computed.token===token()?computed:null}

// ---- 화면 조각 ----------------------------------------------------------
const doc=root.document;
const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n};
const btn=(text,fn)=>{const b=el('button',text);b.type='button';b.addEventListener('click',fn);return b};
function won(v,cur='KRW'){if(!Number.isFinite(v))return '—';return cur==='USD'?(v<0?'-':'')+'$'+(Math.abs(v)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}):Math.round(v).toLocaleString('ko-KR')+'원'}
function signedWon(v,cur){return Number.isFinite(v)&&v>0?'+'+won(v,cur):won(v,cur)}
const tone=v=>Number.isFinite(v)&&Math.round(v)!==0?(v>0?'cf-up':'cf-down'):'';
const CSS=`.cf{display:grid;gap:8px;min-width:0}.cf h2,.cf h3{margin:0}.cf-chips{display:flex;flex-wrap:wrap;gap:6px}.cf-chips button{border-radius:999px;padding:5px 11px;min-height:34px}.cf-chips button[aria-pressed=true]{background:#203e5e;border-color:var(--blue,#4aa3ff);font-weight:700}
.cf-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr));gap:6px}.cf-grid div{border:1px solid #2c3a52;border-radius:8px;padding:7px 9px;display:grid;gap:2px;min-width:0}.cf-grid small{color:var(--muted,#9fb0c8);font-size:12px}.cf-grid strong{overflow-wrap:anywhere}
.cf-msg{margin:0;font-size:12px;overflow-wrap:anywhere;color:var(--muted,#9fb0c8)}.cf-msg.bad{color:#ff9a9a}.cf-up{color:#ff8a8a}.cf-down{color:#7fb6ff}
.cf-list{display:grid;gap:6px}.cf-item{border:1px solid #2c3a52;border-radius:8px;padding:7px 9px;display:grid;gap:2px;min-width:0}.cf-top{display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 8px;min-width:0}.cf-top>*{min-width:0;overflow-wrap:anywhere}.cf-sub{font-size:12px;color:var(--muted,#9fb0c8);overflow-wrap:anywhere}
.cf-acc{border-top:1px solid #22304a;padding-top:6px;display:grid;gap:4px}`;
function style(){const s=el('style');s.textContent=CSS;return s}
const PERIODS=[['month','이번 달'],['year','올해'],['all','전체']];

// 한눈에: 자산 증감 요약. unrealized(평가손익)는 지금 보유 현황 기준(계좌 키 → 원).
function mountSummary(host,{unrealized=()=>new Map(),onChange}={}){
 const box=el('section',null,'card cf');box.append(style());host.append(box);
 let period=localStorage?.getItem?.('myinvest_cf_period')||'year';if(!PERIODS.some(([k])=>k===period))period='year';
 function paint(){
  box.replaceChildren(style(),el('h2','자산 증감 요약'));
  const chips=el('div',null,'cf-chips');for(const [k,t] of PERIODS){const b=btn(t,()=>{period=k;try{localStorage.setItem('myinvest_cf_period',k)}catch{}paint()});b.setAttribute('aria-pressed',String(period===k));chips.append(b)}box.append(chips);
  const c=ensure(()=>{paint();onChange?.()});
  if(!token()){box.append(el('p','로그인하면 볼 수 있어요.','cf-msg'));return}
  if(!c){box.append(el('p','매매·입출금 기록 불러오는 중…','cf-msg'));return}
  const f=flows(c.data,periodRange(period)),k=f.total.KRW||blank(),un=unrealized(),unTotal=[...un.values()].reduce((a,b)=>a+(Number.isFinite(b)?b:0),0);
  const grid=el('div',null,'cf-grid');
  const cell=(label,v,t)=>{const d=el('div');d.append(el('small',label),el('strong',t??signedWon(v),tone(v)));grid.append(d)};
  cell('원금 투입(입금−출금)',k.invested,signedWon(k.invested));cell('실현 매매손익',k.realized);cell('현금 수익(배당·분배금·이자·대여)',k.income);cell('지금 평가손익',unTotal);
  box.append(grid);
  const notes=[];
  if(period!=='all')notes.push('평가손익은 기간과 관계없이 지금 기준이에요');
  if(!c.cashReady)notes.push(c.cashError==='CASH_NOT_READY'?'입출금 저장 기능이 아직 서버에 반영되지 않아 입출금·배당은 빠져 있어요':'입출금 기록을 불러오지 못했어요');
  if(k.unknownSells)notes.push('매수 기록이 없는 매도 '+k.unknownSells+'건은 원가를 몰라 실현손익에서 뺐어요');
  if(k.otherCount)notes.push('종류를 모르는 기타 '+k.otherCount+'줄은 합계에서 뺐어요');
  if(f.total.USD)notes.push('달러 거래는 환산하지 않고 계좌별 줄에 따로 보여 줘요');
  if(c.truncated)notes.push('최근 기록만 계산했어요');
  if(notes.length)box.append(el('p',notes.join(' · '),'cf-msg'));
  // 계좌별(합 = 전체)
  const keys=new Set([...f.books.keys()]);const unByBook=new Map();for(const [key,v] of un){const b=bookOfAccountKey(key)||'unknown';unByBook.set(b,(unByBook.get(b)||0)+(Number.isFinite(v)?v:0));keys.add(b)}
  if(keys.size){
   const acc=el('details',null,'cf-acc');acc.append(el('summary','계좌별로 보기 ('+keys.size+'개)'));
   const list=el('div',null,'cf-list');
   for(const b of [...keys].sort((a,c)=>bookLabel(a).localeCompare(bookLabel(c),'ko'))){
    const per=f.books.get(b)||{},x=per.KRW||blank(),item=el('div',null,'cf-item'),top=el('div',null,'cf-top');
    top.append(el('b',bookLabel(b)),el('span','평가손익 '+signedWon(unByBook.get(b)??NaN),tone(unByBook.get(b))));
    item.append(top,el('span','원금 투입 '+signedWon(x.invested)+' · 실현 '+signedWon(x.realized)+' · 현금 수익 '+signedWon(x.income)+(per.USD?' · 달러 실현 '+signedWon(per.USD.realized,'USD'):''),'cf-sub'));
    list.append(item);
   }
   acc.append(list);box.append(acc);
  }
 }
 paint();
 const off=subscribe(()=>paint());
 return {refresh:paint,destroy(){off();box.remove()}};
}

// 매매내역 > 입출금·배당 탭: 저장된 현금 기록 목록.
function mountList(host,{now=Date.now}={}){
 const box=el('section',null,'cf');host.append(box);
 const state={period:'year',kind:'all',book:'all'};let page=1,data=null,error=null,closed=false,serial=0;
 async function load(force){
  const t=token(),ticket=++serial;if(!t){data=null;error=null;paint();return}
  error=null;paint('불러오는 중…');
  try{const v=await events({force});if(closed||ticket!==serial||token()!==t)return;data=v.events}catch(e){if(closed||ticket!==serial)return;data=null;error=String(e?.message||e)}
  paint();
 }
 function chips(items,key){const c=el('div',null,'cf-chips');for(const [v,t] of items){const b=btn(t,()=>{state[key]=v;page=1;paint()});b.setAttribute('aria-pressed',String(state[key]===v));c.append(b)}return c}
 function paint(msg){
  if(closed)return;box.replaceChildren(style());
  const head=el('div',null,'cf-chips');head.append(btn('새로고침',()=>void load(true)));box.append(head);
  if(!token()){box.append(el('p','로그인하면 입출금·배당 기록을 볼 수 있어요.','cf-msg'));return}
  if(msg){box.append(el('p',msg,'cf-msg'));return}
  if(error){box.append(el('p',error==='CASH_NOT_READY'?'입출금·배당 저장 기능이 아직 서버에 반영되지 않았어요. 반영되면 여기서 볼 수 있어요.':'입출금 기록을 불러오지 못했어요. 새로고침을 눌러 주세요.','cf-msg bad'));return}
  if(!data)return;
  box.append(chips([['month','이번 달'],['3m','3개월'],['year','올해'],['all','전체']],'period'));
  box.append(chips([['all','전체'],['IN','입금·출금'],['INCOME','배당·분배금'],['INT','이자·대여'],['OTHER','기타']],'kind'));
  const books=[...new Set(data.map(e=>bookOf(e.id)||'unknown'))];if(state.book!=='all'&&!books.includes(state.book))state.book='all';
  if(books.length>1)box.append(chips([['all','전체 계좌'],...books.map(b=>[b,bookLabel(b)])],'book'));
  const range=periodRange(state.period,now()),group={IN:['DEPOSIT','WITHDRAW'],INCOME:['DIVIDEND','DISTRIBUTION'],INT:['INTEREST','LENDING'],OTHER:['OTHER','TRANSFER']};
  const rows=data.filter(e=>inPeriod(e.at,range.from,range.to)&&(state.kind==='all'||group[state.kind].includes(e.kind))&&(state.book==='all'||(bookOf(e.id)||'unknown')===state.book)).sort((a,b)=>b.at-a.at||String(a.id).localeCompare(String(b.id)));
  const f=flows({events:rows},{}),k=f.total.KRW||blank();
  box.append(el('p',rows.length+'건 · 입금 '+won(k.deposit)+' · 출금 '+won(k.withdraw)+' · 현금 수익 '+won(k.income),'cf-msg'));
  // 한 줄 목록(좁으면 두 줄) + 아래 쪽 번호. 한 쪽 30건.
  const L=root.MYInvestAccountListV1,PAGE=30;
  if(!rows.length){box.append(el('p',data.length?'조건에 맞는 기록이 없어요. 기간을 늘려 보세요.':'저장된 입출금·배당 기록이 없어요. 등록 메뉴에서 거래내역 파일을 넣으면 함께 저장돼요.','cf-msg'));return}
  if(!L){box.append(el('p','목록 모듈을 불러오지 못했어요. 새로고침해 주세요.','cf-msg bad'));return}
  const cp=L.clampPage(page,rows.length,PAGE);page=cp.page;
  const cols=[{key:'date',label:'날짜',line:1,width:'5.6em'},{key:'kind',label:'구분·종목',line:1,name:true,width:'minmax(6em,1.5fr)'},{key:'amount',label:'금액',line:1,num:true,width:'minmax(0,1.1fr)'},{key:'acct',label:'계좌',short:'',line:2,width:'minmax(0,1fr)'},{key:'memo',label:'적요',short:'',line:2,width:'minmax(0,1.2fr)'}];
  const items=rows.slice((page-1)*PAGE,page*PAGE).map(e=>{
   const amt=num(e.amountMinor),name=e.listingId?stockName(e.listingId):'',plain=e.kind==='TRANSFER'||e.kind==='OTHER',k=el('span',name||'');
   const tag=el('span',KIND_NAMES[e.kind]||'기타','al-tag '+(INCOME_KEY[e.kind]?'inc':e.kind==='DEPOSIT'?'buy':e.kind==='WITHDRAW'?'sell':''));
   if(!name){k.textContent=KIND_NAMES[e.kind]||'기타'}else k.append(tag);
   return {cells:{date:new Date(e.at+9*3600000).toISOString().slice(2,10).replace(/-/g,'.'),kind:k,amount:plain?won(amt,e.currency):signedWon(amt,e.currency),acct:bookLabel(bookOf(e.id)||'unknown'),memo:e.label||false},tones:{amount:plain?'':tone(amt).replace('cf-','al-')}};
  });
  box.append(L.table(cols,items,{label:'입출금·배당'}),L.pager(page,cp.pages,p=>{page=p;paint()},{label:'입출금·배당'}));
 }
 const off=subscribe(()=>{if(!closed)void load(true)});
 void load(false);
 return {refresh:()=>load(true),destroy(){closed=true;off();box.remove()}};
}
function stockName(listing){const [m,code]=String(listing||'').split(':');if(m==='KR'){const x=(typeof EXT_MASTER!=='undefined'?EXT_MASTER:null)?.byCode?.get?.(code);return x?x.name:code}return code||''}

// 조회된 기간: 파일 이름·설명 줄에 기간이 있으면 그것, 없으면 실제 거래 날짜 범위. 빈 구간 경고는 하지 않는다(거래 없는 날과 구분 불가).
const isDay=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s+'T00:00:00Z'));
// 파일 이름에 날짜 두 개(시작·끝)가 있으면 조회 기간으로 본다. 하나뿐이면 내려받은 날일 수 있어 쓰지 않는다.
function periodFromName(name){
 const m=[...String(name||'').matchAll(/(20\d{2})[.\-_]?(0[1-9]|1[0-2])[.\-_]?(0[1-9]|[12]\d|3[01])(?!\d)/g)].map(x=>x[1]+'-'+x[2]+'-'+x[3]).filter(isDay);
 return m.length>=2&&m[0]<=m[1]?{from:m[0],to:m[1]}:null;
}
// 파일 위쪽 설명 줄(표 머리 앞)에 '조회기간 2026.01.01 ~ 2026.12.14' 같은 글이 있으면 쓴다.
function periodFromText(text){
 const m=/(20\d{2})[.\-/](\d{1,2})[.\-/](\d{1,2})\s*[~∼]\s*(20\d{2})[.\-/](\d{1,2})[.\-/](\d{1,2})/.exec(String(text||''));if(!m)return null;
 const d=(y,mo,da)=>y+'-'+String(mo).padStart(2,'0')+'-'+String(da).padStart(2,'0'),from=d(m[1],m[2],m[3]),to=d(m[4],m[5],m[6]);
 return isDay(from)&&isDay(to)&&from<=to?{from,to}:null;
}
root.MYInvestCashLedgerV1=Object.freeze({periodFromName,periodFromText,KINDS,KIND_NAMES,INCOME,toRows,state,save,undo,events,subscribe,realize,flows,stockReturns,periodRange,bookOfAccountKey,bookLabel,ensure,current,stamp,mountSummary,mountList,CHUNK});
})(globalThis);
