/* MY INVEST V2 — 장중 자동 갱신 주기 관리.
 * 로그인해 화면을 보고 있을 때만, 그 화면 시장의 정규장 시간에만 현재 화면을 다시 읽는다.
 * 저장소·계좌·주문 경로는 건드리지 않는다. 실제 조회 여부는 각 화면의 기존 캐시·조회처 관리자가 정한다.
 * 30초·1분 자료는 어디에도 저장하지 않는다(서버 D1 쓰기 없음).
 */
(function(root){
'use strict';
const SEC=1000,MIN=60*SEC;
// page -> 장중 주기(ms). mode가 있는 화면은 단타·스윙을 따로 둔다.
// force=true 는 화면의 짧은 캐시를 건너뛴다(가벼운 시세 묶음만 다시 읽는 화면).
const PLAN=Object.freeze({
 stocks:Object.freeze({day:30*SEC,swing:5*MIN,force:true}),
 leaders:Object.freeze({day:MIN,swing:MIN,force:false}),
 sectors:Object.freeze({day:MIN,swing:5*MIN,force:false}),
 market:Object.freeze({day:MIN,swing:MIN,force:true}),
 home:Object.freeze({day:MIN,swing:MIN,force:true})
});
const MAX_BACKOFF=10*MIN,AFTER_CLOSE=60*MIN,TICK=5*SEC,QUIET_AFTER_INPUT=10*SEC;
// 중계 읽기 칸이 비어 있을 때만 자동 갱신을 시작한다(화면 전환 읽기가 줄을 서지 않게).
function transportIdle(state){if(!state)return true;return (state.active|0)===0&&(state.queued|0)===0&&(state.backpressureMs|0)===0}
function parts(now,zone){
 const f=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',
  weekday:'short',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now)).map(p=>[p.type,p.value]));
 return {day:f.year+'-'+f.month+'-'+f.day,weekday:f.weekday,sec:(+f.hour*60+ +f.minute)*60+ +f.second};
}
const HOURS=Object.freeze({KR:{zone:'Asia/Seoul',open:9*3600,close:15*3600+1800},US:{zone:'America/New_York',open:9*3600+1800,close:16*3600}});
// 'open' | 'closing'(마감 뒤 확정치 1회 대상, 1시간 이내) | 'closed'. holiday: 평일인데 쉬는 날.
// 휴장일·늦은 개장(국내)·조기 폐장(미국)은 KRX 일정표와 NYSE 달력으로 안다. 달력 밖이면 평일로 본다.
function session(market,now){
 const h=HOURS[market];if(!h)return {state:'closed',day:null};
 const p=parts(now,h.zone);if(p.weekday==='Sat'||p.weekday==='Sun')return {state:'closed',day:p.day};
 let open=h.open,close=h.close;
 if(market==='KR'){const cal=root.MyInvestKrxSavedClosePanel;if(cal?.dayStatus?.(p.day)==='closed')return {state:'closed',day:p.day,holiday:true};open=(cal?.openMinute?.(p.day)??h.open/60)*60}
 else{const c=root.MYInvestUsTopV1?.closing?.(p.day)?.close;if(c===0)return {state:'closed',day:p.day,holiday:true};if(c>0)close=c*60}
 if(p.sec>=open&&p.sec<close)return {state:'open',day:p.day,leftMs:(close-p.sec)*SEC};
 if(p.sec>=close&&p.sec<close+AFTER_CLOSE/SEC)return {state:'closing',day:p.day};
 return {state:'closed',day:p.day};
}
// 화면 상태로 어느 시장을 따를지 정한다. 글로벌·홈은 국내·미국 중 열린 쪽.
function marketsFor(page,status={}){
 if(page==='stocks')return status.symbol?[/^\d{6}$/.test(String(status.symbol).replace(/\.(KS|KQ)$/,''))?'KR':'US']:[];
 if(page==='sectors')return [status.market==='US'?'US':'KR'];
 if(page==='leaders')return [status.market==='US'?'US':'KR'];
 if(page==='market'||page==='home')return ['KR','US'];
 return [];
}
// 순수 판단 함수: 지금 이 화면을 자동으로 다시 읽어야 하는지와 주기.
function decide({page,status={},now,loggedIn,visible,lastAt=0,fails=0,finalDone={}}){
 const plan=PLAN[page];
 if(!plan)return {run:false,reason:'none'};
 if(!loggedIn)return {run:false,reason:'login'};
 if(!visible)return {run:false,reason:'hidden'};
 const sessions=marketsFor(page,status).map(m=>({market:m,...session(m,now)}));
 const open=sessions.find(s=>s.state==='open');
 if(open){
  const base=status.mode==='swing'?plan.swing:plan.day;
  const every=Math.min(MAX_BACKOFF,base*2**Math.min(fails,4));
  return {run:now-lastAt>=every,every,base,force:plan.force,market:open.market,reason:'open'};
 }
 const closing=sessions.find(s=>s.state==='closing'&&!finalDone[page+':'+s.market+':'+s.day]);
 if(closing)return {run:true,final:true,finalKey:page+':'+closing.market+':'+closing.day,force:true,market:closing.market,reason:'final'};
 return {run:false,reason:'closed',holiday:sessions.length>0&&sessions.every(s=>s.holiday),rest:sessions.map(s=>s.market),now};
}
const pad=n=>String(n).padStart(2,'0');
// 사용자 기준 한국 시각으로 표시한다(기기 시간대와 무관).
function clock(t){const p=parts(t,'Asia/Seoul').sec;return pad(Math.floor(p/3600))+':'+pad(Math.floor(p/60)%60)+':'+pad(p%60)}
function every(ms){return ms<MIN?Math.round(ms/SEC)+'초':Math.round(ms/MIN)+'분'}
// 쉬는 날에는 시세를 다시 묻지 않으므로 화면에 들어온 시각 대신 달력이 말하는 직전 거래일을 적는다.
function restDays(d){
 const R=root.MYInvestMarketRestV1;if(d.reason!=='closed'||!d.rest?.length||!R?.restSince)return [];
 const out=d.rest.map(m=>[m,R.restSince(m,d.now)]);return out.every(([,day])=>day)?out:[];
}
function label(d,lastAt){
 const rest=restDays(d);if(rest.length)return (d.holiday?'휴장일':'휴장')+' · 자동 갱신 멈춤 · 직전 거래일 '+rest.map(([m,day])=>(rest.length>1?(m==='KR'?'국내 ':'미국 '):'')+day.slice(5)).join(' · ');
 const last=lastAt?'마지막 갱신 '+clock(lastAt):'갱신 기록 없음';
 if(d.reason==='open')return last+' · 장중 '+every(d.every)+(d.every>d.base?' (조회 지연으로 늘림)':'')+' 주기';
 if(d.reason==='final')return last+' · 마감 확정치 확인 중';
 if(d.reason==='closed')return last+' · '+(d.holiday?'휴장일':'장 마감')+' · 자동 갱신 멈춤';
 if(d.reason==='login')return last+' · 로그인 시 자동 갱신';
 return last;
}
const CSS='.lrf-badge{font-size:11px;line-height:1.2;color:var(--muted,#8a94a6);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:46vw}'+
 '.lrf-badge .lrf-s{display:none}@media (max-width:600px){.lrf-badge{max-width:24vw;min-width:0;flex-shrink:1}.lrf-badge .lrf-l{display:none}.lrf-badge .lrf-s{display:inline}}'+
 // 아주 좁은 화면(접힘·확대)은 머리줄을 넓히지 않도록 오른쪽 아래 작은 표시로 띄운다.
 '@media (max-width:420px){.lrf-badge{position:fixed;right:6px;bottom:34px;z-index:50;max-width:60vw;padding:2px 6px;border-radius:9px;background:rgba(15,23,42,.85);pointer-events:none}}'+
 '.lrf-badge[data-state=open]{color:var(--accent,#3b82f6)}.lrf-badge[data-state=slow]{color:#d97706}';
