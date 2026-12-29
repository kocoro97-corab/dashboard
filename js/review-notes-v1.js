/* 투자코치 '복기' 칸: 한 기간(이번 주·지난주·이번 달·지난달)의 주도주·대장주 결과, 매입·매도 방법 비교, 아침 전망 채점, 내 투자, 기준 보완 보고.
 * - 공개 기록(leaderReview)은 중계에서 읽고, 계산은 review-calc-v1.js가 이 화면 안에서 한다.
 * - 원장·보유·아침 정기 뉴스는 로그인한 본인 화면의 메모리에서만 쓰고 저장하거나 보내지 않는다. 로그인이 바뀌면 지운다.
 * - 아침 뉴스 원문은 누를 때만 읽는다(하루 한 글, 같은 로그인 동안 한 번). */
(function(root){
'use strict';
const C=()=>root.MYInvestReviewCalcV1,PAGE=10,MAX_PAGES=6,NEWS_CONC=2;
const fin=v=>typeof v==='number'&&Number.isFinite(v);
const pct=(v,d=1)=>fin(v)?(v>0?'+':'')+v.toFixed(d)+'%':'-',share=v=>fin(v)?Math.round(v*100)+'%':'-',tone=v=>fin(v)?v>0?'up':v<0?'down':'':'';
const md=d=>Number(d.slice(5,7))+'월 '+Number(d.slice(8))+'일',hm=t=>typeof t==='string'?t:'';
const token=()=>{try{return typeof LS==='function'?LS('invest_session_token')||null:null}catch{return null}};
// 같은 로그인 동안만 남기는 것: 고른 기간·시장과 채점한 전망. 로그인이 바뀌면 새로 만든다.
let memo=null;
const session=()=>{const t=token();if(!memo||memo.token!==t)memo={token:t,kind:'week',market:'KR',news:new Map()};return memo};
root.addEventListener?.('myinvest:development-session',()=>{if(memo&&memo.token!==token())memo=null});
const NAV_CSS='.rvn-nav{display:flex;gap:6px;margin:0 0 10px}.rvn-nav a{flex:1;min-height:44px;display:flex;align-items:center;justify-content:center;border:1px solid var(--line);border-radius:9px;color:var(--text);text-decoration:none;font-weight:650}.rvn-nav a[aria-current]{background:var(--panel2);border-color:#5d86c4}';
const CSS='.rvn{display:grid;gap:12px;min-width:0;line-height:1.55}.rvn *{box-sizing:border-box}.rvn section{min-width:0;border:1px solid var(--line);border-radius:10px;background:var(--panel);padding:11px 12px;display:grid;gap:8px;overflow-wrap:anywhere}.rvn h2{margin:0;font-size:16px}.rvn h3{margin:4px 0 0;font-size:14px}.rvn p{margin:0;font-size:14px}.rvn .mut{color:var(--muted);font-size:13px}'+
'.rvn-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between}.rvn-pick{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}.rvn button{min-height:44px;padding:4px 10px;border:1px solid var(--line);border-radius:8px;background:var(--panel2);color:var(--text);font:inherit;font-size:14px}.rvn button[aria-pressed=true]{border-color:#5d86c4;font-weight:700}.rvn button:disabled{opacity:.6}'+
'.rvn-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(104px,1fr));gap:6px}.rvn-tiles div{border:1px solid var(--line);border-radius:8px;padding:6px 8px;min-width:0}.rvn-tiles small{display:block;color:var(--muted);font-size:12px}.rvn-tiles b{font-size:16px;font-variant-numeric:tabular-nums}.rvn .up{color:var(--red)}.rvn .down{color:var(--blue)}'+
'.rvn ul{margin:0;padding-left:18px;display:grid;gap:5px;font-size:14px}.rvn-list{display:grid;gap:0}.rvn-list>div{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 10px;padding:7px 0;border-top:1px solid var(--line);font-size:14px}.rvn-list>div:first-child{border-top:0}.rvn-list span{min-width:0}.rvn-list b{font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}.rvn-list small{grid-column:1/-1;color:var(--muted);font-size:13px}.rvn [data-stock]{cursor:pointer;text-decoration:underline;text-decoration-color:var(--line);text-underline-offset:3px}'+
'.rvn summary{cursor:pointer;min-height:44px;align-content:center;font-size:14px}.rvn details{min-width:0}.rvn .best{font-weight:700}@media(max-width:360px){.rvn-pick{grid-template-columns:repeat(2,minmax(0,1fr))}}';
const VERDICT={hit:'맞음',miss:'빗나감',flat:'애매함',unknown:'판단 못 함'};
const KIND={2:'대장주',1:'주도주',0:'후보'};

function mount(host,ctx,{now=Date.now,store=()=>root.MYInvestStockStoreV1?.shared,ledger=()=>root.MYInvestTradeLedgerV1,behavior=()=>root.MYInvestTradeBehaviorV1}={}){
 const d=host.ownerDocument,el=(t,c,x)=>{const e=d.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
 const m=session(),box=el('div','rvn'),style=el('style'),alive=()=>!closed&&memo===m&&token()===m.token;style.textContent=CSS;
 let closed=false,serial=0,reports=0,data=null,mineState='wait',mine=null,held=null,trades=null,news=null,newsJob=null,newsNote='';
 const parts={head:el('section'),lead:el('section'),rules:el('section'),news:el('section'),mine:el('section'),report:el('section')};
 parts.head.setAttribute('aria-live','polite');
 const authed=()=>{try{return ctx?.authenticated?.()===true}catch{return false}};
 const btn=(text,fn,on)=>{const b=el('button',null,text);b.type='button';if(on!==undefined)b.setAttribute('aria-pressed',String(on));b.addEventListener('click',fn);return b};
 const tiles=list=>{const t=el('div','rvn-tiles');for(const [name,value,c] of list){const x=el('div');x.append(el('small',null,name),el('b',c||null,value));t.append(x)}return t};
 const stock=(p,market)=>{const s=el('span',null,p.name||p.code);if(p.code){s.dataset.stock=p.code+'|'+(p.name||p.code);s.title='눌러서 차트 보기'}void market;return s};
 const range=()=>C().range(m.kind,now());

 // 기간을 덮을 때까지 쪽을 넘겨 읽는다. days: 기간과 관계없이 최근 며칠이 필요할 때(보완 보고).
 async function readDays(market,{from=null,need=0,force=false}={}){
  let before=null,days=[],rule=null,more=false;
  for(let i=0;i<MAX_PAGES;i++){
   const v=C().parse(await store().review({market,days:PAGE,before,force}));if(!v)throw Error('REVIEW_FORMAT');
   if(i===0)rule=v.rule;days.push(...v.days);more=v.more;const last=v.days.at(-1)?.day;
   if(!more||!last||(from?last<=from:days.length>=need))break;before=last;
  }
  return {days,rule};
 }
 async function readResults(from,force){
  let before=null;const out=new Map(),missing=[];
  for(let i=0;i<MAX_PAGES;i++){const v=await store().review({market:'KR',days:PAGE,before,results:true,force}),rows=v.results;missing.push(v.missing||[]);for(const [k,x] of C().parseResults(rows))out.set(k,x);const last=rows.at(-1)?.[0];if(rows.length<PAGE||!last||last<=from)break;before=last}
  out.missing=C().parseMissing(missing);return out;
 }
 async function load(force=false){
  const my=++serial,r=range();data=null;news=null;newsNote='';draw();
  if(!authed()){draw();return {dataState:'unavailable'}}
  const get=async f=>{try{return await f()}catch{return null}};
  const [kr,us,results]=await Promise.all([get(()=>readDays('KR',{from:r.from,force})),get(()=>readDays('US',{from:r.from,force})),get(()=>readResults(r.from,force))]);
  if(my!==serial||!alive())return {dataState:'unavailable'};
  data={r,kr:kr&&{...kr,all:kr.days,days:C().inRange(kr.days,r)},us:us&&{...us,days:C().inRange(us.days,r)},results:results&&new Map([...results].filter(([k])=>k>=r.from&&k<=r.to)),missing:(results?.missing||[]).filter(k=>k>=r.from&&k<=r.to)};
  scoreKept();draw();void loadMine();
  return {dataState:kr||us||results?'ready':'unavailable'};
 }
 // 이미 읽어 둔 아침 뉴스는 기간을 바꿔도 다시 묻지 않는다.
 function scoreKept(){const got=[];for(const [day,res] of data?.results||[]){const o=m.news.get(day);if(o?.outlook){const v=C().outlook(o.outlook,res);if(v)got.push(v)}}
  const items=got.flatMap(x=>x.items);news=got.length?{days:got.sort((a,b)=>a.date<b.date?1:-1),...C().tally(items)}:null}
 const waiting=()=>[...(data?.results?.keys()||[])].filter(k=>!m.news.has(k));
 async function readNews(){
  if(newsJob||!authed())return;const days=waiting();if(!days.length)return;newsNote='아침 뉴스를 읽는 중이에요.';
  newsJob=(async()=>{
   try{
    const A=root.MYInvestRouteAssetsV1;if(A&&await A.ensure('news')===false)throw Object.assign(Error('ASSET'),{code:'ASSET'});
    const H=root.MYInvestPrivateBriefingHost,extract=root.MYInvestAiMarketBriefV1?.extractOutlook;
    if(!H?.readRegular||!extract||!H.available())throw Object.assign(Error('OFF'),{code:'OFF'});
    let failed=0,i=0;
    await Promise.all(Array.from({length:Math.min(NEWS_CONC,days.length)},async()=>{while(i<days.length&&alive()){const day=days[i++];
     try{const text=await H.readRegular(day);if(!alive())return;m.news.set(day,text==null?{none:true}:extract(typeof text==='string'?text:text.content,day,[],{local:true}))}catch(e){failed++;if(/AUTH|FORBIDDEN|SESSION/.test(String(e?.code))){i=days.length}}}}));
    newsNote=failed?failed+'일치 아침 뉴스를 읽지 못했어요. 다시 눌러 주세요.':'';
   }catch(e){newsNote=e?.code==='OFF'?'정기 뉴스를 볼 수 있는 로그인에서만 채점할 수 있어요.':'채점에 쓰는 화면 파일을 받지 못했어요. 다시 눌러 주세요.'}
  })();
  drawNews();await newsJob;newsJob=null;if(!alive())return;scoreKept();buildMine();draw();
 }
 async function loadMine(){
  if(!ledger()?.trades||!behavior()?.match){mineState='off';drawMine();return}
  try{const s=ctx?.snapshot?.();const w=root.MYInvestTodayWatchV1?.watch(s?.combined,{levels:code=>root.MYInvestAlertSettingsV1?.shared?.levels(code)??null});held=w&&w.count?{count:w.count,unknown:w.unknown,complete:s?.complete===true,hit:w.near.filter(x=>x.hit).length}:null}catch{held=null}
  try{const v=await ledger().trades();if(!alive())return;trades=v.trades;mineState=v.truncated?'cut':'ok';buildMine()}catch{if(!alive())return;mineState='fail'}
  draw();
 }
 function buildMine(){if(!trades||!data)return;mine=C().trades(trades,data.r,{match:behavior().match,days:data.kr?.all||[],outlooks:new Map((news?.days||[]).map(x=>[x.date,x]))})}

 // ── 그리기 ──
 function drawHead(){
  const p=parts.head,pick=el('div','rvn-pick'),r=range();
  for(const [k,name] of Object.entries(C().PERIODS))pick.append(btn(name,()=>{if(m.kind===k)return;m.kind=k;mine=null;void load()},m.kind===k));
  p.replaceChildren(pick,el('p','mut',md(r.from)+'부터 '+md(r.to)+'까지'));
  if(!authed()){p.append(el('p',null,'로그인하면 복기 자료를 보여 드려요.'));return}
  if(!data){p.append(el('p',null,'복기 자료를 읽는 중이에요.'));return}
  const f=C().feedback({lead:data.kr?C().leaders(data.kr.days,'KR'):null,rules:data.kr?C().compare(data.kr.days,'KR'):null,news,mine,held});
  const list=(title,rows)=>{if(!rows.length)return;const u=el('ul');for(const x of rows)u.append(el('li',null,x));p.append(el('h2',null,title),u)};
  list('다음에 지킬 것',f.next);list('잘된 것',f.good);
  if(!f.next.length&&!f.good.length)p.append(el('p',null,'아직 말씀드릴 만큼 기록이 쌓이지 않았어요.'));
 }
 const side=()=>m.market==='US'?data?.us:data?.kr;
 function noDays(s){
  if(!s)return '기록을 읽지 못했어요. 다시 조회를 눌러 주세요.';
  if(!s.rule)return '주도주 점수 기준을 정하시면 그날부터 기록이 쌓여요.';
  return '이 기간에는 남은 기록이 없어요.';
 }
 function drawLead(){
  const p=parts.lead,s=side(),row=el('div','rvn-row');row.append(el('h2',null,'주도주·대장주 결과'),btn(m.market==='US'?'미국':'한국',()=>{m.market=m.market==='US'?'KR':'US';drawLead();drawRules();if(reports)void loadReport()}));
  row.lastChild.setAttribute('aria-label','시장 바꾸기, 지금 '+(m.market==='US'?'미국':'한국'));p.replaceChildren(row);
  if(!data){p.append(el('p','mut',authed()?'읽는 중이에요.':'로그인하면 볼 수 있어요.'));return}
  if(!s?.days.length){p.append(el('p',null,noDays(s)));return}
  const L=C().leaders(s.days,m.market),us=m.market==='US';
  if(us)p.append(tiles([['뽑힌 종목',L.closePicked+'개'],['다음 날 마감까지',pct(L.next.mean),tone(L.next.mean)],['다음 날 오른 비율',share(L.next.win)],['5거래일 뒤까지',pct(L.five.mean),tone(L.five.mean)]]));
  else p.append(tiles([['10시에 뽑힌 종목',L.picked+'개'],['마감까지 평균',pct(L.sameDay.mean),tone(L.sameDay.mean)],['오른 비율',share(L.sameDay.win)],['가장 높았을 때 평균',pct(L.high.mean),tone(L.high.mean)],['가장 낮았을 때 평균',pct(L.low.mean),tone(L.low.mean)],['마감에도 주도주',L.kept?share(L.kept.share):'-']]));
  for(const x of s.days){
   const q=x.slots[us?'close':'10'];if(!q)continue;const picks=q.picks.filter(k=>k.kind>0),det=el('details'),sum=el('summary',null,md(x.day)+(us?' 마감 ':' 10시 ')+picks.length+'개'+(fin(q.up)?', 오른 종목 '+Math.round(q.up)+'%':''));det.append(sum);
   const l=el('div','rvn-list');for(const k of picks){const r=el('div'),res=us?k.d1?.close:k.d0?.close,name=el('span');name.append(stock(k,m.market),' '+KIND[k.kind]);
    r.append(name,el('b',tone(res),fin(res)?pct(res):q[us?'d1Done':'d0Done']||x.day<C().shift(C().kstDay(now()),-C().GRADE_DAYS)?'채점 못 함':'채점 전'),el('small',null,(us?'뽑힌 날 ':'뽑힐 때 ')+pct(k.rate)+', '+k.points+'점'+(us?(fin(k.d5?.close)?', 5거래일 뒤 '+pct(k.d5.close):''):k.d0?', 최고 '+pct(k.d0.high)+(hm(k.d0.highAt)?' ('+hm(k.d0.highAt)+')':'')+', 최저 '+pct(k.d0.low)+(hm(k.d0.lowAt)?' ('+hm(k.d0.lowAt)+')':''):'')));l.append(r)}
   det.append(picks.length?l:el('p','mut','이날은 기준을 채운 종목이 없었어요.'));p.append(det);
  }
  p.append(el('p','mut',us?'미국은 마감 때 뽑고 다음 날부터 채점해요. 장중 5분 기록은 아직 없어요.':'5분마다 본 값으로 채점해서 실제 최고·최저와 조금 다를 수 있어요.'));
 }
 function drawRules(){
  const p=parts.rules,s=side();p.replaceChildren(el('h2',null,'매입·매도 방법 비교'));
  if(!data){p.append(el('p','mut','기록을 읽으면 보여 드려요.'));return}
  if(!s?.days.length){p.append(el('p',null,noDays(s)));return}
  const v=C().compare(s.days,m.market),l=el('div','rvn-list');
  p.append(el('p',null,v.best?C().better(v.best):v.enough?'방법 사이에 말씀드릴 만큼 뚜렷한 차이는 없어요.':'견줄 만큼 쌓이지 않았어요. 같은 종목 '+C().PAIR.n+'건, '+C().PAIR.days+'거래일부터 견줘요.'));
  for(const x of v.rows){const r=el('div');r.append(el('span',v.best?.key===x.key?'best':null,x.name),el('b',tone(x.mean),x.n?pct(x.mean):'-'),el('small',null,x.n?x.n+'건, 오른 비율 '+share(x.win)+', 가장 나빴을 때 '+pct(x.worst)+(x.missed?', 눌림이 안 와 못 산 것 '+x.missed+'건':''):'아직 채점한 것이 없어요.'+(x.missed?' 눌림이 안 와 못 산 것 '+x.missed+'건':'')));l.append(r)}
  p.append(l,el('p','mut',(m.market==='KR'?'눌림은 그날 고점보다 3·6·9% 내릴 때마다 같은 금액씩 산 것으로 봐요. 방법끼리 견줄 때 눌림이 안 와 못 산 종목은 0%로 넣어요. ':'')+'수수료와 세금은 빼지 않았어요. 뽑힌 종목이 적은 기간에는 우연일 수 있어요.'));
 }
 function drawNews(){
  const p=parts.news;p.replaceChildren(el('h2',null,'아침 전망과 실제 결과'));
  if(!data){p.append(el('p','mut','기록을 읽으면 보여 드려요.'));return}
  if(!data.results){p.append(el('p',null,'그날 장 결과를 읽지 못했어요. 다시 조회를 눌러 주세요.'));return}
  if(data.missing.length)p.append(el('p',null,data.missing.map(md).join(', ')+'은 장 결과를 받지 못해 채점할 수 없어요.'));
  if(!data.results.size){p.append(el('p',null,'이 기간에는 채점할 장 결과가 아직 없어요. 장이 끝나면 하루 한 번 남겨요.'));return}
  const left=waiting().length;
  if(news)p.append(tiles([['맞음',news.hit+'개'],['빗나감',news.miss+'개'],['애매함',news.flat+'개'],['맞은 비율',share(news.rate)]]));
  if(left){const b=btn(newsJob?'읽는 중':'아침 전망 채점하기 ('+left+'일치)',()=>void readNews());b.disabled=!!newsJob;p.append(b)}
  if(newsNote)p.append(el('p','mut',newsNote));
  for(const x of news?.days||[]){const t=C().tally(x.items),det=el('details');det.append(el('summary',null,md(x.date)+' 맞음 '+t.hit+', 빗나감 '+t.miss+', 애매함 '+t.flat));const l=el('div','rvn-list');
   for(const i of x.items){const r=el('div');r.append(el('span',null,i.line),el('b',i.verdict==='hit'?'best':null,VERDICT[i.verdict]));if(i.what)r.append(el('small',null,i.what+' '+pct(i.value)+(i.dir>0?', 오른다고 봄':i.dir<0?', 내린다고 봄':', 방향이 분명하지 않음')));l.append(r)}
   det.append(l);p.append(det)}
  const none=[...data.results.keys()].filter(k=>m.news.get(k)&&!m.news.get(k).outlook).length;if(none)p.append(el('p','mut',none+'일은 아침 뉴스가 없거나 전망 부분을 가려내지 못했어요.'));
  p.append(el('p','mut','테마는 관련 테마 평균이 0.5% 넘게, 지수는 0.3% 넘게 움직였을 때만 세요. 조건이 붙거나 방향이 섞인 문장, 지난 일을 적은 문장은 판단하지 않아요. 읽은 글은 이 화면 밖으로 보내지 않아요.'));
 }
 function drawMine(){
  const p=parts.mine;p.replaceChildren(el('h2',null,'내 투자 돌아보기'));
  if(!authed()){p.append(el('p','mut','로그인하면 볼 수 있어요.'));return}
  if(held)p.append(el('p',null,held.hit?'보유 '+held.count+'종목 중 '+held.hit+'개가 지금 손절선 아래에 있어요.':'보유 '+held.count+'종목 중 손절선 아래로 내려간 것은 없어요.'),...(held.unknown||!held.complete?[el('p','mut',held.unknown?held.unknown+'종목은 시세나 평단을 몰라 빼고 셌어요.':'계좌를 다 읽지 못해 빠진 종목이 있을 수 있어요.')]:[]));
  if(mineState==='fail'||mineState==='off'){p.append(el('p',null,mineState==='off'?'매매 원장 화면 파일이 없어 매매는 볼 수 없어요.':'매매 원장을 읽지 못했어요. 다시 조회를 눌러 주세요.'));return}
  if(!mine){p.append(el('p','mut','매매 원장을 읽는 중이에요.'));return}
  const entries=Object.entries(mine);if(!entries.length){p.append(el('p',null,'이 기간에는 원장에 저장된 매매가 없어요.'));return}
  const names=c=>{try{return (typeof EXT_MASTER!=='undefined'&&EXT_MASTER?.byCode?.get?.(c)?.name)||c}catch{return c}};
  for(const [cur,x] of entries){
   const usd=cur==='USD',money=(x.realized>0?'+':'')+(usd?(x.realized/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})+'달러':x.realized.toLocaleString('ko-KR')+'원');
   if(entries.length>1||usd)p.append(el('h3',null,usd?'미국':'한국'));
   p.append(tiles([['판 것',x.closed+'건'],['실현손익',x.closed?money:'-',x.closed?tone(x.realized):''],['승률',share(x.winRate)],['평균 이익',pct(x.avgWin),tone(x.avgWin)],['평균 손실',pct(x.avgLoss),tone(x.avgLoss)],['산 것',x.buys+'건']]));
   const u=el('ul'),add=t=>u.append(el('li',null,t));
   if(x.late.length){const li=el('li',null,'−7%보다 더 내려간 뒤 판 것: ');x.late.slice(0,5).forEach((t,i)=>{const code=String(t.listingId).replace(/^[A-Z]+:/,'');if(i)li.append(', ');li.append(stock({code,name:names(code)},cur),' '+pct(t.ret))});if(x.late.length>5)li.append(' 외 '+(x.late.length-5)+'건');u.append(li)}
   if(x.adds)add('평단보다 3% 넘게 낮은 값에 더 산 것 '+x.adds+'번');
   if(x.busy)add('하루에 4종목 이상 산 날 '+x.busy+'일');
   if(x.leader.known)add('산 것 '+x.leader.known+'건 중 '+x.leader.hit+'건이 그즈음 주도주·대장주 기록에 있던 종목');
   if(x.theme.known)add('그중 아침 전망에서 좋게 본 테마에 든 것 '+x.theme.hit+'건');
   if(u.childNodes.length)p.append(u);
  }
  p.append(el('p','mut','원장에 저장한 매매만 세고, 수수료와 세금을 뺀 손익이에요.'+(mineState==='cut'?' 최근 5,000건까지만 봤어요.':'')+' 계좌 자료는 이 화면에서만 계산해요.'));
 }
 function drawReport(v){
  const p=parts.report;p.replaceChildren(el('h2',null,'선정 기준 보완 보고'));
  const det=el('details');det.open=reports>0;det.append(el('summary',null,'최근 20거래일 '+(m.market==='US'?'미국':'한국')+' 보고 보기'));
  det.addEventListener('toggle',()=>{if(det.open&&!reports){reports=1;void loadReport()}else if(!det.open)reports=0});p.append(det);
  if(!reports)return;const out=el('div','rvn-list'),say=(t,c)=>det.append(el('p',c||null,t));
  if(v===undefined){say('기록을 읽는 중이에요.','mut');return}
  if(v===null){say('기록을 읽지 못했어요. 닫았다가 다시 열어 주세요.');return}
  if(!v.r.days){say(v.rule?'이 기준으로 남은 기록이 아직 없어요.':'주도주 점수 기준을 정하시면 그날부터 기록이 쌓여요.');return}
  const r=v.r;say(r.ready?md(r.from)+'부터 '+md(r.to)+'까지 '+r.days+'거래일, '+r.n+'종목을 견줬어요.':'20거래일 가운데 '+r.days+'일이 쌓였어요. 다 쌓이기 전 숫자는 참고만 하세요.');
  if(r.ready){if(r.ideas.length){const u=el('ul');for(const x of r.ideas)u.append(el('li',null,x));det.append(el('h3',null,'살펴볼 점'),u)}else say('지금 기준을 바꿀 만한 뚜렷한 차이는 없어요.');say('기준은 직접 정하실 때만 바뀌어요.','mut')}
  const line=(name,s,extra)=>{const x=el('div');x.append(el('span',null,name),el('b',tone(s.mean),s.n?pct(s.mean):'-'),el('small',null,s.n+'건, 오른 비율 '+share(s.win)+(extra||'')));out.append(x)},head=t=>out.append(el('h3',null,t));
  if(r.kinds.length){head('종류별');for(const x of r.kinds)line(x.name,x)}
  if(r.points.length){head('점수별');for(const x of r.points)line(x.name,x)}
  if(r.keys.length){head('조건별 (채운 종목)');for(const k of r.keys)line(k.name,k.yes,k.no.n?', 못 채운 종목 '+pct(k.no.mean)+' ('+k.no.n+'건)':'')}
  if(r.mood.length){head('장 분위기별');for(const x of r.mood)line(x.name,x)}
  if(r.themes.length){head('테마별 (3건 이상)');for(const x of r.themes)line(x.name,x)}
  if(v.times){head('시간대별 (가장 높았던 때)');for(const [name,n,t] of v.times){const x=el('div');x.append(el('span',null,name),el('b',null,share(n/t)),el('small',null,t+'건 중 '+n+'건'));out.append(x)}}
  det.append(out,el('p','mut','결과는 '+r.measure+'의 평균이에요.'+(r.mixed?' 기준이 바뀌어 가장 새 기준으로 남긴 날만 견줬어요.':'')));
 }
 async function loadReport(){
  const market=m.market;drawReport(undefined);
  try{const v=await readDays(market,{need:C().REPORT_DAYS});if(!alive()||market!==m.market)return;drawReport({rule:v.rule,r:C().report(v.days,market),times:market==='KR'?C().peakTimes(v.days):null})}catch{if(alive()&&market===m.market)drawReport(null)}
 }
 function draw(){if(closed)return;drawHead();drawLead();drawRules();drawNews();drawMine()}
 box.append(style,...Object.values(parts));host.replaceChildren(box);draw();drawReport();
 return {refresh:force=>force||!data?load(force===true):Promise.resolve({dataState:'ready'}),resume:()=>{if(!alive()){host.replaceChildren();return {dataState:'unavailable'}}return {dataState:data?'ready':'unavailable'}},destroy(){closed=true;serial++;trades=mine=held=data=null;host.replaceChildren()}};
}
const api=Object.freeze({mount,NAV_CSS});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestReviewNotesV1=api;
})(globalThis);
