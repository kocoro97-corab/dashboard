/* MY INVEST V2 — 관심 종목 시세 줄(30초).
 * 홈·글로벌 시장·TOP20·산업·테마 화면 위에 관심 종목(myinvest_sector_watch_v2) 가격 줄을 보여 주고,
 * 로그인해 화면을 보고 있으며 그 종목 시장의 정규장일 때만 30초마다 묶어서 다시 읽는다(산업·테마 스윙 모드는 5분).
 * 조회는 기존 시세 경로(네이버 묶음 → 다음 → Yahoo)를 그대로 쓰고, 저장은 하지 않는다. 실패가 이어지면 간격을 늘린다.
 */
(function(root){
'use strict';
const SEC=1000,MIN=60*SEC,KEY='myinvest_sector_watch_v2',SHOW=12,TICK=5*SEC,MAX_BACKOFF=10*MIN;
const PAGES=Object.freeze({home:1,market:1,leaders:1,sectors:1});
const KR=/^[0-9][0-9A-Z]{5}$/,US=/^[A-Z][A-Z0-9.=-]{0,14}$/;
function watchList(storage){try{const a=JSON.parse(storage?.getItem(KEY)||'null');return Array.isArray(a)?a.filter(x=>typeof x==='string'&&(KR.test(x)||US.test(x))).slice(0,SHOW):[]}catch{return []}}
const marketOf=code=>KR.test(code)?'KR':'US';
// 순수 판단: 지금 읽을 종목과 주기. session(market,now) 는 live-refresh-v1 의 장 시간 판단을 받는다.
function decide({page,mode,codes,now,loggedIn,visible,lastAt=0,fails=0,readOnce=false,session}){
 if(!PAGES[page]||!codes.length)return {run:false,show:!!PAGES[page]&&codes.length>0,reason:'none'};
 if(!loggedIn)return {run:false,show:true,reason:'login'};
 if(!visible)return {run:false,show:true,reason:'hidden'};
 const open=codes.filter(c=>session(marketOf(c),now).state==='open');
 if(open.length){
  const base=page==='sectors'&&mode==='swing'?5*MIN:30*SEC,every=Math.min(MAX_BACKOFF,base*2**Math.min(fails,4));
  // 처음 한 번은 닫힌 시장 종목까지 함께 읽어 마지막 값을 채운다.
  return {run:now-lastAt>=every,show:true,codes:readOnce?open:codes,every,base,reason:'open'};
 }
 // 장이 닫혀 있으면 화면에 들어올 때 한 번만 읽어 마지막 값을 보여 준다.
 return {run:!readOnce,show:true,codes,reason:'closed'};
}
const pad=n=>String(n).padStart(2,'0');
function kstClock(t){const d=new Date(t+9*3600000);return pad(d.getUTCHours())+':'+pad(d.getUTCMinutes())+':'+pad(d.getUTCSeconds())}
const pct=n=>Number.isFinite(n)?(n>0?'+':'')+n.toFixed(2)+'%':'—';
const CSS='.wq-strip{display:flex;gap:6px;align-items:center;overflow-x:auto;scrollbar-width:thin;padding:4px 2px;margin:0 0 6px;font-size:12px}'+
 '.wq-strip>b{flex:0 0 auto;color:var(--muted,#8a94a6);font-weight:600}.wq-item{flex:0 0 auto;display:flex;gap:4px;align-items:baseline;padding:3px 8px;border:1px solid var(--line,#2a3550);border-radius:8px;cursor:pointer;white-space:nowrap}'+
 '.wq-item .u{color:#ef4444}.wq-item .d{color:#3b82f6}.wq-at{flex:0 0 auto;color:var(--muted,#8a94a6);font-size:11px;margin-left:auto}';
function start(){
 const doc=root.document,shell=root.DashboardShell,live=root.MYInvestLiveRefreshV1;if(!doc||!shell||!live||root.MYInvestWatchQuotesV1Started)return null;
 root.MYInvestWatchQuotesV1Started=true;
 let lastAt=0,fails=0,busy=false,timer=null,strip=null,lastPage=null,readOnce=false,okAt=0;
 const loggedIn=()=>{try{return typeof LS==='function'&&!!LS('invest_session_token')&&(typeof sessionLeftMs!=='function'||sessionLeftMs()>0)}catch{return false}};
 const quotes=()=>typeof Q!=='undefined'&&Q&&typeof Q==='object'?Q:null;
 const nameOf=c=>{try{const r=root.InstrumentNames?.lookup?.(c);if(r?.nameKo||r?.nameEn)return r.nameKo||r.nameEn}catch{}
  // 이름 사전에 없으면 받은 테마 구성종목에서 찾는다.
  try{if(typeof THM!=='undefined'&&Array.isArray(THM))for(const t of THM)for(const x of (t.rows||t.stocks||[]))if(x?.code===c&&x.name)return String(x.name)}catch{}
  return c};
 async function read(codes){
  // 다른 화면(산업·테마 목록, 계좌 현재가 등)이 방금(25초 안) 실시간 출처로 받은 종목은 다시 조회하지 않는다.
  const hub=root.MYInvestQuoteHubV1,live=new Set(['N','D','H','W','Y']);
  const shared=c=>{try{const v=hub?.read?.(c);return !!v&&live.has(v.source)&&hub.fresh(c,25000)}catch{return false}};
  const all=codes.length;codes=codes.filter(c=>!shared(c));const skipped=all-codes.length;if(!codes.length)return skipped;
  const q=quotes(),before=new Map(codes.map(c=>[c,q?.[c]])),kr=codes.filter(c=>KR.test(c)),us=codes.filter(c=>!KR.test(c));
  if(kr.length&&typeof fillNaver==='function')await fillNaver(kr,new Set(),null,{includeFlow:false});
  const changed=c=>quotes()?.[c]&&quotes()[c]!==before.get(c);
  const krLeft=kr.filter(c=>!changed(c));
  if(krLeft.length&&typeof fillDaumStocks==='function'&&root.MYINVEST_TRANSPORT_CONFIG?.publicMarket===true)await fillDaumStocks(krLeft,new Set(),null,()=>true);
  // 네이버·다음이 못 받은 국내 종목과 미국 종목은 Yahoo 단계에서 함께 받는다(기존 시세 경로와 같은 순서).
  const yLeft=[...kr.filter(c=>!changed(c)),...us];
  if(yLeft.length&&typeof fillQuotes==='function')await fillQuotes(yLeft,null);
  return codes.filter(changed).length+skipped;
 }
 function host(){return doc.getElementById('pageViewport')}
 function paint(d,codes){
  const vp=host();
  if(!d.show||!vp){strip?.remove();return}
  if(!doc.getElementById('wq-style')){const st=doc.createElement('style');st.id='wq-style';st.textContent=CSS;doc.head?.append(st)}
  if(!strip){strip=doc.createElement('div');strip.className='wq-strip';strip.setAttribute('aria-label','관심 종목 시세')}
  if(strip.parentElement!==vp||vp.firstElementChild!==strip)vp.prepend(strip);
  const q=quotes()||{},items=[];
  const head=doc.createElement('b');head.textContent='관심';items.push(head);
  for(const c of codes){const x=q[c],p=Number(x?.p),prev=Number(x?.prev),rate=Number.isFinite(p)&&prev>0?(p/prev-1)*100:null,name=nameOf(c);
   const it=doc.createElement('span');it.className='wq-item';it.setAttribute('data-stock',c+'|'+name);it.setAttribute('role','button');it.tabIndex=0;
   const n=doc.createElement('span');n.textContent=name;const v=doc.createElement('span');v.textContent=Number.isFinite(p)?p.toLocaleString('ko-KR',{maximumFractionDigits:2}):'—';
   const r=doc.createElement('span');r.textContent=pct(rate);if(rate>0)r.className='u';else if(rate<0)r.className='d';
   it.append(n,v,r);items.push(it)}
  const at=doc.createElement('span');at.className='wq-at';
  at.textContent=(okAt?'관심 '+kstClock(okAt):'관심 시세 대기')+(d.reason==='open'?' · '+(d.every<MIN?Math.round(d.every/SEC)+'초':Math.round(d.every/MIN)+'분')+(d.every>d.base?'(지연으로 늘림)':''):d.reason==='closed'?' · 장 마감':d.reason==='login'?' · 로그인 시 갱신':'');
  items.push(at);strip.replaceChildren(...items);
 }
 function tick(){
  let page=null,mode=null;try{const s=shell.getStatus();page=s.page;mode=s.pages?.find(x=>x.name===page)?.mode||null}catch{}
  if(page!==lastPage){lastPage=page;readOnce=false;fails=0;lastAt=0}
  const codes=watchList(root.localStorage);
  const d=decide({page,mode,codes,now:Date.now(),loggedIn:loggedIn(),visible:!doc.hidden,lastAt,fails,readOnce,session:live.session});
  paint(d,codes);
  if(!d.run||busy)return;
  // 메뉴 전환 읽기를 막지 않도록: 방금 조작했거나 중계 읽기 칸이 차 있으면 다음 틱으로 미룬다.
  if(Date.now()-inputAt<10*SEC)return;
  let state=null;try{state=root.DashboardTransport?.readState?.()}catch{}
  if(live.transportIdle&&!live.transportIdle(state))return;
  busy=true;readOnce=true;lastAt=Date.now();
  read(d.codes).then(n=>{fails=n>0?0:Math.min(fails+1,4);if(n>0)okAt=Date.now()}).catch(()=>{fails=Math.min(fails+1,4)}).finally(()=>{busy=false;tick()});
 }
 function schedule(){clearInterval(timer);timer=null;if(!doc.hidden)timer=setInterval(tick,TICK);tick()}
 let inputAt=0;const onInput=()=>{inputAt=Date.now()};
 for(const t of ['pointerdown','keydown','wheel','touchstart'])doc.addEventListener(t,onInput,{capture:true,passive:true});
 // 화면 전환 직후 새 화면이 그려진 뒤 다시 붙인다.
 const onRefreshed=()=>setTimeout(tick,0);
 root.addEventListener?.('myinvest:page-refreshed',onRefreshed);
 root.addEventListener?.('hashchange',onRefreshed);
 doc.addEventListener('visibilitychange',schedule);
 schedule();
 return {stop(){clearInterval(timer);root.removeEventListener?.('myinvest:page-refreshed',onRefreshed);root.removeEventListener?.('hashchange',onRefreshed);doc.removeEventListener('visibilitychange',schedule);strip?.remove();root.MYInvestWatchQuotesV1Started=false}};
}
const api=Object.freeze({decide,watchList,PAGES});
if(typeof module==='object'&&module.exports)module.exports=api;
else{root.MYInvestWatchQuotesV1=api;
 const boot=()=>{let tries=0;const go=()=>{if(root.DashboardShell?.getStatus?.().page&&root.MYInvestLiveRefreshV1)root.MYInvestWatchQuotesV1Handle=start();else if(++tries<120)setTimeout(go,500)};go()};
 if(root.document?.readyState==='loading')root.document.addEventListener('DOMContentLoaded',boot);else boot();}
})(globalThis);