function start(){
 const doc=root.document,shell=root.DashboardShell;if(!doc||!shell||root.MYInvestLiveRefreshV1Started)return null;
 root.MYInvestLiveRefreshV1Started=true;
 let lastAt=0,lastPage=null,fails=0,busy=false,timer=null,badge=null;const finalDone={};
 // auth.js 의 전역 LS·sessionLeftMs(클래식 스크립트 전역 바인딩)를 그대로 쓴다.
 const loggedIn=()=>{try{return typeof LS==='function'&&!!LS('invest_session_token')&&(typeof sessionLeftMs!=='function'||sessionLeftMs()>0)}catch{return false}};
 const status=()=>{try{const s=shell.getStatus(),p=s.pages?.find(x=>x.name===s.page)||{};return {page:s.page,status:p}}catch{return {page:null,status:{}}}};
 function ensureBadge(){
  if(badge?.isConnected)return badge;
  if(!doc.getElementById('lrf-style')){const st=doc.createElement('style');st.id='lrf-style';st.textContent=CSS;doc.head?.append(st)}
  badge=doc.createElement('span');badge.className='lrf-badge';badge.setAttribute('role','status');badge.setAttribute('aria-live','off');
  const host=doc.querySelector('.shell-quick')||doc.querySelector('header');
  if(host)host.prepend(badge);else return null;
  return badge;
 }
 function paint(d){const b=ensureBadge();if(!b)return;const text=label(d,lastAt);
  if(b.title!==text){b.title=text;const l=doc.createElement('span'),sh=doc.createElement('span');l.className='lrf-l';sh.className='lrf-s';l.textContent=text;
   const rest=restDays(d),days=[...new Set(rest.map(x=>x[1].slice(5)))];sh.textContent=days.length?'휴장 · '+days.join('/'):(lastAt?clock(lastAt):'—')+(d.reason==='open'?' · '+every(d.every):d.reason==='closed'?' · 마감':'');b.replaceChildren(l,sh)}
  b.dataset.state=d.reason==='open'?(d.every>d.base?'slow':'open'):d.reason;}
 function tick(){
  const {page,status:st}=status();
  // 화면에 들어오면 셸이 이미 한 번 읽으므로 그 시각부터 주기를 센다(중복 조회 방지).
  if(page!==lastPage){lastPage=page;fails=0;lastAt=Date.now()}
  const d=decide({page,status:st,now:Date.now(),loggedIn:loggedIn(),visible:!doc.hidden,lastAt,fails,finalDone});
  paint(d);
  if(!d.run||busy||!page)return;
  // 사용자가 방금 누르거나 움직였으면, 또는 읽기가 진행 중이면 다음 틱으로 미룬다.
  if(Date.now()-inputAt<QUIET_AFTER_INPUT)return;
  let state=null;try{state=root.DashboardTransport?.readState?.()}catch{}
  if(!transportIdle(state))return;
  busy=true;if(d.final)finalDone[d.finalKey]=true;
  Promise.resolve(shell.refresh(d.force,{quiet:true})).catch(()=>{}).finally(()=>{busy=false});
 }
 function onRefreshed(e){const x=e?.detail||{};lastAt=x.at||Date.now();// 일부 미수신(부분 성공)은 2배까지만, 갱신 자체가 실패하면 최대 16배(10분 상한)까지 늘린다.
  if(x.page===lastPage)fails=x.ok?0:x.failed?Math.min(fails+1,4):Math.min(fails+1,1);tick()}
 function schedule(){clearInterval(timer);timer=null;if(!doc.hidden)timer=setInterval(tick,TICK);tick()}
 let inputAt=0;const onInput=()=>{inputAt=Date.now()};
 for(const t of ['pointerdown','keydown','wheel','touchstart'])doc.addEventListener(t,onInput,{capture:true,passive:true});
 root.addEventListener?.('myinvest:page-refreshed',onRefreshed);
 doc.addEventListener('visibilitychange',schedule);
 schedule();
 return {stop(){clearInterval(timer);timer=null;root.removeEventListener?.('myinvest:page-refreshed',onRefreshed);doc.removeEventListener('visibilitychange',schedule);badge?.remove();root.MYInvestLiveRefreshV1Started=false}};
}
const api=Object.freeze({PLAN,session,marketsFor,decide,label,start,transportIdle});
if(typeof module==='object'&&module.exports)module.exports=api;
else{root.MYInvestLiveRefreshV1=api;
 const boot=()=>{let tries=0;const go=()=>{if(root.DashboardShell?.getStatus?.().page)root.MYInvestLiveRefreshV1Handle=start();else if(++tries<120)setTimeout(go,500)};go()};
 if(root.document?.readyState==='loading')root.document.addEventListener('DOMContentLoaded',boot);else boot();}
})(globalThis);
