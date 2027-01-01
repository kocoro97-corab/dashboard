/* MY INVEST V2 — 서버 우선 공개 시세 묶음.
 * 서버(중계)가 5분마다 지수·환율·선물 시세를 저장해 두고, 화면이 읽을 때마다 같은 저장본을 함께 쓴다.
 * 이 모듈은 로그인 뒤 처음 한가할 때, 그 뒤엔 화면이 한가할 때만(전송 칸 비고 10초 무조작) 저장본 묶음을 한 번 읽어
 * 전송 계층에 미리 채운다. 그래서 메뉴를 옮기거나 다시 들어와도 같은 시세를 처음부터 다시 받지 않는다.
 * 미리 채운 값은 관측 뒤 정규장 중 60초, 장 밖 6분까지만 쓰고, 그 뒤엔 원래 읽기로 돌아간다.
 * 공개 시세 본문만 다루며 계좌 자료·토큰은 저장하지 않는다.
 */
(function(root){
'use strict';
const YAHOO='https://query1.finance.yahoo.com/v8/finance/chart/';
const BASE=Object.freeze(['^KS11','^KQ11','^GSPC','^IXIC','^DJI','^SOX','^VIX','^NDX','^RUT','KRW=X','DX-Y.NYB','^TNX','^IRX','GC=F','CL=F','NQ=F','ES=F','YM=F']);
const SYM=/^[A-Za-z0-9^=.-]{1,32}$/,MAX=40,GAP_OPEN=60000,GAP_CLOSED=300000,QUIET=10000;
const quoteUrl=s=>YAHOO+encodeURIComponent(s)+'?interval=1d&range=1d';
// 국내(09:00~15:30 KST)·미국(09:30~16:00 뉴욕) 정규장 여부. 휴장일·늦은 개장·조기 폐장은 달력(market-rest-v1)으로 안다.
function sessionOpen(at=Date.now()){
 const rest=root.MYInvestMarketRestV1;if(rest?.open)return rest.open('KR',at)||rest.open('US',at);
 const k=new Date(at+9*3600000),kw=k.getUTCDay(),km=k.getUTCHours()*60+k.getUTCMinutes();
 if(kw>0&&kw<6&&km>=540&&km<930)return true;
 try{const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(new Date(at)).map(x=>[x.type,x.value]));
  const m=(Number(p.hour)%24)*60+Number(p.minute);return !['Sat','Sun'].includes(p.weekday)&&m>=570&&m<960}catch{return false}
}
// 화면 설정(DEF·CFG·글로벌 지표 선택)에 있는 Yahoo 심볼 + 기본 목록.
function symbols(extra=[]){
 const out=new Set(BASE);
 const add=v=>{if(typeof v==='string'&&SYM.test(v))out.add(v)};
 try{for(const r of ['KR','US'])for(const x of (typeof CFG!=='undefined'?CFG:root.CFG)?.[r]||[])add(x?.y)}catch{}
 for(const v of extra)add(v);
 return [...out].slice(0,MAX);
}
function create({post,transport=()=>root.DashboardTransport,now=()=>Date.now(),token=()=>{try{return typeof LS==='function'?LS('invest_session_token'):null}catch{return null}}}={}){
 const send=()=>post||(typeof extPost==='function'?extPost:root.extPost);
 let lastAt=0,lastInput=0,busy=false,running=null,timer=null,stats={reads:0,seeded:0,failed:0,lastAt:null,stale:0};
 function pull(force=false){if(busy)return Promise.resolve({status:'skipped'});const p=read(force);running=p;const end=()=>{if(running===p)running=null};p.then(end,end);return p}
 // 이미 읽는 중이면 그것을 함께 기다린다(쉬는 날 지수는 이 저장본을 먼저 본다).
 const join=()=>running??pull();
 async function read(force){
  const t=transport(),fn=send();
  if(busy||!token()||typeof fn!=='function'||typeof t?.seedPublic!=='function'||!t.isRelay?.())return {status:'skipped'};
  const open=sessionOpen(now()),gap=open?GAP_OPEN:GAP_CLOSED;
  if(!force&&now()-lastAt<gap)return {status:'fresh'};
  // 쉬는 시장의 마감 자료를 이미 가지고 있으면 그 종목은 묻지 않는다(다른 시장·환율·선물만 묻는다).
  const held=root.MYInvestMarketRestV1?.shared?.url.held,urls=symbols().map(quoteUrl).filter(u=>!held?.(u));
  if(!urls.length)return {status:'fresh'};
  busy=true;lastAt=now();
  try{
   const d=await fn('publicSnapshot',{urls});
   stats.reads++;
   if(d?.success!==true||!Array.isArray(d.items))throw Error('SNAP_BAD');
   const ttl=open?60000:360000;let n=0,stale=0;
   for(const x of d.items){if(t.seedPublic(x?.url,x?.text,x?.at,ttl))n++;else stale++}
   stats={...stats,seeded:stats.seeded+n,stale,lastAt:now()};
   root.dispatchEvent?.(new CustomEvent('myinvest:public-snapshot',{detail:{count:n}}));
   return {status:'ok',count:n};
  }catch(e){stats.failed++;return {status:'failed',code:String(e?.code||e?.message||'')}}
  finally{busy=false}
 }
 // 한가할 때만: 전송 칸이 비고 10초 동안 입력이 없을 때.
 function idle(){
  const s=transport()?.readState?.();
  const free=!s||((s.active|0)===0&&(s.queued|0)===0&&(s.backpressureMs|0)===0);
  return free&&now()-lastInput>=QUIET&&root.document?.hidden!==true;
 }
 function start(){
  if(timer)return;
  for(const ev of ['pointerdown','keydown','wheel','touchstart'])root.addEventListener?.(ev,()=>{lastInput=now()},{passive:true,capture:true});
  timer=setInterval(()=>{if(idle())void pull()},5000);
 }
 return {pull,join,start,symbols,state:()=>({...stats})};
}
const api={create,symbols,sessionOpen,quoteUrl,BASE};
if(typeof module==='object'&&module.exports)module.exports=api;
else{root.MYInvestMarketSnapshotV1=api;
 if(root.document&&!root.__MYINVEST_TEST_NO_AUTOSTART){const inst=create();api.shared=inst;inst.start()}}
})(globalThis);
