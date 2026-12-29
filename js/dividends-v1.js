/* MY INVEST V2 — 배당: 보유 종목의 앞으로 12개월 배당 캘린더, 계좌별 예상 배당, 안 들어온 배당 확인.
 * - 확정(DART 배당 결정 공시)과 예상(Yahoo 지난 배당이 올해도 그대로라고 본 값)을 섞지 않고 나눠 적는다. 모르는 것은 모른다고 적는다.
 * - 중계(moveReasons의 dividends)에는 종목코드와 시장만 보낸다. 계좌·수량·이름은 보내지 않고, 수량과 곱하는 계산은 이 화면 안에서만 한다.
 * - 안 들어온 배당은 저장된 입출금 장부와 견준다. 장부가 그날까지 없으면 '안 들어옴'이라고 하지 않는다.
 * - 브라우저에는 홈 알림용 '확인한 날과 건수'만 남기고 종목·금액은 저장하지 않는다. */
(function(root){
'use strict';
const KR=/^[0-9][0-9A-Z]{5}$/,US=/^[A-Z][A-Z0-9.\-]{0,9}$/,DAY=/^\d{4}-\d\d-\d\d$/;
const BATCH=5,FRESH_MS=6*3600000,FAIL_MS=10*60000,WAIT_ROUNDS=3,LOOK_BACK=200,ETF_PAY=20,ETF_DUE=10,STOCK_PAY=150,STOCK_DUE=130,LATE=120,NEAR=45,NOTE_KEY='myinvest_dividend_check_v1';
const fin=v=>typeof v==='number'&&Number.isFinite(v),pos=v=>fin(v)&&v>0;
const dayMs=d=>Date.parse(d+'T00:00:00Z'),addDays=(d,n)=>new Date(dayMs(d)+n*86400000).toISOString().slice(0,10),gapDays=(a,b)=>Math.round((dayMs(b)-dayMs(a))/86400000);
const kstDay=ms=>new Date(ms+9*3600000).toISOString().slice(0,10),flat=s=>String(s||'').normalize('NFKC').replace(/\s+/g,'').toUpperCase();
// 작년 배당락일 → 올해 같은 때(주말이면 앞 금요일). 어림이므로 화면에는 '쯤'을 붙인다.
function nextYear(d){let x=(Number(d.slice(0,4))+1)+d.slice(4);if(d.slice(4)==='-02-29')x=x.slice(0,4)+'-02-28';const w=new Date(dayMs(x)).getUTCDay();return w===6?addDays(x,-1):w===0?addDays(x,-2):x}
// 계좌 요약(snapshot) → 배당을 볼 줄(순수). 저장 전 초안, 코드 미확인, 원화·달러가 아닌 것은 세어만 둔다.
function holdings(snap){
 const rows=[];let left=0;
 for(const r of Array.isArray(snap?.details)?snap.details:[]){
  if(!r||!pos(r.quantity))continue;
  const code=String(r.code||'').toUpperCase(),market=r.market==='domestic'&&KR.test(code)?'KR':r.market==='overseas'&&r.currency==='USD'&&US.test(code)?'US':null;
  if(!market||r.draft===true||typeof r.accountKey!=='string'||!r.accountKey){left++;continue}
  rows.push({code,market,name:String(r.name||code).slice(0,40),qty:r.quantity,accountKey:r.accountKey,account:[r.broker,r.accountLabel].filter(Boolean).join(' · ')||'계좌'});
 }
 return {rows,left};
}
const stocksOf=rows=>[...new Map(rows.map(r=>[r.market+':'+r.code,{code:r.code,market:r.market}])).values()];
// 중계 응답 → 화면 자료(순수). 모양이 다르면 null.
function clean(v){
 if(v?.status!=='ok'||!Array.isArray(v.stocks))return null;
 const day=x=>DAY.test(x||'')?x:null,state=x=>typeof x==='string'&&/^[A-Z0-9_a-z]{2,24}$/.test(x)?x:'NETWORK';
 return v.stocks.filter(x=>x&&(x.market==='KR'?KR:US).test(x.code||'')).map(x=>({code:x.code,market:x.market==='KR'?'KR':'US',
  past:{state:state(x.past?.state),rows:(Array.isArray(x.past?.rows)?x.past.rows:[]).filter(r=>r&&day(r.d)&&pos(r.a)&&/^[A-Z]{3}$/.test(r.c||'')).map(({d,a,c})=>({d,a,c})).sort((a,b)=>a.d<b.d?-1:1)},
  decided:{state:state(x.decided?.state),rows:(Array.isArray(x.decided?.rows)?x.decided.rows:[]).filter(r=>r&&/^\d{14}$/.test(r.no||'')&&day(r.filed)).map(r=>({no:r.no,filed:r.filed,kind:typeof r.kind==='string'?r.kind.slice(0,12):null,amount:pos(r.amount)?r.amount:null,record:day(r.record),pay:day(r.pay)}))}}));
}
// 한 종목의 앞으로 12개월(순수). type: sure 확정 · notice 공시는 있으나 금액·날짜를 못 읽음 · soon 배당락이 막 지난 ETF · guess 작년 기준 예상 · late 작년 이맘때 있었는데 아직 소식 없음
function plan(src,today,etf=null){
 const past=src.past.rows,cur=src.market==='US'?'USD':'KRW',mine=past.filter(r=>r.c===cur),items=[];
 let guess=mine.filter(r=>r.d>addDays(today,-365)&&r.d<=today).map(r=>({type:'guess',date:nextYear(r.d),from:r.d,amount:r.a}));
 for(const r of mine){if(r.d>addDays(today,-365)||r.d<=addDays(today,-365-LATE))continue;const t=nextYear(r.d);if(t<=today&&!mine.some(x=>x!==r&&Math.abs(gapDays(x.d,t))<=NEAR))guess.push({type:'late',date:null,at:t,from:r.d,amount:r.a})}
 for(const r of src.decided.rows){
  if(!r.record||r.amount===null){if(gapDays(r.filed,today)<=STOCK_DUE&&!(r.pay&&r.pay<today))items.push({type:'notice',date:r.pay||r.record,no:r.no,filed:r.filed,amount:null});continue}
  const ex=mine.find(x=>x.d<=r.record&&gapDays(x.d,r.record)<=7);
  // 이미 준 것은 캘린더에서 뺀다. 지급일을 모르면 기준일 뒤 130일까지 '지급일 미정'으로 둔다.
  if(r.pay?r.pay<today:gapDays(r.record,today)>STOCK_DUE)continue;
  items.push({type:'sure',date:r.pay||r.record,no:r.no,record:r.record,pay:r.pay,ex:ex?.d||null,amount:r.amount,kind:r.kind});
  // 이 배당에 해당하는 예상은 뺀다: 배당락이 지났으면 그날에서 나온 예상, 아직이면 가장 가까운 예상(결산은 기준일이 봄으로 옮겨간 회사가 많아 넓게).
  if(ex)guess=guess.filter(g=>g.from!==ex.d);
  else{const wide=r.kind==='결산배당'?LATE:NEAR,near=guess.map(g=>[Math.abs(gapDays(g.date||g.at,r.record)),g]).filter(x=>x[0]<=wide).sort((a,b)=>a[0]-b[0])[0];if(near)guess=guess.filter(g=>g!==near[1])}
 }
 if(etf===true){const last=mine.at(-1);if(last&&last.d<=today&&gapDays(last.d,today)<=ETF_DUE){items.push({type:'soon',date:last.d,ex:last.d,amount:last.a});guess=guess.filter(g=>g.from!==last.d)}}
 return [...items,...guess].sort((a,b)=>(a.date||'9')<(b.date||'9')?-1:(a.date||'9')>(b.date||'9')?1:0);
}
const SURE=new Set(['sure','soon']),GUESS=new Set(['guess','late']);
// 계좌별 앞으로 12개월(순수, 세금 떼기 전). 통화는 환산하지 않는다. unknown: 배당 자료를 못 본 종목 수.
function byAccount(rows,data,today,isEtf=()=>null){
 const out=new Map();
 for(const r of rows){
  const a=out.get(r.accountKey)||{key:r.accountKey,account:r.account,KRW:{sure:0,guess:0},USD:{sure:0,guess:0},unknown:0};out.set(r.accountKey,a);
  const s=data.get(r.market+':'+r.code);if(!s||s.past.state!=='ok'){a.unknown++;if(!s)continue}
  const cur=a[r.market==='US'?'USD':'KRW'];
  for(const i of plan(s,today,isEtf(r.code,r.market)))if(i.amount!==null){if(SURE.has(i.type))cur.sure+=i.amount*r.qty;else if(GUESS.has(i.type))cur.guess+=i.amount*r.qty}
 }
 return [...out.values()];
}
// 배당락 전날까지 들고 있던 수량(순수): 지금 수량에서 그 뒤에 산 것은 빼고 판 것은 더한다. 헷갈리는 날에 거래가 있으면 null.
function heldBefore(qty,trades,ex,fuzzy=null){
 let n=qty;for(const t of trades){const d=kstDay(t.at);if(fuzzy&&d>=fuzzy&&d<=ex)return null;if(d>=ex)n+=t.side==='BUY'?-t.quantity:t.quantity}
 return n;
}
// 안 들어온 배당(순수, 국내만). state: missing 장부에 없음 · unsure 이름 없는 배당금 줄이 있어 가릴 수 없음 · short 장부가 그날까지 없음 · nobook 계좌와 장부를 잇지 못함
function missing(rows,data,ledger,today,{isEtf=()=>null,bookOf,bookOfKey}){
 const groups=new Map(),out=[];
 for(const r of rows){if(r.market!=='KR')continue;const book=bookOfKey(r.accountKey),k=(book||r.accountKey)+'|'+r.code,g=groups.get(k)||{book,code:r.code,name:r.name,account:r.account,qty:0};g.qty+=r.qty;groups.set(k,g)}
 const names=new Set(rows.map(r=>flat(r.name))),events=(ledger?.events||[]).filter(e=>e&&fin(e.at)&&(e.kind==='DIVIDEND'||e.kind==='DISTRIBUTION')).map(e=>({book:bookOf(e.id),day:kstDay(e.at),code:/^KR:/.test(e.listingId||'')?e.listingId.slice(3):null,label:flat(e.label),named:/ · /.test(String(e.label||''))}));
 const reach=new Map();for(const e of ledger?.events||[]){const b=bookOf(e?.id),d=fin(e?.at)?kstDay(e.at):null;if(b&&d&&!(reach.get(b)>=d))reach.set(b,d)}
 for(const g of groups.values()){
  const s=data.get('KR:'+g.code);if(!s)continue;const etf=isEtf(g.code,'KR')===true,due=[];
  // 배당락 기록(Yahoo)마다 한 건. 확정 공시가 같은 배당이면 지급일과 금액은 공시를 따른다.
  for(const r of s.past.rows){if(r.c!=='KRW'||r.d<=addDays(today,-400)||r.d>today)continue;const d=s.decided.rows.find(x=>x.record&&x.record>=r.d&&gapDays(r.d,x.record)<=7);
   due.push({ex:r.d,amount:d?.amount??r.a,...(d?.pay?{pay:d.pay,from:addDays(d.pay,-3),to:addDays(d.pay,10),deadline:addDays(d.pay,5)}:etf?{from:r.d,to:addDays(r.d,ETF_PAY),deadline:addDays(r.d,ETF_DUE)}:{from:r.d,to:addDays(r.d,STOCK_PAY),deadline:addDays(r.d,STOCK_DUE)})})}
  // Yahoo에 아직 없는 확정 배당: 배당락일을 모르므로 기준일 앞 한 주에 거래가 있으면 수량을 단정하지 않는다.
  for(const d of s.decided.rows)if(d.record&&d.pay&&d.pay<=today&&d.amount!==null&&!s.past.rows.some(r=>d.record>=r.d&&gapDays(r.d,d.record)<=7))due.push({ex:d.record,fuzzy:addDays(d.record,-7),amount:d.amount,pay:d.pay,from:addDays(d.pay,-3),to:addDays(d.pay,10),deadline:addDays(d.pay,5)});
  due.sort((a,b)=>a.ex<b.ex?-1:1);
  const trades=(ledger?.trades||[]).filter(t=>t&&t.listingId==='KR:'+g.code&&fin(t.at)&&t.quantity>0&&bookOf(t.id)===g.book),own=events.filter(e=>e.book===g.book&&(e.code?e.code===g.code:e.label.includes(flat(g.name)))),used=new Set();
  for(const d of due){
   const hit=own.find(e=>!used.has(e)&&e.day>=d.from&&e.day<=d.to);if(hit){used.add(hit);continue}
   if(d.deadline>today||d.ex<=addDays(today,-LOOK_BACK))continue;
   const base={code:g.code,name:g.name,book:g.book,account:g.account,ex:d.ex,pay:d.pay||null,etf};
   if(!g.book){out.push({...base,state:'nobook',amount:null,reach:null});continue}
   const q=heldBefore(g.qty,trades,d.ex,d.fuzzy||null);if(q!==null&&q<=0)continue;
   const far=reach.get(g.book)||null,blur=events.some(e=>e.book===g.book&&!e.code&&!e.named&&![...names].some(n=>n&&e.label.includes(n))&&e.day>=d.from&&e.day<=d.to);
   out.push({...base,state:!far||far<d.deadline?'short':q===null||blur?'unsure':'missing',amount:q===null?null:d.amount*q,qty:q,reach:far});
  }
 }
 const rank={missing:0,unsure:1,short:2,nobook:3};return out.sort((a,b)=>rank[a.state]-rank[b.state]||(a.ex<b.ex?1:-1)||a.name.localeCompare(b.name,'ko'));
}
// 종목별 자료 받기. 다섯 종목씩 차례로 묻고(한꺼번에 묻지 않는다), 화면이 떠 있는 동안만 메모리에 둔다.
function create({post,now=Date.now,scope=()=>'',wait=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 const send=()=>post||(typeof extPost==='function'?extPost:root.extPost);
 let map=new Map(),mark=null,busy=null,error=null,restUntil=0,epoch=0;
 const guard=()=>{const s=scope();if(s!==mark){mark=s;map=new Map();error=null;restUntil=0;epoch++}};
 const keyOf=s=>s.market+':'+s.code,good=x=>x.v.past.state==='ok'&&['ok','NO_COMPANY','NOT_COVERED'].includes(x.v.decided.state);
 const need=(stocks,force)=>stocks.filter(s=>{const x=map.get(keyOf(s));return !x||now()-x.at>=(good(x)?FRESH_MS:FAIL_MS)||force&&!good(x)});
 function load(stocks,{force=false,onStep}={}){
  guard();if(busy)return busy;if(!force&&restUntil>now())return Promise.resolve(false);
  let todo=need(stocks,force);const fn=send();if(!todo.length||typeof fn!=='function'||!mark)return Promise.resolve(false);
  const mine=epoch;
  busy=(async()=>{
   try{
    for(let round=0;todo.length&&round<WAIT_ROUNDS;round++){
     const again=[];
     for(let i=0;i<todo.length;i+=BATCH){
      const part=todo.slice(i,i+BATCH),v=clean(await fn('moveReasons',{dividends:part.map(({code,market})=>({code,market}))}));
      if(epoch!==mine||scope()!==mark)return false;if(!v)throw Error('DIVIDENDS_SHAPE');
      for(const s of part){const x=v.find(y=>y.code===s.code&&y.market===s.market);if(!x||x.past.state==='WAIT')again.push(s);else map.set(keyOf(s),{at:now(),v:x})}
      error=null;try{onStep?.()}catch{}
     }
     todo=again;if(todo.length&&round<WAIT_ROUNDS-1)await wait(1000);
    }
   }catch(e){if(epoch===mine){const c=String(e?.diagnostic?.code||e?.code||e?.message||'');error=/SCOPE_BLOCKED|BAD_REQUEST|ACTION/.test(c)?'NOT_READY':/AUTH/.test(c)?'AUTH':'NETWORK';restUntil=now()+FAIL_MS}}
   return true;
  })().finally(()=>{busy=null});
  return busy;
 }
 return {load,data:()=>{guard();return new Map([...map].map(([k,x])=>[k,x.v]))},state:()=>{guard();return {error,busy:!!busy}},pending:stocks=>{guard();return need(stocks,false).length},clear(){mark=null;map=new Map();error=null;restUntil=0;epoch++}};
}
const md=d=>d?Number(d.slice(5,7))+'/'+Number(d.slice(8)):'날짜 미정',ymd=d=>d.slice(2).replace(/-/g,'.');
const money=(v,market)=>!fin(v)?'금액 미확인':market==='US'?'$'+v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}):Math.round(v).toLocaleString('ko-KR')+'원';
const per=(v,market)=>market==='US'?'$'+v.toLocaleString('en-US',{maximumFractionDigits:4}):v.toLocaleString('ko-KR',{maximumFractionDigits:2})+'원';
const TAG={sure:['확정','inc'],soon:['배당락 지남','inc'],notice:['공시 확인','warn'],guess:['예상',''],late:['소식 없음','warn']};
// 캘린더 한 줄의 설명(순수)
function detailOf(i,market,qty){
 const each=i.amount!==null?'1주 '+per(i.amount,market)+' × '+qty.toLocaleString('ko-KR')+'주':'';
 if(i.type==='sure')return [each,'기준일 '+md(i.record),i.pay?'지급 예정 '+md(i.pay):'지급일은 공시에 없음'].join(' · ');
 if(i.type==='soon')return each+' · 배당락 '+md(i.ex)+', 보통 며칠 안에 들어와요';
 if(i.type==='notice')return '배당 공시('+md(i.filed)+')가 있지만 금액이나 기준일을 읽지 못했어요';
 if(i.type==='guess')return each+' · 작년 '+md(i.from)+' 배당락 때 금액이 그대로라고 본 값';
 return each+' · 작년에는 '+md(i.from)+'에 배당락이 있었는데 올해는 아직 확인되지 않아요';
}
const api={holdings,stocksOf,clean,plan,byAccount,heldBefore,missing,create,nextYear,detailOf,kstDay};
if(typeof module==='object'&&module.exports){module.exports=api;return}

const token=()=>{try{return typeof LS==='function'?LS('invest_session_token'):typeof root.LS==='function'?root.LS('invest_session_token'):null}catch{return null}};
const shared=create({scope:()=>{const t=token();return t&&root.DashboardTransport?.isRelay?.()!==false?t:''}});
const doc=root.document,el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n};
const btn=(text,fn)=>{const b=el('button',text);b.type='button';b.addEventListener('click',fn);return b};
const isEtf=(code,market)=>market==='US'?(t=>t?t==='ETF':null)(root.InstrumentNames?.lookup?.(code)?.type):typeof EXT_MASTER!=='undefined'&&EXT_MASTER?.byCode?.has(code)?EXT_MASTER.byCode.get(code).type==='ETF':null;
const links=()=>{const C=root.MYInvestCashLedgerV1;return {isEtf,bookOf:id=>root.MYInvestTradeLedgerV1?.bookOf?.(id)?.book||null,bookOfKey:k=>C?.bookOfAccountKey?.(k)||null}};
const ERR={NOT_READY:'서버(중계)에 배당 조회가 아직 배포되지 않았어요.',AUTH:'로그인 확인이 필요해요.',NETWORK:'배당 자료를 받지 못했어요. 잠시 뒤 새로고침을 눌러 주세요.'};
const CSS='.dv{display:grid;gap:10px;min-width:0}.dv h3{margin:4px 0 0;font-size:14px}.dv p{margin:0;font-size:12px;color:var(--muted,#9fb0c8);overflow-wrap:anywhere}.dv p.bad{color:#ff9a9a}.dv summary{cursor:pointer;min-height:36px;display:flex;align-items:center;font-size:13px}.dv .tv-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}';
const WHY_MISS={missing:'장부에 없어요. 증권사 앱에서 확인해 보세요',unsure:'종목 이름이 없는 배당금 줄이나 기준일 무렵 거래가 있어 가릴 수 없어요',nobook:'이 계좌를 입출금 장부와 잇지 못했어요'};
// 매매내역 > 배당 탭
function mount(host,{context,now=Date.now,store=shared}={}){
 const box=el('section',null,'dv');host.append(box);let closed=false,queued=false,open=false;
 const snapOf=()=>{try{return context?.snapshot?.()||null}catch{return null}};
 const later=()=>{if(queued||closed)return;queued=true;setTimeout(()=>{queued=false;paint()},0)};
 function go(force){const v=holdings(snapOf());if(!v.rows.length||!token())return;void store.load(stocksOf(v.rows),{force,onStep:later}).then(done=>{if(done)later()})}
 function paint(){
  if(closed)return;const L=root.MYInvestAccountListV1,today=kstDay(now()),snap=snapOf(),v=holdings(snap),st=store.state(),data=store.data(),stocks=stocksOf(v.rows);
  box.replaceChildren(el('style',CSS));
  const head=el('div',null,'tv-row'),b=btn('새로고침',()=>{go(true);paint()});b.disabled=st.busy;head.append(b);box.append(head);
  if(!token()){box.append(el('p','로그인하면 배당을 볼 수 있어요.'));return}
  if(!v.rows.length){box.append(el('p',snap?'배당을 볼 보유 종목이 없어요. 계좌를 먼저 조회해 주세요.':'계좌를 아직 읽지 않았어요. 한눈에 화면을 먼저 열어 주세요.'));return}
  if(!L){box.append(el('p','목록 모듈을 불러오지 못했어요. 새로고침해 주세요.','bad'));return}
  const got=stocks.filter(s=>data.has(s.market+':'+s.code)).length;
  box.append(el('p',st.error?ERR[st.error]:st.busy?'배당 자료 확인 중… '+got+'/'+stocks.length+'종목':'보유 '+stocks.length+'종목 중 '+got+'종목 확인 · 세금 떼기 전 금액',st.error?'bad':''));
  if(snap?.complete!==true)box.append(el('p','일부 계좌를 읽지 못해 빠진 종목이 있을 수 있어요.'));
  // 안 들어온 배당
  box.append(el('h3','안 들어온 배당'));
  const C=root.MYInvestCashLedgerV1,led=C?.ensure?.(later)||null;
  if(!led)box.append(el('p',C?'입출금 장부를 읽는 중이에요.':'입출금 장부 모듈을 불러오지 못했어요.'));
  else if(!led.cashReady||!led.tradesReady)box.append(el('p','입출금이나 매매 장부를 읽지 못해 확인하지 못했어요.','bad'));
  else{
   const all=missing(v.rows,data,led.data,today,links()),show=all.filter(x=>x.state!=='short'),short=all.filter(x=>x.state==='short');
   if(show.length)box.append(L.table([{key:'name',label:'종목',line:1,name:true,order:0,width:'minmax(6em,1.6fr)'},{key:'amount',label:'예상 금액',line:1,num:true,order:3,width:'minmax(0,1fr)'},{key:'day',label:'배당락',short:'배당락',line:2,order:1,width:'5em'},{key:'acct',label:'계좌',short:'',line:2,order:2,width:'minmax(0,1.2fr)'}],
    show.map(x=>{const n=el('span',x.name);n.append(el('span',x.state==='missing'?'안 보임':'확인 필요','al-tag '+(x.state==='missing'?'sell':'warn')));return {cells:{name:n,amount:money(x.amount,'KR'),day:md(x.ex),acct:x.book?C.bookLabel?.(x.book)||x.account:x.account},detail:WHY_MISS[x.state]+(x.pay?' · 지급 예정일 '+md(x.pay):'')+(x.state==='nobook'?'':' · 장부는 '+md(x.reach)+'까지'),open:x.state==='missing'}}),{label:'안 들어온 배당'}));
   else box.append(el('p',got<stocks.length?'확인한 종목 가운데 빠진 배당은 없어요.':'최근 200일 안에 빠진 것으로 보이는 배당이 없어요.'));
   if(short.length)box.append(el('p','장부가 지급일 뒤까지 저장되지 않아 아직 모르는 배당 '+short.length+'건: '+[...new Set(short.map(x=>x.name))].slice(0,5).join(', ')+(new Set(short.map(x=>x.name)).size>5?' 등':'')+'. 거래내역 파일을 새로 등록하면 확인돼요.'));
   if(led.truncated)box.append(el('p','장부가 많아 최근 기록만 견주었어요.'));
   box.append(el('p','국내 종목 가운데 지금 보유한 것만 봐요. 다 판 종목과 미국 종목은 확인하지 않아요.'));
  }
  // 계좌별 예상 배당
  box.append(el('h3','계좌별 앞으로 12개월 배당'));
  const accts=byAccount(v.rows,data,today,isEtf),pair=(a,k)=>[a.KRW[k]&&money(a.KRW[k],'KR'),a.USD[k]&&money(a.USD[k],'US')].filter(Boolean).join(' + ')||'0원';
  const sumRow={account:'합계',KRW:{sure:0,guess:0},USD:{sure:0,guess:0},unknown:0};for(const a of accts)for(const c of ['KRW','USD'])for(const k of ['sure','guess'])sumRow[c][k]+=a[c][k];
  const total=a=>pair({KRW:{t:a.KRW.sure+a.KRW.guess},USD:{t:a.USD.sure+a.USD.guess}},'t');
  box.append(L.table([{key:'acct',label:'계좌',line:1,name:true,order:0,width:'minmax(6em,1.4fr)'},{key:'sum',label:'합계',line:1,num:true,order:3,width:'minmax(0,1.2fr)'},{key:'sure',label:'확정',short:'확정',line:2,num:true,order:1,width:'minmax(0,1fr)'},{key:'guess',label:'예상',short:'예상',line:2,num:true,order:2,width:'minmax(0,1fr)'}],
   (accts.length>1?[...accts,sumRow]:accts).map(a=>({cells:{acct:a.account,sum:total(a),sure:pair(a,'sure'),guess:pair(a,'guess')},detail:a.unknown?'배당 자료를 확인하지 못한 '+a.unknown+'종목은 빠져 있어요':'',open:true})),{label:'계좌별 앞으로 12개월 배당'}));
  box.append(el('p','확정은 배당 공시나 배당락이 확인된 것, 예상은 작년에 준 금액이 올해도 그대로라고 본 값이에요. 실제와 다를 수 있어요.'));
  // 캘린더(같은 종목은 계좌를 합친다)
  box.append(el('h3','배당 캘린더'));
  const by=new Map();for(const r of v.rows){const k=r.market+':'+r.code,x=by.get(k)||{...r,qty:0};x.qty+=r.qty;by.set(k,x)}
  const lines=[],none=[],fail=[];
  for(const [k,r] of by){const s=data.get(k);if(!s){fail.push(r.name);continue}if(s.past.state!=='ok')fail.push(r.name);const p=plan(s,today,isEtf(r.code,r.market));if(!p.length&&s.past.state==='ok')none.push(r.name);for(const i of p)lines.push({r,i})}
  lines.sort((a,b)=>(a.i.date||'9')<(b.i.date||'9')?-1:(a.i.date||'9')>(b.i.date||'9')?1:a.r.name.localeCompare(b.r.name,'ko'));
  const draw=xs=>L.table([{key:'day',label:'날짜',line:1,order:0,width:'5.6em'},{key:'name',label:'종목',line:1,name:true,order:1,width:'minmax(6em,1.8fr)'},{key:'amount',label:'금액',line:1,num:true,order:2,width:'minmax(0,1fr)'}],
   xs.map(({r,i})=>{const [t,c]=TAG[i.type],n=el('span',r.name);n.append(el('span',t,'al-tag '+c));
    return {cells:{day:i.date?(i.type==='guess'?md(i.date)+'쯤':md(i.date)):'미정',name:n,amount:i.amount===null?'미확인':money(i.amount*r.qty,r.market)},detail:detailOf(i,r.market,r.qty)}}),{label:'배당 캘린더'});
  const FIRST=12;
  if(lines.length){box.append(draw(lines.slice(0,FIRST)));if(lines.length>FIRST){const d=el('details');d.open=open;d.append(el('summary','나머지 '+(lines.length-FIRST)+'건 더 보기'),draw(lines.slice(FIRST)));d.addEventListener('toggle',()=>{open=d.open});box.append(d)}
   box.append(el('p','줄을 누르면 1주당 금액과 근거가 보여요. 확정은 지급 예정일, 예상은 배당락일 기준이에요.'))}
  else box.append(el('p',st.busy?'확인 중이에요.':'앞으로 12개월 안에 확인된 배당이 없어요.'));
  // 공시 원문은 못 읽었을 때 바로 열 수 있게 둔다.
  const notes=lines.filter(x=>x.i.type==='notice');if(notes.length){const p=el('p','공시 원문: ');notes.slice(0,8).forEach(({r,i},n)=>{const a=el('a',r.name);a.href='https://dart.fss.or.kr/dsaf001/main.do?rcpNo='+i.no;a.target='_blank';a.rel='noopener noreferrer';if(n)p.append(' · ');p.append(a)});box.append(p)}
  if(none.length)box.append(el('p','최근 1년 배당 기록이 없는 종목(Yahoo 기준): '+none.join(', ')));
  if(fail.length&&!st.busy)box.append(el('p','확인하지 못한 종목: '+fail.join(', ')));
  const noDisc=stocks.filter(s=>{const x=data.get(s.market+':'+s.code);return s.market==='KR'&&x&&!['ok','NO_COMPANY'].includes(x.decided.state)}).length;
  if(noDisc)box.append(el('p','배당 공시를 확인하지 못한 국내 종목 '+noDisc+'개는 예상만 보여요.'));
  if(v.left)box.append(el('p','종목코드를 모르거나 저장 전인 '+v.left+'줄은 빠져 있어요.'));
  box.append(el('p','ETF 분배금은 미리 발표된 금액을 무료로 받을 곳이 없어 지난 기록으로만 어림해요.'));
 }
 // 보유 목록이 바뀌었을 때만 다시 그린다(시세가 바뀔 때마다 그리지 않게).
 const sign=()=>{const s=snapOf(),v=holdings(s);return JSON.stringify([s?.complete===true,v.left,v.rows.map(r=>[r.accountKey,r.code,r.qty])])};let seen=sign();
 paint();go(false);
 const off=root.MYInvestCashLedgerV1?.subscribe?.(later);
 return {refresh(){later();go(false)},check(){const k=sign();if(k!==seen){seen=k;later();go(false)}},destroy(){closed=true;off?.();box.remove()}};
}
// 홈 알림: 하루 한 번, 화면이 한가할 때만 장부와 견주고 건수만 기억한다.
function readNote(){try{const v=JSON.parse(root.localStorage.getItem(NOTE_KEY)||'null');return v&&DAY.test(v.day||'')&&Number.isSafeInteger(v.n)&&v.n>=0?v:null}catch{return null}}
function saveNote(v){try{v?root.localStorage.setItem(NOTE_KEY,JSON.stringify(v)):root.localStorage.removeItem(NOTE_KEY)}catch{}}
let checking=null,tried=0;
function check(snap,{now=Date.now,store=shared}={}){
 const today=kstDay(now()),old=readNote();if(old?.day===today||checking||!token()||snap?.complete!==true||now()-tried<30*60000)return checking||Promise.resolve(false);
 const v=holdings(snap),rows=v.rows.filter(r=>r.market==='KR');if(!rows.length)return Promise.resolve(false);
 tried=now();const t=token();
 checking=(async()=>{
  // 장부 모듈은 게시본에서 계좌 메뉴를 열 때 받는다. 홈에서는 하루 한 번 이 확인을 할 때만 불러온다.
  if(!root.MYInvestCashLedgerV1?.ensure||!root.MYInvestTradeLedgerV1?.bookOf)await root.MYInvestRouteAssetsV1?.ensure?.('accounts');
  const C=root.MYInvestCashLedgerV1;if(!C?.ensure||token()!==t)return false;
  const stocks=stocksOf(rows);await store.load(stocks);if(token()!==t||store.pending(stocks))return false;
  let led=C.ensure();if(!led)led=await new Promise(r=>{const x=C.ensure(()=>r(C.current?.()||null));if(x)r(x)});
  if(!led?.cashReady||!led.tradesReady||token()!==t)return false;
  // 장부가 비어 있으면 견줄 것이 없다. 화면을 열 때마다 장부를 다시 읽지 않게 오늘은 더 보지 않는다.
  saveNote({day:today,n:missing(rows,store.data(),led.data,today,links()).filter(x=>x.state==='missing').length});return true;
 })().catch(()=>false).finally(()=>{checking=null});
 return checking;
}
function homeLine(host,snap,{now=Date.now,redraw=()=>{},idle=f=>setTimeout(f,8000)}={}){
 const n=token()?readNote():null,show=!!n&&n.n>0&&gapDays(n.day,kstDay(now()))<=7;host.hidden=!show;
 const key=show?n.day+n.n:'';if(host.dataset.key!==key){host.dataset.key=key;host.replaceChildren();
  if(show){const b=btn('안 들어온 것 같은 배당 '+n.n+'건 · 확인하기',()=>{try{root.sessionStorage?.setItem('myinvest_trades_tab_once','dividend')}catch{}root.location.hash='#/accounts/trades'});host.append(b)}}
 if(host.dataset.wait!=='1'&&n?.day!==kstDay(now())&&snap?.complete===true&&token()){host.dataset.wait='1';idle(()=>{delete host.dataset.wait;if(host.isConnected!==false&&doc.hidden!==true)void check(snap,{now}).then(done=>{if(done)redraw()})})}
}
const clear=()=>{shared.clear();tried=0;saveNote(null)};
root.addEventListener?.('myinvest:analysis-scope-cleared',clear);
root.MYInvestDividendsV1=Object.freeze({...api,shared,mount,check,homeLine,clear});
})(typeof globalThis!=='undefined'?globalThis:this);
