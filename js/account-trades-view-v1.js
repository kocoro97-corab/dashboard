(function(root){
'use strict';
/* 내 계좌관리 > 매매내역: 저장된 체결 원장을 보기만 하는 화면.
 * - 등록·업로드는 '등록' 메뉴에서 한다. 여기서는 기간·계좌·매수/매도·종목 이름으로 거른다.
 * - 원장 전체(최근 5,000건)를 한 번 받아 브라우저에서 거르므로 필터를 바꿔도 다시 조회하지 않는다.
 * - 화면이 저절로 비워지지 않는다. 로그인 사용자가 바뀌면 바로 지운다.
 * - 한 줄 목록(좁으면 두 줄)과 아래 쪽 번호로 본다. 한 쪽 30건만 그려 빨리 연다. */
const doc=root.document,PAGE=30,DAY=86400000;
const CSS=`.tv{display:grid;gap:10px;min-width:0}.tv h2{margin:0}.tv-chips{display:flex;flex-wrap:wrap;gap:6px}.tv-chips button{border-radius:999px;padding:5px 11px;min-height:34px}.tv-chips button[aria-pressed=true]{background:#203e5e;border-color:var(--blue,#4aa3ff);font-weight:700}
.tv-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.tv-row input{flex:1 1 160px;min-width:0;min-height:36px}.tv-msg{margin:0;font-size:12px;overflow-wrap:anywhere}.tv-msg.bad{color:#ff9a9a}
.tv-sum{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12px}.tv-sub{font-size:12px;color:var(--muted,#9fb0c8);overflow-wrap:anywhere}.tv-ranges{display:grid;gap:2px}.tv-ranges:empty{display:none}`;
const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n};
const btn=(text,fn)=>{const b=el('button',text);b.type='button';b.addEventListener('click',fn);return b};
const kstDay=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
function money(minor,currency){
 if(minor==null||minor==='')return null;const s=String(minor);if(!/^\d{1,20}$/.test(s))return null;
 return currency==='USD'?Number(s)/100:Number(s);
}
function fmt(v,currency){if(v==null)return '-';return currency==='USD'?'$'+v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}):Math.round(v).toLocaleString('ko-KR')+'원'}
function unitPrice(t){const g=money(t.grossMinor,t.currency);return g!=null&&t.quantity>0?g/t.quantity:null}
function fmtUnit(v,currency){if(v==null)return '-';return currency==='USD'?'$'+v.toLocaleString('en-US',{maximumFractionDigits:4}):v.toLocaleString('ko-KR',{maximumFractionDigits:2})+'원'}
function stockName(listing){
 const [m,code]=String(listing||'').split(':');
 if(m==='KR'){const x=(typeof EXT_MASTER!=='undefined'?EXT_MASTER:null)?.byCode?.get?.(code);return x?x.name:code}
 return code||String(listing||'');
}
function signedFmt(v,c){return (v>0?'+':v<0?'-':'')+fmt(Math.abs(v),c)}
// 매도 실현손익(이동평균 원가). 계산은 현금 장부 모듈과 같은 식을 쓴다. 매수 기록이 모자라면 그 몫은 빼고 따로 알린다.
function realizedOf(trades){const CL=root.MYInvestCashLedgerV1,out=new Map();if(!CL?.realize)return out;try{for(const r of CL.realize(trades))if(r.t?.side==='SELL')out.set(r.t.id,{value:r.unknown>=r.t.quantity?null:r.realized,unknown:r.unknown})}catch{}return out}
function accountName(id){return root.MYInvestBrokerTradeFileV1?.accountOf?.(id)||'기타 계좌'}
const PERIODS=[['1w','1주'],['1m','1개월'],['3m','3개월'],['ytd','올해'],['all','전체']];
function since(period,now){
 if(period==='1w')return now-7*DAY;if(period==='1m')return now-31*DAY;if(period==='3m')return now-92*DAY;
 if(period==='ytd'){const y=new Date(now+9*3600000).getUTCFullYear();return Date.UTC(y,0,1)-9*3600000}
 return -Infinity;
}
function filter(trades,{period='3m',account='all',side='all',query=''},now=Date.now()){
 const from=since(period,now),q=String(query||'').normalize('NFKC').replace(/\s+/g,'').toUpperCase();
 return trades.filter(t=>t.at>=from&&(account==='all'||accountName(t.id)===account)&&(side==='all'||t.side===side)&&(!q||stockName(t.listingId).normalize('NFKC').replace(/\s+/g,'').toUpperCase().includes(q)||String(t.listingId).toUpperCase().includes(q))).sort((a,b)=>b.at-a.at||String(a.id).localeCompare(String(b.id)));
}
function create({host,context,ledger=root.MYInvestTradeLedgerV1,now=Date.now}){
 const style=el('style');style.textContent=CSS;
 const box=el('section',null,'tv'),status=el('p','','tv-msg');status.setAttribute('role','status');
 const head=el('div',null,'tv-row'),refresh=btn('새로고침',()=>void load(true)),toRegister=el('a','+ 등록하기');toRegister.href='#/accounts/register';
 head.append(refresh,toRegister);
 const periodChips=el('div',null,'tv-chips'),accountChips=el('div',null,'tv-chips'),sideChips=el('div',null,'tv-chips');
 const search=el('input');search.type='search';search.placeholder='종목 이름 검색';search.setAttribute('aria-label','종목 이름 검색');
 const searchRow=el('div',null,'tv-row');searchRow.append(search);
 const sum=el('div',null,'tv-sum'),list=el('div',null,'tv-list'),pagerBox=el('div');
 const coach=el('p',null,'tv-msg'),coachLink=el('a','매매 패턴·실현손익 보러 가기');coachLink.href='#/coach/holding';coach.append(coachLink);
 // 탭: 매매 | 입출금(현금 장부) | 배당(앞으로 받을 것과 안 들어온 것). 입출금·배당 탭은 처음 열 때만 붙인다.
 const tabs=el('div',null,'tv-chips'),tradePart=el('div',null,'tv'),cashPart=el('div'),divPart=el('div');let tab='trades',cashView=null,divView=null;
 // 등록 화면의 '입출금·배당 보기'나 홈의 배당 알림에서 왔으면 그 탭으로 연다(한 번만).
 try{const once=root.sessionStorage?.getItem('myinvest_trades_tab_once');if(once==='cash'||once==='dividend'){tab=once;root.sessionStorage.removeItem('myinvest_trades_tab_once')}}catch{}
 tabs.setAttribute('role','tablist');
 function paintTabs(){tabs.replaceChildren();for(const [k,t] of [['trades','매매'],['cash','입출금·배당'],['dividend','배당 캘린더']]){const b=btn(t,()=>{tab=k;paintTabs()});b.setAttribute('role','tab');b.setAttribute('aria-selected',String(tab===k));b.setAttribute('aria-pressed',String(tab===k));tabs.append(b)}
  tradePart.hidden=tab!=='trades';cashPart.hidden=tab!=='cash';divPart.hidden=tab!=='dividend';
  if(tab==='dividend'&&!divView){const D=root.MYInvestDividendsV1;if(D?.mount)divView=D.mount(divPart,{context,now});else divPart.append(el('p','배당 화면을 불러오지 못했어요.','tv-msg bad'))}
  if(tab==='cash'&&!cashView){const CL=root.MYInvestCashLedgerV1;if(CL?.mountList)cashView=CL.mountList(cashPart,{now});else cashPart.append(el('p','입출금 화면을 불러오지 못했어요.','tv-msg bad'))}}
 // 계좌별로 저장된 거래 날짜 범위(실제 거래가 있는 첫날~마지막날).
 const ranges=el('div',null,'tv-sub tv-ranges');
 tradePart.append(head,status,ranges,periodChips,accountChips,sideChips,searchRow,sum,list,pagerBox,coach);
 box.append(style,el('h2','매매내역'),tabs,tradePart,cashPart,divPart);host.replaceChildren(box);paintTabs();
 const state={period:'3m',account:'all',side:'all',query:''};
 let data=null,page=1,realized=new Map(),serial=0,closed=false,lastUser,timer=null;
 const userKey=()=>{try{return context?.authenticated?.()?(typeof LS==='function'?LS('invest_session_token'):'session'):null}catch{return null}};
 function chips(host,items,key){host.replaceChildren();for(const [v,t] of items){const b=btn(t,()=>{state[key]=v;page=1;paint()});b.setAttribute('aria-pressed',String(state[key]===v));host.append(b)}}
 function paint(){
  if(closed)return;
  chips(periodChips,PERIODS,'period');
  const accts=data?[...new Set(data.trades.map(t=>accountName(t.id)))].sort((a,b)=>a.localeCompare(b,'ko')):[];
  if(state.account!=='all'&&!accts.includes(state.account))state.account='all';
  chips(accountChips,[['all','전체 계좌'],...accts.map(a=>[a,a])],'account');accountChips.hidden=accts.length<2;
  chips(sideChips,[['all','매수·매도'],['BUY','매수'],['SELL','매도']],'side');
  list.replaceChildren();sum.replaceChildren();pagerBox.replaceChildren();
  if(!data)return;
  const rows=filter(data.trades,state,now());
  const tot={BUY:{KRW:0,USD:0},SELL:{KRW:0,USD:0}};let gain={KRW:0,USD:0},gainN=0;
  for(const t of rows){const g=money(t.grossMinor,t.currency);if(g!=null)tot[t.side][t.currency]+=g;const r=realized.get(t.id);if(r&&t.side==='SELL'&&Number.isFinite(r.value)){gain[t.currency]+=t.currency==='USD'?r.value/100:r.value;gainN++}}
  const part=(side,label)=>{const x=tot[side],s=[x.KRW&&fmt(x.KRW,'KRW'),x.USD&&fmt(x.USD,'USD')].filter(Boolean).join(' + ');return label+' '+(s||'0원')};
  sum.append(el('span',rows.length+'건'),el('span',part('BUY','매수')),el('span',part('SELL','매도')));
  if(gainN)sum.append(el('span','실현손익 '+([gain.KRW&&signedFmt(gain.KRW,'KRW'),gain.USD&&signedFmt(gain.USD,'USD')].filter(Boolean).join(' + ')||'0원')));
  const L=root.MYInvestAccountListV1;
  if(!rows.length){list.append(el('p',data.trades.length?'조건에 맞는 매매가 없어요. 기간을 늘려 보세요.':'저장된 매매내역이 없어요. 등록 메뉴에서 거래내역 파일이나 캡처를 넣을 수 있어요.','tv-msg'));return}
  if(!L){list.append(el('p','목록 모듈을 불러오지 못했어요. 새로고침해 주세요.','tv-msg bad'));return}
  const cp=L.clampPage(page,rows.length,PAGE);page=cp.page;
  const cols=[{key:'date',label:'날짜',line:1,order:0,width:'5.6em'},{key:'name',label:'종목',line:1,name:true,order:1,width:'minmax(6em,1.6fr)'},{key:'amount',label:'금액',line:1,num:true,order:4,width:'minmax(0,1.1fr)'},
   {key:'qty',label:'수량',short:'수량',line:2,num:true,order:2,width:'minmax(0,.6fr)'},{key:'unit',label:'단가',short:'단가',line:2,num:true,order:3,width:'minmax(0,1fr)'},{key:'gain',label:'실현손익',short:'실현',line:2,num:true,order:5,width:'minmax(0,1fr)'},{key:'acct',label:'계좌',short:'',line:2,order:6,width:'minmax(0,1fr)'}];
  const items=rows.slice((page-1)*PAGE,page*PAGE).map(t=>{
   const name=el('span',stockName(t.listingId));name.append(el('span',t.side==='BUY'?'매수':'매도','al-tag '+(t.side==='BUY'?'buy':'sell')));
   const fee=money(t.feeMinor,t.currency),tax=money(t.taxMinor,t.currency),r=t.side==='SELL'?realized.get(t.id):null;
   const gv=r&&Number.isFinite(r.value)?(t.currency==='USD'?r.value/100:r.value):null;
   const detail=[fee||tax?'수수료 '+fmt(fee||0,t.currency)+(tax?' · 세금 '+fmt(tax,t.currency):''):'',r&&r.unknown?'매수 기록이 없는 '+r.unknown+'주는 손익 계산에서 뺐어요':''].filter(Boolean).join(' · ');
   return {cells:{date:kstDay(t.at).slice(2).replace(/-/g,'.'),name,amount:fmt(money(t.grossMinor,t.currency),t.currency),qty:t.quantity.toLocaleString('ko-KR')+'주',unit:fmtUnit(unitPrice(t),t.currency),gain:gv==null?(t.side==='SELL'?null:false):signedFmt(gv,t.currency),acct:accountName(t.id)},
    tones:{gain:gv>0?'al-up':gv<0?'al-down':''},detail};
  });
  list.append(L.table(cols,items,{label:'매매내역',className:'al-wide8'}));
  pagerBox.append(L.pager(page,cp.pages,p=>{page=p;paint();try{list.scrollIntoView?.({block:'nearest'})}catch{}},{label:'매매내역'}));
 }
 search.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(()=>{state.query=search.value;page=1;paint()},200)});
 async function load(force=false){
  const user=userKey();if(!user){data=null;status.textContent='로그인하면 저장된 매매내역을 볼 수 있어요.';status.className='tv-msg';paint();return}
  if(!ledger?.trades){status.textContent='매매내역 모듈을 불러오지 못했어요.';status.className='tv-msg bad';return}
  const ticket=++serial;refresh.disabled=true;status.textContent='매매내역 불러오는 중…';status.className='tv-msg';
  try{
   try{await root.loadExternalMaster?.()}catch{}
   const v=await ledger.trades({force});if(closed||ticket!==serial||userKey()!==user)return;
   data={trades:v.trades,truncated:!!v.truncated};realized=realizedOf(data.trades);
   status.textContent=(data.truncated?'최근 5,000건만 보여요. ':'')+'전체 '+data.trades.length+'건 저장돼 있어요.';
   const by=new Map();for(const t of data.trades){const k=accountName(t.id),d=kstDay(t.at),x=by.get(k)||{n:0,from:d,to:d};x.n++;if(d<x.from)x.from=d;if(d>x.to)x.to=d;by.set(k,x)}
   ranges.replaceChildren();if(by.size){ranges.append(el('b','계좌별 저장된 기간'));for(const [k,x] of [...by].sort((a,b)=>a[0].localeCompare(b[0],'ko')))ranges.append(el('span',k+' · '+x.from+' ~ '+x.to+' · '+x.n+'건'))}
  }catch(e){if(closed||ticket!==serial)return;status.textContent='매매내역을 불러오지 못했어요. 새로고침을 눌러 다시 시도해 주세요.';status.className='tv-msg bad'}
  finally{if(ticket===serial)refresh.disabled=false;paint()}
 }
 function check(){const u=userKey();if(u!==lastUser){const first=lastUser===undefined;lastUser=u;data=null;page=1;realized=new Map();void load(false);if(!first){cashView?.refresh?.();divView?.refresh?.()}}divView?.check?.()}
 const off=typeof ledger?.source?.subscribe==='function'?ledger.source.subscribe(()=>{if(!closed)void load(true)}):null;
 check();
 return Object.freeze({check,refresh:()=>load(true),destroy(){closed=true;clearTimeout(timer);off?.();cashView?.destroy?.();divView?.destroy?.();host.replaceChildren()}});
}
root.MYInvestAccountTradesViewV1=Object.freeze({create,filter,unitPrice,money,stockName,since});
})(globalThis);
